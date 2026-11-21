import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import {
  TOKEN_INBOX_WAITING,
  TOKEN_RECOMMENDATION_LABELS,
  type TokenRecommendationType,
} from "@/lib/token-efficiency-types";
import {
  getTokenAnalysisSettings,
  isResponseCacheEligible,
  TokenEfficiencyError,
} from "@/lib/token-efficiency-service";
import { json } from "@/lib/preference-service";

type DraftRecommendation = {
  recommendationType: TokenRecommendationType;
  taskType: string | null;
  agentId: string | null;
  modelRole: string | null;
  sampleSize: number;
  currentTokens: number | null;
  expectedTokens: number | null;
  currentCost: number | null;
  expectedCost: number | null;
  riskLevel: "LOW" | "MEDIUM" | "HIGH";
  confidence: number;
  rationale: string;
  affectedContextItems: string[];
  evidence: Record<string, unknown>;
};

function sum(values: Array<number | null | undefined>) {
  const present = values.filter((value): value is number => typeof value === "number");
  return present.length ? present.reduce((total, value) => total + value, 0) : null;
}

export async function runTokenEfficiencyAnalysis(input: {
  projectId: string;
  environment: string;
  testRunId?: string | null;
  actorId?: string;
  periodDays?: number;
}) {
  const environment = input.environment;
  const settings = await getTokenAnalysisSettings(input.projectId);
  const periodDays = input.periodDays ?? 30;
  const periodStart = new Date(Date.now() - periodDays * 24 * 60 * 60 * 1000);
  const run = await prisma.tokenEfficiencyAnalysisRun.create({
    data: {
      projectId: input.projectId,
      environment,
      testRunId: input.testRunId ?? null,
      status: "RUNNING",
      periodStart,
      periodEnd: new Date(),
      createdBy: input.actorId ?? "local-user",
    },
  });
  try {
    const traces = await prisma.modelCallTrace.findMany({
      where: {
        projectId: input.projectId,
        environment,
        createdAt: { gte: periodStart },
      },
      orderBy: { createdAt: "asc" },
      take: 5_000,
    });
    const totalTokens = sum(traces.map((trace) => trace.totalTokens));
    if (
      traces.length < settings.minimumCallsForAnalysis ||
      (totalTokens ?? 0) < settings.minimumTokensForAnalysis
    ) {
      const completed = await prisma.tokenEfficiencyAnalysisRun.update({
        where: { id: run.id },
        data: {
          status: "INSUFFICIENT_DATA",
          callCount: traces.length,
          totalTokens,
          completedAt: new Date(),
          metadata: json({
            reason: "Недостаточно реальных calls/токенов.",
            minimumCalls: settings.minimumCallsForAnalysis,
            minimumTokens: settings.minimumTokensForAnalysis,
          }),
        },
      });
      await recordAudit(prisma as unknown as Prisma.TransactionClient, {
        projectId: input.projectId,
        action: "token.analyze",
        entityType: "tokenEfficiencyAnalysisRun",
        entityId: completed.id,
        summary: `Token analysis: INSUFFICIENT_DATA (calls=${traces.length}).`,
        details: { environment, callCount: traces.length, totalTokens },
        actor: input.actorId ?? "local-user",
      }).catch(() => null);
      return { analysis: completed, recommendations: [], status: "INSUFFICIENT_DATA" as const };
    }
    const traceIds = traces.map((trace) => trace.id);
    const manifests = await prisma.contextManifest.findMany({
      where: { projectId: input.projectId, modelCallTraceId: { in: traceIds } },
    });
    const manifestsByTrace = new Map<string, typeof manifests>();
    for (const manifest of manifests) {
      manifestsByTrace.set(manifest.modelCallTraceId, [
        ...(manifestsByTrace.get(manifest.modelCallTraceId) ?? []),
        manifest,
      ]);
    }
    const drafts: DraftRecommendation[] = [];

    const cacheGroups = new Map<string, typeof traces>();
    for (const trace of traces) {
      if (!trace.responseCacheKey) continue;
      if (
        !isResponseCacheEligible({
          taskType: trace.taskType,
          freshnessExpiresAt: trace.freshnessExpiresAt,
        })
      ) {
        continue;
      }
      cacheGroups.set(trace.responseCacheKey, [...(cacheGroups.get(trace.responseCacheKey) ?? []), trace]);
    }
    for (const [cacheKey, group] of cacheGroups) {
      if (group.length < 2) continue;
      const current = sum(group.map((trace) => trace.totalTokens));
      const first = group[0].totalTokens;
      drafts.push({
        recommendationType: "USE_CACHE",
        taskType: group[0].taskType,
        agentId: group[0].agentId,
        modelRole: group[0].modelRole,
        sampleSize: group.length,
        currentTokens: current,
        expectedTokens: first,
        currentCost: sum(group.map((trace) => trace.listCost)),
        expectedCost: group[0].listCost,
        riskLevel: "LOW",
        confidence: Math.min(0.95, 0.55 + group.length * 0.05),
        rationale: `Найдено ${group.length} идентичных вызовов с одинаковым cache key. Ответ можно переиспользовать, если не истекла freshness и не изменились версии источников.`,
        affectedContextItems: ["PROMPT_PREFIX", "DYNAMIC_CONTEXT"],
        evidence: { cacheKey, traceIds: group.map((trace) => trace.id) },
      });
    }

    const prefixGroups = new Map<string, typeof traces>();
    for (const trace of traces) {
      if (!trace.staticPrefixHash) continue;
      const key = `${trace.taskType ?? ""}:${trace.agentId ?? ""}:${trace.modelRole ?? ""}:${trace.staticPrefixHash}`;
      prefixGroups.set(key, [...(prefixGroups.get(key) ?? []), trace]);
    }
    for (const [key, group] of prefixGroups) {
      if (group.length < 2) continue;
      const uniquePrefixes = new Set(group.map((trace) => trace.staticPrefixHash)).size;
      if (uniquePrefixes > 1) continue;
      drafts.push({
        recommendationType: "STABILIZE_PREFIX",
        taskType: group[0].taskType,
        agentId: group[0].agentId,
        modelRole: group[0].modelRole,
        sampleSize: group.length,
        currentTokens: sum(group.map((trace) => trace.totalTokens)),
        expectedTokens: null,
        currentCost: sum(group.map((trace) => trace.listCost)),
        expectedCost: null,
        riskLevel: "LOW",
        confidence: 0.7,
        rationale: `Стабильный static prefix повторяется в ${group.length} вызовах. Зафиксировать порядок system/agent/tool/output/editorial blocks, чтобы provider мог применить prompt caching.`,
        affectedContextItems: [
          "SYSTEM_INSTRUCTION",
          "AGENT_INSTRUCTION",
          "TOOL_SCHEMA",
          "OUTPUT_SCHEMA",
          "EDITORIAL_POLICY",
        ],
        evidence: { groupKey: key, traceIds: group.map((trace) => trace.id) },
      });
    }

    for (const trace of traces) {
      const rows = manifestsByTrace.get(trace.id) ?? [];
      const byHash = new Map<string, number>();
      for (const manifest of rows) {
        if (!manifest.contentHash) continue;
        byHash.set(manifest.contentHash, (byHash.get(manifest.contentHash) ?? 0) + 1);
      }
      const duplicates = [...byHash.entries()].filter(([, count]) => count > 1);
      if (duplicates.length) {
        const duplicateTokens = rows
          .filter((manifest) => manifest.contentHash && duplicates.some(([hash]) => hash === manifest.contentHash))
          .reduce((total, manifest) => total + (manifest.tokenEstimate ?? 0), 0);
        drafts.push({
          recommendationType: "REMOVE_EXACT_DUPLICATE",
          taskType: trace.taskType,
          agentId: trace.agentId,
          modelRole: trace.modelRole,
          sampleSize: duplicates.length,
          currentTokens: trace.totalTokens,
          expectedTokens:
            trace.totalTokens !== null ? Math.max(0, trace.totalTokens - duplicateTokens) : null,
          currentCost: trace.listCost,
          expectedCost: null,
          riskLevel: "LOW",
          confidence: 0.9,
          rationale: "В одном context package найдены точные дубликаты по contentHash. Удалять можно только подтверждённые дубликаты с сохранением provenance.",
          affectedContextItems: ["EXACT_DUPLICATE"],
          evidence: { traceId: trace.id, duplicateHashes: duplicates.map(([hash]) => hash) },
        });
      }
      const optionalTokens = rows
        .filter((manifest) => !manifest.required)
        .reduce((total, manifest) => total + (manifest.tokenEstimate ?? 0), 0);
      const allTokens = rows.reduce((total, manifest) => total + (manifest.tokenEstimate ?? 0), 0);
      if (allTokens > 0 && optionalTokens / allTokens >= settings.optionalContextShareThreshold) {
        const hasLargeSource = rows.some(
          (manifest) =>
            !manifest.required &&
            ["SOURCE", "COMPETITOR", "SERP", "WORDSTAT"].includes(manifest.contextItemType),
        );
        drafts.push({
          recommendationType: hasLargeSource ? "SELECT_PASSAGES" : "SUMMARIZE_OPTIONAL_CONTEXT",
          taskType: trace.taskType,
          agentId: trace.agentId,
          modelRole: trace.modelRole,
          sampleSize: 1,
          currentTokens: trace.totalTokens,
          expectedTokens: null,
          currentCost: trace.listCost,
          expectedCost: null,
          riskLevel: "MEDIUM",
          confidence: 0.6,
          rationale: `Optional context занимает ${Math.round((optionalTokens / allTokens) * 100)}% манифеста. ${hasLargeSource ? "Передать релевантные passages вместо полного источника." : "Сжать optional context, сохранив ссылки на исходные entities."}`,
          affectedContextItems: rows
            .filter((manifest) => !manifest.required)
            .map((manifest) => manifest.contextItemType),
          evidence: { traceId: trace.id, optionalTokens, allTokens },
        });
      }
      const outputSchemaTokens = rows
        .filter((manifest) => manifest.contextItemType === "OUTPUT_SCHEMA")
        .reduce((total, manifest) => total + (manifest.tokenEstimate ?? 0), 0);
      if (allTokens > 0 && outputSchemaTokens / allTokens > 0.15) {
        drafts.push({
          recommendationType: "REDUCE_OUTPUT_SCHEMA",
          taskType: trace.taskType,
          agentId: trace.agentId,
          modelRole: trace.modelRole,
          sampleSize: 1,
          currentTokens: trace.totalTokens,
          expectedTokens: null,
          currentCost: trace.listCost,
          expectedCost: null,
          riskLevel: "LOW",
          confidence: 0.65,
          rationale: "Output schema занимает заметную долю контекста. Запрашивать только реально используемые поля.",
          affectedContextItems: ["OUTPUT_SCHEMA"],
          evidence: { traceId: trace.id, outputSchemaTokens, allTokens },
        });
      }
      if (
        trace.reasoningTokens !== null &&
        trace.outputTokens !== null &&
        trace.outputTokens > 0 &&
        trace.reasoningTokens / trace.outputTokens > 0.3
      ) {
        const model = await prisma.modelConfiguration.findFirst({
          where: {
            projectId: input.projectId,
            OR: [
              { modelId: trace.requestedModelId ?? "__none__" },
              { modelId: trace.actualResponseModel ?? "__none__" },
            ],
          },
        });
        if (model?.supportsReasoning !== false) {
          drafts.push({
            recommendationType: "LOWER_REASONING",
            taskType: trace.taskType,
            agentId: trace.agentId,
            modelRole: trace.modelRole,
            sampleSize: 1,
            currentTokens: trace.totalTokens,
            expectedTokens: null,
            currentCost: trace.listCost,
            expectedCost: null,
            riskLevel: "MEDIUM",
            confidence: 0.55,
            rationale: `Reasoning tokens составляют ${Math.round((trace.reasoningTokens / trace.outputTokens) * 100)}% output. Проверить минимально достаточный reasoning на A/B, не снижая качество.`,
            affectedContextItems: ["REASONING"],
            evidence: { traceId: trace.id, reasoningTokens: trace.reasoningTokens, outputTokens: trace.outputTokens },
          });
        }
      }
    }

    const jobGroups = new Map<string, typeof traces>();
    for (const trace of traces) {
      if (!trace.jobId || !trace.promptHash) continue;
      const key = `${trace.jobId}:${trace.promptHash}`;
      jobGroups.set(key, [...(jobGroups.get(key) ?? []), trace]);
    }
    for (const [, group] of jobGroups) {
      if (group.length < 2) continue;
      drafts.push({
        recommendationType: "BATCH_CALLS",
        taskType: group[0].taskType,
        agentId: group[0].agentId,
        modelRole: group[0].modelRole,
        sampleSize: group.length,
        currentTokens: sum(group.map((trace) => trace.totalTokens)),
        expectedTokens: null,
        currentCost: sum(group.map((trace) => trace.listCost)),
        expectedCost: null,
        riskLevel: "MEDIUM",
        confidence: 0.5,
        rationale: "В одном Job повторяется одинаковый запрос. Объединять calls можно только при совместимых permissions и без потери изоляции результатов.",
        affectedContextItems: ["CONVERSATION_HISTORY"],
        evidence: { jobId: group[0].jobId, traceIds: group.map((trace) => trace.id) },
      });
    }

    if (!drafts.length) {
      drafts.push({
        recommendationType: "NO_CHANGE",
        taskType: null,
        agentId: null,
        modelRole: null,
        sampleSize: traces.length,
        currentTokens: totalTokens,
        expectedTokens: totalTokens,
        currentCost: sum(traces.map((trace) => trace.listCost)),
        expectedCost: sum(traces.map((trace) => trace.listCost)),
        riskLevel: "LOW",
        confidence: 0.8,
        rationale: "По текущей выборке измеримой безопасной экономии не найдено.",
        affectedContextItems: [],
        evidence: { callCount: traces.length, totalTokens },
      });
    }

    const uniqueDrafts = [...new Map(
      drafts.map((draft) => [
        `${draft.recommendationType}:${draft.taskType ?? ""}:${draft.agentId ?? ""}:${draft.modelRole ?? ""}`,
        draft,
      ]),
    ).values()];

    const createdRecommendations = [];
    for (const draft of uniqueDrafts) {
      const existing = await prisma.tokenOptimizationRecommendation.findFirst({
        where: {
          projectId: input.projectId,
          environment,
          recommendationType: draft.recommendationType,
          taskType: draft.taskType,
          agentId: draft.agentId,
          modelRole: draft.modelRole,
          status: { in: ["PROPOSED", "ACCEPTED_FOR_TEST", "TESTING"] },
        },
      });
      if (existing) {
        createdRecommendations.push(existing);
        continue;
      }
      const recommendation = await prisma.tokenOptimizationRecommendation.create({
        data: {
          projectId: input.projectId,
          environment,
          testRunId: input.testRunId ?? null,
          agentId: draft.agentId,
          taskType: draft.taskType,
          modelRole: draft.modelRole,
          recommendationType: draft.recommendationType,
          baselinePeriod: `${periodDays}d`,
          sampleSize: draft.sampleSize,
          currentTokens: draft.currentTokens,
          expectedTokens: draft.expectedTokens,
          currentCost: draft.currentCost,
          expectedCost: draft.expectedCost,
          riskLevel: draft.riskLevel,
          confidence: draft.confidence,
          rationale: `${TOKEN_RECOMMENDATION_LABELS[draft.recommendationType]}. ${draft.rationale}`,
          affectedContextItems: json(draft.affectedContextItems),
          evidenceJson: json(draft.evidence),
          status: "PROPOSED",
          createdBy: input.actorId ?? "local-user",
        },
      });
      createdRecommendations.push(recommendation);
    }

    const completed = await prisma.tokenEfficiencyAnalysisRun.update({
      where: { id: run.id },
      data: {
        status: "COMPLETED",
        callCount: traces.length,
        totalTokens,
        recommendationCount: createdRecommendations.length,
        completedAt: new Date(),
        metadata: json({ periodDays, callCount: traces.length, totalTokens }),
      },
    });
    await prisma.job.create({
      data: {
        projectId: input.projectId,
        type: "token-efficiency-analysis",
        status: "waiting-user",
        title: "Token efficiency: рекомендации ожидают review",
        waitingFor: TOKEN_INBOX_WAITING.OPTIMIZATION_REVIEW,
        relatedType: "tokenEfficiencyAnalysisRun",
        relatedId: completed.id,
        payload: json({
          recommendationIds: createdRecommendations.map((row) => row.id),
          environment,
          callCount: traces.length,
          totalTokens,
        }),
        currentStage: "Token optimization review",
        testRunId: input.testRunId ?? null,
      },
    });
    await recordAudit(prisma as unknown as Prisma.TransactionClient, {
      projectId: input.projectId,
      action: "token.analyze",
      entityType: "tokenEfficiencyAnalysisRun",
      entityId: completed.id,
      summary: `Token analysis: calls=${traces.length}, recommendations=${createdRecommendations.length}.`,
      details: {
        environment,
        periodDays,
        callCount: traces.length,
        totalTokens,
        recommendationIds: createdRecommendations.map((row) => row.id),
      },
      actor: input.actorId ?? "local-user",
    }).catch(() => null);
    return {
      analysis: completed,
      recommendations: createdRecommendations,
      status: "COMPLETED" as const,
    };
  } catch (error) {
    await prisma.tokenEfficiencyAnalysisRun.update({
      where: { id: run.id },
      data: {
        status: "FAILED",
        completedAt: new Date(),
        error: error instanceof Error ? error.message : String(error),
      },
    }).catch(() => null);
    if (error instanceof TokenEfficiencyError) throw error;
    throw error;
  }
}

