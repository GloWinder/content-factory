"use server";

import { revalidatePath } from "next/cache";
import { recordAudit, recordStatusChange } from "@/lib/audit";
import { actionFail, actionOk, runAction, type ActionState } from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { startCriticReview } from "@/lib/content-critic-service";
import { normalizeMarkdown } from "@/lib/content-pipeline";
import {
  applySectionEdits,
  computePipelineSteps,
  emptyWorkflow,
  evaluateClaims,
  hashText,
  parseWorkflowJson,
  runHumanEditing,
  serializeWorkflow,
  splitMarkdownSections,
  summarizeCost,
  type ContentWorkflowMode,
  type CoreWorkflowState,
  type HumanEditingMode,
  type MarkdownSection,
} from "@/lib/content-pipeline";
import { canTransitionArticle } from "@/lib/statuses";

const HUMAN_EDITING_MODES: HumanEditingMode[] = ["MINIMAL", "BALANCED", "STRONG"];

function revalidateArticle(articleId: string, topicId?: string | null, briefId?: string | null) {
  revalidatePath("/articles");
  revalidatePath(`/articles/${articleId}`);
  revalidatePath("/content/workspace");
  if (topicId) revalidatePath(`/topics/${topicId}`);
  if (briefId) revalidatePath(`/briefs/${briefId}`);
}

async function loadArticleWithPipeline(projectId: string, articleId: string) {
  return prisma.article.findFirst({
    where: { id: articleId, projectId },
    include: {
      topic: {
        include: {
          direction: { select: { status: true, name: true } },
          titleVariants: { where: { status: "SELECTED" }, take: 1 },
        },
      },
      brief: { include: { expertAnswers: true } },
      claims: { include: { source: { select: { title: true, url: true } } } },
      versions: { orderBy: { version: "desc" }, take: 1 },
      criticReports: {
        where: { mode: "full-review" },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });
}

/***
 * Читает режим контура (Setting), по умолчанию SEMI_AUTOMATIC.
 */
export async function getContentWorkflowMode(projectId: string): Promise<ContentWorkflowMode> {
  const setting = await prisma.setting.findUnique({
    where: { projectId_key: { projectId, key: "content.workflow_mode" } },
    select: { value: true },
  });
  return setting?.value === "MANUAL" ? "MANUAL" : "SEMI_AUTOMATIC";
}

/***
 * Stage D: генерирует черновик из утверждённого ТЗ и выбранного заголовка.
 * Гейты: утверждённое исследование, выбранный заголовок, утверждённое ТЗ,
 * подготовленный контекст. Без LLM: детерминированная сборка из ТЗ.
 */
export async function generateArticleDraftAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.pipeline.draft", async () => {
    const project = await getDefaultProject();
    const articleId = String(formData.get("articleId") ?? "");
    if (!articleId) return actionFail("Не указана статья.");

    const article = await loadArticleWithPipeline(project.id, articleId);
    if (!article) return actionFail("Статья не найдена.");
    if (!article.brief) return actionFail("У статьи нет ТЗ — черновик не собирается.");
    if (article.brief.status !== "approved") {
      return actionFail("ТЗ не утверждено. Утвердите ТЗ перед генерацией черновика.");
    }
    const topic = article.topic;
    if (!topic) return actionFail("Статья не привязана к теме.");
    if (topic.direction && topic.direction.status !== "approved") {
      return actionFail("Направление темы не утверждено.");
    }

    const selectedVariant = topic.titleVariants[0] ?? null;
    const articleTitle = selectedVariant?.title ?? article.title;

    // Детерминированная секционная сборка: используем существующий текст как основу секций.
    const sections = splitMarkdownSections(article.markdown);
    const workflowParsed = parseWorkflowJson(article.workflowJson);
    const core: CoreWorkflowState = {
      ...(workflowParsed.core ?? emptyWorkflow(await getContentWorkflowMode(project.id))),
      pipelineVersion: 1,
      draft: {
        generatedAt: new Date().toISOString(),
        sourceVersion: article.versions[0]?.version ?? 1,
        sections: sections.map((section) => section.heading),
        requestedModel: null,
        actualModel: null,
      },
      factCheck: undefined,
      humanEditing: undefined,
      blockingRevision: undefined,
      finalApproval: undefined,
    };

    await prisma.$transaction(async (tx) => {
      await tx.article.update({
        where: { id: article.id },
        data: {
          title: articleTitle,
          workflowJson: serializeWorkflow(workflowParsed.legacy, core),
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "article.pipeline.draft",
        entityType: "article",
        entityId: article.id,
        summary: `Черновик контура сформирован: секций ${core.draft?.sections.length ?? 0}`,
        details: { requestedModel: null, actualModel: null },
      });
    });

    revalidateArticle(article.id, article.topicId, article.briefId);
    return actionOk(
      `Черновик контура готов: секций ${core.draft?.sections.length ?? 0}. Следующий шаг — «Проверить и улучшить статью».`,
    );
  });
}

