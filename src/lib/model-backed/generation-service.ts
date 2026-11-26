import { prisma } from "@/lib/db";
import { modelConfigurationStatus } from "@/lib/model-configuration";
import { resolveEffectiveRouting } from "@/lib/model-routing-service";
import { recordModelCallTrace } from "@/lib/token-efficiency-service";
import { callStructuredModel, type CostStatus, type ModelUsage } from "@/lib/model-backed/model-client";
import {
  assessModelBackedReadiness,
  commitReservation,
  releaseReservation,
  reserveModelGeneration,
} from "@/lib/model-backed/budget-guard";
import {
  isModelBackedOptInEnabled,
  normalizeGenerationMode,
  type GenerationMode,
} from "@/lib/model-backed/generation-config";
import { compileWriterPrompt, getWriterProfile, listPromptModifiers } from "@/lib/writer-prompt-modifiers";

export { isModelBackedOptInEnabled, normalizeGenerationMode, type GenerationMode };
import {
  MODEL_BACKED_TASK_TYPES,
  PROMPT_REGISTRY,
  diagnosePromptResponse,
  parsePromptResponse,
  promptHash,
  type ModelBackedTaskType,
} from "@/lib/model-backed/prompt-registry";

export type ModelGenerationStatus =
  | "OK"
  | "MODEL_BACKED_DISABLED"
  | "BLOCKED_BY_BUDGET"
  | "BLOCKED_BY_BUDGET_CONFIGURATION"
  | "DUPLICATE_OPERATION"
  | "BLOCKED_BY_MISSING_CREDENTIALS"
  | "NO_MODEL_CONFIGURED"
  | "MODEL_MISMATCH"
  | "INVALID_RESPONSE"
  | "MALFORMED_JSON"
  | "EMPTY_CONTENT"
  | "SCHEMA_MISMATCH"
  | "TRUNCATED_RESPONSE"
  | "CALL_FAILED";

export type ModelGenerationMeta = {
  mode: "MODEL_BACKED";
  status: ModelGenerationStatus;
  promptId: string;
  promptVersion: string;
  promptHash: string;
  environment: string;
  role: string | null;
  taskType: string;
  routingSource: string | null;
  requestedModel: string | null;
  actualModel: string | null;
  mismatch: boolean;
  usage: ModelUsage;
  costStatus: CostStatus;
  latencyMs: number;
  finishReason: string | null;
  traceId: string | null;
  error: string | null;
  validation: import("@/lib/model-backed/prompt-registry").PromptValidationDiagnostic | null;
  budget: {
    operationId: string;
    status: string;
    estimatedInputTokens: number;
    requestedOutputTokens: number;
    blockers: string[];
  } | null;
};

function blockedMeta(input: {
  taskType: ModelBackedTaskType;
  environment: string;
  status: ModelGenerationStatus;
  error: string;
  budget?: ModelGenerationMeta["budget"];
}): ModelGenerationMeta {
  const prompt = PROMPT_REGISTRY[input.taskType];
  return {
    mode: "MODEL_BACKED",
    status: input.status,
    promptId: prompt.id,
    promptVersion: prompt.version,
    promptHash: promptHash(input.taskType),
    environment: input.environment,
    role: null,
    taskType: input.taskType,
    routingSource: null,
    requestedModel: null,
    actualModel: null,
    mismatch: false,
    usage: {
      inputTokens: null,
      cachedInputTokens: null,
      outputTokens: null,
      reasoningTokens: null,
      totalTokens: null,
      listCost: null,
      allowanceCost: null,
      billingSource: null,
    },
    costStatus: "UNKNOWN",
    latencyMs: 0,
    finishReason: null,
    traceId: null,
    error: input.error,
    validation: null,
    budget: input.budget ?? null,
  };
}

const EMPTY_USAGE: ModelUsage = {
  inputTokens: null,
  cachedInputTokens: null,
  outputTokens: null,
  reasoningTokens: null,
  totalTokens: null,
  listCost: null,
  allowanceCost: null,
  billingSource: null,
};

