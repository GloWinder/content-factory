import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import { recordAudit, recordStatusChange } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { startCriticReview } from "@/lib/content-critic-service";
import {
  BENCHMARK_MUTATION_TYPES,
  MUTATION_DEFINITIONS,
  benchmarkStageIndex,
  freezeVerdict,
  severityInRange,
  type BenchmarkMutationType,
} from "@/lib/benchmark-types";
import {
  buildBenchmarkTopics,
  createMutation,
  seededShuffle,
  type BenchmarkInputPackage,
} from "@/lib/benchmark-generator";
import {
  fixtureWriterMarkdown,
  mockCriticFindings,
} from "@/lib/benchmark-fixtures";
import {
  callOpenAICompatibleDetailed,
  isModelConfigured,
  listBenchmarkModels,
  modelConfigurationStatus,
} from "@/lib/model-configuration";
import {
  buildStaticPrefix,
  hashText,
  recordModelCallTrace,
} from "@/lib/token-efficiency-service";
import { estimateTokensFromText } from "@/lib/token-efficiency-types";
import {
  captureArticleDecision,
  captureTopicSelection,
  requestPreferenceAnalysis,
} from "@/lib/preference-service";

function json(value: unknown, max = 80_000): string {
  return JSON.stringify(value).slice(0, max);
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9а-яё]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function ratio(numerator: number, denominator: number): number | null {
  return denominator > 0 ? numerator / denominator : null;
}

function round(value: number | null, digits = 3): number | null {
  return value === null ? null : Number(value.toFixed(digits));
}

function labelsFor(count: number): string[] {
  return "ABCDEFGH".slice(0, Math.max(1, Math.min(8, count))).split("");
}

const CATEGORY_ALIASES: Record<string, string[]> = {
  NO_ADDITIONAL_VALUE: [
    "NO_ADDITIONAL_VALUE",
    "ABSTRACT_EXAMPLE",
    "MISSING_PRACTICAL_STEPS",
  ],
  TEMPLATE_TRANSITION: [
    "TEMPLATE_TRANSITION",
    "TEMPLATE_INTRO",
    "TEMPLATE_CONCLUSION",
  ],
  INTERNAL_DUPLICATION: ["INTERNAL_DUPLICATION", "TEXTUAL_SIMILARITY"],
  STRUCTURAL_SIMILARITY: ["STRUCTURAL_SIMILARITY", "ARGUMENT_SIMILARITY"],
  DERIVATIVE_PARAPHRASE: ["DERIVATIVE_PARAPHRASE", "SOURCE_DERIVATION"],
  UNSUPPORTED_CLAIM: ["UNSUPPORTED_CLAIM", "OVERCONFIDENT"],
  EXPERT_DATA_NOT_REAL: ["EXPERT_DATA_NOT_REAL", "EXPERT_CONTRIBUTION_WEAK"],
};

function tokenSet(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .split(" ")
      .filter((word) => word.length > 3),
  );
}

function tokenOverlap(left: string, right: string): number {
  const a = tokenSet(left);
  const b = tokenSet(right);
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  for (const word of a) if (b.has(word)) intersection += 1;
  return intersection / Math.min(a.size, b.size);
}

function categoryMatchScore(expected: string, actual: string) {
  if (expected === actual) return 0.6;
  if ((CATEGORY_ALIASES[expected] ?? []).includes(actual)) return 0.35;
  return 0;
}

function blockMatchScore(
  defect: { blockId: string | null; startOffset: number | null; endOffset: number | null },
  finding: { blockId: string | null; startOffset: number | null; endOffset: number | null },
) {
  if (defect.blockId && finding.blockId && defect.blockId === finding.blockId) return 0.2;
  if (
    defect.startOffset !== null &&
    defect.endOffset !== null &&
    finding.startOffset !== null &&
    finding.endOffset !== null
  ) {
    const overlap = Math.max(
      0,
      Math.min(defect.endOffset, finding.endOffset) -
        Math.max(defect.startOffset, finding.startOffset),
    );
    const length = Math.max(1, defect.endOffset - defect.startOffset);
    return Math.min(0.2, (overlap / length) * 0.2);
  }
  return 0.1;
}

function evidenceMatchScore(defectText: string | null, finding: {
  title: string;
  description: string | null;
  evidence: string | null;
}) {
  if (!defectText) return 0.1;
  const overlap = tokenOverlap(
    defectText,
    `${finding.title} ${finding.description ?? ""} ${finding.evidence ?? ""}`,
  );
  if (overlap >= 0.25) return 0.2;
  if (overlap >= 0.1) return 0.1;
  return 0;
}

export async function ensureBenchmarkModelSlots(projectId: string) {
  return listBenchmarkModels(projectId);
}

export async function createBenchmarkRun(input: {
  projectId: string;
  name: string;
  description?: string | null;
  topicsRequested?: number;
  topicsSelected?: number;
  createdBy?: string;
}) {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: input.projectId } });
  if (project.environment !== "TEST") {
    throw new Error("Critic Ground Truth Benchmark доступен только в TEST.");
  }
  if (!project.activeTestRunId) {
    throw new Error("Нужен активный TestRun: все benchmark-сущности должны иметь testRunId.");
  }
  const topicsRequested = Math.max(3, Math.min(10, input.topicsRequested ?? 10));
  const topicsSelected = Math.max(1, Math.min(10, input.topicsSelected ?? 5));
  const [writerModels, criticModels] = await Promise.all([
    listBenchmarkModels(input.projectId, "WRITER"),
    listBenchmarkModels(input.projectId, "CRITIC"),
  ]);
  const configuredWriters = writerModels.filter((model) => isModelConfigured(model));
  const configuredCritics = criticModels.filter((model) => isModelConfigured(model));
  const approximateCalls = {
    writerCalls: topicsSelected * configuredWriters.length,
    criticCalls: topicsSelected * BENCHMARK_MUTATION_TYPES.length * configuredCritics.length,
    configuredWriters: configuredWriters.length,
    configuredCritics: configuredCritics.length,
  };
  const research = await buildBenchmarkTopics(input.projectId, topicsRequested);
  const run = await prisma.$transaction(async (tx) => {
    const created = await tx.benchmarkRun.create({
      data: {
        projectId: input.projectId,
        testRunId: project.activeTestRunId!,
        name: input.name,
        description: input.description ?? null,
        status: "topic-selection",
        topicsRequested,
        topicsSelected,
        configuration: json({
          approximateCalls,
          writerModelSlots: writerModels.map((model) => ({
            id: model.id,
            name: model.name,
            slot: model.slot,
            modelId: model.modelId,
            status: modelConfigurationStatus(model).status,
          })),
          criticModelSlots: criticModels.map((model) => ({
            id: model.id,
            name: model.name,
            slot: model.slot,
            modelId: model.modelId,
            status: modelConfigurationStatus(model).status,
          })),
          safety: {
            environment: "TEST",
            productionReady: false,
            cmsDraft: false,
            publish: false,
            productionThresholdsChanged: false,
          },
        }),
        createdBy: input.createdBy ?? "local-user",
        startedAt: new Date(),
      },
    });
    await tx.benchmarkTopic.createMany({
      data: research.topics.map((topic) => ({
        benchmarkRunId: created.id,
        testRunId: created.testRunId,
        title: topic.title,
        articleType: topic.articleType,
        audience: topic.audience,
        pain: topic.painPoint,
        need: topic.audienceNeed,
        primaryQuery: topic.primaryQuery,
        intent: topic.searchIntent,
        reason: topic.reason,
        sourceType: topic.sourceType,
        researchCompleteness: topic.researchCompleteness,
        sourceDataJson: topic.sourceDataJson,
        inputPackageJson: topic.inputPackageJson,
        selectionStatus: "proposed",
      })),
    });
    await tx.job.create({
      data: {
        projectId: input.projectId,
        type: "benchmark-run",
        status: "waiting-user",
        title: `Benchmark: выбрать темы — ${created.name}`,
        payload: json({ benchmarkRunId: created.id }),
        relatedType: "benchmarkRun",
        relatedId: created.id,
        currentStage: "Выбор тем",
        waitingFor: "BENCHMARK_TOPIC_SELECTION",
        testRunId: created.testRunId,
      },
    });
    await recordStatusChange(tx, {
      projectId: input.projectId,
      entityType: "benchmarkRun",
      entityId: created.id,
      toStatus: "topic-selection",
      note: "Создан Critic Ground Truth Benchmark",
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      action: "critic_benchmark.create",
      entityType: "benchmarkRun",
      entityId: created.id,
      summary: `Создан benchmark «${created.name}»`,
      details: { testRunId: created.testRunId, topics: research.topics.length },
    });
    return created;
  });
  return { run, topics: research.topics, approximateCalls };
}

