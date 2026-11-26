import type { ModelConfiguration } from "@prisma/client";
import { callOpenAICompatibleDetailed } from "@/lib/model-configuration";

export type ModelUsage = {
  inputTokens: number | null;
  cachedInputTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
  totalTokens: number | null;
  listCost: number | null;
  allowanceCost: number | null;
  billingSource: string | null;
};

export type CostStatus = "KNOWN" | "PARTIAL" | "UNKNOWN";

export type StructuredModelCall = {
  ok: boolean;
  requestedModel: string | null;
  actualModel: string | null;
  mismatch: boolean;
  content: string | null;
  usage: ModelUsage;
  costStatus: CostStatus;
  latencyMs: number;
  finishReason: string | null;
  error: string | null;
};

function emptyUsage(): ModelUsage {
  return {
    inputTokens: null,
    cachedInputTokens: null,
    outputTokens: null,
    reasoningTokens: null,
    totalTokens: null,
    listCost: null,
    allowanceCost: null,
    billingSource: null,
  };
}

export function costStatusOf(usage: ModelUsage): CostStatus {
  if (usage.listCost !== null || usage.allowanceCost !== null) return "KNOWN";
  if (usage.inputTokens !== null || usage.outputTokens !== null || usage.totalTokens !== null) return "PARTIAL";
  return "UNKNOWN";
}

/**
 * Тонкая адаптация существующего OpenAI-совместимого адаптера Model Routing
 * под MODEL_BACKED: возвращает запрошенную/фактическую модель, usage и cost status.
 * Секреты и значения apiKeyEnv наружу не отдаются.
 */
export async function callStructuredModel(
  model: Pick<ModelConfiguration, "modelId" | "baseUrl" | "apiKeyEnv" | "temperature">,
  input: { system: string; user: string; timeoutMs?: number; sessionId?: string; maxTokens?: number },
): Promise<StructuredModelCall> {
  const requestedModel = model.modelId ?? null;
  const base = {
    ok: false,
    requestedModel,
    actualModel: null,
    mismatch: false,
    content: null,
    usage: emptyUsage(),
    costStatus: "UNKNOWN" as CostStatus,
    latencyMs: 0,
    finishReason: null,
    error: null,
  };
  const apiKeyName = model.apiKeyEnv;
  if (!model.modelId || !model.baseUrl || !apiKeyName || !process.env[apiKeyName]) {
    return { ...base, error: apiKeyName ? `Переменная ${apiKeyName} не задана в окружении.` : "ModelConfiguration не содержит modelId, baseUrl или apiKeyEnv." };
  }
  try {
    const detailed = await callOpenAICompatibleDetailed(
      model,
      [{ role: "system", content: input.system }, { role: "user", content: input.user }],
      { json: true, timeoutMs: input.timeoutMs ?? 120_000, sessionId: input.sessionId, maxTokens: input.maxTokens },
    );
    const usage: ModelUsage = {
      inputTokens: detailed.usage?.prompt ?? null,
      cachedInputTokens: detailed.usage?.cached ?? null,
      outputTokens: detailed.usage?.completion ?? null,
      reasoningTokens: detailed.usage?.reasoning ?? null,
      totalTokens: detailed.usage?.total ?? null,
      listCost: detailed.usage?.listCost ?? null,
      allowanceCost: detailed.usage?.allowance ?? null,
      billingSource: detailed.usage?.billingSource ?? null,
    };
    return {
      ok: Boolean(detailed.content),
      requestedModel,
      actualModel: detailed.actualResponseModel,
      mismatch: Boolean(detailed.actualResponseModel && requestedModel && detailed.actualResponseModel !== requestedModel),
      content: detailed.content,
      usage,
      costStatus: costStatusOf(usage),
      latencyMs: detailed.latencyMs,
      finishReason: detailed.finishReason,
      error: detailed.content ? null : "Model API не вернул content.",
    };
  } catch (error) {
    return { ...base, error: error instanceof Error ? error.message : String(error) };
  }
}