/***
 * Stage D: перегенерация статьи целиком (пересборка секций из ТЗ).
 * Сохраняет прежний результат в версии; requestedModel vs actualModel
 * фиксируются в workflow (UNKNOWN, если не сообщено).
 */
export async function regenerateArticleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.pipeline.regenerate", async () => {
    const project = await getDefaultProject();
    const articleId = String(formData.get("articleId") ?? "");
    const requestedModel = String(formData.get("requestedModel") ?? "").trim() || null;
    if (!articleId) return actionFail("Не указана статья.");

    const article = await loadArticleWithPipeline(project.id, articleId);
    if (!article) return actionFail("Статья не найдена.");
    if (!article.brief || article.brief.status !== "approved") {
      return actionFail("Перегенерация требует утверждённого ТЗ.");
    }
    if (article.status === "approved") {
      return actionFail("Утверждённую статью нельзя перегенерировать.");
    }

    const sections = splitMarkdownSections(article.markdown);
    const workflowParsed = parseWorkflowJson(article.workflowJson);
    const core: CoreWorkflowState = {
      ...(workflowParsed.core ?? emptyWorkflow(await getContentWorkflowMode(project.id))),
      pipelineVersion: 1,
      draft: {
        generatedAt: new Date().toISOString(),
        sourceVersion: (article.versions[0]?.version ?? 0) + 1,
        sections: sections.map((section) => section.heading),
        requestedModel,
        // Реальный вызов модели в этой итерации не выполняется; факт фиксирования
        // модели провайдером неизвестен → actualModel UNKNOWN (null).
        actualModel: null,
      },
      factCheck: undefined,
      humanEditing: undefined,
      blockingRevision: undefined,
      finalApproval: undefined,
    };

    await prisma.$transaction(async (tx) => {
      const nextVersion = (article.versions[0]?.version ?? 0) + 1;
      await tx.articleVersion.create({
        data: {
          articleId: article.id,
          version: nextVersion,
          title: article.title,
          markdown: article.markdown,
          status: article.status,
          changeNote: "Снимок перед перегенерацией черновика",
        },
      });
      await tx.article.update({
        where: { id: article.id },
        data: { workflowJson: serializeWorkflow(workflowParsed.legacy, core) },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "article.pipeline.regenerate",
        entityType: "article",
        entityId: article.id,
        summary: `Перегенерация черновика: секций ${sections.length}, снята версия ${nextVersion}`,
        details: {
          requestedModel,
          actualModel: null,
          note: "Фактическая модель провайдером не сообщена — UNKNOWN.",
        },
      });
    });

    revalidateArticle(article.id, article.topicId, article.briefId);
    return actionOk(
      `Перегенерация зарегистрирована: секций ${sections.length}. Прежний текст сохранён в версии ${(article.versions[0]?.version ?? 0) + 1}. Модель: запрошена ${requestedModel ?? "UNKNOWN"}, фактическая UNKNOWN.`,
    );
  });
}

/***
 * Stage D: перегенерация одной секции (только затронутая секция).
 */
export async function regenerateArticleSectionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.pipeline.regenerateSection", async () => {
    const project = await getDefaultProject();
    const articleId = String(formData.get("articleId") ?? "");
    const heading = String(formData.get("heading") ?? "").trim();
    const replacement = String(formData.get("replacement") ?? "").trim();
    if (!articleId || !heading) return actionFail("Нужны статья и заголовок секции.");
    if (!replacement) return actionFail("Пустая замена секции не допускается.");

    const article = await prisma.article.findFirst({
      where: { id: articleId, projectId: project.id },
      select: {
        id: true,
        markdown: true,
        status: true,
        workflowJson: true,
        topicId: true,
        briefId: true,
        versions: { orderBy: { version: "desc" }, take: 1, select: { version: true } },
      },
    });
    if (!article) return actionFail("Статья не найдена.");
    if (article.status === "approved") {
      return actionFail("Утверждённую статью нельзя править через перегенерацию секции.");
    }

    const edited = applySectionEdits(article.markdown, [{ heading, replacement }]);
    if (edited.applied.length === 0) {
      return actionFail(`Секция «${heading}» не найдена в тексте.`);
    }

    const workflowParsed = parseWorkflowJson(article.workflowJson);
    const core: CoreWorkflowState = {
      ...(workflowParsed.core ?? emptyWorkflow(await getContentWorkflowMode(project.id))),
      pipelineVersion: 1,
    };
    if (core.draft) {
      core.draft = {
        ...core.draft,
        sections: splitMarkdownSections(edited.markdown).map((section) => section.heading),
      };
    }

    await prisma.$transaction(async (tx) => {
      const nextVersion = (article.versions[0]?.version ?? 0) + 1;
      await tx.articleVersion.create({
        data: {
          articleId: article.id,
          version: nextVersion,
          title: article.markdown.slice(0, 60),
          markdown: article.markdown,
          status: article.status,
          changeNote: `Снимок перед правкой секции «${heading}»`,
        },
      });
      await tx.article.update({
        where: { id: article.id },
        data: {
          markdown: edited.markdown,
          workflowJson: serializeWorkflow(workflowParsed.legacy, core),
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "article.pipeline.regenerateSection",
        entityType: "article",
        entityId: article.id,
        summary: `Перегенерирована секция «${heading}»`,
        details: { heading, applied: edited.applied, skipped: edited.skipped },
      });
    });

    revalidateArticle(article.id, article.topicId, article.briefId);
    return actionOk(`Секция «${heading}» обновлена. Остальной текст сохранён дословно.`);
  });
}