export async function refreshBenchmarkModelSnapshots(projectId: string) {
  const runs = await prisma.benchmarkRun.findMany({
    where: {
      projectId,
      status: { in: ["topic-selection", "writer-arena"] },
    },
    select: { id: true, topicsSelected: true, configuration: true },
  });
  const [writerModels, criticModels] = await Promise.all([
    listBenchmarkModels(projectId, "WRITER"),
    listBenchmarkModels(projectId, "CRITIC"),
  ]);
  const configuredWriters = writerModels.filter((model) => isModelConfigured(model));
  const configuredCritics = criticModels.filter((model) => isModelConfigured(model));
  for (const run of runs) {
    const existing = parseJson<Record<string, unknown>>(run.configuration, {});
    const selectedWriterModelIds = Array.isArray(existing.selectedWriterModelIds)
      ? existing.selectedWriterModelIds.filter((id): id is string => typeof id === "string")
      : [];
    const effectiveConfiguredWriters = selectedWriterModelIds.length
      ? configuredWriters.filter((model) => selectedWriterModelIds.includes(model.id))
      : configuredWriters;
    const selectedCriticModelIds = Array.isArray(existing.selectedCriticModelIds)
      ? existing.selectedCriticModelIds.filter((id): id is string => typeof id === "string")
      : [];
    const effectiveConfiguredCritics = selectedCriticModelIds.length
      ? configuredCritics.filter((model) => selectedCriticModelIds.includes(model.id))
      : configuredCritics;
    await prisma.benchmarkRun.update({
      where: { id: run.id },
      data: {
        configuration: json({
          ...existing,
          writerModelSlots: writerModels.map((model) => ({
            id: model.id,
            name: model.name,
            slot: model.slot,
            modelId: model.modelId,
            status: modelConfigurationStatus(model).status,
            selected: selectedWriterModelIds.length
              ? selectedWriterModelIds.includes(model.id)
              : true,
          })),
          criticModelSlots: criticModels.map((model) => ({
            id: model.id,
            name: model.name,
            slot: model.slot,
            modelId: model.modelId,
            status: modelConfigurationStatus(model).status,
            selected: selectedCriticModelIds.length
              ? selectedCriticModelIds.includes(model.id)
              : true,
          })),
          approximateCalls: {
            writerCalls: run.topicsSelected * effectiveConfiguredWriters.length,
            criticCalls:
              run.topicsSelected * BENCHMARK_MUTATION_TYPES.length * effectiveConfiguredCritics.length,
            configuredWriters: effectiveConfiguredWriters.length,
            configuredCritics: effectiveConfiguredCritics.length,
          },
        }),
      },
    });
  }
  return runs.length;
}

export async function setBenchmarkWriterSelection(input: {
  runId: string;
  projectId: string;
  modelIds: string[];
  expectedStatus?: string;
}) {
  const run = await prisma.benchmarkRun.findFirst({
    where: { id: input.runId, projectId: input.projectId },
  });
  if (!run) throw new Error("Benchmark run не найден.");
  if (input.expectedStatus && run.status !== input.expectedStatus) {
    throw new Error(`Статус benchmark изменился: ожидался ${input.expectedStatus}, сейчас ${run.status}.`);
  }
  if (run.status !== "topic-selection") {
    throw new Error("Выбор writer-моделей доступен только на этапе topic-selection.");
  }
  const modelIds = [...new Set(input.modelIds.filter(Boolean))];
  if (!modelIds.length) throw new Error("Выберите хотя бы одну writer-модель.");
  const models = await prisma.modelConfiguration.findMany({
    where: {
      id: { in: modelIds },
      projectId: input.projectId,
      role: { in: ["WRITER", "BOTH"] },
      enabled: true,
    },
  });
  if (models.length !== modelIds.length) {
    throw new Error("Одна или несколько выбранных моделей не найдены или отключены.");
  }
  const notConfigured = models.filter((model) => !isModelConfigured(model));
  if (notConfigured.length) {
    throw new Error(
      `Не настроены: ${notConfigured.map((model) => model.name).join(", ")}.`,
    );
  }
  const existing = parseJson<Record<string, unknown>>(run.configuration, {});
  const updated = await prisma.benchmarkRun.update({
    where: { id: run.id },
    data: {
      configuration: json({
        ...existing,
        selectedWriterModelIds: models.map((model) => model.id),
        writerSelectionUpdatedAt: new Date().toISOString(),
      }),
    },
  });
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "critic_benchmark.writer_selection",
    entityType: "benchmarkRun",
    entityId: run.id,
    summary: `Writer Arena: выбрано моделей ${models.length}`,
    details: {
      runId: run.id,
      models: models.map((model) => ({ id: model.id, name: model.name, modelId: model.modelId })),
    },
  }).catch(() => null);
  return { run: updated, models };
}

export async function updateBenchmarkTopic(input: {
  runId: string;
  projectId: string;
  topicId: string;
  selectionStatus?: "proposed" | "selected" | "rejected";
  title?: string;
  reason?: string | null;
  expectedStatus?: string;
}) {
  const run = await prisma.benchmarkRun.findFirst({
    where: { id: input.runId, projectId: input.projectId },
  });
  if (!run) throw new Error("Benchmark run не найден.");
  if (input.expectedStatus && run.status !== input.expectedStatus) {
    throw new Error(`Статус benchmark изменился: ожидался ${input.expectedStatus}, сейчас ${run.status}.`);
  }
  if (run.status !== "topic-selection") {
    throw new Error("Редактировать темы можно только на этапе topic-selection.");
  }
  const topic = await prisma.benchmarkTopic.findFirst({
    where: { id: input.topicId, benchmarkRunId: run.id },
  });
  if (!topic) throw new Error("Тема benchmark не найдена.");
  const updated = await prisma.benchmarkTopic.update({
    where: { id: topic.id },
    data: {
      ...(input.selectionStatus ? { selectionStatus: input.selectionStatus } : {}),
      ...(input.title ? { title: input.title.slice(0, 500) } : {}),
      ...(input.reason !== undefined ? { selectionReason: input.reason } : {}),
    },
  });
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "critic_benchmark.topic.update",
    entityType: "benchmarkTopic",
    entityId: updated.id,
    summary: `Изменена тема benchmark: ${updated.title}`,
    details: { runId: run.id, status: updated.selectionStatus },
  }).catch(() => null);
  if (input.selectionStatus === "selected" || input.selectionStatus === "rejected") {
    const [project, rejectedTopics] = await Promise.all([
      prisma.project.findUnique({ where: { id: input.projectId }, select: { environment: true } }),
      prisma.benchmarkTopic.findMany({
        where: {
          benchmarkRunId: run.id,
          id: { not: updated.id },
          selectionStatus: "rejected",
        },
        select: { id: true },
      }),
    ]);
    await captureTopicSelection({
      projectId: input.projectId,
      environment: project?.environment ?? "TEST",
      testRunId: run.testRunId,
      runId: run.id,
      topicId: updated.id,
      topicTitle: updated.title,
      selectionStatus: input.selectionStatus,
      actorId: "local-user",
      reason: input.reason ?? updated.selectionReason,
      taskType: "TOPIC_DISCOVERY",
      rejectedTopicIds: input.selectionStatus === "selected" ? rejectedTopics.map((topic) => topic.id) : [],
      metadata: {
        articleType: updated.articleType,
        audience: updated.audience,
        pain: updated.pain,
        need: updated.need,
      },
    }).catch(() => null);
  }
  return updated;
}

async function createBenchmarkArticle(input: {
  projectId: string;
  testRunId: string;
  title: string;
  slug: string;
  markdown: string;
  topicId?: string | null;
}) {
  const article = await prisma.article.upsert({
    where: { projectId_slug: { projectId: input.projectId, slug: input.slug } },
    update: {
      title: input.title,
      markdown: input.markdown,
      status: "benchmark",
      testRunId: input.testRunId,
    },
    create: {
      projectId: input.projectId,
      topicId: input.topicId ?? null,
      title: input.title,
      slug: input.slug,
      markdown: input.markdown,
      status: "benchmark",
      author: "Critic Ground Truth Benchmark",
      productionReady: false,
      testRunId: input.testRunId,
    },
  });
  const version = await prisma.articleVersion.upsert({
    where: { articleId_version: { articleId: article.id, version: 1 } },
    update: {
      title: article.title,
      markdown: input.markdown,
      status: article.status,
      changeNote: "Benchmark fixture",
    },
    create: {
      articleId: article.id,
      version: 1,
      title: article.title,
      markdown: input.markdown,
      status: article.status,
      changeNote: "Benchmark fixture",
    },
  });
  return { article, version };
}

