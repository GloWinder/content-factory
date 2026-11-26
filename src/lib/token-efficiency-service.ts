import { createHash } from "node:crypto";
import type { ModelCallTrace, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { normalizeModelEnvironment } from "@/lib/model-routing-service";
import {
  BUDGET_ACTIONS,
  CACHE_EXCLUDED_TASK_TYPES,
  FORBIDDEN_REMOVABLE_ITEM_TYPES,
  TOKEN_ANALYSIS_DEFAULTS,
  TOKEN_ANALYSIS_SETTINGS_KEYS,
  TOKEN_INBOX_WAITING,
  cacheHitPercent,
  periodStart,
  type BudgetAction,
  type ContextItemType,
} from "@/lib/token-efficiency-types";
import { json, parseJson } from "@/lib/preference-service";

export class TokenEfficiencyError extends Error {
  constructor(
    message: string,
    public readonly statusCode = 400,
    public readonly code = "TOKEN_EFFICIENCY_ERROR",
  ) {
    super(message);
    this.name = "TokenEfficiencyError";
  }
}

export function hashText(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function buildResponseCacheKey(input: {
  taskType: string;
  promptHash: string;
  staticPrefixHash: string;
  dynamicContextHash: string;
  modelId: string;
  parametersHash: string;
  toolSchemaVersion?: string | null;
  outputSchemaVersion?: string | null;
  preferenceProfileVersion?: number | null;
  articleVersionId?: string | null;
  sourceVersionHash?: string | null;
}) {
  return hashText(
    JSON.stringify({
      taskType: input.taskType,
      promptHash: input.promptHash,
      staticPrefixHash: input.staticPrefixHash,
      dynamicContextHash: input.dynamicContextHash,
      modelId: input.modelId,
      parametersHash: input.parametersHash,
      toolSchemaVersion: input.toolSchemaVersion ?? null,
      outputSchemaVersion: input.outputSchemaVersion ?? null,
      preferenceProfileVersion: input.preferenceProfileVersion ?? null,
      articleVersionId: input.articleVersionId ?? null,
      sourceVersionHash: input.sourceVersionHash ?? null,
    }),
  );
}

export function isResponseCacheEligible(input: {
  taskType: string | null | undefined;
  freshnessExpiresAt?: Date | null;
  regenerateRequested?: boolean;
  articleVersionChanged?: boolean;
  sourcesChanged?: boolean;
  requiresFreshData?: boolean;
  now?: Date;
}) {
  if (input.taskType && CACHE_EXCLUDED_TASK_TYPES.has(input.taskType)) return false;
  if (input.regenerateRequested) return false;
  if (input.articleVersionChanged) return false;
  if (input.sourcesChanged) return false;
  if (input.requiresFreshData) return false;
  if (input.freshnessExpiresAt) {
    const now = input.now ?? new Date();
    if (input.freshnessExpiresAt.getTime() <= now.getTime()) return false;
  }
  return true;
}

export function buildStaticPrefix(input: {
  systemInstruction: string;
  agentInstruction: string;
  toolSchemas?: string;
  outputSchema?: string;
  editorialPolicy?: string;
}) {
  return [
    input.systemInstruction,
    input.agentInstruction,
    input.toolSchemas ?? "",
    input.outputSchema ?? "",
    input.editorialPolicy ?? "",
  ]
    .filter(Boolean)
    .join("\n\n---\n\n");
}

export async function getTokenAnalysisSettings(projectId: string) {
  const rows = await prisma.setting.findMany({
    where: {
      projectId,
      key: { in: Object.values(TOKEN_ANALYSIS_SETTINGS_KEYS) },
    },
  });
  const values = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  const role = await prisma.modelRoleConfiguration.findFirst({
    where: { projectId, role: "TOKEN_OPTIMIZER_MODEL" },
  });
  const numeric = (value: string | undefined, fallback: number) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };
  return {
    minimumCallsForAnalysis:
      role?.minimumCallsForAnalysis ??
      numeric(
        values[TOKEN_ANALYSIS_SETTINGS_KEYS.minimumCalls],
        TOKEN_ANALYSIS_DEFAULTS.minimumCallsForAnalysis,
      ),
    minimumTokensForAnalysis:
      role?.minimumTokensForAnalysis ??
      numeric(
        values[TOKEN_ANALYSIS_SETTINGS_KEYS.minimumTokens],
        TOKEN_ANALYSIS_DEFAULTS.minimumTokensForAnalysis,
      ),
    qualityTolerance:
      role?.qualityTolerance ??
      numeric(
        values[TOKEN_ANALYSIS_SETTINGS_KEYS.qualityTolerance],
        TOKEN_ANALYSIS_DEFAULTS.qualityTolerance,
      ),
    optionalContextShareThreshold:
      numeric(
        values[TOKEN_ANALYSIS_SETTINGS_KEYS.optionalShare],
        TOKEN_ANALYSIS_DEFAULTS.optionalContextShareThreshold,
      ),
    excludedTaskTypes: parseJson<string[]>(role?.excludedTaskTypes, []),
  };
}

export type TraceInput = {
  projectId: string;
  environment?: string;
  testRunId?: string | null;
  jobId?: string | null;
  agentId?: string | null;
  taskType?: string | null;
  modelRole?: string | null;
  requestedModelId?: string | null;
  actualResponseModel?: string | null;
  fallbackUsed?: boolean;
  fallbackReason?: string | null;
  contextPackageId?: string | null;
  contextVersion?: number | null;
  promptHash?: string | null;
  staticPrefixHash?: string | null;
  dynamicContextHash?: string | null;
  responseCacheKey?: string | null;
  responseHash?: string | null;
  cacheEligible?: boolean;
  cacheReported?: boolean;
  cacheHit?: boolean;
  cacheWriteTokens?: number | null;
  inputTokens?: number | null;
  cachedInputTokens?: number | null;
  outputTokens?: number | null;
  reasoningTokens?: number | null;
  totalTokens?: number | null;
  estimatedCost?: number | null;
  providerReportedCost?: number | null;
  listCost?: number | null;
  goAllowanceCost?: number | null;
  billingSource?: string | null;
  latencyMs?: number | null;
  timeToFirstTokenMs?: number | null;
  retryCount?: number;
  status?: string;
  finishReason?: string | null;
  qualityEvaluationId?: string | null;
  preferenceProfileVersion?: number | null;
  articleVersionId?: string | null;
  sourceVersionHash?: string | null;
  freshnessExpiresAt?: Date | null;
  metadata?: Record<string, unknown> | null;
};

export async function recordModelCallTrace(
  input: TraceInput,
  manifests: Array<{
    contextItemType: ContextItemType;
    sourceEntityType: string;
    sourceEntityId?: string | null;
    versionId?: string | null;
    tokenEstimate?: number | null;
    required?: boolean;
    selectedReason?: string | null;
    omittedReason?: string | null;
    relevanceScore?: number | null;
    contentHash?: string | null;
    orderIndex?: number;
    cacheable?: boolean;
  }> = [],
) {
  const environment = normalizeModelEnvironment(input.environment);
  const totalTokens =
    input.totalTokens ??
    (input.inputTokens !== null && input.inputTokens !== undefined &&
    input.outputTokens !== null && input.outputTokens !== undefined
      ? input.inputTokens + input.outputTokens
      : null);
  const cacheHit =
    input.cacheReported === true &&
    input.cachedInputTokens !== null &&
    input.cachedInputTokens !== undefined &&
    input.cachedInputTokens > 0;
  const trace = await prisma.modelCallTrace.create({
    data: {
      projectId: input.projectId,
      environment,
      testRunId: input.testRunId ?? null,
      jobId: input.jobId ?? null,
      agentId: input.agentId ?? null,
      taskType: input.taskType ?? null,
      modelRole: input.modelRole ?? null,
      requestedModelId: input.requestedModelId ?? null,
      actualResponseModel: input.actualResponseModel ?? null,
      fallbackUsed: input.fallbackUsed ?? false,
      fallbackReason: input.fallbackReason ?? null,
      contextPackageId: input.contextPackageId ?? null,
      contextVersion: input.contextVersion ?? null,
      promptHash: input.promptHash ?? null,
      staticPrefixHash: input.staticPrefixHash ?? null,
      dynamicContextHash: input.dynamicContextHash ?? null,
      responseCacheKey: input.responseCacheKey ?? null,
      responseHash: input.responseHash ?? null,
      cacheEligible: input.cacheEligible ?? false,
      cacheReported: input.cacheReported ?? false,
      cacheHit,
      cacheWriteTokens: input.cacheWriteTokens ?? null,
      inputTokens: input.inputTokens ?? null,
      cachedInputTokens: input.cachedInputTokens ?? null,
      outputTokens: input.outputTokens ?? null,
      reasoningTokens: input.reasoningTokens ?? null,
      totalTokens,
      estimatedCost: input.estimatedCost ?? null,
      providerReportedCost: input.providerReportedCost ?? null,
      listCost: input.listCost ?? null,
      goAllowanceCost: input.goAllowanceCost ?? null,
      billingSource: input.billingSource ?? null,
      latencyMs: input.latencyMs ?? null,
      timeToFirstTokenMs: input.timeToFirstTokenMs ?? null,
      retryCount: input.retryCount ?? 0,
      status: input.status ?? "UNKNOWN",
      finishReason: input.finishReason ?? null,
      qualityEvaluationId: input.qualityEvaluationId ?? null,
      preferenceProfileVersion: input.preferenceProfileVersion ?? null,
      articleVersionId: input.articleVersionId ?? null,
      sourceVersionHash: input.sourceVersionHash ?? null,
      freshnessExpiresAt: input.freshnessExpiresAt ?? null,
      metadata: input.metadata ? json(input.metadata) : null,
      completedAt: new Date(),
    },
  });
  if (manifests.length) {
    await prisma.contextManifest.createMany({
      data: manifests.map((manifest, index) => ({
        projectId: input.projectId,
        modelCallTraceId: trace.id,
        contextItemType: manifest.contextItemType,
        sourceEntityType: manifest.sourceEntityType,
        sourceEntityId: manifest.sourceEntityId ?? null,
        versionId: manifest.versionId ?? null,
        tokenEstimate: manifest.tokenEstimate ?? null,
        required: manifest.required ?? false,
        selectedReason: manifest.selectedReason ?? null,
        omittedReason: manifest.omittedReason ?? null,
        relevanceScore: manifest.relevanceScore ?? null,
        contentHash: manifest.contentHash ?? null,
        orderIndex: manifest.orderIndex ?? index,
        cacheable: manifest.cacheable ?? false,
        testRunId: input.testRunId ?? null,
      })),
    });
  }
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "token.trace.create",
    entityType: "modelCallTrace",
    entityId: trace.id,
    summary: `Model call trace: ${trace.status}, ${trace.totalTokens ?? "UNKNOWN"} tokens.`,
    details: {
      environment,
      taskType: trace.taskType,
      agentId: trace.agentId,
      modelRole: trace.modelRole,
      requestedModelId: trace.requestedModelId,
      actualResponseModel: trace.actualResponseModel,
      promptHash: trace.promptHash,
      staticPrefixHash: trace.staticPrefixHash,
      dynamicContextHash: trace.dynamicContextHash,
      responseCacheKey: trace.responseCacheKey,
      cacheEligible: trace.cacheEligible,
      cacheReported: trace.cacheReported,
    },
    actor: "local-user",
  }).catch(() => null);
  return trace;
}