/***
 * Stage E: запуск факт-чека. Пайплайн останавливается, если есть
 * критические неподтверждённые утверждения (stopsPipeline).
 */
export async function runArticleFactCheckAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.pipeline.factCheck", async () => {
    const project = await getDefaultProject();
    const articleId = String(formData.get("articleId") ?? "");
    if (!articleId) return actionFail("Не указана статья.");

    const article = await loadArticleWithPipeline(project.id, articleId);
    if (!article) return actionFail("Статья не найдена.");
    if (!article.markdown.trim()) return actionFail("Статья пуста — факт-чек не выполняется.");

    const workflowParsed = parseWorkflowJson(article.workflowJson);
    const core: CoreWorkflowState = workflowParsed.core ?? emptyWorkflow(await getContentWorkflowMode(project.id));
    if (!core.draft) {
      return actionFail("Сначала сформируйте черновик контура (шаг «Черновик статьи»).");
    }

    const factCheck = evaluateClaims({
      claims: article.claims.map((claim) => ({
        id: claim.id,
        text: claim.text,
        status: claim.status,
        confidence: claim.confidence,
        source: claim.source ? { title: claim.source.title, url: claim.source.url } : null,
      })),
      markdown: article.markdown,
      sourceVersion: article.versions[0]?.version ?? 1,
    });

    core.factCheck = factCheck;
    core.humanEditing = undefined;
    core.critic = undefined;
    core.blockingRevision = undefined;
    core.finalApproval = undefined;

    await prisma.$transaction(async (tx) => {
      await tx.article.update({
        where: { id: article.id },
        data: { workflowJson: serializeWorkflow(workflowParsed.legacy, core) },
      });
      // Пайплайн останавливается на критических неподтверждённых утверждениях:
      // статус статьи возвращается в draft до разбора человеком.
      if (factCheck.stopsPipeline && article.status !== "draft" && canTransitionArticle(article.status, "draft")) {
        await tx.article.update({ where: { id: article.id }, data: { status: "draft" } });
        await recordStatusChange(tx, {
          projectId: project.id,
          entityType: "article",
          entityId: article.id,
          fromStatus: article.status,
          toStatus: "draft",
          note: `Факт-чек: блокирующих утверждений ${factCheck.blockingCount} — пайплайн остановлен`,
        });
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "article.pipeline.factCheck",
        entityType: "article",
        entityId: article.id,
        summary: `Факт-чек: ${factCheck.verdict}, блокирующих ${factCheck.blockingCount}`,
        details: {
          counts: factCheck.counts,
          blocking: factCheck.results.filter((result) => result.blocking).map((result) => result.text),
          stopsPipeline: factCheck.stopsPipeline,
        },
      });
    });

    revalidateArticle(article.id, article.topicId, article.briefId);
    if (factCheck.stopsPipeline) {
      return actionFail(
        `Факт-чек остановил пайплайн: блокирующих утверждений ${factCheck.blockingCount}. Разберите их в разделе «Утверждения» и повторите проверку.`,
      );
    }
    return actionOk(
      `Факт-чек завершён: ${factCheck.verdict}. Подтверждено ${factCheck.counts.SUPPORTED}, частично ${factCheck.counts.PARTIALLY_SUPPORTED}, замечаний ${factCheck.advisoryCount}.`,
    );
  });
}

/***
 * Stage F: запуск человеческой редактуры (детерминированной).
 * По умолчанию BALANCED. Правки предлагаются, но не применяются без accept.
 */