export async function generateWriterArena(input: {
  runId: string;
  projectId: string;
  expectedStatus?: string;
}) {
  const run = await prisma.benchmarkRun.findFirst({
    where: { id: input.runId, projectId: input.projectId },
    include: { topics: { where: { selectionStatus: "selected" }, orderBy: { createdAt: "asc" } } },
  });
  if (!run) throw new Error("Benchmark run не найден.");
  if (input.expectedStatus && run.status !== input.expectedStatus) {
    throw new Error(`Статус benchmark изменился: ожидался ${input.expectedStatus}, сейчас ${run.status}.`);
  }
  if (run.status !== "topic-selection") throw new Error("Writer Arena доступен после выбора тем.");
  if (!run.topics.length) throw new Error("Не выбрано ни одной темы.");
  if (run.topics.length > run.topicsSelected) {
    throw new Error(`Выбрано тем больше лимита: ${run.topics.length} из ${run.topicsSelected}.`);
  }
  const allWriterModels = (await listBenchmarkModels(input.projectId, "WRITER")).filter(
    (model) => model.enabled,
  );
  const rawSelectedWriterModelIds = parseJson<{
    selectedWriterModelIds?: unknown;
  }>(run.configuration, {}).selectedWriterModelIds;
  const selectedWriterModelIds = Array.isArray(rawSelectedWriterModelIds)
    ? rawSelectedWriterModelIds.filter((id): id is string => typeof id === "string")
    : [];
  const writerModels = selectedWriterModelIds.length
    ? allWriterModels.filter((model) => selectedWriterModelIds.includes(model.id))
    : allWriterModels;
  if (!writerModels.length) throw new Error("Нет настроенных writer slots.");
  if (
    selectedWriterModelIds.length &&
    writerModels.length !== selectedWriterModelIds.length
  ) {
    throw new Error("Не все выбранные writer-модели доступны и включены.");
  }
  if (!writerModels.some((model) => isModelConfigured(model))) {
    throw new Error(
      "Нет CONFIGURED writer models. Настройте ModelConfiguration перед запуском Writer Arena.",
    );
  }
  const errors: string[] = [];
  let created = 0;
  for (const topic of run.topics) {
    const ordered = seededShuffle(writerModels, `${run.id}:${topic.id}:writers`);
    const labels = labelsFor(ordered.length);
    for (const [index, model] of ordered.entries()) {
      const status = modelConfigurationStatus(model);
      const variantData = {
        benchmarkRunId: run.id,
        benchmarkTopicId: topic.id,
        testRunId: run.testRunId,
        modelConfigurationId: model.id,
        modelNameSnapshot: model.name,
        modelSlotSnapshot: model.slot,
        providerSnapshot: model.provider,
        blindLabel: labels[index] ?? `V${index + 1}`,
        randomizedOrder: index + 1,
        inputPackageHash: String(topic.inputPackageJson?.length ?? 0),
        generatorMode: model.provider,
        status: status.status === "CONFIGURED" ? "pending" : "NOT_CONFIGURED",
        errorMessage: status.reason,
      };
      const variant = await prisma.writerArenaVariant.upsert({
        where: {
          id: (
            await prisma.writerArenaVariant.findFirst({
              where: {
                benchmarkRunId: run.id,
                benchmarkTopicId: topic.id,
                modelConfigurationId: model.id,
              },
              select: { id: true },
            })
          )?.id ?? "__none__",
        },
        update: variantData,
        create: variantData,
      });
      if (status.status !== "CONFIGURED") continue;
      const inputPackage = parseJson<BenchmarkInputPackage>(topic.inputPackageJson, {
        projectContext: {
          product: "",
          audience: "",
          pain: "",
          need: "",
          direction: "",
          gap: "",
          mainQuery: "",
        },
        audience: topic.audience ?? "",
        pain: topic.pain ?? "",
        need: topic.need ?? "",
        wordstat: [],
        serp: [],
        competitors: [],
        brief: {
          outline: "",
          practicalMaterials: "",
          informationGap: "",
          mainQuery: topic.primaryQuery ?? "",
        },
        expertData: { kind: "NONE", answers: 0 },
        sources: [],
        researchCompleteness: topic.researchCompleteness,
      });
      try {
        let markdown: string;
        let generatorMode: string;
        if (model.provider === "mock") {
          markdown = fixtureWriterMarkdown({
            title: topic.title,
            audience: inputPackage.audience,
            pain: inputPackage.pain,
            need: inputPackage.need,
            mainQuery: inputPackage.brief.mainQuery,
            modelSlot: model.slot,
            modelName: model.name,
          });
          generatorMode = "mock";
        } else if (model.provider === "openai-compatible" || model.provider === "opencode-go") {
          const writerSystem =
            "Ты writer в TEST-бенчмарке. Напиши полезную статью на русском в Markdown. Не выдумывай реальные кейсы, факты и источники. Верни только текст статьи.";
          const writerUser = `Input package (одинаков для всех writer models):\n${JSON.stringify(inputPackage, null, 2)}\n\nТема: ${topic.title}\nФормат: ${topic.intent ?? "informational"}.`;
          const detailed = await callOpenAICompatibleDetailed(model, [
            { role: "system", content: writerSystem },
            { role: "user", content: writerUser },
          ], { sessionId: `cf-bench-writer-${run.id}-${topic.id}-${model.slot}` });
          markdown = detailed.content;
          await recordModelCallTrace(
            {
              projectId: input.projectId,
              environment: "TEST",
              testRunId: run.testRunId,
              jobId: null,
              agentId: "article-writer",
              taskType: "ARTICLE_WRITING",
              modelRole: "WRITER_MODEL",
              requestedModelId: model.modelId,
              actualResponseModel: detailed.actualResponseModel,
              promptHash: hashText(buildStaticPrefix({ systemInstruction: writerSystem, agentInstruction: writerUser })),
              staticPrefixHash: hashText(buildStaticPrefix({ systemInstruction: writerSystem, agentInstruction: "" })),
              dynamicContextHash: hashText(writerUser),
              responseHash: detailed.content,
              cacheEligible: false,
              cacheReported: detailed.usage?.cached !== null && detailed.usage?.cached !== undefined,
              cachedInputTokens: detailed.usage?.cached ?? null,
              inputTokens: detailed.usage?.prompt ?? null,
              outputTokens: detailed.usage?.completion ?? null,
              reasoningTokens: detailed.usage?.reasoning ?? null,
              totalTokens: detailed.usage?.total ?? null,
              listCost: detailed.usage?.listCost ?? null,
              goAllowanceCost: detailed.usage?.allowance ?? null,
              billingSource: detailed.usage?.billingSource ?? null,
              latencyMs: detailed.latencyMs,
              status: "PASS",
              finishReason: detailed.finishReason,
            },
            [
              {
                contextItemType: "SYSTEM_INSTRUCTION",
                sourceEntityType: "benchmarkWriter",
                sourceEntityId: model.id,
                tokenEstimate: estimateTokensFromText(writerSystem),
                required: true,
                selectedReason: "Стабильная writer-инструкция.",
                contentHash: writerSystem,
                orderIndex: 0,
                cacheable: true,
              },
              {
                contextItemType: "TOPIC_CONTEXT",
                sourceEntityType: "benchmarkTopic",
                sourceEntityId: topic.id,
                tokenEstimate: estimateTokensFromText(writerUser),
                required: true,
                selectedReason: "Input package темы.",
                contentHash: writerUser,
                orderIndex: 1,
                cacheable: false,
              },
            ],
          );
          generatorMode = "openai-compatible";
        } else {
          continue;
        }
        const articleSlug = `bench-${run.id}-${topic.id}-${slug(model.slot)}`;
        const { article, version } = await createBenchmarkArticle({
          projectId: input.projectId,
          testRunId: run.testRunId,
          title: `${topic.title} — benchmark ${variant.blindLabel}`,
          slug: articleSlug,
          markdown,
        });
        await prisma.writerArenaVariant.update({
          where: { id: variant.id },
          data: {
            status: "generated",
            generatorMode,
            articleId: article.id,
            articleVersionId: version.id,
            errorMessage: null,
          },
        });
        created += 1;
      } catch (error) {
        errors.push(
          `${topic.title} / ${model.name}: ${error instanceof Error ? error.message : String(error)}`,
        );
        await prisma.writerArenaVariant.update({
          where: { id: variant.id },
          data: {
            status: "failed",
            errorMessage: error instanceof Error ? error.message : String(error),
          },
        });
      }
    }
  }
  const updated = await prisma.benchmarkRun.update({
    where: { id: run.id },
    data: {
      status: "writer-arena",
      errorMessage: errors.length ? errors.join("\n").slice(0, 5000) : null,
    },
  });
  await prisma.job.updateMany({
    where: { projectId: input.projectId, relatedType: "benchmarkRun", relatedId: run.id },
    data: {
      status: "waiting-user",
      waitingFor: "BENCHMARK_WRITER_REVIEW",
      currentStage: "Оценка Writer Arena",
      progress: 15,
    },
  });
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "critic_benchmark.writer_arena",
    entityType: "benchmarkRun",
    entityId: run.id,
    summary: `Создано writer variants: ${created}`,
    details: { runId: run.id, errors: errors.length },
  }).catch(() => null);
  return { run: updated, created, errors };
}