export type ModelBackedResult<T = unknown> = { ok: true; data: T; meta: ModelGenerationMeta } | { ok: false; meta: ModelGenerationMeta };

/**
 * Единственная точка входа для model-backed генерации Factory.
 * Не делает сетевых вызовов без явного opt-in и не подменяет ошибку fixture-результатом.
 */
export async function runModelBackedGeneration<T extends ModelBackedTaskType>(input: {
  projectId: string;
  environment: string;
  taskType: T;
  variables: Record<string, string>;
  factoryRunId?: string | null;
  factoryVariantId?: string | null;
  writerProfileId?: string | null;
  testRunId?: string | null;
  operationId: string;
}): Promise<ModelBackedResult> {
  if (!isModelBackedOptInEnabled()) {
    return {
      ok: false,
      meta: blockedMeta({
        taskType: input.taskType,
        environment: input.environment,
        status: "MODEL_BACKED_DISABLED",
        error: "MODEL_BACKED отключён: задайте CONTENT_FACTORY_MODEL_BACKED_ENABLED=true и настройте модель.",
      }),
    };
  }
  const routing = await resolveEffectiveRouting({
    projectId: input.projectId,
    environment: input.environment,
    agentId: null,
    taskType: input.taskType,
    mode: "QUALITY",
  });
  const modelId = routing.effectiveModelConfigurationId;
  if (!modelId || routing.source === "NONE" || routing.source === "MANUAL_SELECTION_REQUIRED" || routing.source === "SERVICE_ONLY" || routing.waitingFor) {
    return {
      ok: false,
      meta: blockedMeta({
        taskType: input.taskType,
        environment: input.environment,
        status: "NO_MODEL_CONFIGURED",
        error: routing.manualInstruction ?? "Для роли WRITER_MODEL не настроена модель. Проверьте /settings/models.",
      }),
    };
  }
  const model = await prisma.modelConfiguration.findFirst({
    where: { id: modelId, projectId: input.projectId },
  });
  if (!model || modelConfigurationStatus(model).status !== "CONFIGURED") {
    return {
      ok: false,
      meta: blockedMeta({
        taskType: input.taskType,
        environment: input.environment,
        status: "BLOCKED_BY_MISSING_CREDENTIALS",
        error: "Модель не сконфигурирована или переменная apiKeyEnv не задана. Настройте модель в /settings/models.",
      }),
    };
  }

  const prompt = PROMPT_REGISTRY[input.taskType];
  const userPrompt = prompt.buildUser(input.variables);
  let systemPrompt = prompt.system;
  let writerProfileMeta: { writerProfileId: string; writerProfileVersion: number; compiledHash: string; modifierIds: string[] } | null = null;
  if (input.taskType === MODEL_BACKED_TASK_TYPES.FACTORY_ARTICLE && input.writerProfileId) {
    const writerProfile = await getWriterProfile(input.writerProfileId);
    if (writerProfile && writerProfile.projectId === input.projectId && writerProfile.active) {
      const modifiers = await listPromptModifiers(writerProfile.id);
      const compiled = await compileWriterPrompt({
        profile: { id: writerProfile.id, version: writerProfile.version, name: writerProfile.name, description: writerProfile.description, language: writerProfile.language },
        modifiers,
        channel: input.environment,
        goal: "PRACTICAL_SOLUTION",
        audience: input.variables.audience ?? null,
        targetCharacters: 3700,
      });
      systemPrompt = `${prompt.system}\n\nWRITER PROFILE INSTRUCTIONS:\n${compiled.resolvedInstructions.map((item) => `- ${item}`).join("\n")}\n\nCOMPILED HASH: ${compiled.compiledHash}`;
      writerProfileMeta = {
        writerProfileId: writerProfile.id,
        writerProfileVersion: writerProfile.version,
        compiledHash: compiled.compiledHash,
        modifierIds: compiled.modifierIds,
      };
    }
  }
  const reservation = await reserveModelGeneration({
    projectId: input.projectId,
    environment: input.environment,
    role: routing.role ?? "WRITER_MODEL",
    taskType: input.taskType,
    modelConfigurationId: modelId,
    system: systemPrompt,
    user: userPrompt,
    roleLimits: {
      maxOutputTokens: routing.limits.maxOutputTokens,
      monthlyCallLimit: routing.limits.monthlyCallLimit,
      monthlyTokenLimit: routing.limits.monthlyTokenLimit,
      timeoutSeconds: routing.limits.timeoutSeconds,
      maxRetries: routing.limits.maxRetries,
      concurrency: routing.limits.concurrency,
    },
    operationId: input.operationId,
    testRunId: input.testRunId,
  });
  const budgetMeta: ModelGenerationMeta["budget"] = {
    operationId: input.operationId,
    status: reservation.assessment.status,
    estimatedInputTokens: reservation.assessment.estimatedInputTokens,
    requestedOutputTokens: reservation.assessment.requestedOutputTokens,
    blockers: reservation.assessment.blockers,
  };
  if (!reservation.ok) {
    const status: ModelGenerationStatus = reservation.status === "BLOCKED_BY_BUDGET_CONFIGURATION"
      ? "BLOCKED_BY_BUDGET_CONFIGURATION"
      : reservation.status === "DUPLICATE_OPERATION" ? "DUPLICATE_OPERATION" : "BLOCKED_BY_BUDGET";
    return {
      ok: false,
      meta: blockedMeta({
        taskType: input.taskType,
        environment: input.environment,
        status,
        error: reservation.assessment.blockers.join(" ") || "Бюджет заблокировал вызов.",
        budget: budgetMeta,
      }),
    };
  }

  const call = await callStructuredModel(model, {
    system: systemPrompt,
    user: userPrompt,
    sessionId: input.factoryRunId ? `factory-${input.factoryRunId}` : undefined,
    maxTokens: reservation.assessment.requestedOutputTokens,
  });
  let data: unknown = null;
  const diagnostics = call.ok && !call.mismatch && call.content
    ? diagnosePromptResponse(input.taskType, call.content, call.finishReason)
    : null;
  const status: ModelGenerationStatus = !call.ok
    ? "CALL_FAILED"
    : call.mismatch
      ? "MODEL_MISMATCH"
      : diagnostics?.errorType === "malformed_json"
        ? "MALFORMED_JSON"
        : diagnostics?.errorType === "empty_content"
          ? "EMPTY_CONTENT"
          : diagnostics?.errorType === "schema_mismatch"
            ? diagnostics.truncation ? "TRUNCATED_RESPONSE" : "SCHEMA_MISMATCH"
            : "INVALID_RESPONSE";
  if (call.ok) {
    await commitReservation({
      operationId: input.operationId,
      usage: { inputTokens: call.usage.inputTokens, outputTokens: call.usage.outputTokens, costStatus: call.costStatus },
    });
  } else {
    await releaseReservation({ operationId: input.operationId, reason: call.error ?? "Provider call failed." });
  }
  if (diagnostics?.errorType === "ok" && call.content) {
    try {
      data = parsePromptResponse(input.taskType, call.content);
    } catch (error) {
      diagnostics.errorType = "schema_mismatch";
      diagnostics.errorSummary = error instanceof Error ? error.message.slice(0, 600) : "Неизвестная ошибка валидации.";
    }
  }

  const trace = await recordModelCallTrace({
    projectId: input.projectId,
    environment: input.environment,
    testRunId: input.testRunId ?? null,
    taskType: input.taskType,
    modelRole: routing.role ?? null,
    requestedModelId: routing.effectiveProviderModelId ?? call.requestedModel,
    actualResponseModel: call.actualModel,
    fallbackUsed: false,
    inputTokens: call.usage.inputTokens,
    cachedInputTokens: call.usage.cachedInputTokens,
    outputTokens: call.usage.outputTokens,
    reasoningTokens: call.usage.reasoningTokens,
    totalTokens: call.usage.totalTokens,
    listCost: call.usage.listCost,
    goAllowanceCost: call.usage.allowanceCost,
    billingSource: call.usage.billingSource,
    latencyMs: call.latencyMs,
    retryCount: 0,
    status: data !== null ? "OK" : status,
    finishReason: call.finishReason,
    promptHash: promptHash(input.taskType),
    metadata: {
      source: "MODEL_BACKED_FACTORY",
      promptId: prompt.id,
      promptVersion: prompt.version,
      factoryRunId: input.factoryRunId ?? null,
      factoryVariantId: input.factoryVariantId ?? null,
      writerProfileId: writerProfileMeta?.writerProfileId ?? null,
      writerProfileVersion: writerProfileMeta?.writerProfileVersion ?? null,
      compiledPromptHash: writerProfileMeta?.compiledHash ?? null,
      modifierIds: writerProfileMeta?.modifierIds ?? [],
      mismatch: call.mismatch,
      costStatus: call.costStatus,
      validation: diagnostics,
    },
  });

  const meta: ModelGenerationMeta = {
    mode: "MODEL_BACKED",
    status: data !== null ? "OK" : status,
    promptId: prompt.id,
    promptVersion: prompt.version,
    promptHash: promptHash(input.taskType),
    environment: input.environment,
    role: routing.role ?? null,
    taskType: input.taskType,
    routingSource: routing.source,
    requestedModel: routing.effectiveProviderModelId ?? call.requestedModel,
    actualModel: call.actualModel,
    mismatch: call.mismatch,
    usage: call.usage,
    costStatus: call.costStatus,
    latencyMs: call.latencyMs,
    finishReason: call.finishReason,
    traceId: trace?.id ?? null,
    error: call.error ?? (call.mismatch
      ? "MODEL_MISMATCH: фактическая модель отличается от запрошенной."
      : data === null ? diagnostics?.errorSummary ?? "Ответ модели не прошёл валидацию Prompt Registry." : null),
    validation: diagnostics,
    budget: budgetMeta,
  };
  return data !== null ? { ok: true, data, meta } : { ok: false, meta };
}