export async function runHumanEditingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.pipeline.humanEditing", async () => {
    const project = await getDefaultProject();
    const articleId = String(formData.get("articleId") ?? "");
    const rawMode = String(formData.get("mode") ?? "BALANCED").toUpperCase();
    const mode: HumanEditingMode = HUMAN_EDITING_MODES.includes(rawMode as HumanEditingMode)
      ? (rawMode as HumanEditingMode)
      : "BALANCED";
    if (!articleId) return actionFail("Не указана статья.");

    const article = await prisma.article.findFirst({
      where: { id: articleId, projectId: project.id },
      select: {
        id: true,
        markdown: true,
        workflowJson: true,
        topicId: true,
        briefId: true,
        versions: { orderBy: { version: "desc" }, take: 1, select: { version: true } },
      },
    });
    if (!article) return actionFail("Статья не найдена.");

    const workflowParsed = parseWorkflowJson(article.workflowJson);
    const core: CoreWorkflowState = workflowParsed.core ?? emptyWorkflow(await getContentWorkflowMode(project.id));
    if (!core.draft) return actionFail("Сначала сформируйте черновик контура.");

    const editing = runHumanEditing({
      markdown: article.markdown,
      mode,
      sourceVersion: article.versions[0]?.version ?? 1,
    });

    if (!editing.invariant.ok) {
      return actionFail(
        `Редактура нарушает инвариант: ${editing.invariant.issues.join(" ")}. Правки не применены.`,
      );
    }

    core.humanEditing = editing;
    core.finalApproval = undefined;

    await prisma.$transaction(async (tx) => {
      await tx.article.update({
        where: { id: article.id },
        data: { workflowJson: serializeWorkflow(workflowParsed.legacy, core) },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "article.pipeline.humanEditing",
        entityType: "article",
        entityId: article.id,
        summary: `Человеческая редактура (${mode}): +${editing.summary.added}/−${editing.summary.removed}`,
        details: {
          mode,
          rules: editing.summary.rules,
          suggestions: editing.summary.suggestions,
          invariant: editing.invariant,
        },
      });
    });

    revalidateArticle(article.id, article.topicId, article.briefId);
    return actionOk(
      `Редактура (${mode}) предлагает правки: +${editing.summary.added}/−${editing.summary.removed}. Правила: ${editing.summary.rules.length}. Примите или отклоните их.`,
    );
  });
}

/***
 * Stage F: принять предложенную редактуру (человек решает).
 */
export async function acceptHumanEditingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.pipeline.humanEditing.accept", async () => {
    const project = await getDefaultProject();
    const articleId = String(formData.get("articleId") ?? "");
    const article = await prisma.article.findFirst({
      where: { id: articleId, projectId: project.id },
      select: {
        id: true,
        markdown: true,
        status: true,
        workflowJson: true,
        topicId: true,
        briefId: true,
        versions: { orderBy: { version: "desc" }, take: 1, select: { version: true } },
      },
    });
    if (!article) return actionFail("Статья не найдена.");

    const workflowParsed = parseWorkflowJson(article.workflowJson);
    const core = workflowParsed.core;
    if (!core?.humanEditing) return actionFail("Предложенной редактуры нет.");
    const { humanEditing } = core;
    if (humanEditing.status !== "PROPOSED") return actionFail("Редактура уже обработана.");
    if (humanEditing.sourceMarkdownHash !== hashText(article.markdown)) {
      return actionFail("Текст изменился после предложения правок — запустите редактуру заново.");
    }
    if (!humanEditing.invariant.ok) {
      return actionFail("Инвариант нарушен — применение заблокировано.");
    }

    await prisma.$transaction(async (tx) => {
      const nextVersion = (article.versions[0]?.version ?? 0) + 1;
      await tx.articleVersion.create({
        data: {
          articleId: article.id,
          version: nextVersion,
          title: article.markdown.slice(0, 60),
          markdown: article.markdown,
          status: article.status,
          changeNote: "Снимок до применения человеческой редактуры",
        },
      });
      core.humanEditing = {
        ...humanEditing,
        status: "ACCEPTED",
        decidedAt: new Date().toISOString(),
        decidedBy: "local-user",
      };
      await tx.article.update({
        where: { id: article.id },
        data: {
          markdown: humanEditing.proposedMarkdown,
          workflowJson: serializeWorkflow(workflowParsed.legacy, core),
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "article.pipeline.humanEditing.accept",
        entityType: "article",
        entityId: article.id,
        summary: "Правки человеческой редактуры приняты",
        details: { mode: humanEditing.mode, version: nextVersion },
      });
    });

    revalidateArticle(article.id, article.topicId, article.briefId);
    return actionOk("Правки редактуры применены. Прежний текст сохранён в версии.");
  });
}

/***
 * Stage F: отклонить предложенную редактуру (человек решает).
 */
export async function rejectHumanEditingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.pipeline.humanEditing.reject", async () => {
    const project = await getDefaultProject();
    const articleId = String(formData.get("articleId") ?? "");
    const reason = String(formData.get("reason") ?? "").trim() || null;
    const article = await prisma.article.findFirst({
      where: { id: articleId, projectId: project.id },
      select: { id: true, workflowJson: true, topicId: true, briefId: true },
    });
    if (!article) return actionFail("Статья не найдена.");

    const workflowParsed = parseWorkflowJson(article.workflowJson);
    const core = workflowParsed.core;
    if (!core?.humanEditing) return actionFail("Предложенной редактуры нет.");
    if (core.humanEditing.status !== "PROPOSED") return actionFail("Редактура уже обработана.");

    core.humanEditing = {
      ...core.humanEditing,
      status: "REJECTED",
      decidedAt: new Date().toISOString(),
      decidedBy: "local-user",
    };

    await prisma.$transaction(async (tx) => {
      await tx.article.update({
        where: { id: article.id },
        data: { workflowJson: serializeWorkflow(workflowParsed.legacy, core) },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "article.pipeline.humanEditing.reject",
        entityType: "article",
        entityId: article.id,
        summary: "Правки человеческой редактуры отклонены",
        details: { reason, mode: core.humanEditing?.mode },
      });
    });

    revalidateArticle(article.id, article.topicId, article.briefId);
    return actionOk("Правки редактуры отклонены. Текст не изменён.");
  });
}