export async function createInitialTokenReviewJob(input: {
  projectId: string;
  environment: string;
}) {
  const existing = await prisma.job.findFirst({
    where: {
      projectId: input.projectId,
      type: "token-efficiency-analysis",
      waitingFor: TOKEN_INBOX_WAITING.INITIAL_REVIEW,
      status: { in: ["queued", "waiting-user", "running"] },
    },
  });
  if (existing) return existing;
  const traces = await prisma.modelCallTrace.count({
    where: { projectId: input.projectId, environment: input.environment },
  });
  const job = await prisma.job.create({
    data: {
      projectId: input.projectId,
      type: "token-efficiency-analysis",
      status: "waiting-user",
      title: "Token efficiency: начальный обзор",
      waitingFor: TOKEN_INBOX_WAITING.INITIAL_REVIEW,
      payload: json({
        environment: input.environment,
        realCalls: traces,
        note: "Недостаточно реальных calls для доказательной оптимизации. Синтетические метрики не используются.",
      }),
      currentStage: "Token efficiency initial review",
    },
  });
  await prisma.auditLog.create({
    data: {
      projectId: input.projectId,
      action: "token.initial_review",
      entityType: "job",
      entityId: job.id,
      summary: "Создан начальный обзор token efficiency без рекомендаций.",
      details: json({ environment: input.environment, realCalls: traces }),
      actor: "local-user",
    },
  });
  return job;
}
