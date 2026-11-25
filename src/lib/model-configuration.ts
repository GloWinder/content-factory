import type { ModelConfiguration } from "@prisma/client";
import { prisma } from "@/lib/db";

export type ModelStatus = "CONFIGURED" | "NOT_CONFIGURED";

export type ModelStatusInfo = {
  status: ModelStatus;
  reason: string | null;
};

export const DEFAULT_BENCHMARK_MODELS = [
  {
    slot: "writer-deepseek-flash",
    name: "DeepSeek Flash",
    role: "WRITER",
    provider: "none",
    isBuiltin: false,
  },
  {
    slot: "writer-kimi-k3-1-pro",
    name: "Kimi K3.1 Pro",
    role: "WRITER",
    provider: "none",
    isBuiltin: false,
  },
  {
    slot: "writer-qwen4-max",
    name: "Qwen4 Max",
    role: "WRITER",
    provider: "none",
    isBuiltin: false,
  },
  {
    slot: "writer-gpt-6-luna",
    name: "GPT-6 Luna",
    role: "WRITER",
    provider: "none",
    isBuiltin: false,
  },
  {
    slot: "critic-heuristic",
    name: "Content Critic Rules",
    role: "CRITIC",
    provider: "heuristic",
    modelId: "content-critic-rules",
    isBuiltin: true,
  },
] as const;

export async function ensureBenchmarkModelConfigurations(projectId: string) {
  for (const model of DEFAULT_BENCHMARK_MODELS) {
    await prisma.modelConfiguration.upsert({
      where: { projectId_slot: { projectId, slot: model.slot } },
      create: {
        projectId,
        slot: model.slot,
        name: model.name,
        role: model.role,
        provider: model.provider,
        modelId: "modelId" in model ? model.modelId : null,
        isBuiltin: model.isBuiltin,
        enabled: true,
      },
      update: {
        name: model.name,
        isBuiltin: model.isBuiltin,
      },
    });
  }
  return prisma.modelConfiguration.findMany({
    where: { projectId },
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
  });
}

export async function listBenchmarkModels(
  projectId: string,
  role?: "WRITER" | "CRITIC",
) {
  await ensureBenchmarkModelConfigurations(projectId);
  return prisma.modelConfiguration.findMany({
    where: {
      projectId,
      ...(role ? { role: { in: [role, "BOTH"] } } : {}),
    },
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
  });
}

export function modelConfigurationStatus(
  model: Pick<
    ModelConfiguration,
    "provider" | "modelId" | "baseUrl" | "apiKeyEnv" | "enabled"
  >,
): ModelStatusInfo {
  if (!model.enabled) return { status: "NOT_CONFIGURED", reason: "Модель отключена." };
  if (model.provider === "none" || !model.provider) {
    return { status: "NOT_CONFIGURED", reason: "Provider не настроен." };
  }
  if (model.provider === "heuristic" || model.provider === "mock") {
    return { status: "CONFIGURED", reason: null };
  }
  if (model.provider === "openai-compatible" || model.provider === "opencode-go") {
    if (!model.modelId?.trim()) {
      return { status: "NOT_CONFIGURED", reason: "Не задан modelId." };
    }
    if (!model.baseUrl?.trim()) {
      return { status: "NOT_CONFIGURED", reason: "Не задан baseUrl." };
    }
    if (!model.apiKeyEnv?.trim()) {
      return { status: "NOT_CONFIGURED", reason: "Не задан apiKeyEnv." };
    }
    if (!process.env[model.apiKeyEnv]) {
      return {
        status: "NOT_CONFIGURED",
        reason: `Переменная ${model.apiKeyEnv} не задана в окружении.`,
      };
    }
    return { status: "CONFIGURED", reason: null };
  }
  return { status: "NOT_CONFIGURED", reason: `Неизвестный provider: ${model.provider}.` };
}

