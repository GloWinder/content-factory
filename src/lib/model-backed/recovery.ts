import { prisma } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { runModelBackedGeneration } from "@/lib/model-backed/generation-service";
import { normalizeGenerationMode } from "@/lib/model-backed/generation-config";
import { MODEL_BACKED_TASK_TYPES } from "@/lib/model-backed/prompt-registry";
import { normalizeModelEnvironment } from "@/lib/model-routing-service";
import { toArticleConcepts, toFactoryTitles } from "@/lib/model-backed/factory-adapters";
import { uniqueTopicSlug } from "@/lib/slugs";
import {
  buildFactoryStagePlan,
  detectFactoryStageStates,
  FACTORY_STAGE_LABELS,
  FACTORY_STAGE_TASK_TYPES,
  type FactoryStage,
  type FactoryStageArtifactSnapshot,
  type FactoryStagePlan,
} from "@/lib/model-backed/factory-stages";

export const RECOVERY_MAX_CALLS_ENV = "CONTENT_FACTORY_RECOVERY_MAX_CALLS";
export const DEFAULT_RECOVERY_MAX_CALLS = 4;

export type StageRunnerContext = {
  factoryRunId: string;
  projectId: string;
  stage: FactoryStage;
  taskType: string;
  operationId: string;
  environment: string;
};

export type StageRunnerResult = {
  ok: boolean;
  status: string;
  artifact?: string;
  error?: string;
  providerCallAttempted: boolean;
};

export type StageRunner = (context: StageRunnerContext) => Promise<StageRunnerResult>;

export type RecoveryStagePreview = {
  stage: FactoryStage;
  label: string;
  taskType: string;
  artifact: string;
  status: "COMPLETED" | "MISSING";
  artifactPresent: boolean;
  artifactCount: number;
  paidCalls: number;
  /** Может ли стадия быть продолжена автоматически без ручных продуктовых шагов. */
  autoResumable: boolean;
  /** Что мешает продолжить стадию прямо сейчас (preconditions). */
  blockers: string[];
};

export type RecoveryPreview = {
  factoryRunId: string;
  projectId: string;
  status: string;
  generationMode: "FIXTURE" | "MODEL_BACKED";
  channel: string;
  stages: RecoveryStagePreview[];
  completedStages: FactoryStage[];
  remainingStages: FactoryStage[];
  nextStage: FactoryStage | null;
  paidStagesWithoutArtifact: FactoryStage[];
  /**
   * Оплаченные стадии без артефакта, доступные для автозапуска. Именно их resume
   * обязан блокировать, чтобы не повторить оплату. Вычисляется из плана, а не
   * захардкожен пустым.
   */
  wouldReRunPaidStages: FactoryStage[];
  /** Стадии, доступные для автоматического продолжения прямо сейчас. */
  autoResumableStages: FactoryStage[];
  estimatedCalls: number;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedTokens: number;
  estimatedCost: number | null;
  costStatus: "UNKNOWN";
  requiresManualConfirmation: true;
  defaultModelCalls: 0;
  blockers: string[];
};

/** Стадии, которые контур умеет продолжать сам, без ручного продуктового шага. */
const AUTO_RESUMABLE_STAGES: FactoryStage[] = ["TITLES", "CONCEPTS"];

function stagePreconditions(input: {
  stage: FactoryStage;
  selectedTopicId: string | null;
  selectedConceptCount: number;
  selectedTitlePresent: boolean;
  approvedBriefs: number;
}): string[] {
  switch (input.stage) {
    case "TITLES":
      return input.selectedTopicId ? [] : ["Не выбрана тема запуска (selectedTopicId)."];
    case "CONCEPTS":
      return input.selectedTopicId ? [] : ["Не выбрана тема запуска (selectedTopicId)."];
    case "BRIEF":
      return input.selectedConceptCount > 0 && input.selectedTitlePresent
        ? []
        : ["Сначала выберите концепции и заголовок, затем утвердите ТЗ."];
    case "ARTICLE":
      return input.approvedBriefs > 0 ? [] : ["Нужно утверждённое ТЗ (Brief approval) перед черновиком."];
  }
}

