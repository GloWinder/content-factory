import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import { recordAudit, recordStatusChange } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { getCriticSettings } from "@/lib/critic-settings";
import { startCriticReview } from "@/lib/content-critic-service";
import {
  CALIBRATION_ARTICLE_TYPES,
  CALIBRATION_VARIANT_LABELS,
  calibrationStageIndex,
  type CalibrationArticleType,
  type CalibrationFindingEvaluation,
  type CalibrationSeverityAssessment,
  type CalibrationUsefulness,
} from "@/lib/calibration-types";
import {
  enabledVariants,
  expectedProfile,
  generateTopics,
  syntheticCompetitors,
  variantMarkdown,
  type CalibrationContext,
  type GeneratedTopic,
} from "@/lib/calibration-generator";

function withArticleLength(markdown: string, length: unknown): string {
  if (length === "long") {
    return `${markdown}\n## Дополнительный разбор\n\nПроверьте, какие данные подтверждают вывод, кто владеет метрикой и что изменится на следующей планёрке. Отдельно зафиксируйте ограничение и способ проверки результата.\n\n## Частые ошибки\n\n- Нет владельца метрики.\n- Источник и период не зафиксированы.\n- Действие не проверяется на следующем цикле.\n`;
  }
  return markdown;
}

function json(value: unknown, max = 40_000): string {
  return JSON.stringify(value ?? null).slice(0, max);
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function buildCalibrationContext(projectId: string): Promise<CalibrationContext> {
  const [product, audience, pain, need, direction, gap, keyword] = await Promise.all([
    prisma.product.findFirst({ where: { projectId }, orderBy: { createdAt: "asc" } }),
    prisma.audience.findFirst({ where: { projectId }, orderBy: { createdAt: "asc" } }),
    prisma.painPoint.findFirst({
      where: { projectId, status: "confirmed", excluded: false },
      orderBy: { priority: "desc" },
    }),
    prisma.audienceNeed.findFirst({
      where: { projectId, status: "confirmed" },
      orderBy: { priority: "desc" },
    }),
    prisma.direction.findFirst({
      where: { projectId, status: "approved" },
      orderBy: { priority: "desc" },
    }),
    prisma.contentGap.findFirst({
      where: { projectId, status: "open" },
      orderBy: { priority: "desc" },
    }),
    prisma.keyword.findFirst({
      where: { projectId },
      orderBy: { frequency: "desc" },
    }),
  ]);

  return {
    product: product?.name ?? "операционная аналитика",
    audience: audience?.name ?? "операционные руководители",
    pain: pain?.title ?? "отчётность собирается вручную",
    need: need?.title ?? "получать проверенный отчёт без ручной сборки",
    direction: direction?.name ?? "",
    gap: gap?.title ?? "",
    mainQuery: keyword?.phrase ?? "операционная отчётность",
  };
}

export async function createCalibrationRun(input: {
  projectId: string;
  name: string;
  description?: string | null;
  topicsRequested: number;
  topicsSelected: number;
  variantsPerTopic: number;
  articleTypes: string[];
  includeSyntheticCompetitors: boolean;
  includeExpertVariants: boolean;
  includeWeakVariants: boolean;
  includeBorderlineVariants: boolean;
  runFullReview: boolean;
  requireAllFindings: boolean;
  maxFindingsPerArticle: number;
  randomSeed?: string | null;
  configuration?: Record<string, unknown>;
  createdBy?: string;
}) {
  const [project, activeTestRun] = await Promise.all([
    prisma.project.findUnique({ where: { id: input.projectId }, select: { environment: true } }),
    prisma.project.findUnique({ where: { id: input.projectId }, select: { activeTestRunId: true } }),
  ]);
  if (!project) throw new Error("Проект не найден.");
  if (project.environment !== "TEST") {
    throw new Error("Калибровка доступна только в environment=TEST.");
  }
  if (!activeTestRun?.activeTestRunId) {
    throw new Error("Для калибровки нужен активный TestRun. Запустите его в /settings.");
  }

  const context = await buildCalibrationContext(input.projectId);
  const topics = generateTopics(context, input.topicsRequested);
  const run = await prisma.$transaction(async (tx) => {
    const created = await tx.calibrationRun.create({
      data: {
        projectId: input.projectId,
        testRunId: activeTestRun.activeTestRunId!,
        name: input.name,
        description: input.description ?? null,
        status: "topic-selection",
        articleTypes: json(input.articleTypes),
        topicsRequested: input.topicsRequested,
        topicsSelected: input.topicsSelected,
        variantsPerTopic: input.variantsPerTopic,
        includeSyntheticCompetitors: input.includeSyntheticCompetitors,
        includeExpertVariants: input.includeExpertVariants,
        includeWeakVariants: input.includeWeakVariants,
        includeBorderlineVariants: input.includeBorderlineVariants,
        runFullReview: input.runFullReview,
        requireAllFindings: input.requireAllFindings,
        maxFindingsPerArticle: input.maxFindingsPerArticle,
        randomSeed: input.randomSeed ?? null,
        configuration: json(input.configuration ?? {}),
        createdBy: input.createdBy ?? "local-user",
        startedAt: new Date(),
      },
    });
    await tx.calibrationTopic.createMany({
      data: topics.map((topic) => ({
        calibrationRunId: created.id,
        testRunId: created.testRunId,
        title: topic.title,
        articleType: topic.articleType,
        audience: topic.audience,
        painPoint: topic.painPoint,
        audienceNeed: topic.audienceNeed,
        searchIntent: topic.searchIntent,
        difficulty: topic.difficulty,
        sourceType: topic.sourceType,
        whyUseful: topic.whyUseful,
        criticModes: json(topic.criticModes),
        selectionStatus: "proposed",
      })),
    });
    await tx.job.create({
      data: {
        projectId: input.projectId,
        type: "human-review",
        status: "waiting-user",
        title: `Калибровка: выбрать темы — ${created.name}`,
        payload: json({ calibrationRunId: created.id, topicsRequested: input.topicsRequested }),
        relatedType: "calibrationRun",
        relatedId: created.id,
        currentStage: "Выбор тем",
        waitingFor: "CALIBRATION_TOPIC_SELECTION",
        testRunId: created.testRunId,
      },
    });
    await recordStatusChange(tx, {
      projectId: input.projectId,
      entityType: "calibrationRun",
      entityId: created.id,
      toStatus: "topic-selection",
      note: "Создан калибровочный прогон",
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      action: "critic_calibration.create",
      entityType: "calibrationRun",
      entityId: created.id,
      summary: `Создан калибровочный прогон «${created.name}»`,
      details: { testRunId: created.testRunId, topics: topics.length },
    });
    return created;
  });

  return { run, topics };
}

export async function updateCalibrationTopic(input: {
  runId: string;
  topicId: string;
  projectId: string;
  title?: string;
  articleType?: string;
  selectionStatus?: "proposed" | "selected" | "rejected";
  selectionReason?: string | null;
  expectedStatus?: string;
}) {
  const run = await prisma.calibrationRun.findFirst({
    where: { id: input.runId, projectId: input.projectId },
  });
  if (!run) throw new Error("Калибровочный прогон не найден.");
  if (input.expectedStatus && run.status !== input.expectedStatus) {
    throw new Error(`Статус прогона изменился: ожидался ${input.expectedStatus}, сейчас ${run.status}.`);
  }
  const topic = await prisma.calibrationTopic.findFirst({
    where: { id: input.topicId, calibrationRunId: input.runId },
  });
  if (!topic) throw new Error("Тема калибровки не найдена.");
  const updated = await prisma.calibrationTopic.update({
    where: { id: topic.id },
    data: {
      ...(input.title ? { title: input.title.slice(0, 500) } : {}),
      ...(input.articleType && CALIBRATION_ARTICLE_TYPES.includes(input.articleType as CalibrationArticleType)
        ? { articleType: input.articleType }
        : {}),
      ...(input.selectionStatus ? { selectionStatus: input.selectionStatus } : {}),
      ...(input.selectionReason !== undefined ? { selectionReason: input.selectionReason } : {}),
    },
  });
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "critic_calibration.topic.update",
    entityType: "calibrationTopic",
    entityId: updated.id,
    summary: `Изменена тема калибровки: ${updated.title}`,
    details: { runId: input.runId, status: updated.selectionStatus },
  }).catch(() => null);
  return updated;
}

