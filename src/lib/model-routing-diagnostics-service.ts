import type { ModelConfiguration } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import {
  type ModelRole,
} from "@/lib/model-routing-types";
import { isModelRole, normalizeModelEnvironment } from "@/lib/model-routing-service";
import {
  callModelDiagnostic,
  diagnosticOutcome,
  type DiagnosticCallResult,
} from "@/lib/model-diagnostics";
import { ModelRoutingError } from "@/lib/model-routing-admin";
import { recordModelCallTrace, hashText } from "@/lib/token-efficiency-service";
import {
  estimateTokensFromText,
  type ContextItemType,
} from "@/lib/token-efficiency-types";

function extractCost(raw: unknown): number | null {
  if (!raw || typeof raw !== "object") return null;
  const usage = (raw as { usage?: Record<string, unknown> }).usage;
  if (!usage || typeof usage !== "object") return null;
  const direct = usage.cost;
  if (typeof direct === "number" && Number.isFinite(direct)) return direct;
  const opencode = usage.opencode;
  if (opencode && typeof opencode === "object") {
    const listCost = (opencode as { list_cost?: unknown }).list_cost;
    if (typeof listCost === "number" && Number.isFinite(listCost)) return listCost;
    const allowance = (opencode as { allowance?: unknown }).allowance;
    if (typeof allowance === "number" && Number.isFinite(allowance)) return allowance;
  }
  return null;
}

function extractCachedTokens(raw: unknown): number | null {
  if (!raw || typeof raw !== "object") return null;
  const usage = (raw as { usage?: Record<string, unknown> }).usage;
  if (!usage || typeof usage !== "object") return null;
  const details = usage.prompt_tokens_details;
  if (details && typeof details === "object") {
    const cached = (details as { cached_tokens?: unknown }).cached_tokens;
    if (typeof cached === "number" && Number.isFinite(cached)) return cached;
  }
  return null;
}

function extractAllowance(raw: unknown): number | null {
  if (!raw || typeof raw !== "object") return null;
  const usage = (raw as { usage?: Record<string, unknown> }).usage;
  if (!usage || typeof usage !== "object") return null;
  const opencode = usage.opencode;
  if (opencode && typeof opencode === "object") {
    const allowance = (opencode as { allowance?: unknown }).allowance;
    if (typeof allowance === "number" && Number.isFinite(allowance)) return allowance;
  }
  return null;
}

export type DiagnosticRecordResult = {
  modelConfigurationId: string;
  modelName: string;
  status: "PASS" | "WARN" | "FAIL" | "UNKNOWN";
  notes: string[];
  httpStatus: number | null;
  configuredModelId: string | null;
  actualResponseModel: string | null;
  fallbackDetected: boolean;
  structuredOutput: boolean;
  languageRu: boolean;
  latencyMs: number;
  tokenUsage: DiagnosticCallResult["tokenUsage"];
  costUsd: number | null;
  finishReason: string | null;
  error: string | null;
};