export async function buildRecoveryPreview(factoryRunId: string): Promise<RecoveryPreview | null> {
  const run = await prisma.factoryRun.findUnique({ where: { id: factoryRunId } });
  if (!run) return null;

  const variants = await prisma.factoryVariant.findMany({
    where: { factoryRunId: run.id },
    select: { id: true, briefId: true, topicId: true },
  });
  const topicIds = [
    ...new Set([run.selectedTopicId, ...variants.map((variant) => variant.topicId)].filter((value): value is string => Boolean(value))),
  ];
  const briefIds = variants.map((variant) => variant.briefId).filter((value): value is string => Boolean(value));

  const [titles, briefs, articles, traces] = await Promise.all([
    topicIds.length > 0 || run.testRunId
      ? prisma.titleVariant.findMany({
          where: {
            OR: [
              ...(topicIds.length > 0 ? [{ topicId: { in: topicIds } }] : []),
              ...(run.testRunId ? [{ testRunId: run.testRunId }] : []),
            ],
          },
          select: { id: true },
        })
      : Promise.resolve([] as Array<{ id: string }>),
    briefIds.length > 0
      ? prisma.brief.findMany({
          where: { id: { in: briefIds } },
          select: { id: true, approvedAt: true },
        })
      : Promise.resolve([] as Array<{ id: string; approvedAt: Date | null }>),
    prisma.article
      .findMany({ where: { factoryVariant: { factoryRunId: run.id } }, select: { id: true } })
      .catch(() => [] as Array<{ id: string }>),
    prisma.modelCallTrace.findMany({
      where: { testRunId: run.testRunId ?? "__none__" },
      select: { taskType: true, inputTokens: true, outputTokens: true, status: true },
    }),
  ]);

  const relevantBriefs = briefs;
  const concepts = JSON.parse(run.conceptsJson || "[]") as unknown[];
  const selectedConcepts = JSON.parse(run.selectedConceptIdsJson || "[]") as unknown[];

  const paidCallsByTaskType: FactoryStageArtifactSnapshot["paidCallsByTaskType"] = {};
  for (const trace of traces) {
    if (!trace.taskType) continue;
    const key = trace.taskType as keyof typeof paidCallsByTaskType;
    paidCallsByTaskType[key] = (paidCallsByTaskType[key] ?? 0) + 1;
  }

  const snapshot: FactoryStageArtifactSnapshot = {
    titles: titles.length,
    concepts: concepts.length,
    briefs: relevantBriefs.length,
    briefsApproved: relevantBriefs.filter((brief) => brief.approvedAt).length,
    articles: articles.length,
    paidCallsByTaskType,
  };

  const states = detectFactoryStageStates(snapshot);
  const plan: FactoryStagePlan = buildFactoryStagePlan(states);

  const preconditionsFor = (stage: FactoryStage) =>
    stagePreconditions({
      stage,
      selectedTopicId: run.selectedTopicId,
      selectedConceptCount: selectedConcepts.length,
      selectedTitlePresent: Boolean(run.selectedTitleJson),
      approvedBriefs: snapshot.briefsApproved,
    });

  const stages: RecoveryStagePreview[] = plan.states.map((state) => ({
    stage: state.stage,
    label: state.label,
    taskType: state.taskType,
    artifact: state.artifact,
    status: state.status,
    artifactPresent: state.artifactPresent,
    artifactCount: state.artifactCount,
    paidCalls: state.paidCalls,
    autoResumable: AUTO_RESUMABLE_STAGES.includes(state.stage),
    blockers: state.status === "MISSING" ? preconditionsFor(state.stage) : [],
  }));

  // Оценка стоимости следующего продолжения: исторические токены по типу задачи
  // (если есть) как ориентир; денежная стоимость остаётся UNKNOWN.
  const avgByTask = new Map<string, { input: number[]; output: number[] }>();
  for (const trace of traces) {
    if (!trace.taskType) continue;
    const bucket = avgByTask.get(trace.taskType) ?? { input: [], output: [] };
    if (trace.inputTokens != null) bucket.input.push(trace.inputTokens);
    if (trace.outputTokens != null) bucket.output.push(trace.outputTokens);
    avgByTask.set(trace.taskType, bucket);
  }
  const avg = (values: number[]) => (values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : 0);

  const autoResumableStages = plan.remainingStages.filter((stage) => AUTO_RESUMABLE_STAGES.includes(stage));
  // Оплаченные стадии без артефакта, доступные для автозапуска: их resume обязан
  // блокировать (иначе повторит уже оплаченный платный вызов с новым operationId).
  const wouldReRunPaidStages = plan.paidStagesWithoutArtifact.filter((stage) =>
    AUTO_RESUMABLE_STAGES.includes(stage),
  );
  let estimatedInputTokens = 0;
  let estimatedOutputTokens = 0;
  for (const stage of autoResumableStages) {
    const bucket = avgByTask.get(FACTORY_STAGE_TASK_TYPES[stage]);
    if (bucket) {
      estimatedInputTokens += avg(bucket.input);
      estimatedOutputTokens += avg(bucket.output);
    }
  }

  const blockers = [
    ...wouldReRunPaidStages.map((stage) =>
      `${FACTORY_STAGE_LABELS[stage]}: стадия уже оплачена, но артефакт отсутствует — авто-продолжение запрещено, нужно ручное решение (PAID_STAGE_WITHOUT_ARTIFACT).`,
    ),
    ...plan.remainingStages.filter((stage) => !AUTO_RESUMABLE_STAGES.includes(stage)).map((stage) =>
      `${FACTORY_STAGE_LABELS[stage]}: автоматическое продолжение недоступно — нужен ручной продуктовый шаг.`,
    ),
  ];

  return {
    factoryRunId: run.id,
    projectId: run.projectId,
    status: run.status,
    generationMode: normalizeGenerationMode(run.generationMode),
    channel: run.channel,
    stages,
    completedStages: plan.completedStages,
    remainingStages: plan.remainingStages,
    nextStage: plan.nextStage,
    paidStagesWithoutArtifact: plan.paidStagesWithoutArtifact,
    wouldReRunPaidStages,
    autoResumableStages,
    estimatedCalls: autoResumableStages.length,
    estimatedInputTokens,
    estimatedOutputTokens,
    estimatedTokens: estimatedInputTokens + estimatedOutputTokens,
    estimatedCost: null,
    costStatus: "UNKNOWN",
    requiresManualConfirmation: true,
    defaultModelCalls: 0,
    blockers,
  };
}

