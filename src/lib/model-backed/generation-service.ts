import { prisma } from "@/lib/db";
import { modelConfigurationStatus } from "@/lib/model-configuration";
import { resolveEffectiveRouting } from "@/lib/model-routing-service";
import { recordModelCallTrace } from "@/lib/token-efficiency-service";
import { callStructuredModel, type CostStatus, type ModelUsage } from "@/lib/model-backed/model-client";
import {
  PROMPT_REGISTRY,
  parsePromptResponse,
  promptHash,
  type ModelBackedTaskType,
} from "@/lib/model-backed/prompt-registry";

export type GenerationMode = "FIXTURE" | "MODEL_BACKED";

export type ModelGenerationStatus =
  | "OK"
  | "MODEL_BACKED_DISABLED"
  | "BLOCKED_BY_MISSING_CREDENTIALS"
  | "NO_MODEL_CONFIGURED"
  | "MODEL_MISMATCH"
  | "INVALID_RESPONSE"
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
};

export function normalizeGenerationMode(value: string | null | undefined): GenerationMode {
  return value === "MODEL_BACKED" ? "MODEL_BACKED" : "FIXTURE";
}

export function isModelBackedOptInEnabled(env: NodeJS.ProcessEnv = process.env) {
  return env.CONTENT_FACTORY_MODEL_BACKED_ENABLED === "true";
}

function blockedMeta(input: {
  taskType: ModelBackedTaskType;
  environment: string;
  status: ModelGenerationStatus;
  error: string;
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
  testRunId?: string | null;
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
  const call = await callStructuredModel(model, {
    system: prompt.system,
    user: prompt.buildUser(input.variables),
    sessionId: input.factoryRunId ? `factory-${input.factoryRunId}` : undefined,
  });
  const status: ModelGenerationStatus = !call.ok
    ? "CALL_FAILED"
    : call.mismatch
      ? "MODEL_MISMATCH"
      : "INVALID_RESPONSE";
  let data: unknown = null;
  if (call.ok && !call.mismatch && call.content) {
    try {
      data = parsePromptResponse(input.taskType, call.content);
    } catch {
      data = null;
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
      mismatch: call.mismatch,
      costStatus: call.costStatus,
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
      : data === null ? "Ответ модели не прошёл валидацию Prompt Registry." : null),
  };
  return data !== null ? { ok: true, data, meta } : { ok: false, meta };
}

export function emptyUsage() {
  return { ...EMPTY_USAGE };
}