export async function saveWriterEvaluation(input: {
  runId: string;
  projectId: string;
  writerVariantId: string;
  reviewer?: string;
  overallQuality: number;
  usefulness: number;
  naturalness: number;
  specificity: number;
  practicality: number;
  water: number;
  wouldRead: boolean;
  wouldPublishAfterEditing: boolean;
  rank?: number | null;
  comments?: string | null;
}) {
  const variant = await prisma.writerArenaVariant.findFirst({
    where: {
      id: input.writerVariantId,
      benchmarkRunId: input.runId,
      run: { projectId: input.projectId },
    },
  });
  if (!variant) throw new Error("Writer variant не найден.");
  const reviewer = input.reviewer ?? "local-user";
  const evaluationData = {
    overallQuality: input.overallQuality,
    usefulness: input.usefulness,
    naturalness: input.naturalness,
    specificity: input.specificity,
    practicality: input.practicality,
    water: input.water,
    wouldRead: input.wouldRead,
    wouldPublishAfterEditing: input.wouldPublishAfterEditing,
    rank: input.rank ?? null,
    comments: input.comments ?? null,
  };
  const payload = {
    ...evaluationData,
    at: new Date().toISOString(),
  };
  const existing = await prisma.writerHumanEvaluation.findUnique({
    where: {
      writerVariantId_reviewer: {
        writerVariantId: input.writerVariantId,
        reviewer,
      },
    },
  });
  const evaluation = existing
    ? await prisma.writerHumanEvaluation.update({
        where: { id: existing.id },
        data: {
          ...evaluationData,
          revisedJson: json(payload),
          revealedAt: existing.revealedAt ?? new Date(),
        },
      })
    : await prisma.writerHumanEvaluation.create({
        data: {
          benchmarkRunId: input.runId,
          writerVariantId: input.writerVariantId,
          testRunId: variant.testRunId,
          reviewer,
          ...evaluationData,
          initialJson: json(payload),
          revealedAt: new Date(),
        },
      });
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "critic_benchmark.writer_evaluated",
    entityType: "writerHumanEvaluation",
    entityId: evaluation.id,
    summary: `Оценён writer variant ${variant.blindLabel}`,
    details: { runId: input.runId, variantId: variant.id, rank: input.rank ?? null },
  }).catch(() => null);
  if (input.rank === 1 && variant.articleId) {
    const [project, alternatives, latestVersion] = await Promise.all([
      prisma.project.findUnique({ where: { id: input.projectId }, select: { environment: true } }),
      prisma.writerArenaVariant.findMany({
        where: {
          benchmarkRunId: input.runId,
          benchmarkTopicId: variant.benchmarkTopicId,
          id: { not: variant.id },
          status: "generated",
        },
        select: { id: true },
      }),
      prisma.articleVersion.findFirst({
        where: { articleId: variant.articleId },
        orderBy: { version: "desc" },
        select: { id: true },
      }),
    ]);
    await captureArticleDecision({
      projectId: input.projectId,
      environment: project?.environment ?? "TEST",
      testRunId: variant.testRunId,
      eventType: "ARTICLE_PREFERRED",
      articleId: variant.articleId,
      articleVersionId: latestVersion?.id ?? null,
      actorId: reviewer,
      reason: input.comments ?? Object.keys(payload).join(","),
      comparisonGroupId: `${input.runId}:${variant.benchmarkTopicId}`,
      selectedCandidateId: variant.id,
      rejectedCandidateIds: alternatives.map((item) => item.id),
      modelConfigurationId: variant.modelConfigurationId,
      metadata: {
        title: variant.modelNameSnapshot,
        benchmarkRunId: input.runId,
        benchmarkTopicId: variant.benchmarkTopicId,
        rank: input.rank,
        humanScores: evaluationData,
      },
      dedupeKey: `writer-evaluation:${input.runId}:${variant.id}:rank1`,
    }).catch(() => null);
  }
  return evaluation;
}

export async function approveGoldArticle(input: {
  runId: string;
  projectId: string;
  benchmarkTopicId: string;
  writerVariantId: string;
  editedMarkdown?: string | null;
  note?: string | null;
  expectedStatus?: string;
}) {
  const run = await prisma.benchmarkRun.findFirst({
    where: { id: input.runId, projectId: input.projectId },
  });
  if (!run) throw new Error("Benchmark run не найден.");
  if (input.expectedStatus && run.status !== input.expectedStatus) {
    throw new Error(`Статус benchmark изменился: ожидался ${input.expectedStatus}, сейчас ${run.status}.`);
  }
  if (!["writer-arena", "gold-selection", "topic-selection"].includes(run.status)) {
    throw new Error("Gold можно утвердить после Writer Arena.");
  }
  const variant = await prisma.writerArenaVariant.findFirst({
    where: {
      id: input.writerVariantId,
      benchmarkRunId: run.id,
      benchmarkTopicId: input.benchmarkTopicId,
    },
  });
  if (!variant?.articleId || !variant.articleVersionId) {
    throw new Error("У выбранного варианта нет полного текста.");
  }
  let articleVersionId = variant.articleVersionId;
  if (input.editedMarkdown?.trim()) {
    const article = await prisma.article.findUniqueOrThrow({ where: { id: variant.articleId } });
    const latest = await prisma.articleVersion.findFirst({
      where: { articleId: article.id },
      orderBy: { version: "desc" },
    });
    const version = await prisma.articleVersion.create({
      data: {
        articleId: article.id,
        version: (latest?.version ?? 0) + 1,
        title: article.title,
        markdown: input.editedMarkdown,
        status: article.status,
        changeNote: "GOLD edit by operator",
      },
    });
    await prisma.article.update({
      where: { id: article.id },
      data: { markdown: input.editedMarkdown },
    });
    articleVersionId = version.id;
  }
  const gold = await prisma.$transaction(async (tx) => {
    await tx.goldArticle.updateMany({
      where: { benchmarkRunId: run.id, benchmarkTopicId: input.benchmarkTopicId, status: "APPROVED" },
      data: { status: "REJECTED" },
    });
    const created = await tx.goldArticle.create({
      data: {
        benchmarkRunId: run.id,
        benchmarkTopicId: input.benchmarkTopicId,
        writerVariantId: variant.id,
        testRunId: run.testRunId,
        articleId: variant.articleId!,
        articleVersionId,
        status: "APPROVED",
        approvedBy: "local-user",
        approvedAt: new Date(),
        editNote: input.note ?? null,
      },
    });
    await tx.benchmarkRun.update({
      where: { id: run.id },
      data: { status: "gold-selection" },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      action: "critic_benchmark.gold_approved",
      entityType: "goldArticle",
      entityId: created.id,
      summary: "APPROVE AS GOLD",
      details: { runId: run.id, variantId: variant.id, topicId: input.benchmarkTopicId },
    });
    return created;
  });
  return gold;
}

export async function generateBenchmarkMutations(input: {
  runId: string;
  projectId: string;
  expectedStatus?: string;
}) {
  const run = await prisma.benchmarkRun.findFirst({
    where: { id: input.runId, projectId: input.projectId },
    include: {
      goldArticles: {
        where: { status: "APPROVED" },
        include: { topic: true, variant: true },
      },
      mutations: true,
    },
  });
  if (!run) throw new Error("Benchmark run не найден.");
  if (input.expectedStatus && run.status !== input.expectedStatus) {
    throw new Error(`Статус benchmark изменился: ожидался ${input.expectedStatus}, сейчас ${run.status}.`);
  }
  if (!run.goldArticles.length) throw new Error("Сначала утвердите хотя бы один GoldArticle.");
  if (run.mutations.length > 0) {
    throw new Error("Мутации уже созданы. Повторная генерация остановлена, чтобы не потерять результаты.");
  }
  let createdMutations = 0;
  let createdDefects = 0;
  for (const gold of run.goldArticles) {
    const version = await prisma.articleVersion.findUniqueOrThrow({
      where: { id: gold.articleVersionId },
    });
    for (const mutationType of BENCHMARK_MUTATION_TYPES) {
      const definition = MUTATION_DEFINITIONS[mutationType];
      const mutation = createMutation({
        mutationType,
        goldMarkdown: version.markdown,
        topicTitle: gold.topic.title,
        primaryQuery: gold.topic.primaryQuery ?? gold.topic.title,
      });
      const articleSlug = `bench-${run.id}-${gold.id}-${mutationType.toLowerCase()}`;
      const { article, version: mutationVersion } = await createBenchmarkArticle({
        projectId: input.projectId,
        testRunId: run.testRunId,
        title: `Benchmark ${gold.topic.title} — ${definition.label}`,
        slug: articleSlug,
        markdown: mutation.markdown,
      });
      const mutationRecord = await prisma.benchmarkMutation.upsert({
        where: {
          goldArticleId_mutationType: {
            goldArticleId: gold.id,
            mutationType,
          },
        },
        update: {
          articleId: article.id,
          articleVersionId: mutationVersion.id,
          status: "ready",
          label: definition.label,
          negativeControlCategory: mutation.negativeControlCategory,
        },
        create: {
          benchmarkRunId: run.id,
          benchmarkTopicId: gold.benchmarkTopicId,
          goldArticleId: gold.id,
          testRunId: run.testRunId,
          mutationType,
          label: definition.label,
          articleId: article.id,
          articleVersionId: mutationVersion.id,
          status: "ready",
          negativeControlCategory: mutation.negativeControlCategory,
          randomSeed: `${run.id}:${gold.id}:${mutationType}`,
        },
      });
      createdMutations += 1;
      if (mutation.defect) {
        await prisma.machineKnownDefect.create({
          data: {
            benchmarkRunId: run.id,
            mutationId: mutationRecord.id,
            testRunId: run.testRunId,
            mutationType,
            articleVersionId: mutationVersion.id,
            blockId: mutation.defect.blockId,
            startOffset: mutation.defect.startOffset,
            endOffset: mutation.defect.endOffset,
            expectedCategory: mutation.defect.expectedCategory,
            expectedSeverityMin: mutation.defect.expectedSeverityMin,
            expectedSeverityMax: mutation.defect.expectedSeverityMax,
            injectedText: mutation.defect.injectedText,
            sourceFixtureId: mutation.defect.sourceFixtureId,
            explanation: mutation.defect.explanation,
            negativeControl: false,
          },
        });
        createdDefects += 1;
      }
      if (mutation.competitor && ["V5_STRUCTURAL_SIMILARITY", "V6_DERIVATIVE_PARAPHRASE"].includes(mutationType)) {
        await prisma.source.create({
          data: {
            projectId: input.projectId,
            articleId: article.id,
            title: mutation.competitor.title,
            url: mutation.competitor.fixtureId,
            type: "competitor",
            notes: mutation.competitor.text,
            credibility: 2,
            testRunId: run.testRunId,
          },
        }).catch(() => null);
      }
    }
  }
  await prisma.benchmarkRun.update({
    where: { id: run.id },
    data: { status: "mutations", errorMessage: null },
  });
  await prisma.job.updateMany({
    where: { projectId: input.projectId, relatedType: "benchmarkRun", relatedId: run.id },
    data: {
      status: "waiting-user",
      waitingFor: "BENCHMARK_CRITIC_ARENA",
      currentStage: "Готово к Critic Arena",
      progress: 35,
    },
  });
  return { createdMutations, createdDefects };
}