export type ResumeResult = {
  ok: boolean;
  noop: boolean;
  blocked: boolean;
  reason: string | null;
  executedStages: FactoryStage[];
  skippedCompletedStages: FactoryStage[];
  skippedNotAutoResumable: FactoryStage[];
  /** Оплаченные стадии без артефакта, из-за которых автозапуск был заблокирован. */
  paidStagesBlocked: FactoryStage[];
  failedStages: Array<{ stage: FactoryStage; error: string }>;
  providerCalls: number;
  boundedMaxCalls: number;
  preview: RecoveryPreview;
};

/**
 * Безопасное продолжение с последнего успешно сохранённого этапа.
 *
 * Гарантии:
 * - требует явного `confirm`;
 * - никогда не запускает стадию, у которой уже есть артефакт (ни одного повторного платного шага);
 * - уважает явный bounded limit по числу стадий;
 * - использует детерминированный operationId, поэтому повторный submit той же
 *   стадии отсекается как DUPLICATE_OPERATION в budget-guard;
 * - по умолчанию не делает ни одного вызова, если стадии завершены.
 */
export async function resumeFactoryFromStage(input: {
  factoryRunId: string;
  confirm: boolean;
  boundedMaxCalls?: number;
  stageRunner?: StageRunner;
  environment?: string;
}): Promise<ResumeResult | null> {
  const preview = await buildRecoveryPreview(input.factoryRunId);
  if (!preview) return null;

  const boundedMaxCalls = input.boundedMaxCalls ?? DEFAULT_RECOVERY_MAX_CALLS;
  const base: Omit<ResumeResult, "ok" | "noop" | "blocked" | "reason"> = {
    executedStages: [],
    skippedCompletedStages: preview.completedStages,
    skippedNotAutoResumable: [],
    paidStagesBlocked: [],
    failedStages: [],
    providerCalls: 0,
    boundedMaxCalls,
    preview,
  };

  if (!input.confirm) {
    return { ...base, ok: false, noop: false, blocked: true, reason: "CONFIRMATION_REQUIRED" };
  }

  const targets = preview.remainingStages;
  if (targets.length === 0) {
    return { ...base, ok: true, noop: true, blocked: false, reason: "ALL_STAGES_COMPLETE" };
  }

  const autoTargets = targets.filter((stage) => AUTO_RESUMABLE_STAGES.includes(stage));
  const notAuto = targets.filter((stage) => !AUTO_RESUMABLE_STAGES.includes(stage));
  if (autoTargets.length === 0) {
    return {
      ...base,
      skippedNotAutoResumable: notAuto,
      ok: false,
      noop: false,
      blocked: true,
      reason: "NO_AUTO_RESUMABLE_STAGE",
    };
  }
  // Оплаченная стадия без артефакта не должна автоматически перезапускаться:
  // повторный платный вызов с новым operationId (recovery:* вместо исходного)
  // обошёл бы защиту от дубликатов. Такая стадия требует ручного решения.
  const paidStagesBlocked = autoTargets.filter((stage) => preview.paidStagesWithoutArtifact.includes(stage));
  if (paidStagesBlocked.length > 0) {
    return {
      ...base,
      skippedNotAutoResumable: notAuto,
      paidStagesBlocked,
      ok: false,
      noop: false,
      blocked: true,
      reason: "PAID_STAGE_WITHOUT_ARTIFACT",
    };
  }
  if (autoTargets.length > boundedMaxCalls) {
    return {
      ...base,
      skippedNotAutoResumable: notAuto,
      ok: false,
      noop: false,
      blocked: true,
      reason: "LIMIT_EXCEEDED",
    };
  }

  const runner = input.stageRunner ?? createModelBackedStageRunner();
  const environment = input.environment ?? normalizeModelEnvironment(undefined);
  const executedStages: FactoryStage[] = [];
  const failedStages: Array<{ stage: FactoryStage; error: string }> = [];
  let providerCalls = 0;

  for (const stage of autoTargets) {
    // Идемпотентный guard: стадия с артефактом не запускается повторно.
    const before = await buildRecoveryPreview(input.factoryRunId);
    if (before && before.completedStages.includes(stage)) continue;

    const result = await runner({
      factoryRunId: input.factoryRunId,
      projectId: preview.projectId,
      stage,
      taskType: FACTORY_STAGE_TASK_TYPES[stage],
      operationId: `${input.factoryRunId}:recovery:${stage}`,
      environment,
    });
    if (result.providerCallAttempted) providerCalls += 1;
    if (result.ok) executedStages.push(stage);
    else failedStages.push({ stage, error: result.error ?? result.status });
  }

  await prisma.$transaction((tx) =>
    recordAudit(tx, {
      projectId: preview.projectId,
      action: "model.recovery.resume",
      entityType: "factoryRun",
      entityId: input.factoryRunId,
      summary: `Recovery: выполнено стадий ${executedStages.length}, пропущено завершённых ${preview.completedStages.length}, provider-вызовов ${providerCalls}`,
      details: {
        confirm: input.confirm,
        boundedMaxCalls,
        executedStages,
        skippedCompletedStages: preview.completedStages,
        skippedNotAutoResumable: notAuto,
        failedStages,
        providerCalls,
      },
    }),
  );

  return {
    ...base,
    executedStages,
    skippedNotAutoResumable: notAuto,
    failedStages,
    providerCalls,
    ok: failedStages.length === 0,
    noop: false,
    blocked: false,
    reason: failedStages.length === 0 ? "RESUMED" : "PARTIAL",
  };
}