async function persistDiagnostic(input: {
  projectId: string;
  environment: string;
  role: string | null;
  agentId: string | null;
  model: ModelConfiguration;
  result: DiagnosticCallResult;
  status: "PASS" | "WARN" | "FAIL" | "UNKNOWN";
  notes: string[];
  actor: string;
  testRunId?: string | null;
}) {
  const costUsd = extractCost(input.result.raw);
  const run = await prisma.$transaction(async (tx) => {
    const created = await tx.modelDiagnosticRun.create({
      data: {
        projectId: input.projectId,
        environment: input.environment,
        role: input.role,
        agentId: input.agentId,
        modelConfigurationId: input.model.id,
        status: input.status,
        httpStatus: input.result.httpStatus,
        configuredModelId: input.result.configuredModelId,
        actualResponseModel: input.result.actualResponseModel,
        fallbackDetected: input.result.fallbackDetected,
        structuredOutput: input.result.structuredOutput,
        languageRu: input.result.languageRu,
        tokenUsageJson: input.result.tokenUsage ? JSON.stringify(input.result.tokenUsage) : null,
        latencyMs: input.result.latencyMs,
        finishReason: input.result.finishReason,
        error: input.result.error,
        rawJson: input.result.raw ? JSON.stringify(input.result.raw).slice(0, 40_000) : null,
        testRunId: input.testRunId ?? input.model.testRunId ?? null,
        createdBy: input.actor,
      },
    });
    await tx.modelConfiguration.update({
      where: { id: input.model.id },
      data: {
        lastDiagnosticAt: new Date(),
        lastDiagnosticStatus: input.status,
        lastActualResponseModel: input.result.actualResponseModel,
        lastLatencyMs: input.result.latencyMs,
        lastError: input.result.error,
        ...(input.result.structuredOutput ? { supportsStructuredOutput: true } : {}),
      },
    });
    await tx.modelUsageEvent.create({
      data: {
        projectId: input.projectId,
        environment: input.environment,
        role: input.role,
        agentId: input.agentId,
        taskType: "MODEL_DIAGNOSTICS",
        modelConfigurationId: input.model.id,
        requestedModelId: input.result.configuredModelId,
        actualResponseModel: input.result.actualResponseModel,
        fallbackReason: input.result.fallbackDetected ? "MODEL_MISMATCH" : null,
        attempt: 1,
        status: input.status,
        latencyMs: input.result.latencyMs,
        inputTokens: input.result.tokenUsage?.prompt ?? null,
        outputTokens: input.result.tokenUsage?.completion ?? null,
        costUsd,
        testRunId: input.testRunId ?? null,
      },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      action: "model_diagnostic.run",
      entityType: "ModelDiagnosticRun",
      entityId: created.id,
      summary: `Диагностика ${input.model.name}: ${input.status}.`,
      details: {
        role: input.role,
        environment: input.environment,
        configuredModelId: input.result.configuredModelId,
        actualResponseModel: input.result.actualResponseModel,
        fallbackDetected: input.result.fallbackDetected,
        notes: input.notes,
        error: input.result.error,
      },
      actor: input.actor,
    });
    return created;
  });
  return { run, costUsd };
}