export async function selectRecommendedCalibrationTopics(input: {
  runId: string;
  projectId: string;
  expectedStatus?: string;
}) {
  const run = await prisma.calibrationRun.findFirst({
    where: { id: input.runId, projectId: input.projectId },
    include: { topics: { orderBy: { createdAt: "asc" } } },
  });
  if (!run) throw new Error("Калибровочный прогон не найден.");
  if (input.expectedStatus && run.status !== input.expectedStatus) {
    throw new Error(`Статус прогона изменился: ожидался ${input.expectedStatus}, сейчас ${run.status}.`);
  }
  if (run.status !== "topic-selection") {
    throw new Error("Выбрать темы можно только на этапе topic-selection.");
  }
  const selected = run.topics.filter((topic) => topic.selectionStatus === "selected");
  const freeSlots = Math.max(0, run.topicsSelected - selected.length);
  const candidates = run.topics
    .filter((topic) => topic.selectionStatus === "proposed")
    .slice(0, freeSlots);
  if (candidates.length > 0) {
    await prisma.calibrationTopic.updateMany({
      where: { id: { in: candidates.map((topic) => topic.id) } },
      data: { selectionStatus: "selected", selectionReason: "Выбрано как рекомендуемое" },
    });
  }
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "critic_calibration.select_recommended",
    entityType: "calibrationRun",
    entityId: run.id,
    summary: `Выбрано рекомендуемых тем: ${candidates.length}`,
    details: { runId: run.id, selected: candidates.map((topic) => topic.id) },
  }).catch(() => null);
  return { selected: candidates.length, totalSelected: selected.length + candidates.length };
}

export async function replaceCalibrationTopic(input: {
  runId: string;
  projectId: string;
  topicId: string;
  expectedStatus?: string;
}) {
  const run = await prisma.calibrationRun.findFirst({
    where: { id: input.runId, projectId: input.projectId },
    include: { topics: true },
  });
  if (!run) throw new Error("Калибровочный прогон не найден.");
  if (input.expectedStatus && run.status !== input.expectedStatus) {
    throw new Error(`Статус прогона изменился: ожидался ${input.expectedStatus}, сейчас ${run.status}.`);
  }
  if (run.status !== "topic-selection") {
    throw new Error("Заменить тему можно только до генерации статей.");
  }
  const topic = run.topics.find((item) => item.id === input.topicId);
  if (!topic) throw new Error("Тема калибровки не найдена.");
  const context = await buildCalibrationContext(input.projectId);
  const generated = generateTopics(context, 10).find(
    (item) => item.articleType === topic.articleType,
  );
  if (!generated) throw new Error("Не удалось подобрать альтернативную тему.");
  const replacements = run.topics.filter((item) =>
    item.title.startsWith(`${generated.title}: альтернативный разбор`),
  ).length;
  const suffix = replacements > 0 ? ` ${replacements + 1}` : "";
  const updated = await prisma.calibrationTopic.update({
    where: { id: topic.id },
    data: {
      topicId: null,
      title: `${generated.title}: альтернативный разбор${suffix}`,
      articleType: generated.articleType,
      audience: generated.audience,
      painPoint: generated.painPoint,
      audienceNeed: generated.audienceNeed,
      searchIntent: generated.searchIntent,
      difficulty: generated.difficulty,
      sourceType: generated.sourceType,
      whyUseful: generated.whyUseful,
      criticModes: json(generated.criticModes),
      selectionStatus: "proposed",
      selectionReason: "Заменена оператором",
      preferredVariantId: null,
      secondBestVariantId: null,
      rejectedAll: false,
    },
  });
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "critic_calibration.topic.replace",
    entityType: "calibrationTopic",
    entityId: updated.id,
    summary: `Тема заменена: ${updated.title}`,
    details: { runId: run.id, articleType: updated.articleType },
  }).catch(() => null);
  return updated;
}

export async function addCalibrationTopics(input: {
  runId: string;
  projectId: string;
  count?: number;
  expectedStatus?: string;
}) {
  const run = await prisma.calibrationRun.findFirst({
    where: { id: input.runId, projectId: input.projectId },
    include: { topics: true },
  });
  if (!run) throw new Error("Калибровочный прогон не найден.");
  if (input.expectedStatus && run.status !== input.expectedStatus) {
    throw new Error(`Статус прогона изменился: ожидался ${input.expectedStatus}, сейчас ${run.status}.`);
  }
  if (run.status !== "topic-selection") {
    throw new Error("Добавить темы можно только до генерации статей.");
  }
  const context = await buildCalibrationContext(input.projectId);
  const usedTypes = new Set(run.topics.map((topic) => topic.articleType));
  const available = generateTopics(context, 10).filter(
    (topic) => !usedTypes.has(topic.articleType),
  );
  const limit = Math.max(1, Math.min(input.count ?? 3, 10 - run.topics.length));
  const topics = available.slice(0, limit);
  if (topics.length === 0) {
    throw new Error("Все доступные типы тем уже предложены. Используйте замену темы.");
  }
  await prisma.calibrationTopic.createMany({
    data: topics.map((topic) => ({
      calibrationRunId: run.id,
      testRunId: run.testRunId,
      title: topic.title,
      articleType: topic.articleType,
      audience: topic.audience,
      painPoint: topic.painPoint,
      audienceNeed: topic.audienceNeed,
      searchIntent: topic.searchIntent,
      difficulty: topic.difficulty,
      sourceType: topic.sourceType,
      whyUseful: topic.whyUseful,
      criticModes: json(topic.criticModes),
      selectionStatus: "proposed",
    })),
  });
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "critic_calibration.topic.add",
    entityType: "calibrationRun",
    entityId: run.id,
    summary: `Добавлено тем: ${topics.length}`,
    details: { runId: run.id, articleTypes: topics.map((topic) => topic.articleType) },
  }).catch(() => null);
  return { added: topics.length };
}

export async function cancelCalibration(input: {
  runId: string;
  projectId: string;
  expectedStatus?: string;
}) {
  const run = await prisma.calibrationRun.findFirst({
    where: { id: input.runId, projectId: input.projectId },
  });
  if (!run) throw new Error("Калибровочный прогон не найден.");
  if (input.expectedStatus && run.status !== input.expectedStatus) {
    throw new Error(`Статус прогона изменился: ожидался ${input.expectedStatus}, сейчас ${run.status}.`);
  }
  if (!["draft", "topic-selection", "waiting-user", "failed"].includes(run.status)) {
    throw new Error("Отменить можно только прогон, который не выполняет генерацию прямо сейчас.");
  }
  const job = await prisma.job.findFirst({
    where: { projectId: input.projectId, relatedType: "calibrationRun", relatedId: run.id },
  });
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.calibrationRun.update({
      where: { id: run.id },
      data: { status: "cancelled", completedAt: new Date() },
    });
    if (job) {
      await tx.job.update({
        where: { id: job.id },
        data: {
          status: "cancelled",
          currentStage: "Калибровка отменена",
          waitingFor: null,
          finishedAt: new Date(),
        },
      });
    }
    await recordStatusChange(tx, {
      projectId: input.projectId,
      entityType: "calibrationRun",
      entityId: run.id,
      fromStatus: run.status,
      toStatus: "cancelled",
      note: "Отменено оператором",
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      action: "critic_calibration.cancel",
      entityType: "calibrationRun",
      entityId: run.id,
      summary: "Калибровочный прогон отменён",
      details: { runId: run.id },
    });
    return result;
  });
  return updated;
}

export async function reopenCalibrationAfterFailure(runId: string, projectId: string) {
  const run = await prisma.calibrationRun.findFirst({ where: { id: runId, projectId } });
  if (!run) throw new Error("Калибровочный прогон не найден.");
  if (run.status !== "failed") throw new Error("Вернуться к выбору тем можно только после ошибки.");
  const job = await prisma.job.findFirst({
    where: {
      projectId,
      relatedType: "calibrationRun",
      relatedId: runId,
      type: "critic-calibration-generate",
    },
  });
  await prisma.$transaction(async (tx) => {
    await tx.calibrationRun.update({
      where: { id: run.id },
      data: { status: "topic-selection", errorMessage: null },
    });
    if (job) {
      await tx.job.update({
        where: { id: job.id },
        data: {
          status: "waiting-user",
          progress: 0,
          currentStage: "Ожидает подтверждения тем",
          waitingFor: "CALIBRATION_TOPIC_SELECTION",
          error: null,
          finishedAt: null,
          lockedBy: null,
          lockedAt: null,
        },
      });
    }
    await recordStatusChange(tx, {
      projectId,
      entityType: "calibrationRun",
      entityId: run.id,
      fromStatus: run.status,
      toStatus: "topic-selection",
      note: "Повторный выбор тем после ошибки",
    });
  });
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId,
    action: "critic_calibration.reopen",
    entityType: "calibrationRun",
    entityId: run.id,
    summary: "Калибровка возвращена к выбору тем",
    details: { runId: run.id },
  }).catch(() => null);
  return { ...run, status: "topic-selection" };
}

export async function generateCalibrationRun(input: {
  runId: string;
  projectId: string;
  expectedStatus?: string;
}) {
  try {
    return await generateCalibrationRunInner(input);
  } catch (error) {
    await markCalibrationFailed(input.runId, input.projectId, error).catch(() => null);
    throw error;
  }
}

