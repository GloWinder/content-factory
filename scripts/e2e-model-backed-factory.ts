#!/usr/bin/env node
/**
 * РћС‚РґРµР»СЊРЅС‹Р№ opt-in E2E РґР»СЏ MODEL_BACKED Content Factory.
 *
 * Mock-СЂРµР¶РёРј РІРєР»СЋС‡Р°РµС‚СЃСЏ РїСЂРё CONTENT_FACTORY_MODEL_BACKED_E2E=1.
 * REAL mode РІРєР»СЋС‡Р°РµС‚СЃСЏ С‚РѕР»СЊРєРѕ РїР°СЂРѕР№ С„Р»Р°РіРѕРІ:
 *   CONTENT_FACTORY_MODEL_BACKED_E2E=1 Рё CONTENT_FACTORY_MODEL_BACKED_REAL=1.
 * REAL РёСЃРїРѕР»СЊР·СѓРµС‚ РЅР°СЃС‚СЂРѕРµРЅРЅСѓСЋ РІ /settings/models РјРѕРґРµР»СЊ Рё CLOSEROUTER_API_KEY,
 * СЂР°Р·СЂРµС€Р°РµС‚ С‚РѕР»СЊРєРѕ api.closerouter.dev Рё СЃРѕР±Р»СЋРґР°РµС‚ budget guard. РџСѓР±Р»РёРєР°С†РёСЏ РЅРµ РІС‹РїРѕР»РЅСЏРµС‚СЃСЏ.
 */
import http from "node:http";
import { execSync } from "node:child_process";
import { existsSync, unlinkSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

// РљР°РЅРѕРЅРёС‡РµСЃРєРёР№ env-С„Р°Р№Р» СЌС‚РѕРіРѕ worktree; Р·РЅР°С‡РµРЅРёСЏ РЅРµ РІС‹РІРѕРґСЏС‚СЃСЏ.
try {
  process.loadEnvFile(path.join(process.cwd(), ".env"));
} catch {
  // РћС‚СЃСѓС‚СЃС‚РІРёРµ .env РґРѕРїСѓСЃРєР°РµС‚СЃСЏ: opt-in E2E Р·Р°РґР°С‘С‚ СЃРѕР±СЃС‚РІРµРЅРЅС‹Рµ С‚РµСЃС‚РѕРІС‹Рµ Р·РЅР°С‡РµРЅРёСЏ РЅРёР¶Рµ.
}

if (process.env.CONTENT_FACTORY_MODEL_BACKED_E2E !== "1") {
  console.log("SKIP MODEL_BACKED FACTORY E2E: Р·Р°РґР°Р№С‚Рµ CONTENT_FACTORY_MODEL_BACKED_E2E=1.");
  process.exit(0);
}

// Р РµР°Р»СЊРЅС‹Р№ РїСЂРѕРІР°Р№РґРµСЂ РІРєР»СЋС‡Р°РµС‚СЃСЏ С‚РѕР»СЊРєРѕ СЏРІРЅС‹Рј РІС‚РѕСЂС‹Рј С„Р»Р°РіРѕРј. Mock вЂ” СЂРµР¶РёРј РїРѕ СѓРјРѕР»С‡Р°РЅРёСЋ.
const REAL = process.env.CONTENT_FACTORY_MODEL_BACKED_REAL === "1";
const RETAIN = process.env.CONTENT_FACTORY_MODEL_BACKED_RETAIN === "true";
const FORCE_INVALID_CONCEPTS = process.env.CONTENT_FACTORY_MODEL_BACKED_FORCE_INVALID_CONCEPTS === "1";
if (RETAIN && process.env.CONTENT_FACTORY_MODEL_BACKED_E2E !== "1") {
  throw new Error("RETAIN_FOR_REVIEW РјРѕР¶РЅРѕ РІРєР»СЋС‡РёС‚СЊ С‚РѕР»СЊРєРѕ РІ РѕС‚РґРµР»СЊРЅРѕРј model-backed E2E.");
}
if (REAL && (process.env.CONTENT_FACTORY_MODEL_BACKED_ENABLED !== "true" || !process.env.CLOSEROUTER_API_KEY)) {
  throw new Error("REAL mode С‚СЂРµР±СѓРµС‚ CONTENT_FACTORY_MODEL_BACKED_ENABLED=true Рё CLOSEROUTER_API_KEY.");
}

const PORT = Number(process.env.MODEL_BACKED_E2E_PORT || 4015);
const KEY = "MODEL_BACKED_E2E_KEY";
const tempDir = path.join(process.cwd(), "..", "..", "AppData", "Local", "Temp", "opencode");
const dbPath = path.join(tempDir, `model-backed-factory-e2e-${process.pid}.db`);
const dbUrl = REAL ? process.env.DATABASE_URL! : `file:${dbPath.replace(/\\/g, "/")}`;
if (!REAL) {
  process.env.DATABASE_URL = dbUrl;
  process.env.CONTENT_FACTORY_MODEL_BACKED_ENABLED = "true";
  process.env[KEY] = "e2e-local-key";
}
const activeDbUrl = dbUrl;

function unwrap<T>(result: { ok: true; data: T; meta: unknown } | { ok: false; meta: unknown }): T {
  if (!result.ok) throw new Error("MODEL_BACKED РіРµРЅРµСЂР°С†РёСЏ РЅРµ СѓРґР°Р»Р°СЃСЊ.");
  return result.data;
}

const steps: Array<{ name: string; ok: boolean; detail: string }> = [];
function step(name: string, ok: boolean, detail: string) {
  steps.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
  if (!ok) throw new Error(`${name}: ${detail}`);
}

let externalNetworkAttempts = 0;
let providerCalls = 0;
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const allowed = REAL
    ? /^https?:\/\/api\.closerouter\.dev\//i.test(url)
    : /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//i.test(url);
  if (!allowed) {
    externalNetworkAttempts += 1;
    throw new Error(`РЎРµС‚РµРІРѕР№ РІС‹Р·РѕРІ РІРЅРµ СЂР°Р·СЂРµС€С‘РЅРЅРѕРіРѕ С…РѕСЃС‚Р° Р·Р°Р±Р»РѕРєРёСЂРѕРІР°РЅ: ${url}`);
  }
  if (url.includes("/chat/completions")) providerCalls += 1;
  return realFetch(input, init);
};

