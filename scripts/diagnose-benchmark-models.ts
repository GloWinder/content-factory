#!/usr/bin/env node
/**
 * Diagnostic check for benchmark writer ModelConfiguration.
 *
 * Real calls only. Does not start Writer Arena or Critic Arena.
 * Saves provider response metadata to docs/benchmark-model-diagnostics.json/md.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { modelConfigurationStatus } from "../src/lib/model-configuration";

const TARGET_SLOTS = [
  { slot: "writer-deepseek-flash", label: "DeepSeek Flash" },
  { slot: "writer-kimi-k3-1-pro", label: "Kimi K3.1 Pro" },
  { slot: "writer-qwen4-max", label: "Qwen4 Max" },
  { slot: "writer-gpt-6-luna", label: "GPT-6 Luna" },
] as const;

const PROMPT =
  "Верни JSON без Markdown:\n{\n  \"status\": \"ok\",\n  \"model\": \"название модели, которое тебе известно\",\n  \"language\": \"ru\",\n  \"summary\": \"одно предложение о назначении контент-критика\"\n}";

type Diagnostic = {
  label: string;
  slot: string;
  configured: "YES" | "NO" | "NOT_AVAILABLE";
  connectionOk: "YES" | "NO" | "NOT_AVAILABLE";
  modelId: string;
  actualResponseModel: string;
  actualModelSource: string;
  structuredOutputOk: "YES" | "NO" | "NOT_AVAILABLE";
  tokenUsageAvailable: "YES" | "NO";
  costAvailable: "YES" | "NO";
  latencyMs: number | null;
  error: string | null;
  nonEmptyText: "YES" | "NO" | "NOT_AVAILABLE";
  languageRu: "YES" | "NO" | "NOT_AVAILABLE";
  fallback: "NO" | "FALLBACK_DETECTED" | "UNKNOWN";
  modelField: string | null;
  content: string | null;
  finishReason: string | null;
  httpStatus: number | null;
  providerMetadata: Record<string, unknown>;
};

function parseJsonContent(content: string): unknown | null {
  const cleaned = content
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

function hasRussian(text: string) {
  return /[А-Яа-яЁё]/.test(text);
}

async function callModel(input: {
  apiKey: string;
  modelId: string;
  sessionId: string;
  structured: boolean;
}) {
  const started = Date.now();
  const response = await fetch("https://opencode.ai/inference/go/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${input.apiKey}`,
      "User-Agent": "content-factory-benchmark/1.0",
      "x-opencode-session": input.sessionId,
    },
    body: JSON.stringify({
      model: input.modelId,
      messages: [{ role: "user", content: PROMPT }],
      max_tokens: 300,
      temperature: 0,
      ...(input.structured ? { response_format: { type: "json_object" } } : {}),
    }),
  });
  const latencyMs = Date.now() - started;
  const text = await response.text();
  let body: Record<string, unknown> | null = null;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    body = null;
  }
  const headers: Record<string, string> = {};
  for (const [key, value] of response.headers.entries()) headers[key] = value;
  return { response, latencyMs, text, body, headers };
}

async function diagnose(input: {
  apiKey: string;
  label: string;
  slot: string;
  model: {
    provider: string;
    modelId: string | null;
    baseUrl: string | null;
    apiKeyEnv: string | null;
    enabled: boolean;
  };
}): Promise<Diagnostic> {
  const status = modelConfigurationStatus(input.model);
  const modelId = input.model.modelId ?? "NOT_AVAILABLE";
  if (status.status !== "CONFIGURED") {
    return {
      label: input.label,
      slot: input.slot,
      configured: "NO",
      connectionOk: "NOT_AVAILABLE",
      modelId,
      actualResponseModel: "UNKNOWN",
      actualModelSource: "not-called",
      structuredOutputOk: "NOT_AVAILABLE",
      tokenUsageAvailable: "NO",
      costAvailable: "NO",
      latencyMs: null,
      error: status.reason ?? "NOT_CONFIGURED",
      nonEmptyText: "NOT_AVAILABLE",
      languageRu: "NOT_AVAILABLE",
      fallback: "UNKNOWN",
      modelField: null,
      content: null,
      finishReason: null,
      httpStatus: null,
      providerMetadata: {},
    };
  }
  let attempt = await callModel({
    apiKey: input.apiKey,
    modelId,
    sessionId: `cf-bench-diag-${input.slot}`,
    structured: true,
  });
  let structuredAttempt = true;
  let errorText = attempt.response.ok ? null : attempt.text.slice(0, 1000);
  if (!attempt.response.ok && attempt.response.status === 400) {
    // Same model, same prompt: retry without JSON mode to separate connection
    // health from structured-output support. Never fall back to another model.
    attempt = await callModel({
      apiKey: input.apiKey,
      modelId,
      sessionId: `cf-bench-diag-${input.slot}`,
      structured: false,
    });
    structuredAttempt = false;
    errorText = attempt.response.ok ? null : attempt.text.slice(0, 1000);
  }
  const body = attempt.body;
  const choices = body?.choices as
    | Array<{ message?: { content?: string }; finish_reason?: string }>
    | undefined;
  const content = choices?.[0]?.message?.content ?? null;
  const finishReason = choices?.[0]?.finish_reason ?? null;
  const usage = body?.usage as Record<string, unknown> | undefined;
  const opencodeUsage = usage?.opencode as Record<string, unknown> | undefined;
  const actualHeader =
    attempt.headers["x-zen-model"] ??
    attempt.headers["x-model"] ??
    attempt.headers["openai-model"] ??
    null;
  const actualResponseModel = actualHeader ?? "UNKNOWN";
  const actualModelSource = actualHeader
    ? "response-header"
    : "not-reported";
  const parsed = content ? parseJsonContent(content) : null;
  const structuredOk =
    parsed &&
    typeof parsed === "object" &&
    !Array.isArray(parsed) &&
    (parsed as Record<string, unknown>).status === "ok" &&
    (parsed as Record<string, unknown>).language === "ru" &&
    typeof (parsed as Record<string, unknown>).summary === "string";
  const summary = structuredOk
    ? String((parsed as Record<string, unknown>).summary)
    : content ?? "";
  const tokenUsageAvailable =
    Boolean(usage) &&
    Number.isFinite(Number(usage?.total_tokens)) &&
    Number(usage?.total_tokens) > 0;
  const costAvailable =
    Boolean(usage) &&
    (usage?.cost !== undefined ||
      opencodeUsage?.list_cost !== undefined ||
      opencodeUsage?.allowance !== undefined);
  const fallback =
    actualResponseModel === "UNKNOWN"
      ? "UNKNOWN"
      : actualResponseModel === modelId
        ? "NO"
        : "FALLBACK_DETECTED";

  return {
    label: input.label,
    slot: input.slot,
    configured: "YES",
    connectionOk: attempt.response.ok && Boolean(content?.trim()) ? "YES" : "NO",
    modelId,
    actualResponseModel,
    actualModelSource,
    structuredOutputOk: structuredAttempt
      ? structuredOk
        ? "YES"
        : "NO"
      : "NO",
    tokenUsageAvailable: tokenUsageAvailable ? "YES" : "NO",
    costAvailable: costAvailable ? "YES" : "NO",
    latencyMs: attempt.latencyMs,
    error: errorText,
    nonEmptyText: content?.trim() ? "YES" : "NO",
    languageRu: structuredOk && hasRussian(summary) ? "YES" : content && hasRussian(content) ? "YES" : "NO",
    fallback,
    modelField: typeof body?.model === "string" ? body.model : null,
    content,
    finishReason,
    httpStatus: attempt.response.status,
    providerMetadata: {
      request: {
        modelId,
        structuredOutputRequested: true,
        structuredRetryWithoutJsonMode: !structuredAttempt,
        prompt: PROMPT,
      },
      responseHeaders: attempt.headers,
      responseBody: {
        id: body?.id ?? null,
        object: body?.object ?? null,
        created: body?.created ?? null,
        model: body?.model ?? null,
        usage: usage ?? null,
        choices: choices ?? null,
      },
    },
  };
}

async function main() {
  process.loadEnvFile(path.join(process.cwd(), ".env"));
  const apiKey = process.env.OPENCODE_GO_API_KEY;
  if (!apiKey) throw new Error("OPENCODE_GO_API_KEY не задан.");
  const prisma = new PrismaClient();
  const project = await prisma.project.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
  const models = await prisma.modelConfiguration.findMany({
    where: { projectId: project.id, slot: { in: TARGET_SLOTS.map((item) => item.slot) } },
  });
  const diagnostics: Diagnostic[] = [];
  for (const target of TARGET_SLOTS) {
    const model = models.find((item) => item.slot === target.slot);
    if (!model) {
      diagnostics.push({
        label: target.label,
        slot: target.slot,
        configured: "NOT_AVAILABLE",
        connectionOk: "NOT_AVAILABLE",
        modelId: "NOT_AVAILABLE",
        actualResponseModel: "UNKNOWN",
        actualModelSource: "not-configured",
        structuredOutputOk: "NOT_AVAILABLE",
        tokenUsageAvailable: "NO",
        costAvailable: "NO",
        latencyMs: null,
        error: "ModelConfiguration не найдена.",
        nonEmptyText: "NOT_AVAILABLE",
        languageRu: "NOT_AVAILABLE",
        fallback: "UNKNOWN",
        modelField: null,
        content: null,
        finishReason: null,
        httpStatus: null,
        providerMetadata: {},
      });
      continue;
    }
    diagnostics.push(
      await diagnose({
        apiKey,
        label: target.label,
        slot: target.slot,
        model,
      }),
    );
  }
  const directory = path.join(process.cwd(), "docs");
  await mkdir(directory, { recursive: true });
  const jsonFile = path.join(directory, "benchmark-model-diagnostics.json");
  await writeFile(
    jsonFile,
    JSON.stringify({ generatedAt: new Date().toISOString(), endpoint: "https://opencode.ai/inference/go/v1", diagnostics }, null, 2),
    "utf8",
  );
  const lines = [
    "# Диагностика ModelConfiguration",
    "",
    `Дата: ${new Date().toISOString()}`,
    "Endpoint: `https://opencode.ai/inference/go/v1`",
    "",
    "Одинаковый короткий запрос; Writer Arena и Critic Arena не запускались.",
    "",
    "| Модель | CONFIGURED | CONNECTION_OK | MODEL_ID | ACTUAL_RESPONSE_MODEL | STRUCTURED_OUTPUT_OK | TOKEN_USAGE_AVAILABLE | COST_AVAILABLE | LATENCY | ERROR |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...diagnostics.map(
      (item) =>
        `| ${item.label} | ${item.configured} | ${item.connectionOk} | \`${item.modelId}\` | ${item.actualResponseModel} | ${item.structuredOutputOk} | ${item.tokenUsageAvailable} | ${item.costAvailable} | ${item.latencyMs ?? "—"} ms | ${item.error ? item.error.replace(/\|/g, "\\|").slice(0, 300) : "—"} |`,
    ),
    "",
    "## Дополнительно",
    "",
    "| Модель | NON_EMPTY_TEXT | LANGUAGE_RU | FALLBACK | MODEL_FIELD | FINISH_REASON | HTTP |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...diagnostics.map(
      (item) =>
        `| ${item.label} | ${item.nonEmptyText} | ${item.languageRu} | ${item.fallback} | ${item.modelField ?? "—"} | ${item.finishReason ?? "—"} | ${item.httpStatus ?? "—"} |`,
    ),
    "",
    "## Token usage и стоимость",
    "",
    "| Модель | Prompt | Completion | Total | Reasoning | list_cost USD | allowance USD | Billing |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...diagnostics.map((item) => {
      const body = item.providerMetadata.responseBody as
        | { usage?: Record<string, unknown> }
        | undefined;
      const usage = body?.usage as Record<string, unknown> | undefined;
      const opencode = usage?.opencode as Record<string, unknown> | undefined;
      return `| ${item.label} | ${usage?.prompt_tokens ?? "—"} | ${usage?.completion_tokens ?? "—"} | ${usage?.total_tokens ?? "—"} | ${(usage?.completion_tokens_details as Record<string, unknown> | undefined)?.reasoning_tokens ?? "—"} | ${opencode?.list_cost ?? usage?.cost ?? "—"} | ${opencode?.allowance ?? "—"} | ${opencode?.billing_source ?? "—"} |`;
    }),
    "",
    "ACTUAL_RESPONSE_MODEL взят из заголовка провайдера `x-zen-model`. Поле `model` в теле ответа сохранено отдельно и не используется как доказательство.",
    "",
    "Фактические provider response metadata: `docs/benchmark-model-diagnostics.json`.",
  ];
  const mdFile = path.join(directory, "benchmark-model-diagnostics.md");
  await writeFile(mdFile, lines.join("\n") + "\n", "utf8");
  console.log(
    JSON.stringify(
      {
        jsonFile,
        mdFile,
        rows: diagnostics.map((item) => ({
          model: item.label,
          CONFIGURED: item.configured,
          CONNECTION_OK: item.connectionOk,
          MODEL_ID: item.modelId,
          ACTUAL_RESPONSE_MODEL: item.actualResponseModel,
          STRUCTURED_OUTPUT_OK: item.structuredOutputOk,
          TOKEN_USAGE_AVAILABLE: item.tokenUsageAvailable,
          COST_AVAILABLE: item.costAvailable,
          LATENCY: item.latencyMs,
          ERROR: item.error,
          NON_EMPTY_TEXT: item.nonEmptyText,
          LANGUAGE_RU: item.languageRu,
          FALLBACK: item.fallback,
        })),
      },
      null,
      2,
    ),
  );
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