async function markCalibrationFailed(runId: string, projectId: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  const run = await prisma.calibrationRun.findFirst({ where: { id: runId, projectId } });
  if (!run || !["generating", "critic-running", "analyzing"].includes(run.status)) return;
  const job = await prisma.job.findFirst({
    where: {
      projectId,
      relatedType: "calibrationRun",
      relatedId: runId,
      type: "critic-calibration-generate",
    },
  });
  await prisma.$transaction(async (tx) => {
    await tx.calibrationRun.update({
      where: { id: run.id },
      data: { status: "failed", errorMessage: message.slice(0, 5000) },
    });
    if (job) {
      await tx.job.update({
        where: { id: job.id },
        data: {
          status: "failed",
          error: message.slice(0, 5000),
          currentStage: "Ошибка генерации",
          waitingFor: null,
          finishedAt: new Date(),
          lockedBy: null,
          lockedAt: null,
        },
      });
    }
    await recordStatusChange(tx, {
      projectId,
      entityType: "calibrationRun",
      entityId: run.id,
      fromStatus: run.status,
      toStatus: "failed",
      note: message.slice(0, 500),
    });
  });
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId,
    action: "critic_calibration.generate_failed",
    entityType: "calibrationRun",
    entityId: run.id,
    summary: "Ошибка генерации калибровки",
    details: { runId: run.id, error: message.slice(0, 2000) },
  }).catch(() => null);
}