export async function readModelBackedReadiness(input: {
  projectId: string;
  environment: string;
  taskType: ModelBackedTaskType;
  variables: Record<string, string>;
}) {
  const routing = await resolveEffectiveRouting({
    projectId: input.projectId,
    environment: input.environment,
    agentId: null,
    taskType: input.taskType,
    mode: "QUALITY",
  });
  const prompt = PROMPT_REGISTRY[input.taskType];
  const assessment = await assessModelBackedReadiness({
    projectId: input.projectId,
    environment: input.environment,
    role: routing.role ?? "WRITER_MODEL",
    taskType: input.taskType,
    modelConfigurationId: routing.effectiveModelConfigurationId,
    system: prompt.system,
    user: prompt.buildUser(input.variables),
    roleLimits: {
      maxOutputTokens: routing.limits.maxOutputTokens,
      monthlyCallLimit: routing.limits.monthlyCallLimit,
      monthlyTokenLimit: routing.limits.monthlyTokenLimit,
      timeoutSeconds: routing.limits.timeoutSeconds,
      maxRetries: routing.limits.maxRetries,
      concurrency: routing.limits.concurrency,
    },
  });
  return {
    ...assessment,
    writerModelId: routing.effectiveModelConfigurationId,
    writerModelName: routing.effectiveModelName,
    writerProviderModelId: routing.effectiveProviderModelId,
    reviewerModelName: routing.reviewerModelName,
    reviewerRequired: routing.reviewerRequired,
    routingSource: routing.source,
    waitingFor: routing.waitingFor,
    role: routing.role,
    timeoutSeconds: routing.limits.timeoutSeconds,
    maxRetries: routing.limits.maxRetries,
    concurrency: routing.limits.concurrency,
  };
}

export function emptyUsage() {
  return { ...EMPTY_USAGE };
}
