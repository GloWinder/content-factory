import type { ModelConfiguration } from "@prisma/client";
import { modelCapabilities } from "@/lib/model-routing-service";

export type DiagnosticCallResult = {
  ok: boolean;
  httpStatus: number | null;
  configuredModelId: string | null;
  actualResponseModel: string | null;
  actualModelSource: "HEADER" | "BODY" | "NONE";
  fallbackDetected: boolean;
  structuredOutput: boolean;
  languageRu: boolean;
  tokenUsage: {
    prompt: number | null;
    completion: number | null;
    total: number | null;
    reasoning: number | null;
  } | null;
  latencyMs: number;
  finishReason: string | null;
  error: string | null;
  content: string | null;
  raw: unknown;
};

type DiagnosticModel = Pick<
  ModelConfiguration,
  | "name"
  | "provider"
  | "modelId"
  | "baseUrl"
  | "apiKeyEnv"
  | "temperature"
  | "supportsReasoning"
  | "supportsTemperature"
  | "supportsStructuredOutput"
>;

const DIAGNOSTIC_PROMPT =
  "Ответь строго JSON без пояснений: {\"status\":\"ok\",\"lang\":\"ru\",\"word\":\"готово\"}. Ответ должен быть на русском языке.";

function pickNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export async function callModelDiagnostic(
  model: DiagnosticModel,
  options: { timeoutMs?: number; maxTokens?: number; prompt?: string } = {},
): Promise<DiagnosticCallResult> {
  const started = Date.now();
  const configuredModelId = model.modelId ?? null;
  const base = {
    configuredModelId,
    actualResponseModel: null,
    actualModelSource: "NONE" as const,
    fallbackDetected: false,
    structuredOutput: false,
    languageRu: false,
    tokenUsage: null,
    latencyMs: 0,
    finishReason: null,
    content: null,
    raw: null,
  };
  if (!model.modelId || !model.baseUrl || !model.apiKeyEnv) {
    return {
      ...base,
      ok: false,
      httpStatus: null,
      error: "ModelConfiguration не содержит modelId, baseUrl или apiKeyEnv.",
      latencyMs: Date.now() - started,
    };
  }
  const apiKey = process.env[model.apiKeyEnv];
  if (!apiKey) {
    return {
      ...base,
      ok: false,
      httpStatus: null,
      error: `Переменная ${model.apiKeyEnv} не задана в окружении.`,
      latencyMs: Date.now() - started,
    };
  }
  const capabilities = modelCapabilities(model);
  const body: Record<string, unknown> = {
    model: model.modelId,
    messages: [
      {
        role: "system",
        content: "Ты диагностический endpoint. Отвечай минимально и строго JSON.",
      },
      { role: "user", content: options.prompt ?? DIAGNOSTIC_PROMPT },
    ],
    max_tokens: options.maxTokens ?? 96,
    stream: false,
  };
  if (capabilities.temperature) body.temperature = model.temperature;
  if (capabilities.structuredOutput) body.response_format = { type: "json_object" };

  let response: Response;
  try {
    response = await fetch(`${model.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "User-Agent": "content-factory-model-diagnostics/1.0",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
    });
  } catch (error) {
    return {
      ...base,
      ok: false,
      httpStatus: null,
      error: error instanceof Error ? error.message : String(error),
      latencyMs: Date.now() - started,
    };
  }

  const text = await response.text();
  const latencyMs = Date.now() - started;
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      ...base,
      ok: false,
      httpStatus: response.status,
      error: `Model API вернул не JSON: ${text.slice(0, 300)}`,
      latencyMs,
      raw: text.slice(0, 2_000),
    };
  }
  if (!response.ok) {
    return {
      ...base,
      ok: false,
      httpStatus: response.status,
      error: `Model API ${response.status}: ${text.slice(0, 300)}`,
      latencyMs,
      raw: parsed,
    };
  }

  const payload = parsed as {
    model?: string;
    choices?: Array<{
      finish_reason?: string;
      message?: { content?: string; reasoning_content?: string };
    }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
      completion_tokens_details?: { reasoning_tokens?: number };
    };
  };
  const headerModel = response.headers.get("x-zen-model")?.trim() || null;
  const bodyModel = typeof payload.model === "string" && payload.model.trim() ? payload.model.trim() : null;
  const actualResponseModel = headerModel ?? bodyModel;
  const actualModelSource = headerModel ? "HEADER" : bodyModel ? "BODY" : "NONE";
  const choice = payload.choices?.[0];
  const content = choice?.message?.content ?? null;
  const finishReason = choice?.finish_reason ?? null;
  const usage = payload.usage ?? null;
  const tokenUsage = usage
    ? {
        prompt: pickNumber(usage.prompt_tokens),
        completion: pickNumber(usage.completion_tokens),
        total: pickNumber(usage.total_tokens),
        reasoning: pickNumber(usage.completion_tokens_details?.reasoning_tokens),
      }
    : null;
  const structuredOutput = Boolean(content && (() => {
    try {
      JSON.parse(content);
      return true;
    } catch {
      return false;
    }
  })());
  const languageRu = Boolean(content && /[\u0400-\u04FF]/.test(content));
  const fallbackDetected = Boolean(
    actualResponseModel &&
      configuredModelId &&
      actualResponseModel !== configuredModelId,
  );
  return {
    ok: Boolean(content),
    httpStatus: response.status,
    configuredModelId,
    actualResponseModel,
    actualModelSource,
    fallbackDetected,
    structuredOutput,
    languageRu,
    tokenUsage,
    latencyMs,
    finishReason,
    error: content ? null : "Model API не вернул content.",
    content,
    raw: parsed,
  };
}

export type DiagnosticStatus = "PASS" | "WARN" | "FAIL" | "UNKNOWN";

export function diagnosticOutcome(result: DiagnosticCallResult): {
  status: DiagnosticStatus;
  notes: string[];
} {
  const notes: string[] = [];
  if (!result.ok || result.error) return { status: "FAIL", notes: [result.error ?? "Ошибка вызова."] };
  if (result.fallbackDetected) {
    notes.push(
      `MODEL_MISMATCH: запрошена ${result.configuredModelId}, ответила ${result.actualResponseModel}.`,
    );
    return { status: "FAIL", notes };
  }
  if (!result.actualResponseModel) {
    notes.push("ACTUAL_RESPONSE_MODEL не получен: нет x-zen-model и поля model.");
  }
  if (!result.structuredOutput) notes.push("Structured output не подтверждён.");
  if (!result.languageRu) notes.push("Русский язык в ответе не подтверждён.");
  if (!result.tokenUsage) notes.push("Token usage отсутствует.");
  if (result.finishReason && result.finishReason !== "stop") {
    notes.push(`finish_reason=${result.finishReason}.`);
  }
  if (notes.length > 0) return { status: "WARN", notes };
  return { status: "PASS", notes };
}
