import {
  normalizeExpertDataKind,
  normalizeImageSourceType,
} from "@/lib/environments";

export type ReadinessCheck = {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
  productionOnly?: boolean;
};

export type ReadinessResult = {
  ok: boolean;
  productionReady: boolean;
  checks: ReadinessCheck[];
  missing: string[];
};

export type ArticleReadinessInput = {
  environment: string;
  article: {
    status: string;
    markdown: string;
    seoTitle?: string | null;
    seoDescription?: string | null;
    testRunId?: string | null;
  };
  briefReady: boolean;
  hasBrief: boolean;
  expertDataKind: string;
  openComments: number;
  images: Array<{
    status: string;
    productionReady: boolean;
    sourceType: string;
  }>;
  criticRequired?: boolean;
  critic?: {
    reportId: string;
    status: string;
    completeness: string;
    overallVerdict: string | null;
    outdated: boolean;
    openCritical: number;
    openHigh: number;
    acceptedWithoutNote: number;
    reportVersionId: string;
  } | null;
};

const REVIEW_OR_LATER = new Set([
  "human-review",
  "content-critic",
  "images",
  "approved",
  "cms-draft",
  "scheduled",
  "published",
]);

export type ImageProductionInput = {
  status: string;
  filePath?: string | null;
  sourceType?: string | null;
  license?: string | null;
  sourceUrl?: string | null;
};

export function evaluateImageProductionReady(input: ImageProductionInput): boolean {
  if (input.status !== "approved" || !input.filePath) return false;
  const sourceType = normalizeImageSourceType(input.sourceType);
  if (sourceType === "TEST_PLACEHOLDER") return false;
  if (sourceType === "STOCK" && !input.license?.trim()) return false;
  if (sourceType === "SCREENSHOT" && !input.sourceUrl?.trim()) return false;
  return true;
}