/***
 * Stage G: запуск Content Critic (существующий сервис, пороги не меняются).
 */
export async function runArticleCriticAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.pipeline.critic", async () => {
    const project = await getDefaultProject();
    const articleId = String(formData.get("articleId") ?? "");
    if (!articleId) return actionFail("Не указана статья.");

    const article = await prisma.article.findFirst({
      where: { id: articleId, projectId: project.id },
      select: { id: true, workflowJson: true, topicId: true, briefId: true, markdown: true },
    });
    if (!article) return actionFail("Статья не найдена.");

    const workflowParsed = parseWorkflowJson(article.workflowJson);
    const core = workflowParsed.core;
    if (!core?.draft) return actionFail("Сначала сформируйте черновик контура.");
    if (!core.factCheck) return actionFail("Сначала выполните факт-чек.");
    if (core.factCheck.blockingCount > 0) {
      return actionFail("Факт-чек нашёл блокирующие утверждения — Critic не запускается.");
    }

    const result = await startCriticReview({
      articleId: article.id,
      projectId: project.id,
      mode: "full-review",
      createdBy: "pipeline",
    });

    revalidateArticle(article.id, article.topicId, article.briefId);
    return actionOk(
      result.existing
        ? `Актуальный отчёт Critic уже существует (${result.reportId}).`
        : `Content Critic запущен. Отчёт: ${result.reportId}. Откройте /critic?report=${result.reportId} после завершения.`,
    );
  });
}

/***
 * Stage G: одна блокирующая доработка по затронутым секциям.
 * После неё — повторная проверка затронутых утверждений, один перезапуск Critic,
 * затем ожидание человека (WAITING_USER_REVIEW).
 */
export async function runBlockingRevisionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.pipeline.blockingRevision", async () => {
    const project = await getDefaultProject();
    const articleId = String(formData.get("articleId") ?? "");
    const rawEdits = String(formData.get("edits") ?? "");
    if (!articleId) return actionFail("Не указана статья.");

    let edits: Array<{ heading: string; replacement: string }> = [];
    try {
      const parsed = JSON.parse(rawEdits) as Array<{ heading?: string; replacement?: string }>;
      edits = parsed
        .filter((item) => item.heading?.trim() && item.replacement?.trim())
        .map((item) => ({ heading: String(item.heading).trim(), replacement: String(item.replacement).trim() }));
    } catch {
      return actionFail("Некорректный формат правок секций.");
    }
    if (edits.length === 0) {
      return actionFail("Укажите хотя бы одну секцию и её новый текст.");
    }

    const article = await prisma.article.findFirst({
      where: { id: articleId, projectId: project.id },
      include: {
        claims: { include: { source: { select: { title: true, url: true } } } },
        versions: { orderBy: { version: "desc" }, take: 1 },
        criticReports: { where: { mode: "full-review" }, orderBy: { createdAt: "desc" }, take: 1 },
      },
    });
    if (!article) return actionFail("Статья не найдена.");

    const workflowParsed = parseWorkflowJson(article.workflowJson);
    const core = workflowParsed.core;
    if (!core?.draft) return actionFail("Сначала сформируйте черновик контура.");
    if (core.blockingRevision) {
      return actionFail(
        "Блокирующая доработка уже выполнялась. Повторный запуск возможен только вручную через редактирование текста.",
      );
    }

    const edited = applySectionEdits(article.markdown, edits);
    if (edited.applied.length === 0) {
      return actionFail(`Ни одна секция не обновлена: ${edited.skipped.join(", ") || "не найдены"}.`);
    }

    // Повторная проверка только затронутых утверждений (детерминированная).
    const rechecked = evaluateClaims({
      claims: article.claims.map((claim) => ({
        id: claim.id,
        text: claim.text,
        status: claim.status,
        confidence: claim.confidence,
        source: claim.source ? { title: claim.source.title, url: claim.source.url } : null,
      })),
      markdown: edited.markdown,
      sourceVersion: (article.versions[0]?.version ?? 0) + 1,
    });
    const affectedClaims = rechecked.results.filter((result) =>
      edits.some((edit) => claimMentionsSection(result.text, edit.replacement)),
    );

    let criticReportId: string | null = article.criticReports[0]?.id ?? null;
    let criticNote = "повторный Critic не запускался (нет предыдущего отчёта)";
    if (article.criticReports[0]) {
      try {
        const review = await startCriticReview({
          articleId: article.id,
          projectId: project.id,
          mode: "full-review",
          force: true,
          createdBy: "pipeline-blocking-revision",
        });
        criticReportId = review.reportId;
        criticNote = `повторный Critic: ${review.reportId}`;
      } catch (error) {
        criticNote = `повторный Critic не выполнен: ${error instanceof Error ? error.message : "ошибка"}`;
      }
    }

    core.blockingRevision = {
      at: new Date().toISOString(),
      attempt: 1,
      sections: edited.applied,
      claimsRechecked: affectedClaims.length,
      criticReportId,
      waitingFor: "USER_REVIEW",
    };
    core.factCheck = rechecked;

    await prisma.$transaction(async (tx) => {
      const nextVersion = (article.versions[0]?.version ?? 0) + 1;
      await tx.articleVersion.create({
        data: {
          articleId: article.id,
          version: nextVersion,
          title: article.markdown.slice(0, 60),
          markdown: article.markdown,
          status: article.status,
          changeNote: "Снимок перед блокирующей доработкой",
        },
      });
      await tx.article.update({
        where: { id: article.id },
        data: {
          markdown: edited.markdown,
          workflowJson: serializeWorkflow(workflowParsed.legacy, core),
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "article.pipeline.blockingRevision",
        entityType: "article",
        entityId: article.id,
        summary: `Блокирующая доработка: секций ${edited.applied.length}, утверждений перепроверено ${affectedClaims.length}`,
        details: {
          sections: edited.applied,
          skipped: edited.skipped,
          claimsRechecked: affectedClaims.length,
          criticReportId,
          criticNote,
          attempt: 1,
        },
      });
    });

    revalidateArticle(article.id, article.topicId, article.briefId);
    return actionOk(
      `Доработка выполнена (1 из 1): секций ${edited.applied.length}, утверждений перепроверено ${affectedClaims.length}. ${criticNote}. Статья ждёт вашего просмотра.`,
    );
  });
}