async function diagnoseOne(input: {
  projectId: string;
  environment: string;
  role: string | null;
  agentId: string | null;
  model: ModelConfiguration;
  actor: string;
  timeoutSeconds?: number;
  testRunId?: string | null;
}): Promise<DiagnosticRecordResult> {
  if (input.model.provider === "heuristic" || input.model.provider === "mock") {
    const status = "UNKNOWN" as const;
    const notes = ["Heuristic provider: сетевой вызов не выполняется."];
    const result: DiagnosticCallResult = {
      ok: true,
      httpStatus: null,
      configuredModelId: input.model.modelId,
      actualResponseModel: input.model.modelId,
      actualModelSource: "NONE",
      fallbackDetected: false,
      structuredOutput: false,
      languageRu: false,
      tokenUsage: null,
      latencyMs: 0,
      finishReason: null,
      error: null,
      content: null,
      raw: null,
    };
    await persistDiagnostic({
      ...input,
      result,
      status,
      notes,
    });
    return {
      modelConfigurationId: input.model.id,
      modelName: input.model.name,
      status,
      notes,
      httpStatus: null,
      configuredModelId: input.model.modelId,
      actualResponseModel: input.model.modelId,
      fallbackDetected: false,
      structuredOutput: false,
      languageRu: false,
      latencyMs: 0,
      tokenUsage: null,
      costUsd: null,
      finishReason: null,
      error: null,
    };
  }
  const result = await callModelDiagnostic(input.model, {
    timeoutMs: (input.timeoutSeconds ?? 30) * 1_000,
  });
  const outcome = diagnosticOutcome(result);
  const persisted = await persistDiagnostic({
    ...input,
    result,
    status: outcome.status,
    notes: outcome.notes,
  });
  const systemInstruction = "Ты диагностический endpoint. Отвечай минимально и строго JSON.";
  const userPrompt = "Ответь строго JSON без пояснений: {\"status\":\"ok\",\"lang\":\"ru\",\"word\":\"готово\"}. Ответ должен быть на русском языке.";
  const manifests: Array<{
    contextItemType: ContextItemType;
    sourceEntityType: string;
    sourceEntityId?: string | null;
    tokenEstimate?: number | null;
    required?: boolean;
    selectedReason?: string | null;
    contentHash?: string | null;
    orderIndex?: number;
    cacheable?: boolean;
  }> = [
    {
      contextItemType: "SYSTEM_INSTRUCTION",
      sourceEntityType: "modelDiagnostic",
      sourceEntityId: input.model.id,
      tokenEstimate: estimateTokensFromText(systemInstruction),
      required: true,
      selectedReason: "Диагностическая системная инструкция.",
      contentHash: hashText(systemInstruction),
      orderIndex: 0,
      cacheable: true,
    },
    {
      contextItemType: "OTHER",
      sourceEntityType: "modelDiagnostic",
      sourceEntityId: input.model.id,
      tokenEstimate: estimateTokensFromText(userPrompt),
      required: true,
      selectedReason: "Минимальный диагностический запрос.",
      contentHash: hashText(userPrompt),
      orderIndex: 1,
      cacheable: false,
    },
  ];
  if (result.structuredOutput) {
    manifests.push({
      contextItemType: "OUTPUT_SCHEMA",
      sourceEntityType: "modelDiagnostic",
      sourceEntityId: input.model.id,
      tokenEstimate: estimateTokensFromText('{"type":"json_object"}'),
      required: true,
      selectedReason: "Проверка structured output.",
      contentHash: hashText('{"type":"json_object"}'),
      orderIndex: 2,
      cacheable: true,
    });
  }
  const cachedInputTokens = extractCachedTokens(result.raw);
  await recordModelCallTrace(
    {
      projectId: input.projectId,
      environment: input.environment,
      testRunId: input.testRunId ?? null,
      jobId: null,
      agentId: input.agentId,
      taskType: "MODEL_DIAGNOSTICS",
      modelRole: input.role,
      requestedModelId: input.model.modelId,
      actualResponseModel: result.actualResponseModel,
      fallbackUsed: result.fallbackDetected,
      fallbackReason: result.fallbackDetected ? "MODEL_MISMATCH" : null,
      promptHash: hashText(`${systemInstruction}\n\n${userPrompt}`),
      staticPrefixHash: hashText(systemInstruction),
      dynamicContextHash: hashText(userPrompt),
      cacheReported: cachedInputTokens !== null,
      cachedInputTokens,
      inputTokens: result.tokenUsage?.prompt ?? null,
      outputTokens: result.tokenUsage?.completion ?? null,
      reasoningTokens: result.tokenUsage?.reasoning ?? null,
      totalTokens: result.tokenUsage?.total ?? null,
      listCost: persisted.costUsd,
      goAllowanceCost: extractAllowance(result.raw),
      latencyMs: result.latencyMs,
      status: outcome.status,
      finishReason: result.finishReason,
      metadata: { diagnostic: true, notes: outcome.notes },
    },
    manifests,
  );
  return {
    modelConfigurationId: input.model.id,
    modelName: input.model.name,
    status: outcome.status,
    notes: outcome.notes,
    httpStatus: result.httpStatus,
    configuredModelId: result.configuredModelId,
    actualResponseModel: result.actualResponseModel,
    fallbackDetected: result.fallbackDetected,
    structuredOutput: result.structuredOutput,
    languageRu: result.languageRu,
    latencyMs: result.latencyMs,
    tokenUsage: result.tokenUsage,
    costUsd: persisted.costUsd,
    finishReason: result.finishReason,
    error: result.error,
  };
}

async function assignedModelIdsForRole(
  projectId: string,
  environment: string,
  role: ModelRole,
) {
  const config = await prisma.modelRoleConfiguration.findUnique({
    where: { projectId_environment_role: { projectId, environment, role } },
  });
  if (!config) return [];
  return [
    config.primaryModelConfigurationId,
    config.fallbackModelConfigurationId,
    config.budgetModelConfigurationId,
    config.reviewerModelConfigurationId,
  ].filter((id): id is string => Boolean(id));
}

