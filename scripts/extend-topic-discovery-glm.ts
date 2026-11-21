#!/usr/bin/env node
/**
 * Adds GLM-5.3 as Variant E to the existing Topic Discovery Smoke Test.
 * A-D results are read from disk and never recalculated.
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const SYSTEM_PROMPT =
  "Ты аналитик Topic Discovery. Возвращай только валидный JSON. Не добавляй Markdown, пояснения или текст вне JSON.";

const PROMPT_HEADER = `Ты выполняешь Topic Discovery для контент-проекта.

Используй ТОЛЬКО INPUT PACKAGE ниже. Не придумывай факты, которых нет во входных данных.
Если данных не хватает, укажи missingData.

Задача:
«Предложи ровно 10 тем.
Для каждой укажи:
- title;
- audience;
- pain;
- need;
- intent;
- format;
- uniqueAngle;
- sourceEvidenceIds;
- reason.

Не придумывай факты, которых нет во входных данных.
Если данных не хватает, укажи missingData».

Верни ТОЛЬКО JSON без Markdown в формате:
{
  "topics": [
    {
      "title": "string",
      "audience": "string",
      "pain": "string",
      "need": "string",
      "intent": "string",
      "format": "string",
      "uniqueAngle": "string",
      "sourceEvidenceIds": ["evidence id"],
      "reason": "string",
      "missingData": ["string"]
    }
  ]
}

sourceEvidenceIds должны ссылаться только на evidenceId из INPUT PACKAGE.
Ровно 10 тем.

INPUT PACKAGE:
`;

function collectEvidenceIds(value: unknown, target = new Set<string>()) {
  if (Array.isArray(value)) {
    for (const item of value) collectEvidenceIds(item, target);
    return target;
  }
  if (!value || typeof value !== "object") return target;
  for (const [key, child] of Object.entries(value)) {
    if (key === "evidenceId" && typeof child === "string") target.add(child);
    else collectEvidenceIds(child, target);
  }
  return target;
}

function normalizeTopic(raw: unknown) {
  const value = (raw ?? {}) as Record<string, unknown>;
  const array = (input: unknown) =>
    Array.isArray(input) ? input.map(String).filter(Boolean) : [];
  return {
    title: String(value.title ?? ""),
    audience: String(value.audience ?? ""),
    pain: String(value.pain ?? ""),
    need: String(value.need ?? ""),
    intent: String(value.intent ?? ""),
    format: String(value.format ?? ""),
    uniqueAngle: String(value.uniqueAngle ?? value.unique_angle ?? ""),
    sourceEvidenceIds: array(value.sourceEvidenceIds ?? value.source_evidence_ids),
    reason: String(value.reason ?? ""),
    missingData: array(value.missingData ?? value.missing_data),
  };
}

function parseContent(content: string) {
  const cleaned = content
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();
  return JSON.parse(cleaned) as { topics?: unknown[] };
}

async function main() {
  process.loadEnvFile(path.join(process.cwd(), ".env"));
  const apiKey = process.env.OPENCODE_GO_API_KEY;
  if (!apiKey) throw new Error("OPENCODE_GO_API_KEY не задан.");
  const packagePath = path.join(process.cwd(), "docs", "topic-discovery", "input-package.json");
  const packageText = await readFile(packagePath, "utf8");
  const inputPackage = JSON.parse(packageText) as Record<string, unknown>;
  const evidenceIds = collectEvidenceIds(inputPackage);
  const prisma = new PrismaClient();
  const model = await prisma.modelConfiguration.findFirstOrThrow({
    where: { projectId: "proj_pulse", slot: "glm-5-3", enabled: true },
  });
  if (!model.modelId) throw new Error("modelId не задан.");
  const started = Date.now();
  const response = await fetch("https://opencode.ai/inference/go/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "User-Agent": "content-factory-topic-discovery-smoke/1.0",
      "x-opencode-session": `cf-topic-discovery-${model.slot}-${createHash("sha1").update(packageText).digest("hex").slice(0, 12)}`,
    },
    body: JSON.stringify({
      model: model.modelId,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: PROMPT_HEADER + packageText },
      ],
      temperature: 0,
      max_tokens: 64000,
      response_format: { type: "json_object" },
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
  const content =
    (body?.choices as Array<{ message?: { content?: string } }> | undefined)?.[0]
      ?.message?.content ?? null;
  let topics: ReturnType<typeof normalizeTopic>[] = [];
  let status = "OK";
  let error: string | null = null;
  if (!response.ok) {
    status = "NOT_AVAILABLE";
    error = text.slice(0, 500);
  } else if (!content?.trim()) {
    status = "NOT_AVAILABLE";
    error = "Пустой content.";
  } else {
    try {
      const parsed = parseContent(content);
      if (!Array.isArray(parsed.topics)) {
        status = "INVALID_SHAPE";
        error = "Нет массива topics.";
      } else {
        topics = parsed.topics.map(normalizeTopic);
        if (topics.length !== 10) {
          status = "INVALID_SHAPE";
          error = `Тем: ${topics.length}, ожидалось 10.`;
        }
      }
    } catch {
      status = "INVALID_JSON";
      error = "Ответ не является валидным JSON.";
    }
  }
  const invalidEvidenceIds = [
    ...new Set(
      topics.flatMap((topic) =>
        topic.sourceEvidenceIds.filter((id) => !evidenceIds.has(id)),
      ),
    ),
  ];
  const variant = {
    label: "E",
    status,
    topicCount: topics.length,
    topics,
    invalidEvidenceIds,
    error,
  };
  const blindPath = path.join(process.cwd(), "docs", "topic-discovery", "smoke-test-blind.json");
  const blind = JSON.parse(await readFile(blindPath, "utf8")) as {
    variants: Array<Record<string, unknown>>;
    [key: string]: unknown;
  };
  blind.variants = blind.variants.filter((item) => item.label !== "E").concat(variant);
  blind.extendedAt = new Date().toISOString();
  await writeFile(blindPath, JSON.stringify(blind, null, 2), "utf8");

  const mappingPath = path.join(
    process.env.USERPROFILE ?? process.cwd(),
    "AppData",
    "Local",
    "Temp",
    "opencode",
    "topic-discovery-smoke-mapping.json",
  );
  const mapping = JSON.parse(await readFile(mappingPath, "utf8")) as {
    variants: Array<Record<string, unknown>>;
    [key: string]: unknown;
  };
  const usage = (body?.usage as Record<string, unknown> | undefined) ?? null;
  mapping.variants = mapping.variants.filter((item) => item.label !== "E").concat({
    label: "E",
    modelName: model.name,
    modelSlot: model.slot,
    modelId: model.modelId,
    provider: model.provider,
    configured: "CONFIGURED",
    httpStatus: response.status,
    latencyMs,
    actualResponseModel:
      headers["x-zen-model"] ?? headers["x-model"] ?? headers["openai-model"] ?? "UNKNOWN",
    modelField: typeof body?.model === "string" ? body.model : null,
    usage,
    cost:
      (usage?.opencode as Record<string, unknown> | undefined) ??
      (usage?.cost !== undefined ? { cost: usage.cost } : null),
    content,
    error,
  });
  mapping.extendedAt = new Date().toISOString();
  await writeFile(mappingPath, JSON.stringify(mapping, null, 2), "utf8");

  console.log(
    JSON.stringify(
      {
        label: "E",
        status,
        topicCount: topics.length,
        invalidEvidenceIds: invalidEvidenceIds.length,
        packageHash: inputPackage.packageHash,
        blindFile: blindPath,
        mappingFile: mappingPath,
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