export function evaluateArticleReadiness(input: ArticleReadinessInput): ReadinessResult {
  const checks: ReadinessCheck[] = [];

  checks.push({
    key: "brief",
    label: "ТЗ готово",
    ok: input.hasBrief && input.briefReady,
    detail: input.hasBrief
      ? input.briefReady
        ? "ТЗ прошло проверку готовности."
        : "ТЗ ещё не готово: проверьте brief readiness."
      : "У статьи нет ТЗ.",
  });

  const textLength = input.article.markdown.replace(/[#*_>`\s-]/g, "").length;
  checks.push({
    key: "content",
    label: "Текст достаточного объёма",
    ok: textLength >= 200,
    detail: `Значимых символов: ${textLength}. Минимум для утверждения: 200.`,
  });

  checks.push({
    key: "comments",
    label: "Открытых комментариев нет",
    ok: input.openComments === 0,
    detail:
      input.openComments === 0
        ? "Открытых комментариев нет."
        : `Открытых комментариев: ${input.openComments}.`,
  });

  checks.push({
    key: "review",
    label: "Редактура и SEO пройдены",
    ok: REVIEW_OR_LATER.has(input.article.status),
    detail: REVIEW_OR_LATER.has(input.article.status)
      ? `Статья в статусе ${input.article.status}: этап редактуры пройден.`
      : `Статья в статусе ${input.article.status}; нужен human-review или более поздний этап.`,
  });

  const seoReady = Boolean(input.article.seoTitle?.trim() && input.article.seoDescription?.trim());
  checks.push({
    key: "seo",
    label: "SEO-метаданные заполнены",
    ok: seoReady,
    detail: seoReady
      ? "SEO title и description заполнены."
      : "Не заполнены SEO title и/или description.",
  });

  const approvedImages = input.images.filter((image) => image.status === "approved");
  checks.push({
    key: "images",
    label: "Есть утверждённое изображение",
    ok: approvedImages.length > 0,
    detail:
      approvedImages.length > 0
        ? `Утверждённых изображений: ${approvedImages.length}.`
        : "Нет ни одного утверждённого изображения.",
  });

  const expertKind = normalizeExpertDataKind(input.expertDataKind);
  checks.push({
    key: "expert-kind",
    label: "Экспертные данные REAL",
    ok: expertKind === "REAL",
    detail:
      expertKind === "REAL"
        ? "Экспертные данные помечены как REAL."
        : `Тип экспертных данных: ${expertKind}. Для production нужен REAL.`,
    productionOnly: true,
  });

  const environment = input.environment;
  const critic = input.critic ?? null;
  const criticRequired = Boolean(input.criticRequired);
  const criticCheckOk = critic
    ? environment === "TEST" || (critic.status === "completed" && !critic.outdated)
    : !criticRequired || environment === "TEST";
  checks.push({
    key: "critic-report",
    label: "Content Critic: full-review текущей версии",
    ok: criticCheckOk,
    detail: critic
      ? critic.outdated
        ? "Отчёт Content Critic устарел после изменения статьи или входных данных."
        : `Отчёт ${critic.reportId} привязан к текущей версии.`
      : criticRequired
        ? "Отчёт Content Critic отсутствует (NOT_CHECKED)."
        : "Отчёт Content Critic отсутствует (NOT_CHECKED), проверка не обязательна в настройках.",
  });

  const completenessOk = critic
    ? environment === "PRODUCTION"
      ? critic.completeness === "COMPLETE"
      : environment === "STAGING"
        ? critic.completeness !== "INSUFFICIENT_DATA"
        : true
    : environment === "TEST" || !criticRequired;
  checks.push({
    key: "critic-completeness",
    label: "Content Critic: completeness",
    ok: completenessOk,
    detail: critic
      ? `completeness=${critic.completeness}; environment=${environment}.`
      : "Нет отчёта: completeness не определена.",
  });

  const criticalOk = environment === "TEST" ? true : (critic?.openCritical ?? 0) === 0;
  checks.push({
    key: "critic-critical",
    label: "Content Critic: нет открытых CRITICAL",
    ok: criticalOk,
    detail: critic
      ? criticalOk
        ? `Открытых CRITICAL: ${critic.openCritical}.`
        : `Открытых CRITICAL: ${critic.openCritical}.`
      : "Нет отчёта: CRITICAL не проверялись (NOT_CHECKED).",
  });

  const highOk = environment === "TEST" ? true : (critic?.openHigh ?? 0) === 0;
  checks.push({
    key: "critic-high",
    label: "Content Critic: нет открытых HIGH",
    ok: highOk,
    detail: critic
      ? highOk
        ? `Открытых HIGH: ${critic.openHigh}.`
        : `Открытых HIGH: ${critic.openHigh}. В PRODUCTION нужен фикс или принятый риск.`
      : "Нет отчёта: HIGH не проверялись (NOT_CHECKED).",
  });

  const verdict = critic?.overallVerdict ?? null;
  const verdictOk =
    !critic || environment === "TEST"
      ? true
      : verdict === "PUBLISH" ||
        (environment === "STAGING" && verdict === "REVISE" && criticalOk);
  checks.push({
    key: "critic-verdict",
    label: "Content Critic: verdict",
    ok: verdictOk,
    detail: critic
      ? `overallVerdict=${verdict ?? "не определён"}.`
      : "Нет отчёта: verdict не определён.",
  });

  const riskNotesOk = environment === "TEST" || (critic?.acceptedWithoutNote ?? 0) === 0;
  checks.push({
    key: "critic-risk-notes",
    label: "Content Critic: принятые риски объяснены",
    ok: riskNotesOk,
    detail: riskNotesOk
      ? "Все принятые риски имеют resolutionNote."
      : `Принятых рисков без resolutionNote: ${critic?.acceptedWithoutNote}.`,
  });

  checks.push({
    key: "critic-production",
    label: "Content Critic production-ready",
    ok: Boolean(
      critic &&
        critic.status === "completed" &&
        !critic.outdated &&
        critic.completeness === "COMPLETE" &&
        critic.overallVerdict === "PUBLISH" &&
        critic.openCritical === 0 &&
        critic.openHigh === 0 &&
        critic.acceptedWithoutNote === 0,
    ),
    detail: critic
      ? `completeness=${critic.completeness}, verdict=${critic.overallVerdict}, CRITICAL=${critic.openCritical}, HIGH=${critic.openHigh}.`
      : "Для production нужен завершённый full-review.",
    productionOnly: true,
  });

  const imagesProductionReady =
    approvedImages.length > 0 &&
    approvedImages.every(
      (image) => image.productionReady && image.sourceType !== "TEST_PLACEHOLDER",
    );
  checks.push({
    key: "images-production",
    label: "Изображения productionReady",
    ok: imagesProductionReady,
    detail: imagesProductionReady
      ? "Все утверждённые изображения productionReady."
      : "Есть утверждённые изображения без productionReady или TEST_PLACEHOLDER.",
    productionOnly: true,
  });

  checks.push({
    key: "test-run",
    label: "Материал не из E2E-run",
    ok: !input.article.testRunId,
    detail: input.article.testRunId
      ? `Статья помечена testRunId=${input.article.testRunId}.`
      : "Статья не связана с тестовым прогоном.",
    productionOnly: true,
  });

  const baseMissing = checks
    .filter((check) => !check.productionOnly && !check.ok)
    .map((check) => check.label);
  const productionMissing = checks
    .filter((check) => check.productionOnly && !check.ok)
    .map((check) => check.label);

  return {
    ok: baseMissing.length === 0,
    productionReady: baseMissing.length === 0 && productionMissing.length === 0,
    checks,
    missing: [...baseMissing, ...productionMissing],
  };
}

export type PublicationReadinessInput = {
  environment: string;
  publication: {
    status: string;
    externalId?: string | null;
    previewUrl?: string | null;
    testRunId?: string | null;
  };
  article: {
    status: string;
    productionReady: boolean;
    testRunId?: string | null;
  };
  articleReadiness: ReadinessResult;
  cmsConfigured: boolean;
  publishConfirmationRequired: boolean;
};

export function evaluatePublicationReadiness(
  input: PublicationReadinessInput,
): ReadinessResult {
  const checks: ReadinessCheck[] = [];

  checks.push({
    key: "article",
    label: "Статья готова",
    ok: input.articleReadiness.ok,
    detail: input.articleReadiness.ok
      ? "Article readiness пройден."
      : `Article readiness не пройден: ${input.articleReadiness.missing.join("; ")}.`,
  });

  const articleReleased = ["approved", "cms-draft", "scheduled", "published"].includes(
    input.article.status,
  );
  checks.push({
    key: "article-status",
    label: "Статья передана в CMS",
    ok: articleReleased,
    detail: articleReleased
      ? `Статья в статусе ${input.article.status}.`
      : `Статья в статусе ${input.article.status}; нужен approved или cms-draft.`,
  });

  checks.push({
    key: "cms",
    label: "CMS настроена",
    ok: input.cmsConfigured,
    detail: input.cmsConfigured
      ? "Подключение CMS настроено."
      : "CMS не настроена: нет URL, пользователя или пароля приложения.",
  });

  checks.push({
    key: "draft",
    label: "Draft создан в CMS",
    ok: Boolean(input.publication.externalId),
    detail: input.publication.externalId
      ? `Внешний ID: ${input.publication.externalId}.`
      : "Draft в CMS ещё не создан.",
  });

  checks.push({
    key: "preview",
    label: "Ссылка предпросмотра сохранена",
    ok: Boolean(input.publication.previewUrl),
    detail: input.publication.previewUrl ?? "Ссылка предпросмотра отсутствует.",
  });

  checks.push({
    key: "article-production",
    label: "Статья productionReady",
    ok: input.article.productionReady,
    detail: input.article.productionReady
      ? "Статья помечена productionReady."
      : "Статья не productionReady.",
    productionOnly: true,
  });

  checks.push({
    key: "test-run",
    label: "Публикация не из E2E-run",
    ok: !input.publication.testRunId && !input.article.testRunId,
    detail:
      input.publication.testRunId || input.article.testRunId
        ? `Есть testRunId: ${input.publication.testRunId ?? input.article.testRunId}.`
        : "Публикация не связана с тестовым прогоном.",
    productionOnly: true,
  });

  checks.push({
    key: "confirmation",
    label: "Публикация требует подтверждения",
    ok: input.publishConfirmationRequired,
    detail: input.publishConfirmationRequired
      ? "Publish защищён отдельной фразой подтверждения."
      : "Подтверждение publish отключено в настройках — проверьте перед production.",
    productionOnly: true,
  });

  const baseMissing = checks
    .filter((check) => !check.productionOnly && !check.ok)
    .map((check) => check.label);
  const productionMissing = checks
    .filter((check) => check.productionOnly && !check.ok)
    .map((check) => check.label);

  return {
    ok: baseMissing.length === 0,
    productionReady: baseMissing.length === 0 && productionMissing.length === 0,
    checks,
    missing: [...baseMissing, ...productionMissing],
  };
}