async function generateCalibrationRunInner(input: {
  runId: string;
  projectId: string;
  expectedStatus?: string;
}) {
  const run = await prisma.calibrationRun.findFirst({
    where: { id: input.runId, projectId: input.projectId },
    include: { topics: { where: { selectionStatus: "selected" }, orderBy: { createdAt: "asc" } } },
  });
  if (!run) throw new Error("Калибровочный прогон не найден.");
  if (input.expectedStatus && run.status !== input.expectedStatus) {
    throw new Error(`Статус прогона изменился: ожидался ${input.expectedStatus}, сейчас ${run.status}.`);
  }
  if (!["topic-selection", "failed"].includes(run.status)) {
    throw new Error("Генерация доступна только после выбора тем.");
  }
  if (run.topics.length === 0) throw new Error("Не выбрано ни одной темы.");
  if (run.topics.length > run.topicsSelected) {
    throw new Error(`Выбрано тем больше лимита: ${run.topics.length} из ${run.topicsSelected}.`);
  }

  const job = await prisma.job.findFirst({
    where: { projectId: input.projectId, relatedType: "calibrationRun", relatedId: run.id, waitingFor: "CALIBRATION_TOPIC_SELECTION" },
  });
  await prisma.$transaction(async (tx) => {
    await tx.calibrationRun.update({
      where: { id: run.id },
      data: { status: "generating", errorMessage: null },
    });
    if (job) {
      await tx.job.update({
        where: { id: job.id },
        data: {
          type: "critic-calibration-generate",
          status: "running",
          progress: 5,
          currentStage: "Генерация тем и вариантов",
          waitingFor: null,
        },
      });
    }
    await recordStatusChange(tx, {
      projectId: input.projectId,
      entityType: "calibrationRun",
      entityId: run.id,
      fromStatus: run.status,
      toStatus: "generating",
      note: "Подтверждены темы",
    });
  });

  const direction = await prisma.direction.findFirst({
    where: { projectId: input.projectId, slug: `${run.id}-direction` },
  });
  const calibrationDirection =
    direction ??
    (await prisma.direction.create({
      data: {
        projectId: input.projectId,
        name: `TEST Calibration: ${run.name}`,
        slug: `${run.id}-direction`,
        status: "approved",
        description: "Синтетическое направление для Content Critic Calibration.",
        testRunId: run.testRunId,
      },
    }));

  const variants = enabledVariants({
    includeWeakVariants: run.includeWeakVariants,
    includeBorderlineVariants: run.includeBorderlineVariants,
    includeExpertVariants: run.includeExpertVariants,
    variantsPerTopic: run.variantsPerTopic,
  });
  const context = await buildCalibrationContext(input.projectId);
  let createdArticles = 0;

  for (const [index, calibrationTopic] of run.topics.entries()) {
    const generated: GeneratedTopic = {
      title: calibrationTopic.title,
      articleType: calibrationTopic.articleType as CalibrationArticleType,
      audience: calibrationTopic.audience ?? context.audience,
      painPoint: calibrationTopic.painPoint ?? context.pain,
      audienceNeed: calibrationTopic.audienceNeed ?? context.need,
      searchIntent: calibrationTopic.searchIntent ?? "informational",
      difficulty: (calibrationTopic.difficulty as "easy" | "medium" | "hard") ?? "medium",
      sourceType: calibrationTopic.sourceType as "REAL_RESEARCH" | "SYNTHETIC",
      whyUseful: calibrationTopic.whyUseful ?? "",
      criticModes: parseJson<string[]>(calibrationTopic.criticModes, []),
    };
    const competitors = run.includeSyntheticCompetitors ? syntheticCompetitors(generated) : [];
    const topicRecord =
      (calibrationTopic.topicId
        ? await prisma.topic.findUnique({ where: { id: calibrationTopic.topicId } })
        : null) ??
      (await prisma.topic.create({
        data: {
          projectId: input.projectId,
          directionId: calibrationDirection.id,
          title: generated.title,
          slug: `${run.id}-topic-${index + 1}`,
          status: "approved",
          targetQuery: context.mainQuery,
          angle: generated.whyUseful,
          painId: null,
          needId: null,
          format: "article",
          complexity: generated.difficulty === "hard" ? 5 : generated.difficulty === "easy" ? 2 : 3,
          testRunId: run.testRunId,
        },
      }));
    await prisma.calibrationTopic.update({
      where: { id: calibrationTopic.id },
      data: { topicId: topicRecord.id },
    });

    const briefData = {
      projectId: input.projectId,
      topicId: topicRecord.id,
      title: generated.title,
      mainQuery: context.mainQuery,
      searchIntent: generated.searchIntent,
      expectedResult: `Читатель получает практический ответ по теме «${generated.title}».`,
      pain: generated.painPoint,
      need: generated.audienceNeed,
      uniqueAngle: generated.whyUseful,
      outline: "1. Контекст\n2. Практический маршрут\n3. Ограничения\n4. Следующий шаг",
      practicalMaterials: "Чек-лист из 5 шагов.",
      informationGap: context.gap || "Синтетическая тема для калибровки.",
      expertDataKind: "SYNTHETIC",
      status: "ready",
      testRunId: run.testRunId,
    };
    const brief = await prisma.brief.upsert({
      where: { topicId: topicRecord.id },
      update: briefData,
      create: briefData,
    });

    const competitorTexts = [];
    const fixtureSuffix = ` [${run.id.slice(-8)}]`;
    for (const [competitorIndex, competitor] of competitors.entries()) {
      const competitorUrl = `fixture://${run.id}/topic/${calibrationTopic.id}/competitor/${competitorIndex + 1}`;
      const competitorName = `${competitor.title.slice(0, 200 - fixtureSuffix.length)}${fixtureSuffix}`;
      const competitorData = {
        projectId: input.projectId,
        name: competitorName,
        url: competitorUrl,
        description: competitor.text.slice(0, 2000),
        strengths: competitor.kind === "practical" ? "Практические шаги." : null,
        weaknesses: competitor.kind === "superficial" ? "Мало конкретики." : null,
        testRunId: run.testRunId,
      };
      const competitorRecord = await prisma.competitor.upsert({
        where: { projectId_name: { projectId: input.projectId, name: competitorName } },
        update: competitorData,
        create: competitorData,
      });
      const sourceData = {
        projectId: input.projectId,
        title: competitor.title,
        url: competitorUrl,
        type: "competitor",
        competitorId: competitorRecord.id,
        notes: competitor.text,
        credibility: 2,
        testRunId: run.testRunId,
      };
      const existingSource = await prisma.source.findFirst({
        where: { projectId: input.projectId, url: competitorUrl },
      });
      const source = existingSource
        ? await prisma.source.update({ where: { id: existingSource.id }, data: sourceData })
        : await prisma.source.create({ data: sourceData });
      competitorTexts.push({ ...competitor, sourceId: source.id, competitorId: competitorRecord.id });
    }

    for (const [variantIndex, variant] of variants.entries()) {
      const seed = `${run.randomSeed ?? run.id}:${calibrationTopic.id}:${variant}`;
      const competitor = competitorTexts.find((item) => item.kind === "structured") ?? competitorTexts[0];
      const markdown = withArticleLength(
        variantMarkdown(
          generated,
          variant,
          competitor ?? { title: "", kind: "structured", text: "", headings: [] },
          context.mainQuery,
        ),
        parseJson<{ articleLength?: string }>(run.configuration, {}).articleLength,
      );
      const articleSlug = `${run.id}-${calibrationTopic.id}-${variant.toLowerCase()}-${variantIndex + 1}`;
      const articleData = {
        projectId: input.projectId,
        topicId: topicRecord.id,
        briefId: brief.id,
        title: `${generated.title} — ${CALIBRATION_VARIANT_LABELS[variant]}`,
        slug: articleSlug,
        status: "content-critic",
        markdown,
        excerpt: generated.whyUseful,
        seoTitle: generated.title.slice(0, 60),
        seoDescription: `Синтетический вариант ${variant} для TEST-калибровки Content Critic.`,
        author: "Content Critic Calibration",
        testRunId: run.testRunId,
      };
      const article = await prisma.article.upsert({
        where: { projectId_slug: { projectId: input.projectId, slug: articleSlug } },
        update: articleData,
        create: articleData,
      });
      const versionData = {
        articleId: article.id,
        version: 1,
        title: article.title,
        markdown,
        status: article.status,
        changeNote: `Calibration ${variant}`,
      };
      const version = await prisma.articleVersion.upsert({
        where: { articleId_version: { articleId: article.id, version: 1 } },
        update: versionData,
        create: versionData,
      });
      const calibrationArticleData = {
        calibrationRunId: run.id,
        calibrationTopicId: calibrationTopic.id,
        testRunId: run.testRunId,
        articleId: article.id,
        articleVersionId: version.id,
        variantType: variant,
        anonymousLabel: `Вариант ${variantIndex + 1}`,
        expectedProfile: json(expectedProfile(variant)),
        expectedWeaknesses: json(
          variant === "PRACTICAL_BUT_IMPERFECT"
            ? ["слабое ограничение", "повтор", "неполный источник"]
            : variant === "GENERIC_AI_STYLE"
              ? ["шаблонные переходы", "мало конкретики"]
              : [],
        ),
        expectedStrengths: json(
          variant === "HUMAN_LIKE_EXPERT" || variant === "PRACTICAL_BUT_IMPERFECT"
            ? ["практические шаги", "ограничения"]
            : [],
        ),
        generationSeed: seed,
        generatorMode: "template",
      };
      const existingCalibrationArticle = await prisma.calibrationArticle.findFirst({
        where: { calibrationRunId: run.id, articleId: article.id },
      });
      if (existingCalibrationArticle) {
        await prisma.calibrationArticle.update({
          where: { id: existingCalibrationArticle.id },
          data: calibrationArticleData,
        });
      } else {
        await prisma.calibrationArticle.create({ data: calibrationArticleData });
      }
      const sourceUrl = `fixture://${run.id}/topic/${calibrationTopic.id}/source/${variantIndex + 1}`;
      const sourceData = {
        projectId: input.projectId,
        articleId: article.id,
        title: `Synthetic source ${run.id}`,
        url: sourceUrl,
        type: "web",
        notes:
          variant === "PRACTICAL_BUT_IMPERFECT"
            ? "Источник частичный: период и методика не указаны."
            : "Синтетический источник для проверки evidence и Source Derivation Risk.",
        testRunId: run.testRunId,
      };
      const existingArticleSource = await prisma.source.findFirst({
        where: { projectId: input.projectId, url: sourceUrl },
      });
      if (existingArticleSource) {
        await prisma.source.update({ where: { id: existingArticleSource.id }, data: sourceData });
      } else {
        await prisma.source.create({ data: sourceData });
      }
      createdArticles += 1;
    }

    if (job) {
      const progress = Math.round(((index + 1) / Math.max(1, run.topics.length)) * 50);
      await prisma.job.update({
        where: { id: job.id },
        data: { progress, currentStage: `Создано тем: ${index + 1} из ${run.topics.length}` },
      });
    }
  }

  await prisma.calibrationRun.update({
    where: { id: run.id },
    data: { status: "critic-running", errorMessage: null },
  });
  if (job) {
    await prisma.job.update({
      where: { id: job.id },
      data: { progress: 55, currentStage: "Запуск Content Critic" },
    });
  }

  const articles = await prisma.calibrationArticle.findMany({
    where: { calibrationRunId: run.id, criticReportId: null },
    orderBy: { createdAt: "asc" },
  });
  const errors: string[] = [];
  const criticConcurrency = Math.max(
    1,
    Math.min(
      2,
      Number(
        parseJson<{ criticConcurrency?: number }>(run.configuration, {})
          .criticConcurrency ?? 1,
      ) || 1,
    ),
  );
  for (let offset = 0; offset < articles.length; offset += criticConcurrency) {
    const batch = articles.slice(offset, offset + criticConcurrency);
    await Promise.all(
      batch.map(async (calibrationArticle) => {
        try {
          const review = await startCriticReview({
            articleId: calibrationArticle.articleId,
            projectId: input.projectId,
            mode: "full-review",
            force: true,
            createdBy: "critic-calibration",
          });
          await prisma.calibrationArticle.update({
            where: { id: calibrationArticle.id },
            data: { criticReportId: review.reportId },
          });
        } catch (error) {
          errors.push(
            `${calibrationArticle.anonymousLabel}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }),
    );
    if (job) {
      const processed = Math.min(articles.length, offset + batch.length);
      await prisma.job.update({
        where: { id: job.id },
        data: {
          progress: 55 + Math.round((processed / Math.max(1, articles.length)) * 40),
          currentStage: `Critic: ${processed} из ${articles.length}`,
        },
      });
    }
  }

  const finalStatus = errors.length > 0 ? "waiting-user" : "waiting-user";
  const updated = await prisma.calibrationRun.update({
    where: { id: run.id },
    data: {
      status: finalStatus,
      errorMessage: errors.length ? errors.join("\n").slice(0, 5000) : null,
    },
  });
  if (job) {
    await prisma.job.update({
      where: { id: job.id },
      data: {
        status: "waiting-user",
        progress: 100,
        currentStage: "Нужна ручная оценка",
        waitingFor: "CALIBRATION_HUMAN_REVIEW",
        error: errors.length ? errors.join("\n").slice(0, 5000) : null,
      },
    });
  }
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "critic_calibration.generate",
    entityType: "calibrationRun",
    entityId: run.id,
    summary: `Сгенерировано статей: ${createdArticles}`,
    details: { variants, errors: errors.length, testRunId: run.testRunId, directionId: calibrationDirection.id },
  }).catch(() => null);

  return { run: updated, createdArticles, errors };
}

export async function saveHumanArticleEvaluation(input: {
  runId: string;
  projectId: string;
  calibrationArticleId: string;
  reviewer: string;
  overallQuality: number;
  originality: number;
  templateStyleRisk: number;
  expertContribution: number;
  practicalValue: number;
  competitorAdvantage: number;
  publishDecision: string;
  confidence: string;
  simplifiedVerdict?: string | null;
  usefulSections?: string | null;
  weakSections?: string | null;
  comments?: string | null;
}) {
  const run = await prisma.calibrationRun.findFirst({
    where: { id: input.runId, projectId: input.projectId },
    include: { articles: { where: { id: input.calibrationArticleId } } },
  });
  if (!run) throw new Error("Калибровочный прогон не найден.");
  if (run.articles.length === 0) throw new Error("Статья калибровки не найдена.");
  const article = run.articles[0];
  const existing = await prisma.humanArticleEvaluation.findUnique({
    where: {
      calibrationArticleId_reviewer: {
        calibrationArticleId: article.id,
        reviewer: input.reviewer,
      },
    },
  });
  const payload = {
    overallQuality: input.overallQuality,
    originality: input.originality,
    templateStyleRisk: input.templateStyleRisk,
    expertContribution: input.expertContribution,
    practicalValue: input.practicalValue,
    competitorAdvantage: input.competitorAdvantage,
    publishDecision: input.publishDecision,
    confidence: input.confidence,
    simplifiedVerdict: input.simplifiedVerdict ?? null,
    usefulSections: input.usefulSections ?? null,
    weakSections: input.weakSections ?? null,
    comments: input.comments ?? null,
    at: new Date().toISOString(),
  };
  const evaluation = existing
    ? await prisma.humanArticleEvaluation.update({
        where: { id: existing.id },
        data: {
          overallQuality: input.overallQuality,
          originality: input.originality,
          templateStyleRisk: input.templateStyleRisk,
          expertContribution: input.expertContribution,
          practicalValue: input.practicalValue,
          competitorAdvantage: input.competitorAdvantage,
          publishDecision: input.publishDecision,
          confidence: input.confidence,
          simplifiedVerdict: input.simplifiedVerdict ?? null,
          usefulSections: input.usefulSections ?? null,
          weakSections: input.weakSections ?? null,
          comments: input.comments ?? null,
          revisedJson: json(payload),
          revealedAt: existing.revealedAt ?? new Date(),
        },
      })
    : await prisma.humanArticleEvaluation.create({
        data: {
          calibrationRunId: run.id,
          calibrationArticleId: article.id,
          testRunId: run.testRunId,
          reviewer: input.reviewer,
          overallQuality: input.overallQuality,
          originality: input.originality,
          templateStyleRisk: input.templateStyleRisk,
          expertContribution: input.expertContribution,
          practicalValue: input.practicalValue,
          competitorAdvantage: input.competitorAdvantage,
          publishDecision: input.publishDecision,
          confidence: input.confidence,
          simplifiedVerdict: input.simplifiedVerdict ?? null,
          usefulSections: input.usefulSections ?? null,
          weakSections: input.weakSections ?? null,
          comments: input.comments ?? null,
          initialJson: json(payload),
          revealedAt: new Date(),
        },
      });
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "critic_calibration.article_evaluated",
    entityType: "humanArticleEvaluation",
    entityId: evaluation.id,
    summary: `Оценён вариант: ${article.anonymousLabel}`,
    details: { runId: run.id, articleId: article.id, articleVersionId: article.articleVersionId, initial: !existing },
  }).catch(() => null);
  await syncCalibrationJob(run.id, input.projectId).catch(() => null);
  return { evaluation, calibrationArticle: article, revealed: true };
}

export async function saveHumanFindingEvaluation(input: {
  runId: string;
  projectId: string;
  criticFindingId: string;
  reviewer: string;
  evaluation: CalibrationFindingEvaluation;
  severityAssessment: CalibrationSeverityAssessment;
  usefulness: CalibrationUsefulness;
  reason?: string | null;
  suggestedSeverity?: string | null;
  keepRule?: boolean | null;
  changeRule?: boolean | null;
  disableRule?: boolean | null;
  articleTypeDependent?: boolean | null;
}) {
  const run = await prisma.calibrationRun.findFirst({
    where: { id: input.runId, projectId: input.projectId },
  });
  if (!run) throw new Error("Калибровочный прогон не найден.");
  const finding = await prisma.criticFinding.findFirst({
    where: {
      id: input.criticFindingId,
      report: {
        projectId: run.projectId,
        article: { calibrationArticles: { some: { calibrationRunId: run.id } } },
      },
    },
  });
  if (!finding) throw new Error("Finding не принадлежит этой калибровке.");
  const existing = await prisma.humanFindingEvaluation.findUnique({
    where: {
      criticFindingId_reviewer: {
        criticFindingId: finding.id,
        reviewer: input.reviewer,
      },
    },
  });
  const data = {
    calibrationRunId: run.id,
    criticFindingId: finding.id,
    testRunId: run.testRunId,
    reviewer: input.reviewer,
    evaluation: input.evaluation,
    severityAssessment: input.severityAssessment,
    usefulness: input.usefulness,
    reason: input.reason ?? null,
    suggestedSeverity: input.suggestedSeverity ?? null,
    keepRule: input.keepRule ?? true,
    changeRule: input.changeRule ?? false,
    disableRule: input.disableRule ?? false,
    articleTypeDependent: input.articleTypeDependent ?? false,
  };
  const evaluation = existing
    ? await prisma.humanFindingEvaluation.update({ where: { id: existing.id }, data })
    : await prisma.humanFindingEvaluation.create({ data });
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "critic_calibration.finding_evaluated",
    entityType: "humanFindingEvaluation",
    entityId: evaluation.id,
    summary: `Оценён finding: ${finding.title}`,
    details: { runId: run.id, findingId: finding.id, evaluation: input.evaluation },
  }).catch(() => null);
  await syncCalibrationJob(run.id, input.projectId).catch(() => null);
  return evaluation;
}

export async function setPreferredCalibrationVariant(input: {
  runId: string;
  projectId: string;
  calibrationTopicId: string;
  preferredVariantId?: string | null;
  secondBestVariantId?: string | null;
  rejectedAll?: boolean;
  selectionReason?: string | null;
}) {
  const run = await prisma.calibrationRun.findFirst({ where: { id: input.runId, projectId: input.projectId } });
  if (!run) throw new Error("Калибровочный прогон не найден.");
  const topic = await prisma.calibrationTopic.findFirst({
    where: { id: input.calibrationTopicId, calibrationRunId: run.id },
  });
  if (!topic) throw new Error("Тема калибровки не найдена.");
  const updated = await prisma.calibrationTopic.update({
    where: { id: topic.id },
    data: {
      preferredVariantId: input.preferredVariantId ?? null,
      secondBestVariantId: input.secondBestVariantId ?? null,
      rejectedAll: input.rejectedAll ?? false,
      selectionReason: input.selectionReason ?? null,
    },
  });
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "critic_calibration.preferred_variant",
    entityType: "calibrationTopic",
    entityId: topic.id,
    summary: `Выбран лучший вариант для темы «${topic.title}»`,
    details: { runId: run.id, preferredVariantId: updated.preferredVariantId, rejectedAll: updated.rejectedAll },
  }).catch(() => null);
  await syncCalibrationJob(run.id, input.projectId).catch(() => null);
  return updated;
}

export type CalibrationReadiness = {
  articlesTotal: number;
  articlesEvaluated: number;
  findingsTotal: number;
  findingsEvaluated: number;
  highMissing: number;
  mediumEvaluated: number;
  mediumTotal: number;
  lowEvaluated: number;
  lowTotal: number;
  topicsTotal: number;
  topicsPreferred: number;
  pendingRecommendations: number;
  canComplete: boolean;
  nextWaitingFor: string;
  progress: number;
};

export async function getCalibrationReadiness(
  runId: string,
  projectId: string,
): Promise<CalibrationReadiness> {
  const run = await prisma.calibrationRun.findFirst({
    where: { id: runId, projectId },
    include: {
      topics: { where: { selectionStatus: "selected" } },
      articles: { include: { evaluations: true } },
      recommendations: { select: { status: true } },
    },
  });
  if (!run) throw new Error("Калибровочный прогон не найден.");
  const reports = await prisma.contentCriticReport.findMany({
    where: {
      id: {
        in: run.articles
          .map((article) => article.criticReportId)
          .filter(Boolean) as string[],
      },
    },
    include: { findings: true },
  });
  const findings = reports.flatMap((report) => report.findings);
  const evaluations = await prisma.humanFindingEvaluation.findMany({
    where: { calibrationRunId: run.id },
    select: { criticFindingId: true },
  });
  const evaluatedIds = new Set(evaluations.map((item) => item.criticFindingId));
  const high = findings.filter((finding) => ["HIGH", "CRITICAL"].includes(finding.severity));
  const medium = findings.filter((finding) => finding.severity === "MEDIUM");
  const low = findings.filter((finding) => finding.severity === "LOW");
  const highMissing = high.filter((finding) => !evaluatedIds.has(finding.id)).length;
  const mediumEvaluated = medium.filter((finding) => evaluatedIds.has(finding.id)).length;
  const lowEvaluated = low.filter((finding) => evaluatedIds.has(finding.id)).length;
  const articlesEvaluated = run.articles.filter((article) => article.evaluations.length > 0).length;
  const topicsPreferred = run.topics.filter(
    (topic) => topic.preferredVariantId || topic.rejectedAll,
  ).length;
  const pendingRecommendations = run.recommendations.filter(
    (recommendation) => recommendation.status === "PROPOSED",
  ).length;
  const findingsOk = run.requireAllFindings
    ? findings.every((finding) => evaluatedIds.has(finding.id))
    : highMissing === 0 &&
      (medium.length === 0 || mediumEvaluated / medium.length >= 0.5) &&
      (low.length === 0 || lowEvaluated / low.length >= 0.2);
  const canComplete =
    run.articles.length > 0 &&
    articlesEvaluated === run.articles.length &&
    run.topics.length > 0 &&
    topicsPreferred === run.topics.length &&
    findingsOk;
  const nextWaitingFor =
    pendingRecommendations > 0
      ? "CALIBRATION_RECOMMENDATION_REVIEW"
      : canComplete
        ? "CALIBRATION_READY_TO_COMPLETE"
        : articlesEvaluated < run.articles.length
          ? "CALIBRATION_HUMAN_REVIEW"
          : !findingsOk
            ? "CALIBRATION_FINDING_REVIEW"
            : "CALIBRATION_HUMAN_REVIEW";
  const articlePart = run.articles.length
    ? (articlesEvaluated / run.articles.length) * 45
    : 0;
  const findingPart = findings.length ? (evaluations.length / findings.length) * 35 : 35;
  const topicPart = run.topics.length ? (topicsPreferred / run.topics.length) * 10 : 0;
  const progress = Math.round(Math.min(95, articlePart + findingPart + topicPart + 5));
  return {
    articlesTotal: run.articles.length,
    articlesEvaluated,
    findingsTotal: findings.length,
    findingsEvaluated: evaluations.length,
    highMissing,
    mediumEvaluated,
    mediumTotal: medium.length,
    lowEvaluated,
    lowTotal: low.length,
    topicsTotal: run.topics.length,
    topicsPreferred,
    pendingRecommendations,
    canComplete,
    nextWaitingFor,
    progress,
  };
}

export async function refreshCalibrationJob(runId: string, projectId: string) {
  return syncCalibrationJob(runId, projectId);
}

async function syncCalibrationJob(runId: string, projectId: string) {
  const run = await prisma.calibrationRun.findFirst({
    where: { id: runId, projectId },
    select: { status: true },
  });
  if (!run || run.status !== "waiting-user") return null;
  const readiness = await getCalibrationReadiness(runId, projectId);
  const job = await prisma.job.findFirst({
    where: { projectId, relatedType: "calibrationRun", relatedId: runId },
  });
  if (!job) return readiness;
  const stage =
    readiness.nextWaitingFor === "CALIBRATION_FINDING_REVIEW"
      ? "Оценка findings"
      : readiness.nextWaitingFor === "CALIBRATION_READY_TO_COMPLETE"
        ? "Готово к анализу"
        : readiness.nextWaitingFor === "CALIBRATION_RECOMMENDATION_REVIEW"
          ? "Нужно решение по рекомендациям"
          : readiness.articlesEvaluated < readiness.articlesTotal
            ? "Нужна ручная оценка статей"
            : "Нужно выбрать лучшие варианты";
  await prisma.job.update({
    where: { id: job.id },
    data: {
      status: "waiting-user",
      progress: readiness.progress,
      currentStage: stage,
      waitingFor: readiness.nextWaitingFor,
    },
  });
  return readiness;
}

function metricValue(metrics: Array<Record<string, unknown>>, key: string): number | null {
  const metric = metrics.find((item) => item.key === key);
  const value = Number(metric?.value);
  return Number.isFinite(value) ? value : null;
}

function mean(values: number[]): number {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export async function analyzeCalibration(runId: string, projectId: string) {
  const run = await prisma.calibrationRun.findFirst({
    where: { id: runId, projectId },
    include: {
      topics: true,
      articles: {
        include: {
          evaluations: true,
          article: { select: { title: true, status: true, topicId: true } },
          topic: true,
        },
      },
      findingEvaluations: true,
      recommendations: true,
    },
  });
  if (!run) throw new Error("Калибровочный прогон не найден.");
  const settings = await getCriticSettings(projectId);
  const reports = await prisma.contentCriticReport.findMany({
    where: { id: { in: run.articles.map((article) => article.criticReportId).filter(Boolean) as string[] } },
    include: { findings: true, sections: true },
  });
  const reportById = new Map(reports.map((report) => [report.id, report]));
  const findings = reports.flatMap((report) => report.findings);
  const evaluationsByFinding = new Map(run.findingEvaluations.map((evaluation) => [evaluation.criticFindingId, evaluation]));
  const evaluationByArticle = new Map(
    run.articles.map((article) => [article.id, article.evaluations[0] ?? null]),
  );

  const findingStats = {
    total: findings.length,
    evaluated: evaluationsByFinding.size,
    truePositives: 0,
    partialPositives: 0,
    falsePositives: 0,
    noisy: 0,
    useful: 0,
    notUseful: 0,
    notSure: 0,
    severityTooHigh: 0,
    severityTooLow: 0,
    severityCorrect: 0,
    shouldNotExist: 0,
    withoutEvidence: 0,
  };
  const ruleMap = new Map<string, {
    category: string;
    total: number;
    truePositives: number;
    falsePositives: number;
    noisy: number;
    useful: number;
    severityTooHigh: number;
    severityTooLow: number;
    examplesGood: string[];
    examplesBad: string[];
  }>();
  for (const finding of findings) {
    const evaluation = evaluationsByFinding.get(finding.id);
    const rule = ruleMap.get(finding.category) ?? {
      category: finding.category,
      total: 0,
      truePositives: 0,
      falsePositives: 0,
      noisy: 0,
      useful: 0,
      severityTooHigh: 0,
      severityTooLow: 0,
      examplesGood: [],
      examplesBad: [],
    };
    rule.total += 1;
    if (!finding.evidence) findingStats.withoutEvidence += 1;
    if (!evaluation) {
      ruleMap.set(finding.category, rule);
      continue;
    }
    if (evaluation.evaluation === "TRUE_POSITIVE") {
      findingStats.truePositives += 1;
      rule.truePositives += 1;
    } else if (evaluation.evaluation === "PARTIALLY_CORRECT") {
      findingStats.partialPositives += 1;
    } else if (evaluation.evaluation === "FALSE_POSITIVE") {
      findingStats.falsePositives += 1;
      rule.falsePositives += 1;
    } else {
      findingStats.notSure += 1;
    }
    if (evaluation.usefulness === "USEFUL") {
      findingStats.useful += 1;
      rule.useful += 1;
      if (rule.examplesGood.length < 3) rule.examplesGood.push(finding.title);
    }
    if (evaluation.usefulness === "NOISY") {
      findingStats.noisy += 1;
      rule.noisy += 1;
      if (rule.examplesBad.length < 3) rule.examplesBad.push(finding.title);
    }
    if (evaluation.usefulness === "NOT_USEFUL") findingStats.notUseful += 1;
    if (evaluation.severityAssessment === "TOO_HIGH") {
      findingStats.severityTooHigh += 1;
      rule.severityTooHigh += 1;
    } else if (evaluation.severityAssessment === "TOO_LOW") {
      findingStats.severityTooLow += 1;
      rule.severityTooLow += 1;
    } else if (evaluation.severityAssessment === "SHOULD_NOT_EXIST") {
      findingStats.shouldNotExist += 1;
    } else {
      findingStats.severityCorrect += 1;
    }
    ruleMap.set(finding.category, rule);
  }

  const metricPairs: Array<{
    key: string;
    human: keyof NonNullable<(typeof run.articles)[number]["evaluations"][number]>;
    criticKey: string;
    direction: "HIGHER_BETTER" | "HIGHER_WORSE";
    errors: number[];
    matches: number;
    total: number;
  }> = [
    { key: "originality", human: "originality", criticKey: "original-value", direction: "HIGHER_BETTER", errors: [], matches: 0, total: 0 },
    { key: "templateStyleRisk", human: "templateStyleRisk", criticKey: "template-style-risk", direction: "HIGHER_WORSE", errors: [], matches: 0, total: 0 },
    { key: "expertContribution", human: "expertContribution", criticKey: "expert-contribution", direction: "HIGHER_BETTER", errors: [], matches: 0, total: 0 },
    { key: "practicalValue", human: "practicalValue", criticKey: "practical-value", direction: "HIGHER_BETTER", errors: [], matches: 0, total: 0 },
    { key: "competitorAdvantage", human: "competitorAdvantage", criticKey: "competitor-advantage", direction: "HIGHER_BETTER", errors: [], matches: 0, total: 0 },
  ];
  let verdictMatches = 0;
  let verdictTotal = 0;
  for (const calibrationArticle of run.articles) {
    const evaluation = evaluationByArticle.get(calibrationArticle.id);
    const report = calibrationArticle.criticReportId ? reportById.get(calibrationArticle.criticReportId) : null;
    if (!evaluation || !report) continue;
    verdictTotal += 1;
    if (evaluation.publishDecision === report.overallVerdict) verdictMatches += 1;
    for (const pair of metricPairs) {
      const sectionMetrics = report.sections.flatMap((section) => parseJson<Array<Record<string, unknown>>>(section.metrics, []));
      const criticValue = metricValue(sectionMetrics, pair.criticKey);
      if (criticValue === null) continue;
      const humanValue = Number(evaluation[pair.human]);
      const error = Math.abs(criticValue - humanValue);
      pair.errors.push(error);
      pair.total += 1;
      const humanLevel =
        pair.direction === "HIGHER_BETTER"
          ? humanValue >= settings.thresholds.higherBetter.green
            ? "GREEN"
            : humanValue >= settings.thresholds.higherBetter.yellow
              ? "YELLOW"
              : "RED"
          : humanValue <= settings.thresholds.higherWorse.green
            ? "GREEN"
            : humanValue <= settings.thresholds.higherWorse.yellow
              ? "YELLOW"
              : "RED";
      const criticLevel =
        pair.direction === "HIGHER_BETTER"
          ? criticValue >= settings.thresholds.higherBetter.green
            ? "GREEN"
            : criticValue >= settings.thresholds.higherBetter.yellow
              ? "YELLOW"
              : "RED"
          : criticValue <= settings.thresholds.higherWorse.green
            ? "GREEN"
            : criticValue <= settings.thresholds.higherWorse.yellow
              ? "YELLOW"
              : "RED";
      if (humanLevel === criticLevel) pair.matches += 1;
    }
  }

  const articleMetrics = metricPairs.map((pair) => ({
    key: pair.key,
    mae: Number(mean(pair.errors).toFixed(1)),
    medianAbsoluteError: Number(median(pair.errors).toFixed(1)),
    levelAgreement: pair.total ? Number(((pair.matches / pair.total) * 100).toFixed(1)) : 0,
    compared: pair.total,
  }));
  const severityEvaluated = findingStats.evaluated;
  const summary = {
    sampleSize: run.articles.length,
    humanEvaluations: run.articles.filter((article) => article.evaluations.length > 0).length,
    findings: findingStats,
    usefulnessRate: severityEvaluated
      ? Number(((findingStats.useful / severityEvaluated) * 100).toFixed(1))
      : 0,
    falsePositiveRate: severityEvaluated
      ? Number(((findingStats.falsePositives / severityEvaluated) * 100).toFixed(1))
      : 0,
    articleMetrics,
    verdictAgreement: verdictTotal
      ? Number(((verdictMatches / verdictTotal) * 100).toFixed(1))
      : 0,
    rules: [...ruleMap.values()].map((rule) => ({
      ...rule,
      usefulRate: rule.total ? Number(((rule.useful / rule.total) * 100).toFixed(1)) : 0,
      falsePositiveRate: rule.total ? Number(((rule.falsePositives / rule.total) * 100).toFixed(1)) : 0,
    })),
    note: "Выборка мала и предназначена только для внутренней настройки. Это не научная валидация, не доказательство авторства и не юридическая проверка плагиата.",
  };

  const recommendations: Array<{
    type: string;
    targetRule: string;
    currentValue: string;
    suggestedValue: string;
    direction: string;
    evidenceCount: number;
    confidence: string;
    rationale: string;
    affectedArticleTypes: string;
    expectedEffect: string;
    risk: string;
  }> = [];
  for (const rule of ruleMap.values()) {
    if (rule.total < 2) continue;
    if (rule.falsePositives + rule.noisy >= rule.total) {
      recommendations.push({
        type: "DISABLE_RULE",
        targetRule: rule.category,
        currentValue: "enabled",
        suggestedValue: "disabled_or_article_type_only",
        direction: "down",
        evidenceCount: rule.total,
        confidence: rule.total >= 5 ? "medium" : "low",
        rationale: `Ложные/шумные срабатывания: ${rule.falsePositives + rule.noisy} из ${rule.total}.`,
        affectedArticleTypes: "по типам статей",
        expectedEffect: "Снизить шум, но проверить потерю полезных срабатываний.",
        risk: "Можно потерять редкие полезные findings.",
      });
    } else if (rule.severityTooHigh > rule.total / 2) {
      recommendations.push({
        type: "LOWER_SEVERITY",
        targetRule: rule.category,
        currentValue: "current severity",
        suggestedValue: "severity_down_one_level",
        direction: "down",
        evidenceCount: rule.total,
        confidence: "medium",
        rationale: `Severity завышена в ${rule.severityTooHigh} из ${rule.total} оценок.`,
        affectedArticleTypes: "по типам статей",
        expectedEffect: "Меньше блокирующих HIGH/CRITICAL.",
        risk: "Можно пропустить реально важное замечание.",
      });
    } else if (rule.useful >= rule.total * 0.7) {
      recommendations.push({
        type: "NO_CHANGE",
        targetRule: rule.category,
        currentValue: "enabled",
        suggestedValue: "keep",
        direction: "keep",
        evidenceCount: rule.total,
        confidence: "medium",
        rationale: `Полезность: ${rule.useful} из ${rule.total}.`,
        affectedArticleTypes: "по типам статей",
        expectedEffect: "Сохранить правило.",
        risk: "Правило может быть чувствительно к другим типам статей.",
      });
    }
  }
  for (const metric of articleMetrics) {
    if (metric.compared > 0 && metric.mae >= 25) {
      recommendations.push({
        type: "ADJUST_THRESHOLD",
        targetRule: metric.key,
        currentValue: JSON.stringify(settings.thresholds),
        suggestedValue: "review_threshold_band",
        direction: "review",
        evidenceCount: metric.compared,
        confidence: metric.compared >= 5 ? "medium" : "low",
        rationale: `MAE=${metric.mae}, согласие уровней=${metric.levelAgreement}%.`,
        affectedArticleTypes: "все",
        expectedEffect: "Уменьшить расхождение между Critic и человеком.",
        risk: "Изменение порогов влияет на readiness.",
      });
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.calibrationRecommendation.deleteMany({ where: { calibrationRunId: run.id } });
    for (const recommendation of recommendations) {
      await tx.calibrationRecommendation.create({
        data: {
          calibrationRunId: run.id,
          testRunId: run.testRunId,
          recommendationType: recommendation.type,
          targetRule: recommendation.targetRule,
          currentValue: recommendation.currentValue,
          suggestedValue: recommendation.suggestedValue,
          direction: recommendation.direction,
          evidenceCount: recommendation.evidenceCount,
          confidence: recommendation.confidence,
          rationale: recommendation.rationale,
          status: "PROPOSED",
          affectedArticleTypes: recommendation.affectedArticleTypes,
          expectedEffect: recommendation.expectedEffect,
          risk: recommendation.risk,
        },
      });
    }
    await tx.calibrationRun.update({
      where: { id: run.id },
      data: { status: "waiting-user", summary: json(summary, 100_000), completedAt: null },
    });
    const job = await tx.job.findFirst({
      where: { projectId, relatedType: "calibrationRun", relatedId: run.id },
    });
    if (job) {
      await tx.job.update({
        where: { id: job.id },
        data: {
          status: "waiting-user",
          progress: 95,
          currentStage: "Нужно решение по рекомендациям",
          waitingFor: "CALIBRATION_RECOMMENDATION_REVIEW",
        },
      });
    }
    await recordAudit(tx, {
      projectId,
      action: "critic_calibration.analyze",
      entityType: "calibrationRun",
      entityId: run.id,
      summary: `Калибровка проанализирована: рекомендаций ${recommendations.length}`,
      details: { sampleSize: run.articles.length, findings: findingStats.total, recommendations: recommendations.length },
    });
  });

  return {
    summary,
    recommendations,
    stage: calibrationStageIndex("waiting-user"),
  };
}

export async function completeCalibration(runId: string, projectId: string) {
  const run = await prisma.calibrationRun.findFirst({
    where: { id: runId, projectId },
    include: {
      topics: { where: { selectionStatus: "selected" } },
      articles: { include: { evaluations: true } },
      recommendations: true,
    },
  });
  if (!run) throw new Error("Калибровочный прогон не найден.");
  if (run.status !== "waiting-user") throw new Error("Завершить можно только прогон в waiting-user.");
  const missing: string[] = [];
  if (run.recommendations.length === 0) {
    missing.push("Сначала рассчитайте метрики и рекомендации.");
  }
  for (const topic of run.topics) {
    if (!topic.preferredVariantId && !topic.rejectedAll) {
      missing.push(`Тема без выбора лучшего варианта: ${topic.title}`);
    }
  }
  for (const article of run.articles) {
    if (article.evaluations.length === 0) {
      missing.push(`Статья без оценки: ${article.anonymousLabel}`);
    }
  }
  const reports = await prisma.contentCriticReport.findMany({
    where: { id: { in: run.articles.map((article) => article.criticReportId).filter(Boolean) as string[] } },
    include: { findings: true },
  });
  const findings = reports.flatMap((report) => report.findings);
  const evaluated = await prisma.humanFindingEvaluation.findMany({
    where: { calibrationRunId: run.id },
    select: { criticFindingId: true },
  });
  const evaluatedIds = new Set(evaluated.map((item) => item.criticFindingId));
  const high = findings.filter((finding) => ["HIGH", "CRITICAL"].includes(finding.severity));
  const medium = findings.filter((finding) => finding.severity === "MEDIUM");
  const low = findings.filter((finding) => finding.severity === "LOW");
  const highMissing = high.filter((finding) => !evaluatedIds.has(finding.id)).length;
  const mediumEvaluated = medium.filter((finding) => evaluatedIds.has(finding.id)).length;
  const lowEvaluated = low.filter((finding) => evaluatedIds.has(finding.id)).length;
  if (highMissing > 0) missing.push(`Не оценено HIGH/CRITICAL: ${highMissing}`);
  if (run.requireAllFindings) {
    const allMissing = findings.filter((finding) => !evaluatedIds.has(finding.id)).length;
    if (allMissing > 0) missing.push(`Не оценено findings: ${allMissing}`);
  } else {
    if (medium.length > 0 && mediumEvaluated / medium.length < 0.5) {
      missing.push(`Оценено MEDIUM: ${mediumEvaluated} из ${medium.length} (нужно ≥50%).`);
    }
    if (low.length > 0 && lowEvaluated / low.length < 0.2) {
      missing.push(`Оценено LOW: ${lowEvaluated} из ${low.length} (нужно ≥20%).`);
    }
  }
  if (missing.length > 0) {
    throw new Error(`Калибровка не завершена:\n${missing.join("\n")}`);
  }
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.calibrationRun.update({
      where: { id: run.id },
      data: { status: "completed", completedAt: new Date() },
    });
    const job = await tx.job.findFirst({
      where: { projectId, relatedType: "calibrationRun", relatedId: run.id },
    });
    if (job) {
      await tx.job.update({
        where: { id: job.id },
        data: {
          status: "completed",
          progress: 100,
          currentStage: "Калибровка завершена",
          waitingFor: null,
          finishedAt: new Date(),
        },
      });
    }
    await recordAudit(tx, {
      projectId,
      action: "critic_calibration.complete",
      entityType: "calibrationRun",
      entityId: run.id,
      summary: "Калибровочный прогон завершён",
      details: { findings: findings.length, recommendations: run.recommendations?.length ?? null },
    });
    return result;
  });
  return updated;
}

export async function exportCalibrationMarkdown(runId: string, projectId: string) {
  const run = await prisma.calibrationRun.findFirst({
    where: { id: runId, projectId },
    include: {
      topics: { include: { articles: { include: { evaluations: true } } } },
      recommendations: true,
    },
  });
  if (!run) throw new Error("Калибровочный прогон не найден.");
  const summary = parseJson<Record<string, unknown>>(run.summary, {});
  const lines = [
    `# Калибровка Content Critic: ${run.name}`,
    "",
    `- runId: ${run.id}`,
    `- testRunId: ${run.testRunId}`,
    `- status: ${run.status}`,
    `- topics: ${run.topicsSelected}`,
    `- articles: ${run.topics.reduce((sum, topic) => sum + topic.articles.length, 0)}`,
    "",
    "## Ограничения",
    "",
    "- Выборка мала и предназначена только для внутренней настройки.",
    "- Результаты не являются доказательством авторства.",
    "- Результаты не являются юридической проверкой плагиата.",
    "- Показатели не гарантируют позиции в поиске.",
    "- Рекомендации требуют подтверждения человека и не применяются автоматически к PRODUCTION.",
    "",
    "## Summary",
    "",
    "```json",
    JSON.stringify(summary, null, 2),
    "```",
    "",
    "## Recommendations",
    "",
    ...run.recommendations.map(
      (recommendation) =>
        `- **${recommendation.recommendationType}** ${recommendation.targetRule}: ${recommendation.currentValue} → ${recommendation.suggestedValue} (${recommendation.status}, evidence=${recommendation.evidenceCount}, confidence=${recommendation.confidence})\n  ${recommendation.rationale ?? ""}`,
    ),
    "",
  ];
  const directory = path.join(process.cwd(), "docs", "calibration");
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, `critic-calibration-${run.id}.md`);
  await writeFile(file, lines.join("\n"), "utf8");
  return { file, markdown: lines.join("\n") };
}

export async function exportCalibrationFile(
  runId: string,
  projectId: string,
  format: "json" | "csv",
) {
  const run = await prisma.calibrationRun.findFirst({
    where: { id: runId, projectId },
    include: {
      topics: { include: { articles: { include: { evaluations: true, article: true } } } },
      recommendations: true,
      findingEvaluations: true,
    },
  });
  if (!run) throw new Error("Калибровочный прогон не найден.");
  const reports = await prisma.contentCriticReport.findMany({
    where: { id: { in: run.topics.flatMap((topic) => topic.articles.map((article) => article.criticReportId)).filter(Boolean) as string[] } },
    include: { findings: true, sections: true },
  });
  const reportById = new Map(reports.map((report) => [report.id, report]));
  let content: string;
  let extension: string;
  if (format === "json") {
    content = JSON.stringify(
      {
        run: { id: run.id, name: run.name, status: run.status, testRunId: run.testRunId, summary: parseJson(run.summary, {}) },
        topics: run.topics.map((topic) => ({
          id: topic.id,
          title: topic.title,
          articleType: topic.articleType,
          preferredVariantId: topic.preferredVariantId,
          secondBestVariantId: topic.secondBestVariantId,
          rejectedAll: topic.rejectedAll,
          articles: topic.articles.map((article) => ({
            id: article.id,
            anonymousLabel: article.anonymousLabel,
            variantType: article.variantType,
            expectedProfile: parseJson(article.expectedProfile, {}),
            humanEvaluation: article.evaluations[0] ?? null,
            criticReport: article.criticReportId ? reportById.get(article.criticReportId) ?? null : null,
          })),
        })),
        findingEvaluations: run.findingEvaluations,
        recommendations: run.recommendations,
      },
      null,
      2,
    );
    extension = "json";
  } else {
    const rows = [
      ["topic", "article", "variantType", "humanQuality", "humanOriginality", "humanTemplateRisk", "humanExpert", "humanPractical", "humanCompetitor", "humanVerdict", "criticVerdict", "criticCompleteness"],
    ];
    for (const topic of run.topics) {
      for (const article of topic.articles) {
        const evaluation = article.evaluations[0];
        const report = article.criticReportId ? reportById.get(article.criticReportId) : null;
        rows.push([
          topic.title,
          article.anonymousLabel,
          article.variantType,
          String(evaluation?.overallQuality ?? ""),
          String(evaluation?.originality ?? ""),
          String(evaluation?.templateStyleRisk ?? ""),
          String(evaluation?.expertContribution ?? ""),
          String(evaluation?.practicalValue ?? ""),
          String(evaluation?.competitorAdvantage ?? ""),
          evaluation?.publishDecision ?? "",
          report?.overallVerdict ?? "",
          report?.completeness ?? "",
        ]);
      }
    }
    content = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
    extension = "csv";
  }
  const directory = path.join(process.cwd(), "docs", "calibration");
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, `critic-calibration-${run.id}.${extension}`);
  await writeFile(file, content, "utf8");
  return { file, content };
}

export async function bulkMarkLowCalibrationFindingsNoise(input: {
  runId: string;
  projectId: string;
  reviewer: string;
}) {
  const run = await prisma.calibrationRun.findFirst({ where: { id: input.runId, projectId: input.projectId } });
  if (!run) throw new Error("Калибровочный прогон не найден.");
  const articles = await prisma.calibrationArticle.findMany({
    where: {
      calibrationRunId: run.id,
      criticReportId: { not: null },
      evaluations: { some: {} },
    },
    select: { criticReportId: true },
  });
  const reports = await prisma.contentCriticReport.findMany({
    where: { id: { in: articles.map((article) => article.criticReportId).filter(Boolean) as string[] } },
    include: { findings: { where: { severity: "LOW" } } },
  });
  const findings = reports.flatMap((report) => report.findings);
  let updated = 0;
  for (const finding of findings) {
    await prisma.humanFindingEvaluation.upsert({
      where: {
        criticFindingId_reviewer: { criticFindingId: finding.id, reviewer: input.reviewer },
      },
      create: {
        calibrationRunId: run.id,
        criticFindingId: finding.id,
        testRunId: run.testRunId,
        reviewer: input.reviewer,
        evaluation: "FALSE_POSITIVE",
        severityAssessment: "SHOULD_NOT_EXIST",
        usefulness: "NOISY",
        reason: "Пакетное действие: все LOW отмечены как шум",
        keepRule: false,
        changeRule: true,
        disableRule: true,
        articleTypeDependent: false,
      },
      update: {
        evaluation: "FALSE_POSITIVE",
        severityAssessment: "SHOULD_NOT_EXIST",
        usefulness: "NOISY",
        reason: "Пакетное действие: все LOW отмечены как шум",
      },
    });
    updated += 1;
  }
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "critic_calibration.bulk_low_noise",
    entityType: "calibrationRun",
    entityId: run.id,
    summary: `Пакетно отмечены LOW как шум: ${updated}`,
    details: { runId: run.id, findings: updated },
  }).catch(() => null);
  await syncCalibrationJob(run.id, input.projectId).catch(() => null);
  return { updated };
}

export async function bulkEvaluateCalibrationFindings(input: {
  runId: string;
  projectId: string;
  reviewer: string;
  category: string;
  evaluation: CalibrationFindingEvaluation;
  severityAssessment: CalibrationSeverityAssessment;
  usefulness: CalibrationUsefulness;
  reason?: string | null;
}) {
  const run = await prisma.calibrationRun.findFirst({
    where: { id: input.runId, projectId: input.projectId },
  });
  if (!run) throw new Error("Калибровочный прогон не найден.");
  const articles = await prisma.calibrationArticle.findMany({
    where: {
      calibrationRunId: run.id,
      criticReportId: { not: null },
      evaluations: { some: {} },
    },
    select: { criticReportId: true },
  });
  const reports = await prisma.contentCriticReport.findMany({
    where: {
      id: {
        in: articles
          .map((article) => article.criticReportId)
          .filter(Boolean) as string[],
      },
    },
    include: { findings: { where: { category: input.category } } },
  });
  const findings = reports.flatMap((report) => report.findings);
  let updated = 0;
  for (const finding of findings) {
    await prisma.humanFindingEvaluation.upsert({
      where: {
        criticFindingId_reviewer: {
          criticFindingId: finding.id,
          reviewer: input.reviewer,
        },
      },
      create: {
        calibrationRunId: run.id,
        criticFindingId: finding.id,
        testRunId: run.testRunId,
        reviewer: input.reviewer,
        evaluation: input.evaluation,
        severityAssessment: input.severityAssessment,
        usefulness: input.usefulness,
        reason: input.reason ?? `Пакетная оценка категории ${input.category}`,
        keepRule: input.evaluation === "TRUE_POSITIVE",
        changeRule: input.evaluation !== "TRUE_POSITIVE",
        disableRule: input.evaluation === "FALSE_POSITIVE",
        articleTypeDependent: false,
      },
      update: {
        evaluation: input.evaluation,
        severityAssessment: input.severityAssessment,
        usefulness: input.usefulness,
        reason: input.reason ?? `Пакетная оценка категории ${input.category}`,
        keepRule: input.evaluation === "TRUE_POSITIVE",
        changeRule: input.evaluation !== "TRUE_POSITIVE",
        disableRule: input.evaluation === "FALSE_POSITIVE",
      },
    });
    updated += 1;
  }
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "critic_calibration.bulk_category",
    entityType: "calibrationRun",
    entityId: run.id,
    summary: `Пакетная оценка категории ${input.category}: ${updated}`,
    details: {
      runId: run.id,
      category: input.category,
      evaluation: input.evaluation,
      findings: updated,
    },
  }).catch(() => null);
  await syncCalibrationJob(run.id, input.projectId).catch(() => null);
  return { updated };
}