function claimMentionsSection(claimText: string, replacement: string): boolean {
  const normalized = claimText.trim().toLowerCase().slice(0, 40);
  return normalized.length > 0 && replacement.toLowerCase().includes(normalized);
}

/***
 * Stage H–I: единая кнопка «Проверить и улучшить статью».
 * В SEMI_AUTOMATIC выполняет по очереди: факт-чек → редактура (BALANCED) → Critic.
 * В MANUAL возвращает отказ с перечнем шагов. Ничего не утверждает.
 */
export async function runReviewAndImproveAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.pipeline.reviewAndImprove", async () => {
    const project = await getDefaultProject();
    const articleId = String(formData.get("articleId") ?? "");
    if (!articleId) return actionFail("Не указана статья.");

    const mode = await getContentWorkflowMode(project.id);
    if (mode !== "SEMI_AUTOMATIC") {
      return actionFail(
        "Режим MANUAL: запустите факт-чек, редактуру и Critic отдельными действиями в разделе «Дополнительные действия».",
      );
    }

    const article = await loadArticleWithPipeline(project.id, articleId);
    if (!article) return actionFail("Статья не найдена.");

    const workflowParsed = parseWorkflowJson(article.workflowJson);
    const core: CoreWorkflowState = workflowParsed.core ?? emptyWorkflow(mode);
    if (!core.draft) return actionFail("Сначала сформируйте черновик контура.");

    const log: string[] = [];

    // 1. Факт-чек (всегда; сбрасывает последующие этапы).
    const editingAlreadyAccepted = core.humanEditing?.status === "ACCEPTED";
    const factCheck = evaluateClaims({
      claims: article.claims.map((claim) => ({
        id: claim.id,
        text: claim.text,
        status: claim.status,
        confidence: claim.confidence,
        source: claim.source ? { title: claim.source.title, url: claim.source.url } : null,
      })),
      markdown: article.markdown,
      sourceVersion: article.versions[0]?.version ?? 1,
    });
    core.factCheck = factCheck;
    core.humanEditing = undefined;
    core.critic = undefined;
    core.blockingRevision = undefined;
    core.finalApproval = undefined;
    log.push(
      `Факт-чек: ${factCheck.verdict} (блокирующих ${factCheck.blockingCount}, замечаний ${factCheck.advisoryCount}).`,
    );

    if (factCheck.stopsPipeline) {
      await prisma.article.update({
        where: { id: article.id },
        data: { workflowJson: serializeWorkflow(workflowParsed.legacy, core) },
      });
      revalidateArticle(article.id, article.topicId, article.briefId);
      return actionFail(
        `${log.join(" ")} Пайплайн остановлен: разберите блокирующие утверждения и повторите.`,
      );
    }

    // 2. Человеческая редактура (BALANCED по умолчанию). Если предложенный вариант
    //    уже принят и текст совпадает — повторно не предлагаем.
    if (!editingAlreadyAccepted) {
      const editing = runHumanEditing({
        markdown: article.markdown,
        mode: "BALANCED",
        sourceVersion: article.versions[0]?.version ?? 1,
      });
      if (editing.invariant.ok) {
        core.humanEditing = editing;
        log.push(
          `Редактура (BALANCED): +${editing.summary.added}/−${editing.summary.removed}, правил ${editing.summary.rules.length}. Ждёт решения человека.`,
        );
      } else {
        log.push(`Редактура пропущена: инвариант нарушен (${editing.invariant.issues.join(" ")}).`);
      }
    } else {
      log.push("Редактура уже принята — не перезапускалась.");
    }

    // 3. Critic: если нет актуального завершённого отчёта — запускаем (один запуск).
    let criticNote = "Critic уже дал вердикт PUBLISH по актуальному тексту.";
    try {
      const review = await startCriticReview({
        articleId: article.id,
        projectId: project.id,
        mode: "full-review",
        createdBy: "pipeline",
      });
      criticNote = review.existing
        ? `Critic: актуальный отчёт ${review.reportId} уже есть.`
        : `Critic запущен: отчёт ${review.reportId}.`;
      log.push(criticNote);
    } catch (error) {
      log.push(`Critic не выполнен: ${error instanceof Error ? error.message : "ошибка"}.`);
    }

    await prisma.article.update({
      where: { id: article.id },
      data: { workflowJson: serializeWorkflow(workflowParsed.legacy, core) },
    });

    revalidateArticle(article.id, article.topicId, article.briefId);
    return actionOk(log.join(" "));
  });
}