/**
 * Штатный runner: продолжает только самодостаточные стадии (TITLES, CONCEPTS),
 * которые меняют лишь FactoryRun. Стадии BRIEF/ARTICLE требуют ручных
 * продуктовых шагов (выбор концепций, утверждение ТЗ) и здесь не автоматизируются.
 * Реальный provider-вызов делает runModelBackedGeneration, который сам
 * соблюдает opt-in, бюджет и hard output cap.
 */
export function createModelBackedStageRunner(): StageRunner {
  return async (context) => {
    const run = await prisma.factoryRun.findUnique({ where: { id: context.factoryRunId } });
    if (!run) return { ok: false, status: "RUN_NOT_FOUND", error: "FactoryRun не найден.", providerCallAttempted: false };
    if (context.stage !== "TITLES" && context.stage !== "CONCEPTS") {
      return { ok: false, status: "MANUAL_STAGE_REQUIRED", error: "Стадия требует ручного продуктового шага.", providerCallAttempted: false };
    }
    if (!run.selectedTopicId) {
      return { ok: false, status: "SELECTED_TOPIC_REQUIRED", error: "Не выбрана тема запуска.", providerCallAttempted: false };
    }
    const topic = await prisma.topic.findFirst({ where: { id: run.selectedTopicId, projectId: run.projectId } });
    if (!topic) return { ok: false, status: "TOPIC_NOT_FOUND", error: "Тема запуска не найдена.", providerCallAttempted: false };
    const selected = run.selectedOpportunityJson
      ? (JSON.parse(run.selectedOpportunityJson) as { audience?: string; pain?: string; need?: string })
      : null;
    const audience = run.targetAudienceOverride || selected?.audience || topic.segment || "Аудитория проекта уточняется";
    const pain = selected?.pain || "Проблема аудитории требует уточнения";
    const need = selected?.need || "Получить понятный ответ и следующий шаг";

    if (context.stage === "TITLES") {
      const generated = await runModelBackedGeneration({
        projectId: run.projectId,
        environment: context.environment,
        taskType: MODEL_BACKED_TASK_TYPES.FACTORY_TITLES,
        variables: { topic: topic.title, audience, pain, need, goal: run.primaryGoal, channel: run.channel },
        factoryRunId: run.id,
        testRunId: run.testRunId,
        operationId: context.operationId,
      });
      if (!generated.ok) {
        return {
          ok: false,
          status: generated.meta.status,
          error: generated.meta.error ?? generated.meta.status,
          // Реальный вызов происходит только когда резервация бюджета прошла
          // (ALLOW). DUPLICATE_OPERATION / BLOCKED / отключение — это отказ до вызова.
          providerCallAttempted: generated.meta.budget?.status === "ALLOW",
        };
      }
      const titles = toFactoryTitles(generated.data, { targetAudience: audience });
      const existing = await prisma.titleVariant.findMany({ where: { topicId: topic.id }, select: { title: true } });
      const known = new Set(existing.map((item) => item.title.toLocaleLowerCase("ru-RU")));
      for (const title of titles.filter((item) => !known.has(item.text.toLocaleLowerCase("ru-RU")))) {
        await prisma.titleVariant.create({
          data: {
            projectId: run.projectId,
            topicId: topic.id,
            title: title.text,
            slug: await uniqueTopicSlug(run.projectId, title.text),
            angle: title.titleType,
            rationale: title.explanation,
            source: "MODEL_BACKED",
            status: "PROPOSED",
            generationReason: "FACTORY_MODEL_BACKED",
            testRunId: run.testRunId,
          },
        });
      }
      await prisma.factoryRun.update({
        where: { id: run.id },
        data: {
          titlesJson: JSON.stringify([{ topicId: topic.id, titles }]),
          selectedTitleJson: run.selectedTitleJson ?? JSON.stringify(titles[0]),
          status: "TITLES_READY",
          modelGenerationJson: JSON.stringify({ stage: "TITLES", ...(generated.meta as object) }),
        },
      });
      return { ok: true, status: "OK", artifact: `${titles.length} заголовков`, providerCallAttempted: true };
    }

    // CONCEPTS
    const generated = await runModelBackedGeneration({
      projectId: run.projectId,
      environment: context.environment,
      taskType: MODEL_BACKED_TASK_TYPES.FACTORY_CONCEPTS,
      variables: { topic: topic.title, audience, pain, need, gaps: topic.gap ?? "", goal: run.primaryGoal, channel: run.channel },
      factoryRunId: run.id,
      testRunId: run.testRunId,
      operationId: context.operationId,
    });
    if (!generated.ok) {
      return {
        ok: false,
        status: generated.meta.status,
        error: generated.meta.error ?? generated.meta.status,
        providerCallAttempted: generated.meta.budget?.status === "ALLOW",
      };
    }
    const concepts = toArticleConcepts(generated.data, {
      topic: topic.title,
      audience,
      channel: run.channel as "DZEN" | "OWN_WEBSITE",
      primaryGoal: run.primaryGoal as never,
    });
    await prisma.factoryRun.update({
      where: { id: run.id },
      data: {
        conceptsJson: JSON.stringify(concepts),
        selectedConceptIdsJson: "[]",
        status: "CONCEPTS_READY",
        modelGenerationJson: JSON.stringify({ stage: "CONCEPTS", ...(generated.meta as object) }),
      },
    });
    return { ok: true, status: "OK", artifact: `${concepts.length} концепций`, providerCallAttempted: true };
  };
}
