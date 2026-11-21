#!/usr/bin/env node
/**
 * Topic Discovery Smoke Test.
 *
 * ONE saved input package, ONE identical task, four configured writer models.
 * Randomizes blind labels A-D, never prints model names, and does not create
 * articles, Critic reports or benchmark changes.
 */
import { createHash, randomBytes } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { PrismaClient, type ModelConfiguration } from "@prisma/client";
import {
  isModelConfigured,
  modelConfigurationStatus,
} from "../src/lib/model-configuration";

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

const SYSTEM_PROMPT =
  "Ты аналитик Topic Discovery. Возвращай только валидный JSON. Не добавляй Markdown, пояснения или текст вне JSON.";

type BlindTopic = {
  title: string;
  audience: string;
  pain: string;
  need: string;
  intent: string;
  format: string;
  uniqueAngle: string;
  sourceEvidenceIds: string[];
  reason: string;
  missingData: string[];
};

type BlindVariant = {
  label: string;
  status: "OK" | "NOT_AVAILABLE" | "INVALID_JSON" | "INVALID_SHAPE";
  topicCount: number;
  topics: BlindTopic[];
  invalidEvidenceIds: string[];
  error: string | null;
};

type RawVariant = {
  label: string;
  modelName: string;
  modelSlot: string;
  modelId: string | null;
  provider: string;
  configured: string;
  httpStatus: number | null;
  latencyMs: number | null;
  actualResponseModel: string;
  modelField: string | null;
  usage: Record<string, unknown> | null;
  cost: Record<string, unknown> | null;
  content: string | null;
  error: string | null;
};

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

function parseJsonContent(content: string): unknown {
  const cleaned = content
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();
  return JSON.parse(cleaned);
}

function normalizeTopic(raw: unknown): BlindTopic {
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

function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = randomBytes(4).readUInt32BE(0) % (i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

async function callModel(model: ModelConfiguration, packageText: string) {
  const apiKey = process.env.OPENCODE_GO_API_KEY;
  if (!apiKey) throw new Error("OPENCODE_GO_API_KEY не задан.");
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
      max_tokens: 24000,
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
  return { response, latencyMs, text, headers, body };
}

async function main() {
  process.loadEnvFile(path.join(process.cwd(), ".env"));
  const packageText = await readFile(
    path.join(process.cwd(), "docs", "topic-discovery", "input-package.json"),
    "utf8",
  );
  const inputPackage = JSON.parse(packageText) as Record<string, unknown>;
  const evidenceIds = collectEvidenceIds(inputPackage);
  const prisma = new PrismaClient();
  const project = await prisma.project.findFirstOrThrow({ where: { id: "proj_pulse" } });
  const models = (
    await prisma.modelConfiguration.findMany({
      where: {
        projectId: project.id,
        role: "WRITER",
        enabled: true,
      },
      orderBy: { createdAt: "asc" },
    })
  ).filter(
    (model) =>
      model.provider === "opencode-go" &&
      isModelConfigured(model) &&
      model.modelId,
  );
  if (models.length === 0) throw new Error("Нет CONFIGURED OpenCode Go writer models.");
  const ordered = shuffle(models);
  const labels = "ABCD";
  if (ordered.length > labels.length) {
    throw new Error("Для blind smoke test ожидается не более четырёх writer models.");
  }
  const blindVariants: BlindVariant[] = [];
  const rawVariants: RawVariant[] = [];
  for (const [index, model] of ordered.entries()) {
    const label = labels[index];
    const configuredStatus = modelConfigurationStatus(model).status;
    try {
      const result = await callModel(model, packageText);
      const body = result.body;
      const content = (body?.choices as Array<{ message?: { content?: string } }> | undefined)?.[0]
        ?.message?.content ?? null;
      let parsed: unknown = null;
      let status: BlindVariant["status"] = "OK";
      let topics: BlindTopic[] = [];
      let error: string | null = null;
      if (!result.response.ok) {
        status = "NOT_AVAILABLE";
        error = result.text.slice(0, 500);
      } else if (!content?.trim()) {
        status = "NOT_AVAILABLE";
        error = "Пустой content.";
      } else {
        try {
          parsed = parseJsonContent(content);
          const topicsRaw = (parsed as { topics?: unknown[] })?.topics;
          if (!Array.isArray(topicsRaw)) {
            status = "INVALID_SHAPE";
            error = "Нет массива topics.";
          } else {
            topics = topicsRaw.map(normalizeTopic);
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
      blindVariants.push({
        label,
        status,
        topicCount: topics.length,
        topics,
        invalidEvidenceIds,
        error,
      });
      const usage = (body?.usage as Record<string, unknown> | undefined) ?? null;
      rawVariants.push({
        label,
        modelName: model.name,
        modelSlot: model.slot,
        modelId: model.modelId,
        provider: model.provider,
        configured: configuredStatus,
        httpStatus: result.response.status,
        latencyMs: result.latencyMs,
        actualResponseModel:
          result.headers["x-zen-model"] ??
          result.headers["x-model"] ??
          result.headers["openai-model"] ??
          "UNKNOWN",
        modelField: typeof body?.model === "string" ? body.model : null,
        usage,
        cost:
          (usage?.opencode as Record<string, unknown> | undefined) ??
          (usage?.cost !== undefined ? { cost: usage.cost } : null),
        content,
        error,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      blindVariants.push({
        label,
        status: "NOT_AVAILABLE",
        topicCount: 0,
        topics: [],
        invalidEvidenceIds: [],
        error: message,
      });
      rawVariants.push({
        label,
        modelName: model.name,
        modelSlot: model.slot,
        modelId: model.modelId,
        provider: model.provider,
        configured: configuredStatus,
        httpStatus: null,
        latencyMs: null,
        actualResponseModel: "UNKNOWN",
        modelField: null,
        usage: null,
        cost: null,
        content: null,
        error: message,
      });
    }
  }
  const testId = `topic-smoke-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const directory = path.join(process.cwd(), "docs", "topic-discovery");
  await mkdir(directory, { recursive: true });
  const blindFile = path.join(directory, "smoke-test-blind.json");
  await writeFile(
    blindFile,
    JSON.stringify(
      {
        testId,
        packageHash: inputPackage.packageHash,
        packageGeneratedAt: inputPackage.generatedAt,
        createdAt: new Date().toISOString(),
        instruction:
          "Blind Topic Discovery Smoke Test. Model names are hidden until human evaluation is saved.",
        variants: blindVariants,
      },
      null,
      2,
    ),
    "utf8",
  );
  const mappingDir = path.join(
    process.env.USERPROFILE ?? process.cwd(),
    "AppData",
    "Local",
    "Temp",
    "opencode",
  );
  await mkdir(mappingDir, { recursive: true });
  const mappingFile = path.join(mappingDir, "topic-discovery-smoke-mapping.json");
  await writeFile(
    mappingFile,
    JSON.stringify(
      {
        testId,
        packageHash: inputPackage.packageHash,
        createdAt: new Date().toISOString(),
        variants: rawVariants,
      },
      null,
      2,
    ),
    "utf8",
  );
  console.log(
    JSON.stringify(
      {
        testId,
        packageHash: inputPackage.packageHash,
        blindFile,
        mappingFile,
        variants: blindVariants.map((variant) => ({
          label: variant.label,
          status: variant.status,
          topicCount: variant.topicCount,
          invalidEvidenceIds: variant.invalidEvidenceIds.length,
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