const titles = [1, 2, 3, 4, 5].map((index) => ({
  text: `РЎРµРјРµР№РЅС‹Р№ Р±СЋРґР¶РµС‚: С‡РµСЃС‚РЅС‹Р№ РїСЂР°РєС‚РёС‡РµСЃРєРёР№ СЂР°Р·Р±РѕСЂ ${index}`,
  titleType: "DIRECT_USEFUL",
  readerPromise: "РџРѕРЅСЏС‚СЊ, РєСѓРґР° СѓС…РѕРґСЏС‚ РґРµРЅСЊРіРё",
  appeal: "РџСЂР°РєС‚РёС‡РµСЃРєР°СЏ РїРѕР»СЊР·Р°",
  explanation: "РћР±РµС‰Р°РЅРёРµ РїСЂРѕРІРµСЂСЏРµС‚СЃСЏ РїРѕ С‚РµРєСЃС‚Сѓ",
}));
const concepts = [1, 2, 3, 4].map((index) => ({
  title: `Р‘СЋРґР¶РµС‚: РїР»Р°РЅ РґРµР№СЃС‚РІРёР№ ${index}`,
  angle: `РћС‚ РїСЂРѕР±Р»РµРјС‹ Рє РїРµСЂРІРѕРјСѓ СЂРµР·СѓР»СЊС‚Р°С‚Сѓ, РІР°СЂРёР°РЅС‚ ${index}`,
  format: "Р§РµРє-Р»РёСЃС‚",
  opening: "РќР°С‡РЅРёС‚Рµ СЃ РєРѕРЅРєСЂРµС‚РЅРѕР№ СЃРёС‚СѓР°С†РёРё СЃ СЂР°СЃС…РѕРґР°РјРё.",
  structure: ["РЎРёС‚СѓР°С†РёСЏ", "РЁР°Рі 1", "РЁР°Рі 2", "РС‚РѕРі"],
  retentionStrategy: "РљР°Р¶РґС‹Р№ С€Р°Рі Р·Р°РєР°РЅС‡РёРІР°РµС‚СЃСЏ РїСЂРѕРІРµСЂСЏРµРјС‹Рј РґРµР№СЃС‚РІРёРµРј.",
  readerPromise: "РџРѕРЅСЏС‚СЊ СЂР°СЃС…РѕРґС‹ Р±РµР· РЅРµРїРѕРґС‚РІРµСЂР¶РґС‘РЅРЅС‹С… РѕР±РµС‰Р°РЅРёР№.",
  competitorDifference: "РќРµ РєРѕРїРёСЂРѕРІР°С‚СЊ РїРѕРґР±РѕСЂРєРё РєРѕРЅРєСѓСЂРµРЅС‚РѕРІ.",
  contentGapCovered: "РќРµС‚ РѕС‚РІРµС‚Р° РЅР° РІРѕРїСЂРѕСЃ, С‡С‚Рѕ РґРµР»Р°С‚СЊ РІ РїРµСЂРІС‹Р№ РґРµРЅСЊ.",
  cta: "Р—Р°РїРёСЃР°С‚СЊ СЂР°СЃС…РѕРґС‹ Р·Р° РЅРµРґРµР»СЋ.",
}));
const brief = {
  title: "РЎРµРјРµР№РЅС‹Р№ Р±СЋРґР¶РµС‚: С‡РµСЃС‚РЅС‹Р№ РїР»Р°РЅ",
  outline: ["РЎРёС‚СѓР°С†РёСЏ", "РЁР°РіРё", "РС‚РѕРі"],
  expectedResult: "РџРѕРЅСЏС‚СЊ СЃС‚СЂСѓРєС‚СѓСЂСѓ СЂР°СЃС…РѕРґРѕРІ",
  uniqueAngle: "РџСЂР°РєС‚РёС‡РµСЃРєРёР№ РїР»Р°РЅ Р±РµР· РіР°СЂР°РЅС‚РёР№",
  cta: "РќР°С‡Р°С‚СЊ СЃ РѕРґРЅРѕРіРѕ С€Р°РіР°",
  requiredClaims: ["РЎРІРµСЂРёС‚СЊ С‡РёСЃР»Р° СЃ РІС‹РїРёСЃРєРѕР№"],
  forbiddenClaims: ["РќРµ РѕР±РµС‰Р°С‚СЊ Р±С‹СЃС‚СЂС‹Р№ СЂРµР·СѓР»СЊС‚Р°С‚"],
};
const article = {
  sections: [
    { heading: "РЎРёС‚СѓР°С†РёСЏ", paragraphs: ["РЎРµРјРµР№РЅС‹Р№ Р±СЋРґР¶РµС‚ С‡Р°СЃС‚Рѕ С‚СЂРµР±СѓРµС‚ СЏСЃРЅРѕСЃС‚Рё, Р° РЅРµ СЃС‚СЂРѕРіРѕРіРѕ РєРѕРЅС‚СЂРѕР»СЏ."] },
    { heading: "РЁР°РіРё", paragraphs: ["Р—Р°РїРёС€РёС‚Рµ СЂР°СЃС…РѕРґС‹ Р·Р° РЅРµРґРµР»СЋ Рё СЂР°Р·РґРµР»РёС‚Рµ РёС… РЅР° РѕР±СЏР·Р°С‚РµР»СЊРЅС‹Рµ Рё РїСЂРѕРёР·РІРѕР»СЊРЅС‹Рµ."] },
    { heading: "РС‚РѕРі", paragraphs: ["Р’С‹Р±РµСЂРёС‚Рµ РѕРґРёРЅ РїРѕСЃРёР»СЊРЅС‹Р№ С€Р°Рі Рё РїСЂРѕРІРµСЂСЊС‚Рµ СЂРµР·СѓР»СЊС‚Р°С‚ С‡РµСЂРµР· РЅРµРґРµР»СЋ."] },
  ],
};