type ModelFinding = {
  category: string;
  severity: string;
  title: string;
  description: string;
  evidence: string;
  blockId?: string | null;
  startOffset?: number | null;
  endOffset?: number | null;
};

function parseModelFindings(content: string): ModelFinding[] {
  const cleaned = content
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("[");
    const end = cleaned.lastIndexOf("]");
    if (start < 0 || end < start) throw new Error("Critic model вернул не JSON findings.");
    parsed = JSON.parse(cleaned.slice(start, end + 1));
  }
  const array = Array.isArray(parsed)
    ? parsed
    : (parsed as { findings?: unknown[] }).findings;
  if (!Array.isArray(array)) throw new Error("Critic model не вернул массив findings.");
  return array
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map((item) => ({
      category: String(item.category ?? "UNKNOWN"),
      severity: String(item.severity ?? "LOW"),
      title: String(item.title ?? "Finding"),
      description: String(item.description ?? ""),
      evidence: String(item.evidence ?? ""),
      blockId: item.blockId ? String(item.blockId) : null,
      startOffset: Number.isFinite(Number(item.startOffset)) ? Number(item.startOffset) : null,
      endOffset: Number.isFinite(Number(item.endOffset)) ? Number(item.endOffset) : null,
    }));
}

async function matchResult(input: {
  benchmarkRunId: string;
  criticResultId: string;
  mutationId: string;
  negativeControlCategory: string | null;
}) {
  const [result, findings, defects] = await Promise.all([
    prisma.benchmarkCriticResult.findUniqueOrThrow({
      where: { id: input.criticResultId },
      select: { testRunId: true },
    }),
    prisma.benchmarkCriticFinding.findMany({
      where: { criticResultId: input.criticResultId },
      orderBy: { createdAt: "asc" },
    }),
    prisma.machineKnownDefect.findMany({
      where: { mutationId: input.mutationId },
    }),
  ]);
  await prisma.benchmarkMatch.deleteMany({ where: { criticResultId: input.criticResultId } });
  const usedDefects = new Set<string>();
  let truePositive = 0;
  let partial = 0;
  let falsePositive = 0;
  for (const finding of findings) {
    let best: { defect: (typeof defects)[number]; score: number } | null = null;
    for (const defect of defects) {
      if (usedDefects.has(defect.id)) continue;
      const score =
        categoryMatchScore(defect.expectedCategory, finding.category) +
        blockMatchScore(defect, finding) +
        evidenceMatchScore(defect.injectedText, finding);
      if (!best || score > best.score) best = { defect, score };
    }
    if (best && best.score >= 0.55) {
      usedDefects.add(best.defect.id);
      await prisma.benchmarkMatch.create({
        data: {
          benchmarkRunId: input.benchmarkRunId,
          testRunId: result.testRunId,
          criticResultId: input.criticResultId,
          criticFindingId: finding.id,
          machineDefectId: best.defect.id,
          matchType: "TRUE_POSITIVE",
          matchScore: Number(best.score.toFixed(3)),
          reason: "Category/block/evidence deterministic match.",
        },
      });
      truePositive += 1;
    } else if (best && best.score >= 0.4) {
      usedDefects.add(best.defect.id);
      await prisma.benchmarkMatch.create({
        data: {
          benchmarkRunId: input.benchmarkRunId,
          testRunId: result.testRunId,
          criticResultId: input.criticResultId,
          criticFindingId: finding.id,
          machineDefectId: best.defect.id,
          matchType: "PARTIAL_MATCH",
          matchScore: Number(best.score.toFixed(3)),
          reason: "Partial category/block/evidence relation.",
        },
      });
      partial += 1;
    } else {
      await prisma.benchmarkMatch.create({
        data: {
          benchmarkRunId: input.benchmarkRunId,
          testRunId: result.testRunId,
          criticResultId: input.criticResultId,
          criticFindingId: finding.id,
          matchType: "FALSE_POSITIVE",
          matchScore: 0,
          reason: input.negativeControlCategory
            ? `Finding on negative control (${input.negativeControlCategory}).`
            : "No Ground Truth defect matched.",
        },
      });
      falsePositive += 1;
    }
  }
  for (const defect of defects) {
    if (usedDefects.has(defect.id)) continue;
    await prisma.benchmarkMatch.create({
      data: {
        benchmarkRunId: input.benchmarkRunId,
        testRunId: result.testRunId,
        criticResultId: input.criticResultId,
        machineDefectId: defect.id,
        matchType: "FALSE_NEGATIVE",
        matchScore: 0,
        reason: "Ground Truth defect was missed by Critic.",
      },
    });
  }
  return { truePositive, partial, falsePositive, falseNegative: defects.length - usedDefects.size };
}