export async function listModelCallTraces(input: {
  projectId: string;
  environment?: string;
  agentId?: string;
  taskType?: string;
  status?: string;
  limit?: number;
}) {
  return prisma.modelCallTrace.findMany({
    where: {
      projectId: input.projectId,
      ...(input.environment ? { environment: normalizeModelEnvironment(input.environment) } : {}),
      ...(input.agentId ? { agentId: input.agentId } : {}),
      ...(input.taskType ? { taskType: input.taskType } : {}),
      ...(input.status ? { status: input.status } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(1_000, input.limit ?? 200),
  });
}

export async function getModelCallTrace(projectId: string, traceId: string) {
  const [trace, manifests] = await Promise.all([
    prisma.modelCallTrace.findFirst({ where: { id: traceId, projectId } }),
    prisma.contextManifest.findMany({
      where: { modelCallTraceId: traceId, projectId },
      orderBy: { orderIndex: "asc" },
    }),
  ]);
  if (!trace) throw new TokenEfficiencyError("Model call trace не найден.", 404, "TRACE_NOT_FOUND");
  return { trace, manifests };
}

function percentile(values: number[], p: number) {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

function sumNullable(values: Array<number | null | undefined>) {
  const present = values.filter((value): value is number => typeof value === "number");
  return present.length ? present.reduce((sum, value) => sum + value, 0) : null;
}

export async function getTokenOverview(input: {
  projectId: string;
  environment: string;
  days?: number;
}) {
  const environment = normalizeModelEnvironment(input.environment);
  const since = new Date(Date.now() - (input.days ?? 30) * 24 * 60 * 60 * 1000);
  const traces = await prisma.modelCallTrace.findMany({
    where: { projectId: input.projectId, environment, createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    take: 10_000,
  });
  const latencies = traces.map((trace) => trace.latencyMs).filter((value): value is number => typeof value === "number");
  const inputTokens = sumNullable(traces.map((trace) => trace.inputTokens));
  const cachedTokens = sumNullable(traces.map((trace) => trace.cachedInputTokens));
  const outputTokens = sumNullable(traces.map((trace) => trace.outputTokens));
  const reasoningTokens = sumNullable(traces.map((trace) => trace.reasoningTokens));
  const totalTokens = sumNullable(traces.map((trace) => trace.totalTokens));
  const listCost = sumNullable(traces.map((trace) => trace.listCost));
  const providerCost = sumNullable(traces.map((trace) => trace.providerReportedCost));
  const estimatedCost = sumNullable(traces.map((trace) => trace.estimatedCost));
  const goAllowance = sumNullable(traces.map((trace) => trace.goAllowanceCost));
  const unknownUsage = traces.filter((trace) => trace.totalTokens === null).length;
  const retries = traces.reduce((sum, trace) => sum + trace.retryCount, 0);
  const cacheEligible = traces.filter((trace) => trace.cacheEligible).length;
  const cacheReported = traces.filter((trace) => trace.cacheReported).length;
  const groups = <T extends string | null>(key: (trace: ModelCallTrace) => T) => {
    const map = new Map<string, { calls: number; totalTokens: number | null; listCost: number | null; latencyMs: number | null }>();
    for (const trace of traces) {
      const name = key(trace) ?? "UNKNOWN";
      const row = map.get(name) ?? { calls: 0, totalTokens: null, listCost: null, latencyMs: null };
      row.calls += 1;
      if (trace.totalTokens !== null) row.totalTokens = (row.totalTokens ?? 0) + trace.totalTokens;
      if (trace.listCost !== null) row.listCost = (row.listCost ?? 0) + trace.listCost;
      if (trace.latencyMs !== null) row.latencyMs = (row.latencyMs ?? 0) + trace.latencyMs;
      map.set(name, row);
    }
    return [...map.entries()].map(([name, row]) => ({
      name,
      ...row,
      averageLatencyMs: row.calls ? Math.round((row.latencyMs ?? 0) / row.calls) : null,
    }));
  };
  const repeatedPromptHashes = [...new Set(
    traces
      .map((trace) => trace.promptHash)
      .filter((value): value is string => Boolean(value))
      .filter((hash, index, all) => all.indexOf(hash) !== index),
  )];
  return {
    environment,
    days: input.days ?? 30,
    totalCalls: traces.length,
    inputTokens,
    cachedInputTokens: cachedTokens,
    outputTokens,
    reasoningTokens,
    totalTokens,
    unknownUsageCalls: unknownUsage,
    listCost,
    providerReportedCost: providerCost,
    estimatedCost,
    goAllowanceCost: goAllowance,
    cacheEligible,
    cacheReported,
    cacheHitPercent: cacheHitPercent(inputTokens, cachedTokens),
    latencyP50: percentile(latencies, 50),
    latencyP95: percentile(latencies, 95),
    retryCount: retries,
    retryRate: traces.length ? Number((retries / traces.length).toFixed(4)) : null,
    byRole: groups((trace) => trace.modelRole),
    byAgent: groups((trace) => trace.agentId),
    byTaskType: groups((trace) => trace.taskType),
    byModel: groups((trace) => trace.actualResponseModel ?? trace.requestedModelId),
    byEnvironment: groups((trace) => trace.environment),
    largestCalls: traces
      .slice()
      .sort((a, b) => (b.totalTokens ?? -1) - (a.totalTokens ?? -1))
      .slice(0, 10),
    repeatedPromptHashes,
  };
}

export async function getAgentTokenStats(projectId: string, environment: string) {
  const traces = await prisma.modelCallTrace.findMany({
    where: { projectId, environment: normalizeModelEnvironment(environment) },
    orderBy: { createdAt: "desc" },
    take: 5_000,
  });
  const map = new Map<string, {
    calls: number; input: number | null; output: number | null; reasoning: number | null;
    cached: number | null; cost: number | null; latency: number | null; retries: number;
  }>();
  for (const trace of traces) {
    const agent = trace.agentId ?? "UNASSIGNED";
    const row = map.get(agent) ?? { calls: 0, input: null, output: null, reasoning: null, cached: null, cost: null, latency: null, retries: 0 };
    row.calls += 1;
    if (trace.inputTokens !== null) row.input = (row.input ?? 0) + trace.inputTokens;
    if (trace.outputTokens !== null) row.output = (row.output ?? 0) + trace.outputTokens;
    if (trace.reasoningTokens !== null) row.reasoning = (row.reasoning ?? 0) + trace.reasoningTokens;
    if (trace.cachedInputTokens !== null) row.cached = (row.cached ?? 0) + trace.cachedInputTokens;
    if (trace.listCost !== null) row.cost = (row.cost ?? 0) + trace.listCost;
    if (trace.latencyMs !== null) row.latency = (row.latency ?? 0) + trace.latencyMs;
    row.retries += trace.retryCount;
    map.set(agent, row);
  }
  return [...map.entries()].map(([agentId, row]) => ({
    agentId,
    calls: row.calls,
    inputTokens: row.input,
    outputTokens: row.output,
    reasoningTokens: row.reasoning,
    cachedInputTokens: row.cached,
    listCost: row.cost,
    averageLatencyMs: row.calls ? Math.round((row.latency ?? 0) / row.calls) : null,
    retries: row.retries,
  }));
}

export async function getRoleTokenStats(projectId: string, environment: string) {
  const traces = await prisma.modelCallTrace.findMany({
    where: { projectId, environment: normalizeModelEnvironment(environment) },
    take: 5_000,
  });
  const map = new Map<string, { calls: number; tokens: number | null; cost: number | null; cache: number | null; fallbacks: number }>();
  for (const trace of traces) {
    const role = trace.modelRole ?? "UNASSIGNED";
    const row = map.get(role) ?? { calls: 0, tokens: null, cost: null, cache: null, fallbacks: 0 };
    row.calls += 1;
    if (trace.totalTokens !== null) row.tokens = (row.tokens ?? 0) + trace.totalTokens;
    if (trace.listCost !== null) row.cost = (row.cost ?? 0) + trace.listCost;
    if (trace.cachedInputTokens !== null) row.cache = (row.cache ?? 0) + trace.cachedInputTokens;
    if (trace.fallbackUsed) row.fallbacks += 1;
    map.set(role, row);
  }
  return [...map.entries()].map(([role, row]) => ({
    role,
    calls: row.calls,
    totalTokens: row.tokens,
    listCost: row.cost,
    cachedInputTokens: row.cache,
    fallbackRate: row.calls ? Number((row.fallbacks / row.calls).toFixed(4)) : null,
  }));
}

export async function getCacheStats(projectId: string, environment: string) {
  const traces = await prisma.modelCallTrace.findMany({
    where: { projectId, environment: normalizeModelEnvironment(environment) },
    orderBy: { createdAt: "desc" },
    take: 5_000,
  });
  const eligible = traces.filter((trace) => trace.cacheEligible);
  const reported = traces.filter((trace) => trace.cacheReported);
  const hits = traces.filter((trace) => trace.cacheHit);
  return {
    calls: traces.length,
    cacheEligible: eligible.length,
    cacheReported: reported.length,
    cacheHits: hits.length,
    inputTokens: sumNullable(traces.map((trace) => trace.inputTokens)),
    cachedInputTokens: sumNullable(traces.map((trace) => trace.cachedInputTokens)),
    cacheHitPercent: cacheHitPercent(
      sumNullable(traces.map((trace) => trace.inputTokens)),
      sumNullable(traces.map((trace) => trace.cachedInputTokens)),
    ),
    unknownCacheEvidence: traces.filter((trace) => trace.cacheEligible && !trace.cacheReported).length,
    missSpike: eligible.length >= 10 && hits.length / eligible.length < 0.2,
  };
}

export async function listContextPackages(input: {
  projectId: string;
  environment: string;
  status?: string;
  taskType?: string;
}) {
  return prisma.contextPackage.findMany({
    where: {
      projectId: input.projectId,
      environment: normalizeModelEnvironment(input.environment),
      ...(input.status ? { status: input.status } : {}),
      ...(input.taskType ? { taskType: input.taskType } : {}),
    },
    orderBy: [{ taskType: "asc" }, { version: "desc" }],
    take: 200,
  });
}

export async function getApprovedContextPackage(input: {
  projectId: string;
  environment: string;
  taskType: string;
  agentId?: string | null;
  modelRole?: string | null;
}) {
  const environment = normalizeModelEnvironment(input.environment);
  return prisma.contextPackage.findFirst({
    where: {
      projectId: input.projectId,
      environment,
      taskType: input.taskType,
      status: `APPROVED_${environment}`,
      ...(input.agentId ? { agentId: input.agentId } : {}),
      ...(input.modelRole ? { modelRole: input.modelRole } : {}),
    },
    orderBy: { version: "desc" },
  });
}

export async function createContextPackage(input: {
  projectId: string;
  environment: string;
  taskType: string;
  agentId?: string | null;
  modelRole?: string | null;
  staticPrefix: string;
  dynamicContext: string;
  requiredItems: Array<{ type: ContextItemType; sourceEntityId?: string | null; tokenEstimate?: number | null; reason?: string | null }>;
  optionalItems: Array<{ type: ContextItemType; sourceEntityId?: string | null; tokenEstimate?: number | null; reason?: string | null }>;
  tokenBudget?: number | null;
  outputBudget?: number | null;
  qualityPolicy?: Record<string, unknown> | null;
  cachePolicy?: Record<string, unknown> | null;
  status?: "DRAFT" | "PROPOSED";
  testRunId?: string | null;
  actorId?: string;
}) {
  const environment = normalizeModelEnvironment(input.environment);
  const maxVersion = await prisma.contextPackage.aggregate({
    where: {
      projectId: input.projectId,
      environment,
      taskType: input.taskType,
      agentId: input.agentId ?? null,
      modelRole: input.modelRole ?? null,
    },
    _max: { version: true },
  });
  const version = (maxVersion._max.version ?? 0) + 1;
  const requiredTypes = new Set(input.requiredItems.map((item) => item.type));
  if (!requiredTypes.size) {
    throw new TokenEfficiencyError("Context package требует requiredItems.", 422, "REQUIRED_ITEMS_EMPTY");
  }
  return prisma.$transaction(async (tx) => {
    const created = await tx.contextPackage.create({
      data: {
        projectId: input.projectId,
        environment,
        taskType: input.taskType,
        agentId: input.agentId ?? null,
        modelRole: input.modelRole ?? null,
        version,
        status: input.status ?? "PROPOSED",
        staticPrefix: input.staticPrefix,
        dynamicContext: input.dynamicContext,
        requiredItems: json(input.requiredItems),
        optionalItems: json(input.optionalItems),
        tokenBudget: input.tokenBudget ?? null,
        outputBudget: input.outputBudget ?? null,
        qualityPolicy: input.qualityPolicy ? json(input.qualityPolicy) : null,
        cachePolicy: input.cachePolicy ? json(input.cachePolicy) : null,
        testRunId: input.testRunId ?? null,
        createdBy: input.actorId ?? "local-user",
      },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      action: "token.context_package.create",
      entityType: "contextPackage",
      entityId: created.id,
      summary: `ContextPackage ${input.taskType} v${version} создан (${created.status}).`,
      details: {
        environment,
        requiredItems: input.requiredItems,
        optionalItems: input.optionalItems,
        tokenBudget: input.tokenBudget ?? null,
      },
      actor: input.actorId ?? "local-user",
    });
    return created;
  });
}

export function validatePreservedRequiredItems(input: {
  baselineRequired: Array<{ type: string }>;
  optimizedItems: Array<{ type: string }>;
}) {
  const optimizedTypes = new Set(input.optimizedItems.map((item) => item.type));
  const missing = input.baselineRequired.filter(
    (item) => FORBIDDEN_REMOVABLE_ITEM_TYPES.has(item.type) && !optimizedTypes.has(item.type),
  );
  return {
    ok: missing.length === 0,
    missingRequiredTypes: missing.map((item) => item.type),
  };
}

export async function approveContextPackage(input: {
  projectId: string;
  packageId: string;
  environment: string;
  expectedStatus?: string;
  expectedVersion?: number;
  confirmation?: string | null;
  actorId?: string;
}) {
  const pkg = await prisma.contextPackage.findFirst({
    where: { id: input.packageId, projectId: input.projectId },
  });
  if (!pkg) throw new TokenEfficiencyError("ContextPackage не найден.", 404, "PACKAGE_NOT_FOUND");
  const environment = normalizeModelEnvironment(input.environment);
  if (pkg.environment !== environment) {
    throw new TokenEfficiencyError("Environment ContextPackage не совпадает.", 409, "ENVIRONMENT_MISMATCH");
  }
  if (input.expectedStatus && pkg.status !== input.expectedStatus) {
    throw new TokenEfficiencyError(
      `Stale state: ожидался ${input.expectedStatus}, текущий ${pkg.status}.`,
      409,
      "STALE_STATUS",
    );
  }
  if (input.expectedVersion !== undefined && pkg.version !== input.expectedVersion) {
    throw new TokenEfficiencyError(
      `Stale state: ожидалась версия ${input.expectedVersion}, текущая ${pkg.version}.`,
      409,
      "STALE_VERSION",
    );
  }
  const status = `APPROVED_${environment}`;
  if (environment === "PRODUCTION") {
    const expected = `APPLY TOKEN OPTIMIZATION: ${pkg.id}`;
    if ((input.confirmation ?? "").trim() !== expected) {
      throw new TokenEfficiencyError(
        `Для PRODUCTION требуется точное подтверждение: ${expected}`,
        403,
        "PRODUCTION_CONFIRMATION_REQUIRED",
      );
    }
  }
  return prisma.$transaction(async (tx) => {
    await tx.contextPackage.updateMany({
      where: {
        projectId: input.projectId,
        environment,
        taskType: pkg.taskType,
        agentId: pkg.agentId,
        modelRole: pkg.modelRole,
        status,
      },
      data: { status: "SUPERSEDED", supersededAt: new Date() },
    });
    const approved = await tx.contextPackage.update({
      where: { id: pkg.id },
      data: {
        status,
        approvedBy: input.actorId ?? "local-user",
        approvedAt: new Date(),
      },
    });
    await tx.auditLog.create({
      data: {
        projectId: input.projectId,
        action: "token.context_package.approve",
        entityType: "contextPackage",
        entityId: pkg.id,
        summary: `ContextPackage v${pkg.version} утверждён: ${status}.`,
        details: json({ environment, taskType: pkg.taskType }),
        actor: input.actorId ?? "local-user",
      },
    });
    return approved;
  });
}

export async function rollbackContextPackage(input: {
  projectId: string;
  packageId: string;
  environment: string;
  confirmation?: string | null;
  reason?: string | null;
  actorId?: string;
}) {
  const source = await prisma.contextPackage.findFirst({
    where: { id: input.packageId, projectId: input.projectId },
  });
  if (!source) throw new TokenEfficiencyError("ContextPackage не найден.", 404, "PACKAGE_NOT_FOUND");
  const environment = normalizeModelEnvironment(input.environment);
  if (environment === "PRODUCTION") {
    const expected = `ROLLBACK TOKEN OPTIMIZATION: ${source.id}`;
    if ((input.confirmation ?? "").trim() !== expected) {
      throw new TokenEfficiencyError(
        `Для PRODUCTION rollback требуется точное подтверждение: ${expected}`,
        403,
        "PRODUCTION_CONFIRMATION_REQUIRED",
      );
    }
  }
  const maxVersion = await prisma.contextPackage.aggregate({
    where: {
      projectId: input.projectId,
      environment,
      taskType: source.taskType,
      agentId: source.agentId,
      modelRole: source.modelRole,
    },
    _max: { version: true },
  });
  const version = (maxVersion._max.version ?? 0) + 1;
  return prisma.$transaction(async (tx) => {
    await tx.contextPackage.updateMany({
      where: {
        projectId: input.projectId,
        environment,
        taskType: source.taskType,
        agentId: source.agentId,
        modelRole: source.modelRole,
        status: `APPROVED_${environment}`,
      },
      data: { status: "SUPERSEDED", supersededAt: new Date() },
    });
    const created = await tx.contextPackage.create({
      data: {
        projectId: input.projectId,
        environment,
        taskType: source.taskType,
        agentId: source.agentId,
        modelRole: source.modelRole,
        version,
        status: `APPROVED_${environment}`,
        staticPrefix: source.staticPrefix,
        dynamicContext: source.dynamicContext,
        requiredItems: source.requiredItems,
        optionalItems: source.optionalItems,
        tokenBudget: source.tokenBudget,
        outputBudget: source.outputBudget,
        qualityPolicy: source.qualityPolicy,
        cachePolicy: source.cachePolicy,
        createdBy: input.actorId ?? "local-user",
        approvedBy: input.actorId ?? "local-user",
        approvedAt: new Date(),
      },
    });
    await tx.auditLog.create({
      data: {
        projectId: input.projectId,
        action: "token.context_package.rollback",
        entityType: "contextPackage",
        entityId: created.id,
        summary: `Rollback ContextPackage v${source.version} → v${version}.`,
        details: json({ sourcePackageId: source.id, reason: input.reason ?? null, environment }),
        actor: input.actorId ?? "local-user",
      },
    });
    return created;
  });
}

export async function listTokenRecommendations(input: {
  projectId: string;
  environment: string;
  status?: string;
  limit?: number;
}) {
  return prisma.tokenOptimizationRecommendation.findMany({
    where: {
      projectId: input.projectId,
      environment: normalizeModelEnvironment(input.environment),
      ...(input.status ? { status: input.status } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(500, input.limit ?? 100),
  });
}

export async function updateRecommendationStatus(input: {
  projectId: string;
  recommendationId: string;
  environment: string;
  expectedStatus?: string;
  expectedVersion?: number;
  status: string;
  confirmation?: string | null;
  actorId?: string;
}) {
  const rec = await prisma.tokenOptimizationRecommendation.findFirst({
    where: { id: input.recommendationId, projectId: input.projectId },
  });
  if (!rec) throw new TokenEfficiencyError("Рекомендация не найдена.", 404, "RECOMMENDATION_NOT_FOUND");
  const environment = normalizeModelEnvironment(input.environment);
  if (rec.environment !== environment) {
    throw new TokenEfficiencyError("Environment не совпадает.", 409, "ENVIRONMENT_MISMATCH");
  }
  if (input.expectedStatus && rec.status !== input.expectedStatus) {
    throw new TokenEfficiencyError(
      `Stale state: ожидался ${input.expectedStatus}, текущий ${rec.status}.`,
      409,
      "STALE_STATUS",
    );
  }
  if (input.expectedVersion !== undefined && rec.version !== input.expectedVersion) {
    throw new TokenEfficiencyError(
      `Stale state: ожидалась версия ${input.expectedVersion}, текущая ${rec.version}.`,
      409,
      "STALE_VERSION",
    );
  }
  if (environment === "PRODUCTION" && input.status === "APPROVED_PRODUCTION") {
    const expected = `APPLY TOKEN OPTIMIZATION: ${rec.id}`;
    if ((input.confirmation ?? "").trim() !== expected) {
      throw new TokenEfficiencyError(
        `Для PRODUCTION требуется точное подтверждение: ${expected}`,
        403,
        "PRODUCTION_CONFIRMATION_REQUIRED",
      );
    }
  }
  return prisma.$transaction(async (tx) => {
    const updated = await tx.tokenOptimizationRecommendation.update({
      where: { id: rec.id },
      data: {
        status: input.status,
        version: { increment: 1 },
        ...(input.status.startsWith("APPROVED") || input.status === "TEST_PASSED"
          ? { reviewedAt: new Date() }
          : {}),
        ...(input.status.startsWith("APPROVED") ? { appliedAt: new Date() } : {}),
      },
    });
    await tx.auditLog.create({
      data: {
        projectId: input.projectId,
        action: "token.recommendation.status",
        entityType: "tokenOptimizationRecommendation",
        entityId: rec.id,
        summary: `Рекомендация ${rec.id}: ${rec.status} → ${input.status}.`,
        details: json({ environment, before: rec.status, after: input.status }),
        actor: input.actorId ?? "local-user",
      },
    });
    return updated;
  });
}

export async function createTokenExperiment(input: {
  projectId: string;
  environment: string;
  recommendationId: string;
  testRunId?: string | null;
  factorChanged: string;
  baseline?: Record<string, unknown> | null;
  optimized?: Record<string, unknown> | null;
  metrics?: Record<string, unknown> | null;
  sampleSize?: number;
  notes?: string | null;
  actorId?: string;
}) {
  const rec = await prisma.tokenOptimizationRecommendation.findFirst({
    where: { id: input.recommendationId, projectId: input.projectId },
  });
  if (!rec) throw new TokenEfficiencyError("Рекомендация не найдена.", 404, "RECOMMENDATION_NOT_FOUND");
  return prisma.tokenOptimizationExperiment.create({
    data: {
      projectId: input.projectId,
      environment: normalizeModelEnvironment(input.environment),
      testRunId: input.testRunId ?? null,
      recommendationId: rec.id,
      status: input.metrics ? "READY" : "DRAFT",
      factorChanged: input.factorChanged,
      baselineJson: input.baseline ? json(input.baseline) : null,
      optimizedJson: input.optimized ? json(input.optimized) : null,
      metricsJson: input.metrics ? json(input.metrics) : null,
      sampleSize: input.sampleSize ?? 0,
      notes: input.notes ?? null,
      createdBy: input.actorId ?? "local-user",
    },
  });
}

export type TokenExperimentMetrics = {
  sampleSize?: number;
  requiredContextPreserved?: boolean;
  baseline?: Record<string, number | boolean | null>;
  optimized?: Record<string, number | boolean | null>;
};

export function evaluateTokenExperiment(input: {
  metrics: TokenExperimentMetrics;
  qualityTolerance: number;
  minimumSampleSize?: number;
}) {
  const sampleSize = Number(input.metrics.sampleSize ?? 0);
  const minimumSampleSize = input.minimumSampleSize ?? 5;
  const baseline = input.metrics.baseline ?? {};
  const optimized = input.metrics.optimized ?? {};
  const gates: Array<{ gate: string; ok: boolean; detail: string }> = [];
  if (sampleSize < minimumSampleSize) {
    return {
      verdict: "INSUFFICIENT_DATA" as const,
      gates: [{ gate: "sample_size", ok: false, detail: `${sampleSize} < ${minimumSampleSize}` }],
      savingsTokens: null,
      savingsCost: null,
    };
  }
  const baselineTokens = typeof baseline.totalTokens === "number" ? baseline.totalTokens : null;
  const optimizedTokens = typeof optimized.totalTokens === "number" ? optimized.totalTokens : null;
  const savingsTokens =
    baselineTokens !== null && optimizedTokens !== null ? baselineTokens - optimizedTokens : null;
  gates.push({
    gate: "required_context_preserved",
    ok: input.metrics.requiredContextPreserved !== false,
    detail: input.metrics.requiredContextPreserved === false ? "required context потерян" : "ok",
  });
  const baselineCompleteness = typeof baseline.completeness === "number" ? baseline.completeness : null;
  const optimizedCompleteness = typeof optimized.completeness === "number" ? optimized.completeness : null;
  gates.push({
    gate: "completeness",
    ok:
      baselineCompleteness === null ||
      optimizedCompleteness === null ||
      optimizedCompleteness >= baselineCompleteness,
    detail: `${optimizedCompleteness ?? "UNKNOWN"} vs ${baselineCompleteness ?? "UNKNOWN"}`,
  });
  const baselineEvidence = typeof baseline.evidenceCoverage === "number" ? baseline.evidenceCoverage : null;
  const optimizedEvidence = typeof optimized.evidenceCoverage === "number" ? optimized.evidenceCoverage : null;
  gates.push({
    gate: "evidence_coverage",
    ok:
      baselineEvidence === null ||
      optimizedEvidence === null ||
      optimizedEvidence >= baselineEvidence,
    detail: `${optimizedEvidence ?? "UNKNOWN"} vs ${baselineEvidence ?? "UNKNOWN"}`,
  });
  const newHigh = Number(optimized.newHigh ?? 0);
  const newCritical = Number(optimized.newCritical ?? 0);
  gates.push({ gate: "new_high", ok: newHigh === 0, detail: String(newHigh) });
  gates.push({ gate: "new_critical", ok: newCritical === 0, detail: String(newCritical) });
  const baselineHuman = typeof baseline.humanScore === "number" ? baseline.humanScore : null;
  const optimizedHuman = typeof optimized.humanScore === "number" ? optimized.humanScore : null;
  gates.push({
    gate: "human_score",
    ok:
      baselineHuman === null ||
      optimizedHuman === null ||
      optimizedHuman >= baselineHuman - input.qualityTolerance,
    detail: `${optimizedHuman ?? "UNKNOWN"} vs ${baselineHuman ?? "UNKNOWN"} (tolerance ${input.qualityTolerance})`,
  });
  gates.push({
    gate: "measurable_savings",
    ok: savingsTokens !== null && savingsTokens > 0,
    detail: savingsTokens === null ? "UNKNOWN" : String(savingsTokens),
  });
  const verdict = gates.every((gate) => gate.ok) ? ("PASSED" as const) : ("FAILED" as const);
  return {
    verdict,
    gates,
    savingsTokens,
    savingsCost:
      typeof baseline.listCost === "number" && typeof optimized.listCost === "number"
        ? Number((baseline.listCost - optimized.listCost).toFixed(6))
        : null,
  };
}

export async function evaluateTokenExperimentById(input: {
  projectId: string;
  experimentId: string;
  metrics?: TokenExperimentMetrics | null;
  actorId?: string;
}) {
  const experiment = await prisma.tokenOptimizationExperiment.findFirst({
    where: { id: input.experimentId, projectId: input.projectId },
  });
  if (!experiment) throw new TokenEfficiencyError("Experiment не найден.", 404, "EXPERIMENT_NOT_FOUND");
  const settings = await getTokenAnalysisSettings(input.projectId);
  const metrics =
    input.metrics ??
    parseJson<TokenExperimentMetrics>(experiment.metricsJson, {});
  const evaluation = evaluateTokenExperiment({
    metrics,
    qualityTolerance: settings.qualityTolerance,
  });
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.tokenOptimizationExperiment.update({
      where: { id: experiment.id },
      data: {
        status: evaluation.verdict === "PASSED" ? "PASSED" : evaluation.verdict === "FAILED" ? "FAILED" : "INSUFFICIENT_DATA",
        verdict: evaluation.verdict,
        metricsJson: json({ ...metrics, evaluation }),
        qualityGatesJson: json(evaluation.gates),
        sampleSize: Number(metrics.sampleSize ?? 0),
      },
    });
    await tx.tokenOptimizationRecommendation.update({
      where: { id: experiment.recommendationId },
      data: {
        status: evaluation.verdict === "PASSED" ? "TEST_PASSED" : "TEST_FAILED",
        version: { increment: 1 },
        qualityBaseline:
          typeof metrics.baseline?.humanScore === "number" ? metrics.baseline.humanScore : null,
        qualityAfterTest:
          typeof metrics.optimized?.humanScore === "number" ? metrics.optimized.humanScore : null,
        actualTokensAfterTest:
          typeof metrics.optimized?.totalTokens === "number" ? metrics.optimized.totalTokens : null,
        actualCostAfterTest:
          typeof metrics.optimized?.listCost === "number" ? metrics.optimized.listCost : null,
        reviewedAt: new Date(),
      },
    });
    await tx.auditLog.create({
      data: {
        projectId: input.projectId,
        action: "token.experiment.evaluate",
        entityType: "tokenOptimizationExperiment",
        entityId: experiment.id,
        summary: `A/B experiment ${experiment.id}: ${evaluation.verdict}.`,
        details: json({ evaluation, sampleSize: metrics.sampleSize ?? 0 }),
        actor: input.actorId ?? "local-user",
      },
    });
    return row;
  });
  return { experiment: updated, evaluation };
}

export async function listTokenExperiments(input: {
  projectId: string;
  environment: string;
  limit?: number;
}) {
  return prisma.tokenOptimizationExperiment.findMany({
    where: { projectId: input.projectId, environment: normalizeModelEnvironment(input.environment) },
    orderBy: { createdAt: "desc" },
    take: Math.min(200, input.limit ?? 50),
  });
}

export async function listTokenBudgets(projectId: string, environment: string) {
  return prisma.tokenBudget.findMany({
    where: { projectId, environment: normalizeModelEnvironment(environment) },
    orderBy: [{ scopeType: "asc" }, { createdAt: "asc" }],
  });
}

export async function setTokenBudgetEnabled(input: {
  projectId: string;
  budgetId: string;
  enabled: boolean;
  actorId?: string;
}) {
  const existing = await prisma.tokenBudget.findFirst({
    where: { id: input.budgetId, projectId: input.projectId },
  });
  if (!existing) throw new TokenEfficiencyError("Budget не найден.", 404, "BUDGET_NOT_FOUND");
  const saved = await prisma.tokenBudget.update({
    where: { id: existing.id },
    data: {
      enabled: input.enabled,
      version: { increment: 1 },
      updatedBy: input.actorId ?? "local-user",
    },
  });
  await prisma.auditLog.create({
    data: {
      projectId: input.projectId,
      action: input.enabled ? "token.budget.enable" : "token.budget.disable",
      entityType: "tokenBudget",
      entityId: saved.id,
      summary: `Token budget ${saved.scopeType}/${saved.periodType}/${saved.limitType} ${input.enabled ? "включён" : "отключён"}.`,
      details: JSON.stringify({ before: existing.enabled, after: saved.enabled }),
      actor: input.actorId ?? "local-user",
    },
  });
  return saved;
}

export async function upsertTokenBudget(input: {
  projectId: string;
  budgetId?: string | null;
  environment: string;
  scopeType: string;
  scopeValue?: string | null;
  periodType: string;
  limitType: string;
  limitValue: number;
  warningThreshold?: number;
  action: BudgetAction;
  enabled?: boolean;
  expectedVersion?: number;
  testRunId?: string | null;
  actorId?: string;
}) {
  if (!BUDGET_ACTIONS.includes(input.action)) {
    throw new TokenEfficiencyError("Неизвестное действие бюджета.", 422, "UNKNOWN_BUDGET_ACTION");
  }
  const environment = normalizeModelEnvironment(input.environment);
  const existing = input.budgetId
    ? await prisma.tokenBudget.findFirst({ where: { id: input.budgetId, projectId: input.projectId } })
    : await prisma.tokenBudget.findFirst({
        where: {
          projectId: input.projectId,
          environment,
          scopeType: input.scopeType,
          scopeValue: input.scopeValue ?? null,
          periodType: input.periodType,
          limitType: input.limitType,
        },
      });
  if (existing && input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
    throw new TokenEfficiencyError(
      `Stale state: ожидалась версия ${input.expectedVersion}, текущая ${existing.version}.`,
      409,
      "STALE_VERSION",
    );
  }
  const saved = existing
    ? await prisma.tokenBudget.update({
        where: { id: existing.id },
        data: {
          limitValue: input.limitValue,
          warningThreshold: input.warningThreshold ?? existing.warningThreshold,
          action: input.action,
          enabled: input.enabled ?? existing.enabled,
          version: { increment: 1 },
          updatedBy: input.actorId ?? "local-user",
        },
      })
    : await prisma.tokenBudget.create({
        data: {
          projectId: input.projectId,
          environment,
          scopeType: input.scopeType,
          scopeValue: input.scopeValue ?? null,
          periodType: input.periodType,
          limitType: input.limitType,
          limitValue: input.limitValue,
          warningThreshold: input.warningThreshold ?? 0.8,
          action: input.action,
          enabled: input.enabled ?? true,
          testRunId: input.testRunId ?? null,
          createdBy: input.actorId ?? "local-user",
          updatedBy: input.actorId ?? "local-user",
        },
      });
  await prisma.auditLog.create({
    data: {
      projectId: input.projectId,
      action: existing ? "token.budget.update" : "token.budget.create",
      entityType: "tokenBudget",
      entityId: saved.id,
      summary: `Token budget ${saved.scopeType}/${saved.periodType}/${saved.limitType} = ${saved.limitValue}.`,
      details: json({ before: existing, after: saved }),
      actor: input.actorId ?? "local-user",
    },
  });
  return saved;
}

function budgetUsageValue(traces: ModelCallTrace[], limitType: string) {
  if (limitType === "CALL_COUNT") return traces.length;
  if (limitType === "INPUT_TOKENS") return sumNullable(traces.map((trace) => trace.inputTokens));
  if (limitType === "OUTPUT_TOKENS") return sumNullable(traces.map((trace) => trace.outputTokens));
  if (limitType === "TOTAL_TOKENS") return sumNullable(traces.map((trace) => trace.totalTokens));
  if (limitType === "LIST_COST") return sumNullable(traces.map((trace) => trace.listCost));
  if (limitType === "PROVIDER_COST") return sumNullable(traces.map((trace) => trace.providerReportedCost));
  return null;
}

export async function evaluateTokenBudgets(input: {
  projectId: string;
  environment: string;
  role?: string | null;
  agentId?: string | null;
  taskType?: string | null;
  modelConfigurationId?: string | null;
  estimatedTokens?: number;
  /** Уже зарезервированные, но ещё не завершённые вызовы MODEL_BACKED. */
  pendingCalls?: number;
  pendingInputTokens?: number;
  pendingOutputTokens?: number;
  /** Пустой период счётчика — это 0 вызовов/токенов, но не UNKNOWN provider usage. */
  zeroWhenNoTraces?: boolean;
  /** Позволяет оценивать бюджет внутри транзакции резервации. */
  client?: Prisma.TransactionClient;
}) {
  const environment = normalizeModelEnvironment(input.environment);
  const db = input.client ?? prisma;
  const budgets = await db.tokenBudget.findMany({
    where: { projectId: input.projectId, environment, enabled: true },
  });
  const results = [];
  for (const budget of budgets) {
    if (budget.scopeType === "ROLE" && budget.scopeValue && input.role && budget.scopeValue !== input.role) continue;
    if (budget.scopeType === "AGENT" && budget.scopeValue && input.agentId && budget.scopeValue !== input.agentId) continue;
    if (budget.scopeType === "TASK_TYPE" && budget.scopeValue && input.taskType && budget.scopeValue !== input.taskType) continue;
    if (budget.scopeType === "MODEL" && budget.scopeValue && input.modelConfigurationId && budget.scopeValue !== input.modelConfigurationId) continue;
    if (budget.scopeType === "ENVIRONMENT" && budget.scopeValue && budget.scopeValue !== environment) continue;
    if (budget.scopeType === "PROJECT" || budget.scopeType === "GLOBAL") {
      // project/global budgets apply to all scopes in this project
    }
    const start = periodStart(budget.periodType as "DAY" | "WEEK" | "MONTH");
    const traces = await db.modelCallTrace.findMany({
      where: {
        projectId: input.projectId,
        environment,
        createdAt: { gte: start },
        ...(budget.scopeType === "ROLE" ? { modelRole: budget.scopeValue } : {}),
        ...(budget.scopeType === "AGENT" ? { agentId: budget.scopeValue } : {}),
        ...(budget.scopeType === "TASK_TYPE" ? { taskType: budget.scopeValue } : {}),
      },
      select: {
        inputTokens: true,
        outputTokens: true,
        totalTokens: true,
        listCost: true,
        providerReportedCost: true,
      },
    });
    const rawUsed = budgetUsageValue(traces as ModelCallTrace[], budget.limitType);
    const counterType = ["CALL_COUNT", "INPUT_TOKENS", "OUTPUT_TOKENS", "TOTAL_TOKENS"].includes(budget.limitType);
    const used = rawUsed === null && input.zeroWhenNoTraces && traces.length === 0 && counterType
      ? 0
      : rawUsed;
    if (used === null) {
      results.push({ budgetId: budget.id, status: "UNKNOWN", used: null, limit: budget.limitValue, action: budget.action });
      continue;
    }
    const pending =
      budget.limitType === "CALL_COUNT"
        ? input.pendingCalls ?? 0
        : budget.limitType === "INPUT_TOKENS" || budget.limitType === "TOTAL_TOKENS"
          ? input.pendingInputTokens ?? 0
          : budget.limitType === "OUTPUT_TOKENS"
            ? input.pendingOutputTokens ?? 0
            : 0;
    const projected = used + pending + (budget.limitType === "TOTAL_TOKENS" || budget.limitType === "INPUT_TOKENS" ? input.estimatedTokens ?? 0 : 0);
    const ratio = budget.limitValue > 0 ? projected / budget.limitValue : 1;
    // CALL_COUNT: лимит 4 разрешает ровно 4 вызова; токенные лимиты блокируются при достижении.
    const exceeded = budget.limitType === "CALL_COUNT"
      ? projected > budget.limitValue
      : ratio >= 1;
    const status =
      exceeded
        ? budget.action === "BLOCK"
          ? "BLOCK"
          : budget.action === "PAUSE"
            ? "PAUSE"
            : budget.action === "REQUIRE_APPROVAL"
              ? "REQUIRE_APPROVAL"
              : "WARN"
        : ratio >= budget.warningThreshold
          ? "WARN"
          : "OK";
    results.push({
      budgetId: budget.id,
      scopeType: budget.scopeType,
      scopeValue: budget.scopeValue,
      periodType: budget.periodType,
      limitType: budget.limitType,
      used,
      pending,
      projected,
      limit: budget.limitValue,
      ratio: Number(ratio.toFixed(4)),
      action: budget.action,
      status,
    });
  }
  const priority: Record<string, number> = { BLOCK: 5, PAUSE: 4, REQUIRE_APPROVAL: 3, WARN: 2, UNKNOWN: 1, OK: 0 };
  const worst = results.reduce(
    (current, row) => (priority[row.status] > priority[current] ? row.status : current),
    "OK",
  );
  return { status: worst, budgets: results };
}

export async function listTokenHistory(projectId: string, limit = 100) {
  const rows = await prisma.auditLog.findMany({
    where: { projectId, action: { startsWith: "token." } },
    orderBy: { createdAt: "desc" },
    take: Math.min(500, limit),
  });
  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    summary: row.summary,
    actor: row.actor,
    entityType: row.entityType,
    entityId: row.entityId,
    details: parseJson<Record<string, unknown> | null>(row.details, null),
    createdAt: row.createdAt.toISOString(),
  }));
}

export { TOKEN_INBOX_WAITING };