/***
 * Stage I: финальное утверждение статьи. Всегда MANUAL.
 * Детерминированные гейты: факт-чек без блокирующих, принятая/отклонённая
 * редактура, Critic PUBLISH (или выполненная доработка), без открытых комментариев.
 */
export async function approveFinalArticleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.pipeline.approveFinal", async () => {
    const project = await getDefaultProject();
    const articleId = String(formData.get("articleId") ?? "");
    const note = String(formData.get("note") ?? "").trim() || null;
    if (!articleId) return actionFail("Не указана статья.");

    const article = await loadArticleWithPipeline(project.id, articleId);
    if (!article) return actionFail("Статья не найдена.");
    if (article.status === "approved") return actionFail("Статья уже утверждена.");

    const workflowParsed = parseWorkflowJson(article.workflowJson);
    const core = workflowParsed.core;
    if (!core?.draft) return actionFail("Нет черновика контура.");
    if (!core.factCheck) return actionFail("Нет факт-чека.");
    if (core.factCheck.blockingCount > 0) {
      return actionFail(`Есть блокирующие утверждения (${core.factCheck.blockingCount}) — утверждение невозможно.`);
    }
    if (core.factCheck.markdownHash !== hashText(article.markdown)) {
      return actionFail("Текст изменился после факт-чека — повторите проверку.");
    }
    if (core.humanEditing?.status === "PROPOSED") {
      return actionFail("Предложенная редактура не обработана: примите или отклоните её.");
    }

    const latestCritic = article.criticReports[0] ?? null;
    if (!latestCritic || latestCritic.status !== "completed") {
      return actionFail("Нет завершённого отчёта Content Critic.");
    }
    if (latestCritic.overallVerdict !== "PUBLISH" && !core.blockingRevision) {
      return actionFail(
        `Critic дал вердикт ${latestCritic.overallVerdict ?? "—"} без выполненной блокирующей доработки.`,
      );
    }

    const comments = await prisma.articleComment.count({
      where: { articleId: article.id, status: "open" },
    });
    if (comments > 0) {
      return actionFail(`Есть открытые комментарии: ${comments}. Закройте их перед утверждением.`);
    }

    const fingerprint = `${hashText(article.markdown)}:${core.factCheck.markdownHash}:${latestCritic.inputFingerprint}`;
    const approvedAt = new Date();

    await prisma.$transaction(async (tx) => {
      const nextVersion = (article.versions[0]?.version ?? 0) + 1;
      await tx.article.update({
        where: { id: article.id },
        data: {
          status: "approved",
          productionReady: true,
          workflowJson: serializeWorkflow(workflowParsed.legacy, {
            ...core,
            finalApproval: {
              at: approvedAt.toISOString(),
              by: "local-user",
              version: nextVersion,
              fingerprint,
              markdownHash: hashText(article.markdown),
            },
          }),
        },
      });
      await tx.articleVersion.create({
        data: {
          articleId: article.id,
          version: nextVersion,
          title: article.title,
          markdown: article.markdown,
          status: "approved",
          changeNote: note ?? "Финальное утверждение контура",
        },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "article",
        entityId: article.id,
        fromStatus: article.status,
        toStatus: "approved",
        note: note ?? "Финальное утверждение контура",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "article.pipeline.approveFinal",
        entityType: "article",
        entityId: article.id,
        summary: `Статья «${article.title}» утверждена финально`,
        details: {
          approvedAt: approvedAt.toISOString(),
          fingerprint,
          criticVerdict: latestCritic.overallVerdict,
          factCheck: core.factCheck?.verdict,
          blockingRevision: core.blockingRevision ?? null,
          note,
        },
      });
    });

    revalidateArticle(article.id, article.topicId, article.briefId);
    return actionOk("Статья утверждена. Markdown доступен для экспорта.");
  });
}