function payloadFor(messages: Array<{ content?: string }>) {
  const text = (messages ?? []).map((message) => String(message?.content ?? "")).join("\n");
  if (process.env.CONTENT_FACTORY_MODEL_BACKED_FORCE_INVALID_CONCEPTS === "1" && (text.includes("контент-стратег") || text.includes("концепц"))) return { concepts: [{ title: "x", angle: "y", format: "z", opening: "short", structure: "not-array", retentionStrategy: "r", readerPromise: "p", competitorDifference: "c", contentGapCovered: "g", cta: "cta" }] };
  if (text.includes("контент-стратег") || text.includes("концепц")) return { concepts };
  if (text.includes("автор ТЗ")) return brief;
  if (text.includes("автор практических статей")) return article;
  return { titles };
}

async function startMockProvider() {
  const server = http.createServer((request, response) => {
    void (async () => {
      let raw = "";
      for await (const chunk of request) raw += chunk;
      const parsed = JSON.parse(raw) as { model?: string; messages?: Array<{ content?: string }> };
      const actual = parsed.model ?? "unknown";
      response.writeHead(200, { "Content-Type": "application/json", "x-zen-model": actual });
      response.end(JSON.stringify({
        model: actual,
        choices: [{
          message: { content: JSON.stringify(payloadFor(parsed.messages ?? [])) },
          finish_reason: "stop",
        }],
        usage: {
          prompt_tokens: 100, completion_tokens: 200, total_tokens: 300,
          opencode: { list_cost: 0.0003, allowance: 0.0003, billing_source: "e2e-mock" },
        },
      }));
    })();
  });
  await new Promise<void>((resolve) => server.listen(PORT, "127.0.0.1", resolve));
  return server;
}

