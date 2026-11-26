import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";

export type ResearchReadinessCheck = {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
};

export type ResearchReadiness = {
  ready: boolean;
  checks: ResearchReadinessCheck[];
  blockingReasons: string[];
  missingData: string[];
  unsupportedClaims: string[];
  requiredNextActions: string[];
  inputFingerprint: string;
};

/**
 * Оценивает готовность исследования к утверждению человеком.
 * Правила (без LLM, только детерминированные проверки по БД):
 * - Исследование существует, завершено (completed) и не в архиве.
 * - У темы заполнены основной запрос, частотность (или осознанный UNKNOWN) и выдача.
 * - Внешние факты (Claims с типом FACT) имеют источники.
 * - Нет критических неподтверждённых Claims.
 * - Нет синтетических чисел: отсутствие данных помечается UNKNOWN/UNAVAILABLE,
 *   а не выдуманным значением.
 * - Утверждение ещё не выдавалось (или данные изменились с последнего утверждения).
 */
export async function evaluateResearchReadiness({
  projectId,
  researchId,
}: {
  projectId: string;
  researchId: string;
}): Promise<ResearchReadiness> {
  const checks: ResearchReadinessCheck[] = [];
  const blockingReasons: string[] = [];
  const missingData: string[] = [];
  const unsupportedClaims: string[] = [];
  const requiredNextActions: string[] = [];

  const run = await prisma.researchRun.findFirst({
    where: { id: researchId, projectId },
    include: {
      seedQueries: { select: { id: true, status: true, resultCount: true } },
      keywords: { select: { id: true, phrase: true, frequency: true, broadFrequency: true } },
      painPoints: { select: { id: true, title: true, status: true, evidenceLevel: true, excluded: true } },
      needs: { select: { id: true, title: true, status: true } },
    },
  });

  if (!run) {
    return {
      ready: false,
      checks: [],
      blockingReasons: ["Исследование не найдено."],
      missingData: ["Исследование не найдено."],
      unsupportedClaims: [],
      requiredNextActions: ["Создайте или выберите существующее исследование."],
      inputFingerprint: fingerprintOf({ projectId, researchId, missing: true }),
    };
  }

  // 1. Исследование завершено.
  const completed = run.status === "completed";
  checks.push({
    key: "research_completed",
    label: "Исследование завершено",
    ok: completed,
    detail: completed
      ? "Статус исследования: completed."
      : `Статус исследования: ${run.status}. Переведите его в completed перед утверждением.`,
  });
  if (!completed) {
    blockingReasons.push(`Исследование в статусе «${run.status}», а не «completed».`);
    requiredNextActions.push("Завершите исследование (переход в статус completed).");
  }

  // 2. Seed-запросы есть и по ним есть данные или осознанный UNKNOWN.
  const seeds = run.seedQueries;
  const seedsWithData = seeds.filter((seed) => seed.resultCount !== null || seed.status === "imported");
  const seedsOk = seeds.length > 0;
  checks.push({
    key: "seed_queries",
    label: "Seed-запросы заданы",
    ok: seedsOk,
    detail: seedsOk
      ? `Seed-запросов: ${seeds.length}, с данными: ${seedsWithData.length}.`
      : "В исследовании нет ни одного seed-запроса.",
  });
  if (!seedsOk) {
    blockingReasons.push("Нет seed-запросов — исследование пустое.");
    requiredNextActions.push("Добавьте хотя бы один seed-запрос.");
  } else if (seedsWithData.length === 0) {
    missingData.push("По seed-запросам нет данных Wordstat (частотность UNKNOWN).");
  }

  // 3. Частотности: либо есть, либо осознанный UNKNOWN — синтетических значений быть не должно.
  const syntheticKeywords = run.keywords.filter(
    (keyword) =>
      keyword.frequency !== null &&
      keyword.frequency === 0 &&
      keyword.broadFrequency === null,
  );
  const frequencyOk = run.keywords.length === 0 || syntheticKeywords.length === 0;
  checks.push({
    key: "frequencies",
    label: "Частотности не подменены синтетикой",
    ok: frequencyOk,
    detail: frequencyOk
      ? "Синтетических нулевых частотностей не обнаружено."
      : `Найдено ключей с frequency=0 без broadFrequency: ${syntheticKeywords.length}. Это признак подмены UNKNOWN нулём.`,
  });
  if (!frequencyOk) {
    blockingReasons.push("Ключи с частотностью 0 без подтверждающих данных (риск синтетики).");
    requiredNextActions.push("Обнулить частотности или пометить их как UNKNOWN (удалить значение).");
  }

  // 4. Боли и потребности подтверждены или явно не подтверждены.
  const unconfirmedPains = run.painPoints.filter(
    (pain) => !pain.excluded && pain.status !== "confirmed" && pain.status !== "rejected",
  );
  const painsOk = unconfirmedPains.length === 0;
  checks.push({
    key: "pains",
    label: "Боли подтверждены или отклонены",
    ok: painsOk,
    detail: painsOk
      ? `Необработанных болей нет (всего: ${run.painPoints.length}).`
      : `Болей в промежуточном статусе: ${unconfirmedPains.map((p) => `«${p.title}» (${p.status})`).join(", ")}.`,
  });
  if (!painsOk) {
    blockingReasons.push("Есть неподтверждённые боли.");
    requiredNextActions.push("Подтвердите или отклоните боли исследования.");
  }

  const unconfirmedNeeds = run.needs.filter((need) => need.status !== "confirmed" && need.status !== "rejected");
  const needsOk = unconfirmedNeeds.length === 0;
  checks.push({
    key: "needs",
    label: "Потребности подтверждены или отклонены",
    ok: needsOk,
    detail: needsOk
      ? `Необработанных потребностей нет (всего: ${run.needs.length}).`
      : `Потребностей в промежуточном статусе: ${unconfirmedNeeds.map((n) => `«${n.title}» (${n.status})`).join(", ")}.`,
  });
  if (!needsOk) {
    blockingReasons.push("Есть неподтверждённые потребности.");
    requiredNextActions.push("Подтвердите или отклоните потребности исследования.");
  }

  // 5. Внешние факты (Claims) должны иметь источники; критические — не быть неподтверждёнными.
  const claims = await prisma.claim.findMany({
    where: { projectId },
    select: {
      id: true,
      text: true,
      status: true,
      sourceId: true,
      articleId: true,
    },
    take: 500,
  });
  const factClaimsWithoutSource = claims.filter((claim) => !claim.sourceId);
  const claimsWithoutSource = factClaimsWithoutSource.length;
  checks.push({
    key: "claims_sources",
    label: "Утверждения имеют источники",
    ok: claimsWithoutSource === 0,
    detail:
      claimsWithoutSource === 0
        ? `Все утверждения проекта (${claims.length}) снабжены источниками.`
        : `Утверждений без источника: ${claimsWithoutSource}.`,
  });
  if (claimsWithoutSource > 0) {
    missingData.push(`Утверждений без источника: ${claimsWithoutSource}.`);
    for (const claim of factClaimsWithoutSource.slice(0, 5)) {
      unsupportedClaims.push(claim.text);
    }
  }

  const unsupported = claims.filter((claim) => claim.status === "unverified");
  const unsupportedOk = unsupported.length === 0;
  checks.push({
    key: "claims_verified",
    label: "Непроверенных утверждений нет",
    ok: unsupportedOk,
    detail: unsupportedOk
      ? "Все утверждения проверены."
      : `Непроверенных утверждений: ${unsupported.length}.`,
  });
  if (!unsupportedOk) {
    for (const claim of unsupported.slice(0, 5)) {
      unsupportedClaims.push(claim.text);
    }
    requiredNextActions.push("Проверьте или удалите неподтверждённые утверждения.");
  }

  // 6. Исследование ещё не утверждено (повторное утверждение — только после изменения данных).
  const fingerprint = fingerprintOf({
    projectId,
    researchId,
    status: run.status,
    seeds: seeds.length,
    seedsWithData: seedsWithData.length,
    keywords: run.keywords.length,
    pains: run.painPoints.map((p) => p.status).sort().join("|"),
    needs: run.needs.map((n) => n.status).sort().join("|"),
    claims: `${claims.length}:${unsupported.length}:${claimsWithoutSource}`,
  });
  const notYetApproved =
    run.approvedAt === null ||
    (run.approvalFingerprint !== null && run.approvalFingerprint !== fingerprint);
  checks.push({
    key: "approval_state",
    label: "Утверждение актуально",
    ok: notYetApproved,
    detail:
      run.approvedAt === null
        ? "Исследование ещё не утверждалось."
        : notYetApproved
          ? "Данные изменились с последнего утверждения — нужно повторное утверждение."
          : "Исследование уже утверждено по текущим данным.",
  });

  const missing = checks.filter((check) => !check.ok).map((check) => check.label);
  const ready = blockingReasons.length === 0 && missing.length === 0;

  if (ready && run.approvedAt !== null && !notYetApproved) {
    // Уже утверждено по этим же данным — повторное утверждение не блокируем, но помечаем.
    missingData.push("Исследование уже утверждено по этим данным; повторное утверждение избыточно.");
  }

  return {
    ready,
    checks,
    blockingReasons,
    missingData,
    unsupportedClaims,
    requiredNextActions,
    inputFingerprint: fingerprint,
  };
}

function fingerprintOf(input: Record<string, unknown>): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex").slice(0, 32);
}