export async function runBenchmarkCriticArena(input: {
  runId: string;
  projectId: string;
  expectedStatus?: string;
}) {
  const run = await prisma.benchmarkRun.findFirst({
    where: { id: input.runId, projectId: input.projectId },
    include: {
      mutations: {
        include: {
          defects: true,
          topic: true,
          gold: { include: { variant: true } },
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!run) throw new Error("Benchmark run не найден.");
  if (input.expectedStatus && run.status !== input.expectedStatus) {
    throw new Error(`Статус benchmark изменился: ожидался ${input.expectedStatus}, сейчас ${run.status}.`);
  }
  if (!["mutations", "critic-arena", "human-validation", "analysis"].includes(run.status)) {
    throw new Error("Сначала создайте контролируемые мутации.");
  }
  if (!run.mutations.length) throw new Error("Мутации не созданы.");
  const allCriticModels = (await listBenchmarkModels(input.projectId, "CRITIC")).filter(
    (model) => model.enabled && isModelConfigured(model),
  );
  const rawSelectedCriticModelIds = parseJson<{
    selectedCriticModelIds?: unknown;
  }>(run.configuration, {}).selectedCriticModelIds;
  const selectedCriticModelIds = Array.isArray(rawSelectedCriticModelIds)
    ? rawSelectedCriticModelIds.filter((id): id is string => typeof id === "string")
    : [];
  const criticModels = selectedCriticModelIds.length
    ? allCriticModels.filter((model) => selectedCriticModelIds.includes(model.id))
    : allCriticModels;
  if (!criticModels.length) throw new Error("Нет настроенных Critic models.");
  if (
    selectedCriticModelIds.length &&
    criticModels.length !== selectedCriticModelIds.length
  ) {
    throw new Error("Не все выбранные Critic models доступны и включены.");
  }
  const errors: string[] = [];
  let results = 0;
  for (const mutation of run.mutations) {
    if (!mutation.articleId || !mutation.articleVersionId) continue;
    const inputPackage = parseJson<BenchmarkInputPackage>(
      mutation.topic.inputPackageJson,
      {} as BenchmarkInputPackage,
    );
    for (const model of criticModels) {
      const existing = await prisma.benchmarkCriticResult.findFirst({
        where: {
          mutationId: mutation.id,
          criticModelConfigurationId: model.id,
        },
      });
      if (existing) await prisma.benchmarkCriticResult.delete({ where: { id: existing.id } });
      const result = await prisma.benchmarkCriticResult.create({
        data: {
          benchmarkRunId: run.id,
          benchmarkTopicId: mutation.benchmarkTopicId,
          mutationId: mutation.id,
          testRunId: run.testRunId,
          criticModelConfigurationId: model.id,
          criticModelNameSnapshot: model.name,
          providerSnapshot: model.provider,
          status: "running",
          startedAt: new Date(),
        },
      });
      try {
        let findings: ModelFinding[] = [];
        let verdict: string | null = null;
        let completeness: string | null = null;
        let raw: unknown = null;
        if (model.provider === "heuristic") {
          const review = await startCriticReview({
            articleId: mutation.articleId,
            projectId: input.projectId,
            mode: "full-review",
            force: true,
            createdBy: "critic-benchmark",
          });
          const report = await prisma.contentCriticReport.findUniqueOrThrow({
            where: { id: review.reportId },
            include: { findings: true },
          });
          verdict = report.overallVerdict;
          completeness = report.completeness;
          findings = report.findings.map((finding) => ({
            category: finding.category,
            severity: finding.severity,
            title: finding.title,
            description: finding.description,
            evidence: finding.evidence ?? "",
            blockId: null,
            startOffset: null,
            endOffset: null,
          }));
          raw = { reportId: report.id, inputFingerprint: report.inputFingerprint };
        } else if (model.provider === "mock") {
          findings = mockCriticFindings({
            criticName: model.name,
            criticSlot: model.slot,
            mutationType: mutation.mutationType as BenchmarkMutationType,
            defects: mutation.defects.map((defect) => ({
              expectedCategory: defect.expectedCategory,
              expectedSeverityMin: defect.expectedSeverityMin,
              expectedSeverityMax: defect.expectedSeverityMax,
              injectedText: defect.injectedText,
              blockId: defect.blockId,
              startOffset: defect.startOffset,
              endOffset: defect.endOffset,
            })),
            negativeControlCategory: mutation.negativeControlCategory,
          });
          verdict = "MOCK";
          completeness = "COMPLETE";
          raw = { fixture: true, findings };
        } else if (model.provider === "openai-compatible" || model.provider === "opencode-go") {
          const article = await prisma.article.findUniqueOrThrow({
            where: { id: mutation.articleId },
            select: { markdown: true },
          });
          const criticDetailed = await callOpenAICompatibleDetailed(
            model,
            [
              {
                role: "system",
                content:
                  "Ты Content Critic в TEST-бенчмарке. Верни JSON {\"findings\":[{\"category\",\"severity\",\"title\",\"description\",\"evidence\",\"blockId\",\"startOffset\",\"endOffset\"}]}. Не используй mutation type, Ground Truth, writer model или human score. Severity: INFO, LOW, MEDIUM, HIGH, CRITICAL.",
              },
              {
                role: "user",
                content: `Input package:\n${JSON.stringify(inputPackage, null, 2)}\n\nArticle:\n${article.markdown}`,
              },
            ],
            {
              json: true,
              sessionId: `cf-bench-critic-${run.id}-${mutation.id}-${model.slot}`,
            },
          );
          const content = criticDetailed.content;
          await recordModelCallTrace(
            {
              projectId: input.projectId,
              environment: "TEST",
              testRunId: run.testRunId,
              jobId: null,
              agentId: "content-critic",
              taskType: "BENCHMARK_CRITIC",
              modelRole: "CRITIC_MODEL",
              requestedModelId: model.modelId,
              actualResponseModel: criticDetailed.actualResponseModel,
              promptHash: hashText(`${hashText(article.markdown)}:${hashText(JSON.stringify(inputPackage))}`),
              staticPrefixHash: hashText("benchmark-critic-system-v1"),
              dynamicContextHash: hashText(article.markdown),
              responseHash: hashText(content),
              cacheEligible: false,
              cacheReported: criticDetailed.usage?.cached !== null && criticDetailed.usage?.cached !== undefined,
              cachedInputTokens: criticDetailed.usage?.cached ?? null,
              inputTokens: criticDetailed.usage?.prompt ?? null,
              outputTokens: criticDetailed.usage?.completion ?? null,
              reasoningTokens: criticDetailed.usage?.reasoning ?? null,
              totalTokens: criticDetailed.usage?.total ?? null,
              listCost: criticDetailed.usage?.listCost ?? null,
              goAllowanceCost: criticDetailed.usage?.allowance ?? null,
              billingSource: criticDetailed.usage?.billingSource ?? null,
              latencyMs: criticDetailed.latencyMs,
              status: "PASS",
              finishReason: criticDetailed.finishReason,
            },
            [
              {
                contextItemType: "SYSTEM_INSTRUCTION",
                sourceEntityType: "benchmarkCritic",
                sourceEntityId: model.id,
                tokenEstimate: 200,
                required: true,
                selectedReason: "Critic system instruction.",
                contentHash: hashText("benchmark-critic-system-v1"),
                orderIndex: 0,
                cacheable: true,
              },
              {
                contextItemType: "ARTICLE_VERSION",
                sourceEntityType: "article",
                sourceEntityId: mutation.articleId,
                tokenEstimate: estimateTokensFromText(article.markdown),
                required: true,
                selectedReason: "Полный текст статьи для анализа.",
                contentHash: hashText(article.markdown),
                orderIndex: 1,
                cacheable: false,
              },
              {
                contextItemType: "PROJECT_CONTEXT",
                sourceEntityType: "benchmarkMutation",
                sourceEntityId: mutation.id,
                tokenEstimate: estimateTokensFromText(JSON.stringify(inputPackage)),
                required: true,
                selectedReason: "Input package без Ground Truth.",
                contentHash: hashText(JSON.stringify(inputPackage)),
                orderIndex: 2,
                cacheable: false,
              },
            ],
          );
          findings = parseModelFindings(content);
          verdict = "MODEL";
          completeness = "COMPLETE";
          raw = { content };
        }
        for (const finding of findings) {
          await prisma.benchmarkCriticFinding.create({
            data: {
              benchmarkRunId: run.id,
              criticResultId: result.id,
              testRunId: run.testRunId,
              category: finding.category.slice(0, 120),
              severity: finding.severity.slice(0, 30),
              title: finding.title.slice(0, 500),
              description: finding.description.slice(0, 5000),
              evidence: finding.evidence.slice(0, 5000),
              blockId: finding.blockId ?? null,
              startOffset: finding.startOffset ?? null,
              endOffset: finding.endOffset ?? null,
            },
          });
        }
        await prisma.benchmarkCriticResult.update({
          where: { id: result.id },
          data: {
            status: "completed",
            verdict,
            completeness,
            rawResponseJson: json(raw, 120_000),
            completedAt: new Date(),
          },
        });
        await matchResult({
          benchmarkRunId: run.id,
          criticResultId: result.id,
          mutationId: mutation.id,
          negativeControlCategory: mutation.negativeControlCategory,
        });
        results += 1;
      } catch (error) {
        errors.push(
          `${mutation.label} / ${model.name}: ${error instanceof Error ? error.message : String(error)}`,
        );
        await prisma.benchmarkCriticResult.update({
          where: { id: result.id },
          data: {
            status: "failed",
            errorMessage: error instanceof Error ? error.message : String(error),
            completedAt: new Date(),
          },
        });
      }
    }
  }
  await prisma.benchmarkRun.update({
    where: { id: run.id },
    data: {
      status: "human-validation",
      errorMessage: errors.length ? errors.join("\n").slice(0, 5000) : null,
    },
  });
  await prisma.job.updateMany({
    where: { projectId: input.projectId, relatedType: "benchmarkRun", relatedId: run.id },
    data: {
      status: "waiting-user",
      waitingFor: "BENCHMARK_HUMAN_VALIDATION",
      currentStage: "Human Validation",
      progress: 65,
    },
  });
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "critic_benchmark.critic_arena",
    entityType: "benchmarkRun",
    entityId: run.id,
    summary: `Critic Arena results: ${results}`,
    details: { runId: run.id, errors: errors.length },
  }).catch(() => null);
  return { results, errors };
}

export async function saveBenchmarkHumanValidation(input: {
  runId: string;
  projectId: string;
  criticResultId?: string | null;
  criticFindingId?: string | null;
  machineDefectId?: string | null;
  mutationId?: string | null;
  reviewer?: string;
  validation: string;
  usefulness?: string | null;
  severity?: string | null;
  reason?: string | null;
}) {
  const run = await prisma.benchmarkRun.findFirst({
    where: { id: input.runId, projectId: input.projectId },
  });
  if (!run) throw new Error("Benchmark run не найден.");
  const reviewer = input.reviewer ?? "local-user";
  const existing = await prisma.benchmarkHumanValidation.findFirst({
    where: {
      benchmarkRunId: run.id,
      reviewer,
      ...(input.criticFindingId ? { criticFindingId: input.criticFindingId } : {}),
      ...(input.machineDefectId ? { machineDefectId: input.machineDefectId } : {}),
      ...(!input.criticFindingId && !input.machineDefectId
        ? { mutationId: input.mutationId ?? null }
        : {}),
    },
  });
  const data = {
    benchmarkRunId: run.id,
    testRunId: run.testRunId,
    criticResultId: input.criticResultId ?? null,
    criticFindingId: input.criticFindingId ?? null,
    machineDefectId: input.machineDefectId ?? null,
    mutationId: input.mutationId ?? null,
    reviewer,
    validation: input.validation,
    usefulness: input.usefulness ?? null,
    severity: input.severity ?? null,
    reason: input.reason ?? null,
  };
  const saved = existing
    ? await prisma.benchmarkHumanValidation.update({ where: { id: existing.id }, data })
    : await prisma.benchmarkHumanValidation.create({ data });
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "critic_benchmark.human_validation",
    entityType: "benchmarkHumanValidation",
    entityId: saved.id,
    summary: `Human validation: ${input.validation}`,
    details: { runId: run.id, findingId: input.criticFindingId ?? null, defectId: input.machineDefectId ?? null },
  }).catch(() => null);
  return saved;
}