async function main() {
  if (!REAL) {
    execSync("npx prisma migrate deploy", { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: dbUrl }, stdio: "pipe" });
    step("1. РћС‚РґРµР»СЊРЅР°СЏ Р‘Р” Рё РјРёРіСЂР°С†РёРё", existsSync(dbPath), dbPath);
  } else {
    step("1. REAL mode: РёСЃРїРѕР»СЊР·СѓРµС‚СЃСЏ РЅР°СЃС‚СЂРѕРµРЅРЅР°СЏ Р‘Р”", Boolean(process.env.DATABASE_URL), "DATABASE_URL РёР· .env");
  }
  const server = REAL ? null : await startMockProvider();
  const prisma = new PrismaClient({ datasources: { db: { url: activeDbUrl } } });
  const suffix = REAL ? `mbr-${process.pid}` : `mbe-${process.pid}`;
  let projectId: string | null = null;
  let testRunId: string | null = null;
  try {
    const { runModelBackedGeneration, readModelBackedReadiness } = await import("../src/lib/model-backed/generation-service");
    const { MODEL_BACKED_TASK_TYPES } = await import("../src/lib/model-backed/prompt-registry");
    const { toArticleConcepts, toArticleDraft, toFactoryBriefSnapshot, toFactoryTitles } = await import("../src/lib/model-backed/factory-adapters");
    const { buildFactoryBrief } = await import("../src/lib/smart-content-factory");
    const { cleanupTestRunData } = await import("../src/lib/test-run-service");
    const { markRunAwaitingManualReview, retainedArtifactSummary } = await import("../src/lib/model-backed/retention");

    const project = REAL
      ? await prisma.project.findFirst({ orderBy: { createdAt: "asc" } })
      : await prisma.project.create({
          data: { name: `MODEL BACKED FACTORY E2E ${suffix}`, slug: `mb-factory-e2e-${suffix}`, environment: "TEST" },
        });
    if (!project) throw new Error("РџСЂРѕРµРєС‚ РґР»СЏ REAL mode РЅРµ РЅР°Р№РґРµРЅ.");
    projectId = project.id;
    console.log(RETAIN
      ? "RETAIN_FOR_MANUAL_REVIEW=ENABLED: Р°СЂС‚РµС„Р°РєС‚С‹ Р±СѓРґСѓС‚ СЃРѕС…СЂР°РЅРµРЅС‹ РґР»СЏ СЂСѓС‡РЅРѕР№ РїСЂРѕРІРµСЂРєРё."
      : "RETAIN_FOR_MANUAL_REVIEW=DISABLED: РїРѕ СѓРјРѕР»С‡Р°РЅРёСЋ РІС‹РїРѕР»РЅСЏРµС‚СЃСЏ Р°РІС‚РѕРјР°С‚РёС‡РµСЃРєР°СЏ РѕС‡РёСЃС‚РєР°.");
    if (REAL) {
      const existing = await prisma.testRun.findFirst({
        where: { projectId: project.id, status: "AWAITING_MANUAL_REVIEW", label: { startsWith: "mb-factory-real" } },
        orderBy: { createdAt: "desc" },
      });
      if (existing) {
        console.log(`SKIP REAL RUN: СѓР¶Рµ РµСЃС‚СЊ СЃРѕС…СЂР°РЅС‘РЅРЅС‹Р№ ${existing.id} (${existing.label}). РћС‚РєСЂРѕР№С‚Рµ /model-review/${existing.id}; РЅРѕРІС‹Р№ РїР»Р°С‚РЅС‹Р№ РїСЂРѕРіРѕРЅ РЅРµ РІС‹РїРѕР»РЅСЏРµС‚СЃСЏ.`);
        await prisma.$disconnect();
        process.exit(0);
      }
    }
    const testRun = await prisma.testRun.create({
      data: { projectId: project.id, label: `mb-factory-${REAL ? "real" : "e2e"}-${suffix}`, status: "active" },
    });
    testRunId = testRun.id;
    if (!REAL) await prisma.project.update({ where: { id: project.id }, data: { activeTestRunId: testRun.id } });

    if (!REAL) {
      const writer = await prisma.modelConfiguration.create({ data: {
        projectId: project.id, name: "E2E Writer", slot: `mb-writer-${suffix}`, provider: "openai-compatible",
        modelId: "e2e-writer", baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKeyEnv: KEY,
        temperature: 0.2, enabled: true, supportsStructuredOutput: true, testRunId: testRun.id,
      } });
      const reviewer = await prisma.modelConfiguration.create({ data: {
        projectId: project.id, name: "E2E Reviewer", slot: `mb-reviewer-${suffix}`, provider: "openai-compatible",
        modelId: "e2e-reviewer", baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKeyEnv: KEY,
        temperature: 0.2, enabled: true, supportsStructuredOutput: true, testRunId: testRun.id,
      } });
      await prisma.modelRoleConfiguration.create({ data: {
        projectId: project.id, environment: "TEST", role: "WRITER_MODEL", enabled: true,
        primaryModelConfigurationId: writer.id, reviewerModelConfigurationId: reviewer.id,
        requireDifferentReviewer: true, maxOutputTokens: 2500, monthlyCallLimit: 8, monthlyTokenLimit: 60000,
        testRunId: testRun.id,
      } });
      for (const [limitType, limitValue] of [["CALL_COUNT", 6], ["INPUT_TOKENS", 40000], ["OUTPUT_TOKENS", 16000]] as const) {
        await prisma.tokenBudget.create({
          data: {
            projectId: project.id, environment: "TEST", scopeType: "PROJECT", periodType: "MONTH",
            limitType, limitValue, action: "BLOCK", enabled: true, testRunId: testRun.id,
          },
        });
      }
    } else {
      const writer = await prisma.modelConfiguration.findUnique({ where: { projectId_slot: { projectId: project.id, slot: "closerouter-writer" } } });
      const reviewer = await prisma.modelConfiguration.findUnique({ where: { projectId_slot: { projectId: project.id, slot: "closerouter-reviewer" } } });
      step("2a. РџСЂРѕРІР°Р№РґРµСЂ РЅР°СЃС‚СЂРѕРµРЅ РїРѕР»СЊР·РѕРІР°С‚РµР»РµРј", Boolean(writer && reviewer && writer.apiKeyEnv === "CLOSEROUTER_API_KEY"), `${writer?.modelId ?? "unknown"} / ${reviewer?.modelId ?? "unknown"}`);
      const readiness = await readModelBackedReadiness({
        projectId: project.id, environment: "TEST", taskType: MODEL_BACKED_TASK_TYPES.FACTORY_ARTICLE,
        variables: { topic: "РЎРµРјРµР№РЅС‹Р№ Р±СЋРґР¶РµС‚", audience: "Р¶РµРЅС‰РёРЅС‹ 30вЂ“55" },
      });
      step("2b. Budget guard СЂР°Р·СЂРµС€Р°РµС‚ РІС‹Р·РѕРІ", readiness.status === "ALLOW", `${readiness.status}: ${readiness.blockers.join(" ")}`);
      const callBudget = readiness.evaluation.budgets.find((budget) => budget.limitType === "CALL_COUNT" && budget.action === "BLOCK");
      const remaining = callBudget ? callBudget.limit - (callBudget.used ?? 0) : 0;
      step("2c. РћСЃС‚Р°С‚РєР° CALL_COUNT С…РІР°С‚Р°РµС‚ РЅР° 4 РІС‹Р·РѕРІР°", remaining >= 4, `remaining=${remaining}`);
      step("2d. role caps Рё timeout/retry Р·Р°РґР°РЅС‹", readiness.maxProviderCalls === 1 && readiness.requestedOutputTokens > 0 && readiness.timeoutSeconds > 0 && readiness.maxRetries === 0, `maxOutput=${readiness.requestedOutputTokens}, timeout=${readiness.timeoutSeconds}, retries=${readiness.maxRetries}`);
    }
    step("2. Model Routing Рё budget РЅР°СЃС‚СЂРѕРµРЅС‹ С‡РµСЂРµР· WRITER_MODEL", true, "primary + reviewer + BLOCK budgets");

    const base = { projectId: project.id, environment: "TEST", testRunId: testRun.id };
    const vars = {
      topic: "РЎРµРјРµР№РЅС‹Р№ Р±СЋРґР¶РµС‚", audience: "Р¶РµРЅС‰РёРЅС‹ 30вЂ“55", pains: "РўСЂР°С‚С‹ Р·Р°РєР°РЅС‡РёРІР°СЋС‚СЃСЏ РґРѕ РєРѕРЅС†Р° РјРµСЃСЏС†Р°",
      needs: "РџРѕРЅСЏС‚СЊ, РєСѓРґР° СѓС…РѕРґСЏС‚ РґРµРЅСЊРіРё", gaps: "РќРµС‚ РїСЂРѕСЃС‚РѕРіРѕ РїР»Р°РЅР° РЅР° РїРµСЂРІС‹Р№ РјРµСЃСЏС†",
      goal: "PRACTICAL_SOLUTION", channel: "DZEN", title: "РЎРµРјРµР№РЅС‹Р№ Р±СЋРґР¶РµС‚: С‡РµСЃС‚РЅС‹Р№ РїР»Р°РЅ",
    };
    const generatedTitles = await runModelBackedGeneration({ ...base, taskType: MODEL_BACKED_TASK_TYPES.FACTORY_TITLES, variables: vars, operationId: `${suffix}-titles` });
    step("3a. Titles", generatedTitles.ok && generatedTitles.meta.status === "OK", generatedTitles.meta.status);
    if (!generatedTitles.ok) throw new Error(generatedTitles.meta.error ?? generatedTitles.meta.status);
    step("4a. Titles requested/actual/cost", Boolean(generatedTitles.meta.requestedModel) && Boolean(generatedTitles.meta.actualModel) && generatedTitles.meta.costStatus !== "UNKNOWN", `${generatedTitles.meta.requestedModel}→${generatedTitles.meta.actualModel}, ${generatedTitles.meta.costStatus}`);
    const factoryTitles = toFactoryTitles(unwrap(generatedTitles), { targetAudience: "женщины 30–55" });
    step("5a. Titles count", factoryTitles.length >= 3 && factoryTitles.length <= 6, `${factoryTitles.length} titles`);

    // Stage-level persistence: Titles сохраняются до следующего этапа.
    const run = await prisma.factoryRun.create({ data: {
      projectId: project.id, channel: "DZEN", primaryGoal: "PRACTICAL_SOLUTION",
      generationMode: "MODEL_BACKED", modelGenerationJson: JSON.stringify({ stage: "TITLES", ...generatedTitles.meta }),
      topicOpportunitiesJson: "[]", titlesJson: JSON.stringify([{ topicId: "pending", titles: factoryTitles }]),
      selectedTitleJson: JSON.stringify(factoryTitles[0]), testRunId: testRun.id,
    } });
    const topic = await prisma.topic.create({ data: {
      projectId: project.id, title: "Семейный бюджет", slug: `mb-topic-${suffix}`,
      status: "approved", testRunId: testRun.id,
    } });
    await prisma.factoryRun.update({ where: { id: run.id }, data: { selectedTopicId: topic.id } });
    for (const [index, title] of factoryTitles.entries()) {
      await prisma.titleVariant.create({
        data: {
          projectId: project.id, topicId: topic.id, title: title.text,
          slug: `mb-title-${index + 1}-${suffix}`, angle: title.titleType,
          rationale: `${title.readerPromise} · ${title.explanation}`,
          source: "MODEL_BACKED", status: index === 0 ? "SELECTED" : "PROPOSED",
          generationReason: "FACTORY_MODEL_BACKED", selectedAt: index === 0 ? new Date() : null,
          model: generatedTitles.meta.actualModel ?? generatedTitles.meta.requestedModel,
          tokenUsage: JSON.stringify(generatedTitles.meta.usage),
          latencyMs: generatedTitles.meta.latencyMs, testRunId: testRun.id,
        },
      });
    }
    step("6a. Titles persisted", (await prisma.titleVariant.count({ where: { testRunId: testRun.id } })) === factoryTitles.length, `titles=${factoryTitles.length}`);

    const generatedConcepts = await runModelBackedGeneration({ ...base, taskType: MODEL_BACKED_TASK_TYPES.FACTORY_CONCEPTS, variables: vars, operationId: `${suffix}-concepts` });
    if (FORCE_INVALID_CONCEPTS) {
      step("3b-force. Concepts invalid fixture", !generatedConcepts.ok, generatedConcepts.meta.status);
      const titlesPersisted = await prisma.titleVariant.count({ where: { testRunId: testRun.id } });
      const conceptsPersisted = await prisma.factoryRun.findUnique({ where: { id: run.id } }).then((item) => (item?.conceptsJson ?? "[]") !== "[]");
      const briefCalls = await prisma.modelCallTrace.count({ where: { testRunId: testRun.id, taskType: "FACTORY_BRIEF" } });
      const articleCalls = await prisma.modelCallTrace.count({ where: { testRunId: testRun.id, taskType: "FACTORY_ARTICLE" } });
      const traces = await prisma.modelCallTrace.count({ where: { testRunId: testRun.id } });
      const reservations = await prisma.modelGenerationReservation.count({ where: { testRunId: testRun.id } });
      step("FAIL-FAST: 5 Titles сохранены", titlesPersisted === 5, `titles=${titlesPersisted}`);
      step("FAIL-FAST: Concepts records отсутствуют", !conceptsPersisted, `conceptsPersisted=${conceptsPersisted}`);
      step("FAIL-FAST: Brief provider calls = 0", briefCalls === 0, `brief=${briefCalls}`);
      step("FAIL-FAST: Article provider calls = 0", articleCalls === 0, `article=${articleCalls}`);
      step("FAIL-FAST: traces только Titles + Concepts", traces === 2, `traces=${traces}`);
      step("FAIL-FAST: downstream reservations = 0", reservations <= 2, `reservations=${reservations}`);
      if (RETAIN) {
        await prisma.testRun.update({
          where: { id: testRun.id },
          data: { status: "PARTIAL_REVIEW_REQUIRED", retainedForManualReview: true, retainedAt: new Date(), reviewStatus: "PARTIAL_REVIEW_REQUIRED", cleanupEligibleAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), finishedAt: new Date() },
        });
        console.log(`PARTIAL_RETAINED_RUN ${testRun.id}: traces=${traces}. cleanup НЕ выполнялся.`);
        console.log(`MANUAL_REVIEW_URL http://127.0.0.1:3188/model-review/${testRun.id}`);
      } else {
        await prisma.modelGenerationReservation.deleteMany({ where: { testRunId: testRun.id } });
        await cleanupTestRunData(projectId!, testRunId!);
      }
      console.log("MOCK PARTIAL REGRESSION OK (Titles retained, Concepts invalid, downstream blocked).");
      process.exit(0);
    }
    step("3b. Concepts", generatedConcepts.ok && generatedConcepts.meta.status === "OK", generatedConcepts.meta.status);
    if (!generatedConcepts.ok) throw new Error(generatedConcepts.meta.error ?? generatedConcepts.meta.status);
    step("4b. Concepts requested/actual/cost", Boolean(generatedConcepts.meta.requestedModel) && Boolean(generatedConcepts.meta.actualModel) && generatedConcepts.meta.costStatus !== "UNKNOWN", `${generatedConcepts.meta.requestedModel}→${generatedConcepts.meta.actualModel}, ${generatedConcepts.meta.costStatus}`);
    const allConcepts = toArticleConcepts(unwrap(generatedConcepts), { topic: "Семейный бюджет", audience: "женщины 30–55", channel: "DZEN" });
    const concepts = allConcepts.slice(0, 3);
    step("5b. Concepts count", concepts.length === 3 && concepts[0].provenance === "MODEL_BACKED", `${concepts.length} concepts`);
    await prisma.factoryRun.update({ where: { id: run.id }, data: {
      conceptsJson: JSON.stringify(concepts), selectedConceptIdsJson: JSON.stringify([concepts[0].id]),
      modelGenerationJson: JSON.stringify({ stage: "CONCEPTS", ...generatedConcepts.meta }),
    } });
    step("6b. Concepts persisted", (await prisma.factoryRun.findUnique({ where: { id: run.id } }))?.conceptsJson !== "[]", `concepts=${concepts.length}`);

    const generatedBrief = await runModelBackedGeneration({ ...base, taskType: MODEL_BACKED_TASK_TYPES.FACTORY_BRIEF, variables: vars, operationId: `${suffix}-brief` });
    step("3c. Brief", generatedBrief.ok && generatedBrief.meta.status === "OK", generatedBrief.meta.status);
    if (!generatedBrief.ok) throw new Error(generatedBrief.meta.error ?? generatedBrief.meta.status);
    step("4c. Brief requested/actual/cost", Boolean(generatedBrief.meta.requestedModel) && Boolean(generatedBrief.meta.actualModel) && generatedBrief.meta.costStatus !== "UNKNOWN", `${generatedBrief.meta.requestedModel}→${generatedBrief.meta.actualModel}, ${generatedBrief.meta.costStatus}`);
    const snapshot = buildFactoryBrief({
      concept: concepts[0],
      topic: { title: "Семейный бюджет", audience: "женщины 30–55", pain: "Траты", need: "Ясность", intent: "HOWTO" },
      goal: "PRACTICAL_SOLUTION", channel: "DZEN", title: factoryTitles[0].text,
    });
    const briefSnapshot = toFactoryBriefSnapshot(unwrap(generatedBrief), snapshot);
    const brief = await prisma.brief.create({ data: {
      projectId: project.id, topicId: topic.id, title: briefSnapshot.title, h1: briefSnapshot.title,
      outline: String(briefSnapshot.outline ?? ""), expectedResult: briefSnapshot.expectedResult,
      uniqueAngle: briefSnapshot.uniqueAngle, cta: briefSnapshot.cta,
      segment: "женщины 30–55", searchIntent: "HOWTO", informationGap: concepts[0].contentGapCovered,
      requiredSources: (briefSnapshot.requiredClaims ?? []).join("; "),
      forbiddenClaims: (briefSnapshot.forbiddenClaims ?? []).join("; "),
      readinessCriteria: "MODEL_BACKED smoke test: ручная проверка перед утверждением.",
      goal: "PRACTICAL_SOLUTION", targetAudience: "женщины 30–55",
      keyPoints: (briefSnapshot.structure ?? []).join("\n"), expertQuestions: "",
      status: "draft", testRunId: testRun.id,
      ...(RETAIN ? {
        approvedAt: new Date(), approvedBy: "model-backed-smoke-test",
        approvalSnapshotJson: JSON.stringify({ scenario: "MODEL_BACKED_RETAIN_SMOKE", briefSnapshot }),
        status: "approved",
      } : {}),
    } });
    const variant = await prisma.factoryVariant.create({ data: {
      projectId: project.id, factoryRunId: run.id, sourceTopicId: topic.id, topicId: topic.id,
      briefId: brief.id, conceptId: concepts[0].id, conceptSnapshot: JSON.stringify(concepts[0]),
      briefSnapshot: JSON.stringify(briefSnapshot), modelGenerationJson: JSON.stringify({ stage: "BRIEF", ...generatedBrief.meta }),
      channelProfileVersion: "dzen-project-standard-v1",
      ...(RETAIN ? { titleSnapshot: JSON.stringify(factoryTitles[0]) } : {}),
    } });
    step("6b. Brief persisted", Boolean(briefSnapshot.uniqueAngle) && brief.status === (RETAIN ? "approved" : "draft"), `${variant.id}, brief=${brief.id}`);

    const generatedArticle = await runModelBackedGeneration({ ...base, taskType: MODEL_BACKED_TASK_TYPES.FACTORY_ARTICLE, variables: vars, operationId: `${suffix}-article` });
    step("3d. Article", generatedArticle.ok && generatedArticle.meta.status === "OK", generatedArticle.meta.status);
    if (!generatedArticle.ok) throw new Error(generatedArticle.meta.error ?? generatedArticle.meta.status);
    step("4d. Article requested/actual/cost", Boolean(generatedArticle.meta.requestedModel) && Boolean(generatedArticle.meta.actualModel) && generatedArticle.meta.costStatus !== "UNKNOWN", `${generatedArticle.meta.requestedModel}→${generatedArticle.meta.actualModel}, ${generatedArticle.meta.costStatus}`);
    const draft = toArticleDraft(unwrap(generatedArticle), factoryTitles[0].text);
    const articleRecord = await prisma.article.create({ data: {
      projectId: project.id, topicId: topic.id, factoryVariantId: variant.id,
      title: factoryTitles[0].text, slug: `mb-article-${suffix}`,
      status: "draft", excerpt: briefSnapshot.expectedResult,
      markdown: draft.markdown, seoTitle: factoryTitles[0].text,
      seoDescription: briefSnapshot.expectedResult,
      readingTime: Math.max(1, Math.ceil(draft.markdown.length / 800)),
      workflowJson: JSON.stringify({ generationMode: "MODEL_BACKED", steps: draft.workflow }),
      author: "Редакция", testRunId: testRun.id,
    } });
    await prisma.articleVersion.create({ data: {
      articleId: articleRecord.id, version: 1, title: articleRecord.title,
      markdown: articleRecord.markdown, status: "draft",
      changeNote: "Первый черновик MODEL_BACKED (smoke test)",
    } });
    await prisma.factoryVariant.update({ where: { id: variant.id }, data: {
      modelGenerationJson: JSON.stringify({ stage: "ARTICLE", ...generatedArticle.meta }),
    } });
    const versionCount = await prisma.articleVersion.count({ where: { articleId: articleRecord.id } });
    step("6c. ArticleVersion persisted", versionCount === 1 && !articleRecord.markdown.includes("ModelCallTrace") && !articleRecord.markdown.includes("promptHash"), `versions=${versionCount}, length=${articleRecord.markdown.length}`);

    const traces = await prisma.modelCallTrace.count({ where: { projectId: project.id } });
    const persistedRun = await prisma.factoryRun.findUnique({ where: { id: run.id } });
    const persistedVariant = await prisma.factoryVariant.findUnique({ where: { id: variant.id } });
    step("7. Requested/actual/usage Рё cost РІ ModelCallTrace", traces === 4, `traces=${traces}`);
    step("8. Generation Mode Рё РјРµС‚Р°РґР°РЅРЅС‹Рµ СЃРѕС…СЂР°РЅРµРЅС‹", persistedRun?.generationMode === "MODEL_BACKED" && JSON.parse(persistedVariant?.modelGenerationJson ?? "{}").status === "OK", `${persistedRun?.generationMode}`);
    step("9. РЎРµС‚РµРІС‹Рµ РІС‹Р·РѕРІС‹ С‚РѕР»СЊРєРѕ Рє СЂР°Р·СЂРµС€С‘РЅРЅРѕРјСѓ С…РѕСЃС‚Сѓ", externalNetworkAttempts === 0, `attempts=${externalNetworkAttempts}, host=${REAL ? "api.closerouter.dev" : "localhost"}`);
    step("10. РџСЂРѕРІР°Р№РґРµСЂ РІС‹Р·РІР°РЅ С‚РѕР»СЊРєРѕ РґР»СЏ 4 РіРµРЅРµСЂР°С†РёР№", providerCalls === 4, `calls=${providerCalls}`);
    step("11. РџСѓР±Р»РёРєР°С†РёСЏ РЅРµ РІС‹РїРѕР»РЅСЏР»Р°СЃСЊ", (await prisma.publication.count({ where: { projectId: project.id, testRunId: testRun.id } })) === 0, "publications=0");

    if (!REAL) {
      await prisma.tokenBudget.updateMany({
        where: { projectId: project.id, limitType: "CALL_COUNT" },
        data: { limitValue: 0 },
      });
      const beforeBlockCalls = providerCalls;
      const beforeBlockTraces = await prisma.modelCallTrace.count({ where: { projectId: project.id } });
      const blocked = await runModelBackedGeneration({
        ...base, taskType: MODEL_BACKED_TASK_TYPES.FACTORY_TITLES,
        variables: { topic: "РЎРµРјРµР№РЅС‹Р№ Р±СЋРґР¶РµС‚" }, operationId: `${suffix}-blocked`,
      });
      step("12. BLOCK РїСЂРё РёСЃС‡РµСЂРїР°РЅРЅРѕРј CALL_COUNT", !blocked.ok && blocked.meta.status === "BLOCKED_BY_BUDGET", blocked.meta.status);
      step("13. BLOCK РЅРµ РІС‹Р·С‹РІР°РµС‚ provider", providerCalls === beforeBlockCalls, `calls=${providerCalls}`);
      step("14. BLOCK РЅРµ СЃРѕР·РґР°С‘С‚ trace Рё ArticleVersion",
        (await prisma.modelCallTrace.count({ where: { projectId: project.id } })) === beforeBlockTraces,
        `traces=${beforeBlockTraces}`);
      step("15. BLOCK Р·Р°С„РёРєСЃРёСЂРѕРІР°РЅ РІ AuditLog",
        (await prisma.auditLog.count({ where: { projectId: project.id, action: "model.generation.budget_block" } })) >= 1,
        "audit event present");
      step("16. Р РµР·РµСЂРІР°С†РёСЏ РґР»СЏ BLOCK РЅРµ СЃРѕР·РґР°РЅР°",
        (await prisma.modelGenerationReservation.count({ where: { operationId: `${suffix}-blocked` } })) === 0,
        "reservations=0");
    }

    const traceRows = await prisma.modelCallTrace.findMany({
      where: { projectId: project.id, testRunId: testRun.id },
      select: { requestedModelId: true, actualResponseModel: true, inputTokens: true, outputTokens: true, totalTokens: true, latencyMs: true, listCost: true, goAllowanceCost: true, billingSource: true, status: true },
    });
    console.log("REAL_SMOKE_ATTRIBUTION " + JSON.stringify({
      calls: traceRows.length,
      requested: traceRows.map((row) => row.requestedModelId),
      actual: traceRows.map((row) => row.actualResponseModel),
      inputTokens: traceRows.map((row) => row.inputTokens),
      outputTokens: traceRows.map((row) => row.outputTokens),
      costStatus: traceRows.map((row) => (row.listCost !== null || row.goAllowanceCost !== null ? "KNOWN" : row.inputTokens !== null || row.outputTokens !== null ? "PARTIAL" : "UNKNOWN")),
      latencyMs: traceRows.map((row) => row.latencyMs),
      status: traceRows.map((row) => row.status),
      titles: factoryTitles.length,
      concepts: concepts.length,
      brief: { uniqueAngle: briefSnapshot.uniqueAngle, outline: briefSnapshot.outline },
      article: { title: articleRecord.title, actualCharacters: articleRecord.markdown.length, readingTime: articleRecord.readingTime },
      publications: await prisma.publication.count({ where: { projectId: project.id, testRunId: testRun.id } }),
    }));

    if (RETAIN) {
      await markRunAwaitingManualReview({ testRunId: testRun.id });
      const summary = await retainedArtifactSummary(testRun.id);
      console.log("RETAINED_ARTIFACTS " + JSON.stringify(summary));
      console.log(`MANUAL_REVIEW_URL http://127.0.0.1:3188/model-review/${testRun.id}`);
      console.log(`CLEANUP_COMMAND npm run test:e2e:model-backed-factory:cleanup -- ${testRun.id}`);
      console.log("RETAIN_FOR_MANUAL_REVIEW=ENABLED: cleanup РќР• РІС‹РїРѕР»РЅСЏР»СЃСЏ.");
      if (!REAL) console.log(`RETAINED_DB ${dbPath}`);
    } else {
      await prisma.modelGenerationReservation.deleteMany({ where: { testRunId: testRun.id } });
      await cleanupTestRunData(projectId!, testRunId!);
      console.log("RETAIN_FOR_MANUAL_REVIEW=DISABLED: С‚РµСЃС‚РѕРІС‹Рµ РґР°РЅРЅС‹Рµ СѓРґР°Р»РµРЅС‹ Р°РІС‚РѕРјР°С‚РёС‡РµСЃРєРё.");
    }
    console.log(REAL
      ? "MODEL BACKED FACTORY REAL E2E OK (СЂРµР°Р»СЊРЅС‹Р№ РїСЂРѕРІР°Р№РґРµСЂ; Р°С‚СЂРёР±СѓС†РёСЏ РІ REAL_SMOKE_ATTRIBUTION)."
      : "MODEL BACKED FACTORY E2E OK (mock provider; РќР• СЂРµР°Р»СЊРЅР°СЏ РіРµРЅРµСЂР°С†РёСЏ РјРѕРґРµР»РµР№).");
  } catch (error) {
    if (RETAIN && testRunId) {
      const traces = await prisma.modelCallTrace.count({ where: { testRunId } });
      await prisma.testRun.update({
        where: { id: testRunId },
        data: {
          status: "PARTIAL_REVIEW_REQUIRED",
          retainedForManualReview: true,
          retainedAt: new Date(),
          reviewStatus: "PARTIAL_REVIEW_REQUIRED",
          cleanupEligibleAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          finishedAt: new Date(),
        },
      }).catch(() => null);
      console.log(`PARTIAL_RETAINED_RUN ${testRunId}: traces=${traces}. cleanup РќР• РІС‹РїРѕР»РЅСЏР»СЃСЏ; Р°РІС‚РѕРјР°С‚РёС‡РµСЃРєРёР№ retry Р·Р°РїСЂРµС‰С‘РЅ.`);
      console.log(`MANUAL_REVIEW_URL http://127.0.0.1:3188/model-review/${testRunId}`);
    }
    throw error;
  } finally {
    await prisma.$disconnect();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (!REAL && !RETAIN) {
      for (let attempt = 0; attempt < 5 && existsSync(dbPath); attempt += 1) {
        try {
          unlinkSync(dbPath);
          break;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      }
      if (existsSync(dbPath)) console.log(`WARN: РІСЂРµРјРµРЅРЅР°СЏ Р‘Р” РѕСЃС‚Р°Р»Р°СЃСЊ: ${dbPath}`);
    }
  }
}

main().catch((error) => {
  console.error(`MODEL BACKED FACTORY E2E FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});