export function isModelConfigured(
  model: Pick<
    ModelConfiguration,
    "provider" | "modelId" | "baseUrl" | "apiKeyEnv" | "enabled"
  >,
) {
  return modelConfigurationStatus(model).status === "CONFIGURED";
}

export type OpenAICompatibleDetailedResult = {
  content: string;
  actualResponseModel: string | null;
  usage: {
    prompt: number | null;
    completion: number | null;
    total: number | null;
    reasoning: number | null;
    cached: number | null;
    listCost: number | null;
    allowance: number | null;
    billingSource: string | null;
  } | null;
  finishReason: string | null;
  latencyMs: number;
  raw: unknown;
};

export async function callOpenAICompatibleDetailed(
  model: Pick<
    ModelConfiguration,
    "modelId" | "baseUrl" | "apiKeyEnv" | "temperature"
  >,
  messages: Array<{ role: "system" | "user"; content: string }>,
  options: { json?: boolean; timeoutMs?: number; sessionId?: string; maxTokens?: number } = {},
): Promise<OpenAICompatibleDetailedResult> {
  if (!model.modelId || !model.baseUrl || !model.apiKeyEnv) {
    throw new Error("ModelConfiguration не настроена полностью.");
  }
  const apiKey = process.env[model.apiKeyEnv];
  if (!apiKey) throw new Error(`Переменная ${model.apiKeyEnv} не задана.`);
  const started = Date.now();
  const response = await fetch(`${model.baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "User-Agent": "content-factory-benchmark/1.0",
      ...(options.sessionId ? { "x-opencode-session": options.sessionId } : {}),
    },
    body: JSON.stringify({
      model: model.modelId,
      messages,
      temperature: model.temperature,
      ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
      ...(options.json ? { response_format: { type: "json_object" } } : {}),
    }),
    signal: AbortSignal.timeout(options.timeoutMs ?? 120_000),
  });
  const text = new TextDecoder("utf-8").decode(await response.arrayBuffer());
  if (!response.ok) {
    throw new Error(`Model API ${response.status}: ${text.slice(0, 500)}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Model API вернул не JSON.");
  }
  const payload = parsed as {
    model?: string;
    choices?: Array<{ finish_reason?: string; message?: { content?: string } }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
      completion_tokens_details?: { reasoning_tokens?: number };
      prompt_tokens_details?: { cached_tokens?: number };
      opencode?: { list_cost?: number; allowance?: number; billing_source?: string };
    };
  };
  const content = payload.choices?.[0]?.message?.content;
  if (!content) throw new Error("Model API не вернул content.");
  const headerModel = response.headers.get("x-zen-model")?.trim() || null;
  const usage = payload.usage;
  return {
    content,
    actualResponseModel: headerModel ?? payload.model ?? null,
    usage: usage
      ? {
          prompt: usage.prompt_tokens ?? null,
          completion: usage.completion_tokens ?? null,
          total: usage.total_tokens ?? null,
          reasoning: usage.completion_tokens_details?.reasoning_tokens ?? null,
          cached: usage.prompt_tokens_details?.cached_tokens ?? null,
          listCost: usage.opencode?.list_cost ?? null,
          allowance: usage.opencode?.allowance ?? null,
          billingSource: usage.opencode?.billing_source ?? null,
        }
      : null,
    finishReason: payload.choices?.[0]?.finish_reason ?? null,
    latencyMs: Date.now() - started,
    raw: parsed,
  };
}

export async function callOpenAICompatible(
  model: Pick<
    ModelConfiguration,
    "modelId" | "baseUrl" | "apiKeyEnv" | "temperature"
  >,
  messages: Array<{ role: "system" | "user"; content: string }>,
  options: { json?: boolean; timeoutMs?: number; sessionId?: string } = {},
): Promise<string> {
  const result = await callOpenAICompatibleDetailed(model, messages, options);
  return result.content;
}

export function modelDisplayName(model: {
  name: string;
  provider: string;
  modelId: string | null;
}) {
  return `${model.name} · ${model.provider}${model.modelId ? `/${model.modelId}` : ""}`;
}