export async function analyzeBenchmark(runId: string, projectId: string) {
  const run = await prisma.benchmarkRun.findFirst({
    where: { id: runId, projectId },
    include: {
      topics: true,
      writerVariants: { include: { evaluations: true, topic: true } },
      goldArticles: { where: { status: "APPROVED" }, include: { variant: true, topic: true } },
      mutations: { include: { topic: true, gold: { include: { variant: true } }, defects: true } },
      criticResults: {
        include: {
          findings: true,
          matches: { include: { criticFinding: true, machineDefect: true } },
          humanValidations: true,
          mutation: { include: { topic: true, gold: { include: { variant: true } } } },
          model: true,
        },
      },
      humanValidations: true,
    },
  });
  if (!run) throw new Error("Benchmark run не найден.");
  const criticStats = new Map<
    string,
    {
      criticName: string;
      results: number;
      tp: number;
      partial: number;
      fp: number;
      fn: number;
      severityCorrect: number;
      severityCompared: number;
      evidenceCorrect: number;
      evidenceCompared: number;
      humanUseful: number;
      humanPartial: number;
      humanNoisy: number;
      humanNotUseful: number;
    }
  >();
  for (const result of run.criticResults) {
    const key = result.criticModelNameSnapshot;
    const stat = criticStats.get(key) ?? {
      criticName: key,
      results: 0,
      tp: 0,
      partial: 0,
      fp: 0,
      fn: 0,
      severityCorrect: 0,
      severityCompared: 0,
      evidenceCorrect: 0,
      evidenceCompared: 0,
      humanUseful: 0,
      humanPartial: 0,
      humanNoisy: 0,
      humanNotUseful: 0,
    };
    stat.results += 1;
    for (const match of result.matches) {
      if (match.matchType === "TRUE_POSITIVE") stat.tp += 1;
      else if (match.matchType === "PARTIAL_MATCH") stat.partial += 1;
      else if (match.matchType === "FALSE_POSITIVE") stat.fp += 1;
      else if (match.matchType === "FALSE_NEGATIVE") stat.fn += 1;
      if (
        match.criticFinding &&
        match.machineDefect &&
        ["TRUE_POSITIVE", "PARTIAL_MATCH"].includes(match.matchType)
      ) {
        stat.severityCompared += 1;
        if (
          severityInRange(
            match.criticFinding.severity,
            match.machineDefect.expectedSeverityMin,
            match.machineDefect.expectedSeverityMax,
          )
        ) {
          stat.severityCorrect += 1;
        }
        stat.evidenceCompared += 1;
        if ((match.criticFinding.evidence ?? "").trim().length >= 10) stat.evidenceCorrect += 1;
      }
    }
    for (const validation of result.humanValidations) {
      if (validation.usefulness === "USEFUL") stat.humanUseful += 1;
      else if (validation.usefulness === "PARTIALLY_USEFUL") stat.humanPartial += 1;
      else if (validation.usefulness === "NOISY") stat.humanNoisy += 1;
      else if (validation.usefulness === "NOT_USEFUL") stat.humanNotUseful += 1;
    }
    criticStats.set(key, stat);
  }
  const criticLeaderboard = [...criticStats.values()].map((stat) => {
    const precision = ratio(stat.tp + 0.5 * stat.partial, stat.tp + stat.partial + stat.fp);
    const recall = ratio(stat.tp + 0.5 * stat.partial, stat.tp + stat.partial + stat.fn);
    const f1 =
      precision !== null && recall !== null && precision + recall > 0
        ? (2 * precision * recall) / (precision + recall)
        : null;
    const usefulnessDenominator =
      stat.humanUseful + stat.humanPartial + stat.humanNoisy + stat.humanNotUseful;
    const humanUsefulness =
      usefulnessDenominator > 0
        ? (stat.humanUseful + 0.5 * stat.humanPartial) / usefulnessDenominator
        : null;
    return {
      criticName: stat.criticName,
      results: stat.results,
      tp: stat.tp,
      fp: stat.fp,
      fn: stat.fn,
      partial: stat.partial,
      precision: round(precision),
      recall: round(recall),
      f1: round(f1),
      severityAccuracy: round(ratio(stat.severityCorrect, stat.severityCompared)),
      evidenceAccuracy: round(ratio(stat.evidenceCorrect, stat.evidenceCompared)),
      humanUsefulness: round(humanUsefulness),
      verdict: freezeVerdict({
        precision: round(precision),
        recall: round(recall),
        sampleSize: stat.tp + stat.partial + stat.fp + stat.fn,
      }),
    };
  }).sort((left, right) => (right.f1 ?? -1) - (left.f1 ?? -1));

  const writerStats = new Map<
    string,
    { model: string; evaluations: number; quality: number; useful: number; natural: number; specific: number; practical: number; water: number; rank1: number; rankSum: number; rankCount: number; read: number; publish: number }
  >();
  for (const variant of run.writerVariants) {
    for (const evaluation of variant.evaluations) {
      const stat = writerStats.get(variant.modelNameSnapshot) ?? {
        model: variant.modelNameSnapshot,
        evaluations: 0,
        quality: 0,
        useful: 0,
        natural: 0,
        specific: 0,
        practical: 0,
        water: 0,
        rank1: 0,
        rankSum: 0,
        rankCount: 0,
        read: 0,
        publish: 0,
      };
      stat.evaluations += 1;
      stat.quality += evaluation.overallQuality;
      stat.useful += evaluation.usefulness;
      stat.natural += evaluation.naturalness;
      stat.specific += evaluation.specificity;
      stat.practical += evaluation.practicality;
      stat.water += evaluation.water;
      if (evaluation.rank === 1) stat.rank1 += 1;
      if (evaluation.rank) {
        stat.rankSum += evaluation.rank;
        stat.rankCount += 1;
      }
      if (evaluation.wouldRead) stat.read += 1;
      if (evaluation.wouldPublishAfterEditing) stat.publish += 1;
      writerStats.set(variant.modelNameSnapshot, stat);
    }
  }
  const writerLeaderboard = [...writerStats.values()].map((stat) => ({
    model: stat.model,
    evaluations: stat.evaluations,
    overallQuality: round(ratio(stat.quality, stat.evaluations)),
    usefulness: round(ratio(stat.useful, stat.evaluations)),
    naturalness: round(ratio(stat.natural, stat.evaluations)),
    specificity: round(ratio(stat.specific, stat.evaluations)),
    practicality: round(ratio(stat.practical, stat.evaluations)),
    water: round(ratio(stat.water, stat.evaluations)),
    averageRank: round(ratio(stat.rankSum, stat.rankCount)),
    firstPlaceRate: round(ratio(stat.rank1, stat.evaluations)),
    wouldReadRate: round(ratio(stat.read, stat.evaluations)),
    wouldPublishRate: round(ratio(stat.publish, stat.evaluations)),
  })).sort((left, right) => (right.overallQuality ?? -1) - (left.overallQuality ?? -1));

  const matrix = new Map<string, { writer: string; critic: string; tp: number; partial: number; fp: number; fn: number }>();
  for (const result of run.criticResults) {
    const writer = result.mutation.gold.variant?.modelNameSnapshot ?? "UNKNOWN";
    const critic = result.criticModelNameSnapshot;
    const key = `${writer}::${critic}`;
    const cell = matrix.get(key) ?? { writer, critic, tp: 0, partial: 0, fp: 0, fn: 0 };
    for (const match of result.matches) {
      if (match.matchType === "TRUE_POSITIVE") cell.tp += 1;
      else if (match.matchType === "PARTIAL_MATCH") cell.partial += 1;
      else if (match.matchType === "FALSE_POSITIVE") cell.fp += 1;
      else if (match.matchType === "FALSE_NEGATIVE") cell.fn += 1;
    }
    matrix.set(key, cell);
  }
  const writerCriticMatrix = [...matrix.values()].map((cell) => ({
    ...cell,
    precision: round(ratio(cell.tp + 0.5 * cell.partial, cell.tp + cell.partial + cell.fp)),
    recall: round(ratio(cell.tp + 0.5 * cell.partial, cell.tp + cell.partial + cell.fn)),
  }));
  const sameModel = { tp: 0, partial: 0, fp: 0, fn: 0 };
  const crossModel = { tp: 0, partial: 0, fp: 0, fn: 0 };
  for (const result of run.criticResults) {
    const writer = result.mutation.gold.variant;
    const same =
      writer &&
      (writer.modelSlotSnapshot === result.model?.slot ||
        writer.modelNameSnapshot === result.criticModelNameSnapshot);
    const target = same ? sameModel : crossModel;
    for (const match of result.matches) {
      if (match.matchType === "TRUE_POSITIVE") target.tp += 1;
      else if (match.matchType === "PARTIAL_MATCH") target.partial += 1;
      else if (match.matchType === "FALSE_POSITIVE") target.fp += 1;
      else if (match.matchType === "FALSE_NEGATIVE") target.fn += 1;
    }
  }
  const sameCross = [
    ["SAME_MODEL", sameModel],
    ["CROSS_MODEL", crossModel],
  ].map(([label, value]) => {
    const cell = value as typeof sameModel;
    return {
      comparison: String(label),
      ...cell,
      precision: round(ratio(cell.tp + 0.5 * cell.partial, cell.tp + cell.partial + cell.fp)),
      recall: round(ratio(cell.tp + 0.5 * cell.partial, cell.tp + cell.partial + cell.fn)),
    };
  });

  const ruleMap = new Map<string, {
    rule: string;
    triggerCount: number;
    truePositive: number;
    falsePositive: number;
    falseNegativeRelations: number;
    humanUseful: number;
    humanNoisy: number;
    severityTooHigh: number;
    severityTooLow: number;
    articleTypes: Set<string>;
  }>();
  for (const result of run.criticResults) {
    for (const finding of result.findings) {
      const rule = ruleMap.get(finding.category) ?? {
        rule: finding.category,
        triggerCount: 0,
        truePositive: 0,
        falsePositive: 0,
        falseNegativeRelations: 0,
        humanUseful: 0,
        humanNoisy: 0,
        severityTooHigh: 0,
        severityTooLow: 0,
        articleTypes: new Set<string>(),
      };
      rule.triggerCount += 1;
      rule.articleTypes.add(result.mutation.topic.title.slice(0, 80));
      const match = result.matches.find((item) => item.criticFindingId === finding.id);
      if (match?.matchType === "TRUE_POSITIVE" || match?.matchType === "PARTIAL_MATCH") {
        rule.truePositive += 1;
      } else if (match?.matchType === "FALSE_POSITIVE") {
        rule.falsePositive += 1;
      }
      const validation = result.humanValidations.find(
        (item) => item.criticFindingId === finding.id,
      );
      if (validation?.usefulness === "USEFUL" || validation?.usefulness === "PARTIALLY_USEFUL") {
        rule.humanUseful += 1;
      }
      if (validation?.usefulness === "NOISY" || validation?.usefulness === "NOT_USEFUL") {
        rule.humanNoisy += 1;
      }
      if (validation?.severity === "TOO_HIGH") rule.severityTooHigh += 1;
      if (validation?.severity === "TOO_LOW") rule.severityTooLow += 1;
      ruleMap.set(finding.category, rule);
    }
    for (const match of result.matches) {
      if (match.matchType === "FALSE_NEGATIVE" && match.machineDefect) {
        const rule = ruleMap.get(match.machineDefect.expectedCategory) ?? {
          rule: match.machineDefect.expectedCategory,
          triggerCount: 0,
          truePositive: 0,
          falsePositive: 0,
          falseNegativeRelations: 0,
          humanUseful: 0,
          humanNoisy: 0,
          severityTooHigh: 0,
          severityTooLow: 0,
          articleTypes: new Set<string>(),
        };
        rule.falseNegativeRelations += 1;
        rule.articleTypes.add(result.mutation.topic.title.slice(0, 80));
        ruleMap.set(match.machineDefect.expectedCategory, rule);
      }
    }
  }
  const ruleDiagnostics = [...ruleMap.values()].map((rule) => {
    let recommendation = "KEEP";
    if (rule.triggerCount === 0 && rule.falseNegativeRelations > 0) recommendation = "MORE_DATA_REQUIRED";
    else if (rule.humanNoisy >= Math.max(1, rule.truePositive)) recommendation = "DISABLE";
    else if (rule.falsePositive / Math.max(1, rule.triggerCount) > 0.5) recommendation = "REQUIRE_MORE_EVIDENCE";
    else if (rule.severityTooHigh > rule.triggerCount / 2) recommendation = "LOWER_SEVERITY";
    else if (rule.severityTooLow > rule.triggerCount / 2) recommendation = "RAISE_SEVERITY";
    return {
      ...rule,
      articleTypes: [...rule.articleTypes],
      recommendation,
    };
  });

  const summary = {
    generatedAt: new Date().toISOString(),
    scoreFreeze: {
      note: "Итоговые 0–100 scores не используются как основание решения. Основной verdict: PASS/WARN/FAIL/UNKNOWN.",
      writerScoresObservationalOnly: true,
    },
    sample: {
      topics: run.topics.length,
      selectedTopics: run.topics.filter((topic) => topic.selectionStatus === "selected").length,
      writerVariants: run.writerVariants.length,
      goldArticles: run.goldArticles.length,
      mutations: run.mutations.length,
      defects: run.mutations.reduce((sum, mutation) => sum + mutation.defects.length, 0),
      criticResults: run.criticResults.length,
      criticFindings: run.criticResults.reduce((sum, result) => sum + result.findings.length, 0),
      humanValidations: run.humanValidations.length,
    },
    writerLeaderboard,
    criticLeaderboard,
    writerCriticMatrix,
    sameCross,
    ruleDiagnostics,
    note: "Результаты относятся к темам, моделям и материалам данного проекта. Это не универсальный рейтинг моделей.",
  };
  await prisma.$transaction(async (tx) => {
    await tx.benchmarkRecommendation.deleteMany({ where: { benchmarkRunId: run.id } });
    for (const rule of ruleDiagnostics) {
      await tx.benchmarkRecommendation.create({
        data: {
          benchmarkRunId: run.id,
          testRunId: run.testRunId,
          rule: rule.rule,
          recommendation: rule.recommendation,
          evidenceJson: json({
            triggerCount: rule.triggerCount,
            truePositive: rule.truePositive,
            falsePositive: rule.falsePositive,
            falseNegativeRelations: rule.falseNegativeRelations,
            humanUseful: rule.humanUseful,
            humanNoisy: rule.humanNoisy,
            severityTooHigh: rule.severityTooHigh,
            severityTooLow: rule.severityTooLow,
          }),
          rationale: `TP=${rule.truePositive}, FP=${rule.falsePositive}, FN=${rule.falseNegativeRelations}, useful=${rule.humanUseful}, noisy=${rule.humanNoisy}.`,
          status: "PROPOSED",
        },
      });
    }
    await tx.benchmarkRun.update({
      where: { id: run.id },
      data: { status: "analysis", summary: json(summary, 200_000) },
    });
    await tx.job.updateMany({
      where: { projectId, relatedType: "benchmarkRun", relatedId: run.id },
      data: {
        status: "waiting-user",
        waitingFor: "BENCHMARK_REPORT_REVIEW",
        currentStage: "Финальный отчёт",
        progress: 90,
      },
    });
    await recordAudit(tx, {
      projectId,
      action: "critic_benchmark.analyze",
      entityType: "benchmarkRun",
      entityId: run.id,
      summary: "Benchmark analysis completed",
      details: { criticModels: criticLeaderboard.length, rules: ruleDiagnostics.length },
    });
  });
  return { summary, stage: benchmarkStageIndex("analysis") };
}