export async function runAssignedModelDiagnostics(input: {
  projectId: string;
  environment: string;
  role?: ModelRole;
  modelConfigurationIds?: string[];
  actor?: string;
  timeoutSeconds?: number;
  testRunId?: string | null;
}) {
  const environment = normalizeModelEnvironment(input.environment);
  const actor = input.actor ?? "local-user";
  let ids = [...new Set(input.modelConfigurationIds ?? [])];
  if (input.role) {
    if (!isModelRole(input.role)) {
      throw new ModelRoutingError("Неизвестная роль.", 400, "UNKNOWN_ROLE");
    }
    ids = [...new Set([...ids, ...(await assignedModelIdsForRole(input.projectId, environment, input.role))])];
  } else if (!ids.length) {
    const configs = await prisma.modelRoleConfiguration.findMany({
      where: { projectId: input.projectId, environment },
    });
    for (const config of configs) {
      ids.push(
        ...[
          config.primaryModelConfigurationId,
          config.fallbackModelConfigurationId,
          config.budgetModelConfigurationId,
          config.reviewerModelConfigurationId,
        ].filter((id): id is string => Boolean(id)),
      );
    }
    ids = [...new Set(ids)];
  }
  if (!ids.length) {
    throw new ModelRoutingError(
      "Нет назначенных моделей для диагностики. Сначала настройте роли.",
      422,
      "NO_ASSIGNED_MODELS",
    );
  }
  const models = await prisma.modelConfiguration.findMany({
    where: { projectId: input.projectId, id: { in: ids } },
    orderBy: { name: "asc" },
  });
  if (models.length !== ids.length) {
    throw new ModelRoutingError("Некоторые модели не найдены в проекте.", 404, "MODEL_NOT_FOUND");
  }
  const results: DiagnosticRecordResult[] = [];
  for (const model of models) {
    const configForModel = await prisma.modelRoleConfiguration.findFirst({
      where: {
        projectId: input.projectId,
        environment,
        OR: [
          { primaryModelConfigurationId: model.id },
          { fallbackModelConfigurationId: model.id },
          { budgetModelConfigurationId: model.id },
          { reviewerModelConfigurationId: model.id },
        ],
      },
      select: { role: true },
    });
    const roleForModel = input.role ?? configForModel?.role ?? null;
    results.push(
      await diagnoseOne({
        projectId: input.projectId,
        environment,
        role: roleForModel,
        agentId: null,
        model,
        actor,
        timeoutSeconds: input.timeoutSeconds,
        testRunId: input.testRunId,
      }),
    );
  }
  const summary = {
    total: results.length,
    pass: results.filter((result) => result.status === "PASS").length,
    warn: results.filter((result) => result.status === "WARN").length,
    fail: results.filter((result) => result.status === "FAIL").length,
    unknown: results.filter((result) => result.status === "UNKNOWN").length,
  };
  return { environment, results, summary };
}

export async function executePreviewCall(input: {
  projectId: string;
  environment: string;
  agentId?: string | null;
  taskType?: string | null;
  mode?: "FAST" | "BALANCED" | "QUALITY";
  markPrimaryUnavailable?: boolean;
  actor?: string;
}) {
  const { resolveEffectiveRouting } = await import("@/lib/model-routing-service");
  const routing = await resolveEffectiveRouting({
    projectId: input.projectId,
    environment: input.environment,
    agentId: input.agentId,
    taskType: input.taskType,
    mode: input.mode,
    markPrimaryUnavailable: input.markPrimaryUnavailable,
  });
  if (!routing.effectiveModelConfigurationId) {
    throw new ModelRoutingError(
      routing.reason.at(-1) ?? "Маршрут не выбрал модель.",
      422,
      "NO_EFFECTIVE_MODEL",
    );
  }
  const model = await prisma.modelConfiguration.findFirst({
    where: { id: routing.effectiveModelConfigurationId, projectId: input.projectId },
  });
  if (!model) throw new ModelRoutingError("Effective model не найдена.", 404, "MODEL_NOT_FOUND");
  const result = await diagnoseOne({
    projectId: input.projectId,
    environment: normalizeModelEnvironment(input.environment),
    role: routing.role,
    agentId: input.agentId ?? null,
    model,
    actor: input.actor ?? "local-user",
    timeoutSeconds: routing.limits.timeoutSeconds,
  });
  return { routing, diagnostic: result };
}
