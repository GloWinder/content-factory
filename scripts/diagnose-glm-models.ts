#!/usr/bin/env node
/**
 * Model Connection Diagnostics for GLM-5.3 and GLM-5.3 Flash.
 * Real short calls only. No benchmark or arena changes.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient, type ModelConfiguration } from "@prisma/client";
import { modelConfigurationStatus } from "../src/lib/model-configuration";

const DIAGNOSTIC_PROMPT =
  "Верни JSON без Markdown:\n{\n  \"status\": \"ok\",\n  \"model\": \"название модели, которое тебе известно\",\n  \"language\": \"ru\",\n  \"summary\": \"одно предложение о назначении контент-критика\"\n}";

const CODING_PROMPT =
  'Верни только JSON без Markdown: {"code":"function add(a,b){return a+b;}","language":"javascript"}';

type CatalogModel = {
  id: string;
  name: string;
  capabilities?: Record<string, unknown>;
  limit?: { context?: number; output?: number };
  cost?: Record<string, unknown>;
  go?: Record<string, unknown>;
  api?: Record<string, unknown>;
  canonical_id?: string;
};

function parseJsonContent(content: string) {
  const cleaned = content
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function call(input: {
  apiKey: string;
  modelId: string;
  sessionId: string;
  prompt: string;
  responseFormat?: boolean;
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
      messages: [{ role: "user", content: input.prompt }],
      temperature: 0,
      max_tokens: 400,
      ...(input.responseFormat ? { response_format: { type: "json_object" } } : {}),
    }),
  });
  const latencyMs = Date.now() - started;
  const text = await response.text();
  const headers: Record<string, string> = {};
  for (const [key, value] of response.headers.entries()) headers[key] = value;
  let body: Record<string, unknown> | null = null;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    body = null;
  }
  return { response, latencyMs, text, headers, body };
}

async function diagnoseModel(input: {
  apiKey: string;
  model: ModelConfiguration;
  catalog: CatalogModel | null;
}) {
  const status = modelConfigurationStatus(input.model);
  const result = await call({
    apiKey: input.apiKey,
    modelId: input.model.modelId ?? "",
    sessionId: `cf-glm-diag-${input.model.slot}`,
    prompt: DIAGNOSTIC_PROMPT,
    responseFormat: true,
  });
  const body = result.body;
  const content =
    (body?.choices as Array<{ message?: { content?: string }; finish_reason?: string }> | undefined)?.[0]
      ?.message?.content ?? null;
  const finishReason =
    (body?.choices as Array<{ finish_reason?: string }> | undefined)?.[0]?.finish_reason ?? null;
  const usage = (body?.usage as Record<string, unknown> | undefined) ?? null;
  const opencode = (usage?.opencode as Record<string, unknown> | undefined) ?? null;
  const parsed = content ? parseJsonContent(content) : null;
  const structuredOk =
    Boolean(parsed) &&
    parsed?.status === "ok" &&
    parsed?.language === "ru" &&
    typeof parsed?.summary === "string";
  const Russian = /[А-Яа-яЁё]/.test(String(parsed?.summary ?? content ?? ""));
  const actual =
    result.headers["x-zen-model"] ??
    result.headers["x-model"] ??
    result.headers["openai-model"] ??
    "UNKNOWN";
  const fallback =
    actual === "UNKNOWN" ? "UNKNOWN" : actual === input.model.modelId ? "NO" : "FALLBACK_DETECTED";
  return {
    name: input.model.name,
    slot: input.model.slot,
    provider: input.model.provider,
    configuredModelId: input.model.modelId,
    configuredStatus: status.status,
    configuredError: status.reason,
    connectionOk: result.response.ok && Boolean(content?.trim()) ? "YES" : "NO",
    httpStatus: result.response.status,
    actualResponseModel: actual,
    actualModelSource: result.headers["x-zen-model"] ? "x-zen-model" : "not-reported",
    fallback,
    structuredOutputOk: structuredOk ? "YES" : "NO",
    languageRu: Russian ? "YES" : "NO",
    nonEmptyText: content?.trim() ? "YES" : "NO",
    tokenUsageAvailable:
      usage && Number(usage.total_tokens) > 0 ? "YES" : "NO",
    reasoningTokens:
      (usage?.completion_tokens_details as Record<string, unknown> | undefined)
        ?.reasoning_tokens ?? null,
    promptTokens: usage?.prompt_tokens ?? null,
    completionTokens: usage?.completion_tokens ?? null,
    totalTokens: usage?.total_tokens ?? null,
    listCostUsd: opencode?.list_cost ?? null,
    allowanceUsd: opencode?.allowance ?? null,
    billingSource: opencode?.billing_source ?? null,
    latencyMs: result.latencyMs,
    finishReason,
    maxContext: input.catalog?.limit?.context ?? null,
    maxOutput: input.catalog?.limit?.output ?? null,
    monthlyUsageGo: (input.catalog?.go as Record<string, unknown> | undefined)?.monthly_usage ?? null,
    catalogCapabilities: input.catalog?.capabilities ?? null,
    modelField: body?.model ?? null,
    content,
    error: result.response.ok ? null : result.text.slice(0, 1000),
    providerMetadata: {
      headers: result.headers,
      usage,
      body: {
        id: body?.id ?? null,
        model: body?.model ?? null,
        usage,
        choices: body?.choices ?? null,
      },
    },
  };
}

async function codingSmoke(input: {
  apiKey: string;
  model: ModelConfiguration;
}) {
  const result = await call({
    apiKey: input.apiKey,
    modelId: input.model.modelId ?? "",
    sessionId: `cf-glm-coding-smoke-${input.model.slot}`,
    prompt: CODING_PROMPT,
    responseFormat: true,
  });
  const body = result.body;
  const content =
    (body?.choices as Array<{ message?: { content?: string } }> | undefined)?.[0]
      ?.message?.content ?? null;
  const parsed = content ? parseJsonContent(content) : null;
  const usage = (body?.usage as Record<string, unknown> | undefined) ?? null;
  const opencode = (usage?.opencode as Record<string, unknown> | undefined) ?? null;
  return {
    model: input.model.name,
    modelId: input.model.modelId,
    httpStatus: result.response.status,
    latencyMs: result.latencyMs,
    actualResponseModel:
      result.headers["x-zen-model"] ??
      result.headers["x-model"] ??
      "UNKNOWN",
    structuredOutputOk:
      parsed && typeof parsed.code === "string" && typeof parsed.language === "string"
        ? "YES"
        : "NO",
    code: parsed?.code ?? null,
    promptTokens: usage?.prompt_tokens ?? null,
    completionTokens: usage?.completion_tokens ?? null,
    totalTokens: usage?.total_tokens ?? null,
    reasoningTokens:
      (usage?.completion_tokens_details as Record<string, unknown> | undefined)
        ?.reasoning_tokens ?? null,
    listCostUsd: opencode?.list_cost ?? null,
    allowanceUsd: opencode?.allowance ?? null,
    error: result.response.ok ? null : result.text.slice(0, 1000),
  };
}

async function main() {
  process.loadEnvFile(path.join(process.cwd(), ".env"));
  const apiKey = process.env.OPENCODE_GO_API_KEY;
  if (!apiKey) throw new Error("OPENCODE_GO_API_KEY не задан.");
  const prisma = new PrismaClient();
  const project = await prisma.project.findFirstOrThrow({ where: { id: "proj_pulse" } });
  const models = await prisma.modelConfiguration.findMany({
    where: { projectId: project.id, slot: { in: ["glm-5-3", "glm-5-3-flash"] } },
    orderBy: { slot: "asc" },
  });
  const catalogResponse = await fetch("https://opencode.ai/inference/go/v1/models", {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "User-Agent": "content-factory-benchmark/1.0",
    },
  });
  const catalog = (await catalogResponse.json()) as {
    data?: CatalogModel[];
    models?: CatalogModel[];
  };
  const catalogItems = catalog.data ?? catalog.models ?? [];
  const catalogById = new Map(catalogItems.map((item) => [item.id, item]));
  const diagnostics = [];
  for (const model of models) {
    diagnostics.push(
      await diagnoseModel({
        apiKey,
        model,
        catalog: model.modelId ? catalogById.get(model.modelId) ?? null : null,
      }),
    );
  }
  const flash = models.find((model) => model.slot === "glm-5-3-flash");
  const coding = flash ? await codingSmoke({ apiKey, model: flash }) : null;
  const directory = path.join(process.cwd(), "docs", "model-routing-results");
  await mkdir(directory, { recursive: true });
  const jsonFile = path.join(directory, "glm-connection-diagnostics.json");
  await writeFile(
    jsonFile,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        endpoint: "https://opencode.ai/inference/go/v1",
        diagnostics,
        codingAgentSmoke: coding,
      },
      null,
      2,
    ),
    "utf8",
  );
  const lines = [
    "# GLM Model Connection Diagnostics",
    "",
    `Дата: ${new Date().toISOString()}`,
    "Endpoint: `https://opencode.ai/inference/go/v1`",
    "",
    "| Модель | Provider | Configured | CONNECTION_OK | MODEL_ID | ACTUAL_MODEL | FALLBACK | STRUCTURED | RU | TOKENS | REASONING | LATENCY | LIST_COST | GO_ALLOWANCE | MAX_CONTEXT | ERROR |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...diagnostics.map(
      (item) =>
        `| ${item.name} | ${item.provider} | ${item.configuredStatus} | ${item.connectionOk} | \`${item.configuredModelId}\` | ${item.actualResponseModel} | ${item.fallback} | ${item.structuredOutputOk} | ${item.languageRu} | ${item.totalTokens ?? "—"} | ${item.reasoningTokens ?? "—"} | ${item.latencyMs} ms | ${item.listCostUsd ?? "—"} | ${item.allowanceUsd ?? "—"} | ${item.maxContext ?? "—"} | ${item.error ?? "—"} |`,
    ),
    "",
    "## Token usage и квота Go",
    "",
    "| Модель | Prompt | Completion | Total | Reasoning | list_cost USD | Go allowance USD | Billing | Monthly Go limit USD |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...diagnostics.map(
      (item) =>
        `| ${item.name} | ${item.promptTokens ?? "—"} | ${item.completionTokens ?? "—"} | ${item.totalTokens ?? "—"} | ${item.reasoningTokens ?? "—"} | ${item.listCostUsd ?? "—"} | ${item.allowanceUsd ?? "—"} | ${item.billingSource ?? "—"} | ${JSON.stringify(item.monthlyUsageGo)} |`,
    ),
    "",
    "## CODING_AGENT cheap smoke: GLM-5.3 Flash",
    "",
    coding
      ? `HTTP ${coding.httpStatus}, ${coding.latencyMs} ms, tokens ${coding.totalTokens ?? "—"}, reasoning ${coding.reasoningTokens ?? "—"}, list_cost ${coding.listCostUsd ?? "—"}, Go allowance ${coding.allowanceUsd ?? "—"}, structured ${coding.structuredOutputOk}, actual ${coding.actualResponseModel}.`
      : "Не выполнялся.",
    "",
    "ACTUAL_RESPONSE_MODEL взят из заголовка `x-zen-model`; поле `model` в теле сохранено отдельно и не используется как доказательство.",
    "",
    "Полные provider response metadata: `docs/model-routing-results/glm-connection-diagnostics.json`.",
  ];
  const mdFile = path.join(directory, "glm-connection-diagnostics.md");
  await writeFile(mdFile, lines.join("\n") + "\n", "utf8");
  console.log(
    JSON.stringify(
      {
        jsonFile,
        mdFile,
        diagnostics: diagnostics.map((item) => ({
          model: item.name,
          configured: item.configuredStatus,
          connection: item.connectionOk,
          modelId: item.configuredModelId,
          actual: item.actualResponseModel,
          fallback: item.fallback,
          structured: item.structuredOutputOk,
          language: item.languageRu,
          totalTokens: item.totalTokens,
          reasoningTokens: item.reasoningTokens,
          latencyMs: item.latencyMs,
          listCostUsd: item.listCostUsd,
          allowanceUsd: item.allowanceUsd,
          maxContext: item.maxContext,
          error: item.error,
        })),
        coding,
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