export async function completeBenchmarkRun(runId: string, projectId: string) {
  const run = await prisma.benchmarkRun.findFirst({
    where: { id: runId, projectId },
    include: {
      topics: { where: { selectionStatus: "selected" } },
      goldArticles: { where: { status: "APPROVED" } },
      mutations: true,
      criticResults: true,
      humanValidations: true,
    },
  });
  if (!run) throw new Error("Benchmark run не найден.");
  if (!["human-validation", "analysis"].includes(run.status)) {
    throw new Error("Завершить можно benchmark после Human Validation или Analysis.");
  }
  if (!run.goldArticles.length) throw new Error("Нет утверждённых GoldArticle.");
  if (!run.mutations.length) throw new Error("Нет мутаций.");
  if (!run.criticResults.length) throw new Error("Critic Arena не выполнена.");
  if (!run.humanValidations.length) throw new Error("Нет human validation.");
  const updated = await prisma.benchmarkRun.update({
    where: { id: run.id },
    data: { status: "completed", completedAt: new Date() },
  });
  await prisma.job.updateMany({
    where: { projectId, relatedType: "benchmarkRun", relatedId: run.id },
    data: {
      status: "completed",
      progress: 100,
      currentStage: "Benchmark завершён",
      waitingFor: null,
      finishedAt: new Date(),
    },
  });
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { environment: true },
  });
  await requestPreferenceAnalysis({
    projectId,
    environment: project?.environment ?? "TEST",
    testRunId: run.testRunId,
  }).catch(() => null);
  return updated;
}

export async function cancelBenchmarkRun(runId: string, projectId: string) {
  const run = await prisma.benchmarkRun.findFirst({ where: { id: runId, projectId } });
  if (!run) throw new Error("Benchmark run не найден.");
  if (["completed", "cancelled"].includes(run.status)) {
    throw new Error("Benchmark уже завершён или отменён.");
  }
  await prisma.benchmarkRun.update({
    where: { id: run.id },
    data: { status: "cancelled", completedAt: new Date() },
  });
  await prisma.job.updateMany({
    where: { projectId, relatedType: "benchmarkRun", relatedId: run.id },
    data: {
      status: "cancelled",
      waitingFor: null,
      finishedAt: new Date(),
      currentStage: "Benchmark отменён",
    },
  });
  return { status: "cancelled" };
}

export async function exportBenchmarkReport(
  runId: string,
  projectId: string,
  options: { final?: boolean } = {},
) {
  const run = await prisma.benchmarkRun.findFirst({
    where: { id: runId, projectId },
    include: {
      topics: true,
      goldArticles: {
        where: { status: "APPROVED" },
        include: { variant: true, topic: true },
      },
      mutations: { include: { defects: true } },
      criticResults: true,
      recommendations: true,
    },
  });
  if (!run) throw new Error("Benchmark run не найден.");
  const summary = parseJson<Record<string, unknown>>(run.summary, {});
  const lines = [
    "# Content Critic Ground Truth Benchmark",
    "",
    `- runId: ${run.id}`,
    `- testRunId: ${run.testRunId}`,
    `- status: ${run.status}`,
    `- created: ${run.createdAt.toISOString()}`,
    "",
    "## Ограничения",
    "",
    "- Результаты относятся к темам, моделям и материалам данного проекта.",
    "- Это не универсальный рейтинг моделей.",
    "- 0–100 scores не использовались как основание решения; основной verdict: PASS/WARN/FAIL/UNKNOWN.",
    "- PRODUCTION-настройки не изменялись.",
    "",
    "## Темы",
    "",
    ...run.topics.map(
      (topic) => `- ${topic.title} · ${topic.articleType ?? ""} · ${topic.sourceType} · ${topic.researchCompleteness} · ${topic.selectionStatus}`,
    ),
    "",
    "## Gold Articles",
    "",
    ...run.goldArticles.map(
      (gold) => `- ${gold.topic?.title ?? gold.benchmarkTopicId} · writer: ${gold.variant?.modelNameSnapshot ?? "—"} · approved ${gold.approvedAt?.toISOString() ?? "—"}`,
    ),
    "",
    "## Мутации и Ground Truth",
    "",
    ...run.mutations.flatMap((mutation) => [
      `- ${mutation.label} · ${mutation.mutationType} · defects=${mutation.defects.length}`,
      ...mutation.defects.map(
        (defect) =>
          `  - ${defect.expectedCategory} ${defect.expectedSeverityMin}–${defect.expectedSeverityMax}: ${defect.explanation ?? ""}`,
      ),
    ]),
    "",
    "## Model Comparison",
    "",
    "```json",
    JSON.stringify(summary, null, 2),
    "```",
    "",
    "## Rule Diagnostics",
    "",
    ...run.recommendations.map(
      (recommendation) =>
        `- ${recommendation.rule}: ${recommendation.recommendation}. ${recommendation.rationale ?? ""}`,
    ),
    "",
  ];
  const directory = path.join(process.cwd(), "docs");
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, `critic-ground-truth-benchmark-${run.id}.md`);
  const markdown = lines.join("\n");
  await writeFile(file, markdown, "utf8");
  let finalFile: string | null = null;
  if (options.final) {
    finalFile = path.join(directory, "critic-ground-truth-benchmark.md");
    await writeFile(finalFile, markdown, "utf8");
  }
  return { file, finalFile, markdown };
}