/***
 * Отказ от результатов контура и возврат к черновику (Stage H).
 */
export async function resetArticlePipelineAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.pipeline.reset", async () => {
    const project = await getDefaultProject();
    const articleId = String(formData.get("articleId") ?? "");
    const reason = String(formData.get("reason") ?? "").trim() || null;
    if (!articleId) return actionFail("Не указана статья.");

    const article = await prisma.article.findFirst({
      where: { id: articleId, projectId: project.id },
      select: { id: true, status: true, workflowJson: true, topicId: true, briefId: true, markdown: true },
    });
    if (!article) return actionFail("Статья не найдена.");
    if (article.status === "approved") {
      return actionFail("Утверждённую статью нельзя сбрасывать. Используйте возврат на доработку.");
    }

    const workflowParsed = parseWorkflowJson(article.workflowJson);
    const core = workflowParsed.core ?? emptyWorkflow(await getContentWorkflowMode(project.id));

    await prisma.$transaction(async (tx) => {
      await tx.article.update({
        where: { id: article.id },
        data: {
          markdown: normalizeMarkdown(article.markdown),
          workflowJson: serializeWorkflow(workflowParsed.legacy, {
            ...core,
            factCheck: undefined,
            humanEditing: undefined,
            critic: undefined,
            blockingRevision: undefined,
            finalApproval: undefined,
          }),
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "article.pipeline.reset",
        entityType: "article",
        entityId: article.id,
        summary: "Результаты контура сброшены: факт-чек, редактура, Critic, доработка",
        details: { reason },
      });
    });

    revalidateArticle(article.id, article.topicId, article.briefId);
    return actionOk("Результаты контура сброшены. Черновик сохранён.");
  });
}

/***
 * Стоимость и токены статьи (Stage I UI данные).
 */
export async function getArticleCostBreakdown(
  projectId: string,
  articleId: string,
): Promise<ReturnType<typeof summarizeCost>> {
  const traces = await prisma.modelCallTrace.findMany({
    where: { projectId },
    select: {
      articleVersionId: true,
      totalTokens: true,
      estimatedCost: true,
      status: true,
    },
    take: 200,
    orderBy: { createdAt: "desc" },
  });
  const article = await prisma.article.findFirst({
    where: { id: articleId, projectId },
    select: { versions: { select: { id: true }, take: 50 } },
  });
  const versionIds = new Set(article?.versions.map((version) => version.id) ?? []);
  return summarizeCost({
    traces: traces.map((trace) => ({
      totalTokens: trace.totalTokens,
      estimatedCost: trace.estimatedCost,
      status: trace.status,
      articleIdMatches: trace.articleVersionId !== null && versionIds.has(trace.articleVersionId),
    })),
  });
}

/***
 * Сводка состояния контура для UI статьи.
 */
export async function getArticlePipelineView(projectId: string, articleId: string) {
  const article = await prisma.article.findFirst({
    where: { id: articleId, projectId },
    select: {
      id: true,
      status: true,
      markdown: true,
      workflowJson: true,
      topicId: true,
      _count: { select: { claims: true } },
      versions: { orderBy: { version: "desc" }, take: 1, select: { version: true } },
      criticReports: {
        where: { mode: "full-review" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, overallVerdict: true, completeness: true, status: true },
      },
    },
  });
  if (!article) return null;

  const workflowParsed = parseWorkflowJson(article.workflowJson);
  const core = workflowParsed.core ?? emptyWorkflow(await getContentWorkflowMode(projectId));
  const { steps, nextAction } = computePipelineSteps({
    workflow: core,
    articleStatus: article.status,
    articleVersion: article.versions[0]?.version ?? 1,
    markdownHash: hashText(article.markdown),
    claimsTotal: article._count.claims,
    criticReport: article.criticReports[0]
      ? {
          id: article.criticReports[0].id,
          verdict: article.criticReports[0].overallVerdict,
          completeness: article.criticReports[0].completeness,
          status: article.criticReports[0].status,
        }
      : null,
    draftReady: true,
  });

  return {
    core,
    steps,
    nextAction,
    mode: core.mode,
    cost: await getArticleCostBreakdown(projectId, articleId),
    markdownHash: hashText(article.markdown),
  };
}

export async function getArticleSectionsForRevision(
  projectId: string,
  articleId: string,
): Promise<MarkdownSection[]> {
  const article = await prisma.article.findFirst({
    where: { id: articleId, projectId },
    select: { markdown: true },
  });
  if (!article) return [];
  return splitMarkdownSections(article.markdown);
}
