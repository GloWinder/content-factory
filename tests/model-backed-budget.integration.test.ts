import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { runModelBackedGeneration } from "@/lib/model-backed/generation-service";
import { MODEL_BACKED_TASK_TYPES } from "@/lib/model-backed/prompt-registry";
import { assessModelBackedReadiness, reserveModelGeneration } from "@/lib/model-backed/budget-guard";
import { cleanupTestRunData } from "@/lib/test-run-service";

const PORT = 4016;
const KEY = "MB_BUDGET_TEST_KEY";
const suffix = `mb-budget-${process.pid}-${Date.now()}`;
let server: http.Server;
let projectId: string;
let testRunId: string;
let roleId: string;
let providerCalls = 0;

const payload = JSON.stringify({
  titles: [1, 2, 3].map((index) => ({
    text: `Честный заголовок ${index} о семейном бюджете`,
    titleType: "DIRECT_USEFUL",
    readerPromise: "Понять расходы",
    appeal: "Практическая польза",
    explanation: "Без неподтверждённых обещаний",
  })),
});

async function call(operationId: string) {
  return runModelBackedGeneration({
    projectId,
    environment: "TEST",
    taskType: MODEL_BACKED_TASK_TYPES.FACTORY_TITLES,
    variables: { topic: "Семейный бюджет" },
    operationId,
  });
}

async function resetUsage() {
  await prisma.modelCallTrace.deleteMany({ where: { projectId } });
  await prisma.modelGenerationReservation.deleteMany({ where: { projectId } });
  providerCalls = 0;
}

async function setBudgets(input: { callCount: number; inputTokens: number; outputTokens: number; enabled?: boolean }) {
  await prisma.tokenBudget.updateMany({
    where: { projectId },
    data: { enabled: input.enabled ?? true },
  });
  for (const [limitType, limitValue] of [
    ["CALL_COUNT", input.callCount],
    ["INPUT_TOKENS", input.inputTokens],
    ["OUTPUT_TOKENS", input.outputTokens],
  ] as const) {
    await prisma.tokenBudget.updateMany({ where: { projectId, limitType }, data: { limitValue } });
  }
}

beforeAll(async () => {
  server = http.createServer((request, response) => {
    void (async () => {
      let raw = "";
      for await (const chunk of request) raw += chunk;
      const body = JSON.parse(raw) as { model?: string };
      providerCalls += 1;
      response.writeHead(200, { "Content-Type": "application/json", "x-zen-model": body.model ?? "unknown" });
      response.end(JSON.stringify({
        model: body.model ?? "unknown",
        choices: [{ message: { content: payload }, finish_reason: "stop" }],
        usage: { prompt_tokens: 120, completion_tokens: 80, total_tokens: 200 },
      }));
    })();
  });
  await new Promise<void>((resolve) => server.listen(PORT, "127.0.0.1", resolve));

  const project = await prisma.project.create({ data: { name: `MB BUDGET ${suffix}`, slug: `mb-budget-${suffix}`, environment: "TEST" } });
  projectId = project.id;
  const testRun = await prisma.testRun.create({ data: { projectId, label: suffix, status: "active" } });
  testRunId = testRun.id;
  const writer = await prisma.modelConfiguration.create({
    data: {
      projectId, name: "Budget Writer", slot: `writer-${suffix}`, provider: "openai-compatible",
      modelId: "budget-writer", baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKeyEnv: KEY,
      enabled: true, supportsStructuredOutput: true, testRunId,
    },
  });
  const reviewer = await prisma.modelConfiguration.create({
    data: {
      projectId, name: "Budget Reviewer", slot: `reviewer-${suffix}`, provider: "openai-compatible",
      modelId: "budget-reviewer", baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKeyEnv: KEY,
      enabled: true, supportsStructuredOutput: true, testRunId,
    },
  });
  const role = await prisma.modelRoleConfiguration.create({
    data: {
      projectId, environment: "TEST", role: "WRITER_MODEL", enabled: true,
      primaryModelConfigurationId: writer.id, reviewerModelConfigurationId: reviewer.id,
      requireDifferentReviewer: true, maxOutputTokens: 2000, monthlyCallLimit: 100, monthlyTokenLimit: 1_000_000,
      testRunId,
    },
  });
  roleId = role.id;
  for (const [limitType, limitValue] of [["CALL_COUNT", 10], ["INPUT_TOKENS", 10000], ["OUTPUT_TOKENS", 5000]] as const) {
    await prisma.tokenBudget.create({
      data: {
        projectId, environment: "TEST", scopeType: "PROJECT", periodType: "MONTH",
        limitType, limitValue, action: "BLOCK", enabled: true, testRunId,
      },
    });
  }
  process.env[KEY] = "local-test-key";
  process.env.CONTENT_FACTORY_MODEL_BACKED_ENABLED = "true";
});

afterAll(async () => {
  delete process.env[KEY];
  delete process.env.CONTENT_FACTORY_MODEL_BACKED_ENABLED;
  await prisma.modelGenerationReservation.deleteMany({ where: { projectId } });
  if (projectId && testRunId) await cleanupTestRunData(projectId, testRunId);
  await prisma.project.deleteMany({ where: { id: projectId } });
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("MODEL_BACKED application-level budget guard", () => {
  it("blocks without active budget configuration and does not call provider", async () => {
    await resetUsage();
    await prisma.tokenBudget.updateMany({ where: { projectId }, data: { enabled: false } });
    await prisma.modelRoleConfiguration.update({ where: { id: roleId }, data: { monthlyCallLimit: null, maxOutputTokens: null } });
    const result = await call(`${suffix}-no-config`);
    expect(result.ok).toBe(false);
    expect(result.meta.status).toBe("BLOCKED_BY_BUDGET_CONFIGURATION");
    expect(providerCalls).toBe(0);
    await prisma.modelRoleConfiguration.update({ where: { id: roleId }, data: { maxOutputTokens: 2000, monthlyCallLimit: 100 } });
    await setBudgets({ callCount: 10, inputTokens: 10000, outputTokens: 5000 });
  });

  it("does not treat disabled budgets as protection", async () => {
    await resetUsage();
    await setBudgets({ callCount: 10, inputTokens: 10000, outputTokens: 5000, enabled: false });
    const result = await call(`${suffix}-disabled-budget`);
    expect(result.meta.status).toBe("BLOCKED_BY_BUDGET_CONFIGURATION");
    await setBudgets({ callCount: 10, inputTokens: 10000, outputTokens: 5000 });
  });

  it("blocks when CALL_COUNT is exhausted before provider call", async () => {
    await resetUsage();
    await setBudgets({ callCount: 0, inputTokens: 10000, outputTokens: 5000 });
    const result = await call(`${suffix}-call-count`);
    expect(result.meta.status).toBe("BLOCKED_BY_BUDGET");
    expect(providerCalls).toBe(0);
    expect(await prisma.modelCallTrace.count({ where: { projectId } })).toBe(0);
    expect(await prisma.articleVersion.count({ where: { article: { projectId } } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { projectId, action: "model.generation.budget_block" } })).toBeGreaterThan(0);
    await setBudgets({ callCount: 10, inputTokens: 10000, outputTokens: 5000 });
  });

  it("blocks when input token estimate exceeds budget", async () => {
    await resetUsage();
    await setBudgets({ callCount: 10, inputTokens: 1, outputTokens: 5000 });
    const result = await call(`${suffix}-input`);
    expect(result.meta.status).toBe("BLOCKED_BY_BUDGET");
    expect(providerCalls).toBe(0);
    await setBudgets({ callCount: 10, inputTokens: 10000, outputTokens: 5000 });
  });

  it("blocks when output cap exceeds budget", async () => {
    await resetUsage();
    await setBudgets({ callCount: 10, inputTokens: 10000, outputTokens: 1 });
    const result = await call(`${suffix}-output`);
    expect(result.meta.status).toBe("BLOCKED_BY_BUDGET");
    expect(providerCalls).toBe(0);
    await setBudgets({ callCount: 10, inputTokens: 10000, outputTokens: 5000 });
  });

  it("applies monthlyCallLimit and monthlyTokenLimit from role routing", async () => {
    await resetUsage();
    await prisma.modelRoleConfiguration.update({ where: { id: roleId }, data: { monthlyCallLimit: 0 } });
    expect((await call(`${suffix}-monthly-calls`)).meta.status).toBe("BLOCKED_BY_BUDGET");
    await prisma.modelRoleConfiguration.update({ where: { id: roleId }, data: { monthlyCallLimit: 100, monthlyTokenLimit: 1 } });
    expect((await call(`${suffix}-monthly-tokens`)).meta.status).toBe("BLOCKED_BY_BUDGET");
    await prisma.modelRoleConfiguration.update({ where: { id: roleId }, data: { monthlyCallLimit: 100, monthlyTokenLimit: 1_000_000 } });
    expect(providerCalls).toBe(0);
  });

  it("performs the budget check before the provider call and commits successful usage", async () => {
    await resetUsage();
    const allowed = await call(`${suffix}-allow`);
    expect(allowed.ok).toBe(true);
    expect(providerCalls).toBe(1);
    const reservation = await prisma.modelGenerationReservation.findUnique({ where: { operationId: `${suffix}-allow` } });
    expect(reservation?.status).toBe("COMMITTED");
    expect(reservation?.actualInputTokens).toBe(120);
    expect(reservation?.actualOutputTokens).toBe(80);
  });

  it("keeps UNKNOWN usage as null instead of zero", async () => {
    await resetUsage();
    const readiness = await assessModelBackedReadiness({
      projectId, environment: "TEST", role: "WRITER_MODEL", taskType: MODEL_BACKED_TASK_TYPES.FACTORY_TITLES,
      modelConfigurationId: null, system: "system", user: "user",
      roleLimits: { maxOutputTokens: 2000, monthlyCallLimit: 100, monthlyTokenLimit: 1_000_000, timeoutSeconds: 120, maxRetries: 0, concurrency: 1 },
    });
    expect(readiness.estimatedInputTokens).toBeGreaterThan(0);
    expect(readiness.notes.every((note) => !note.includes("=0"))).toBe(true);
  });

  it("does not reserve twice for the same operationId", async () => {
    await resetUsage();
    const first = await call(`${suffix}-duplicate`);
    expect(first.ok).toBe(true);
    const second = await call(`${suffix}-duplicate`);
    expect(second.ok).toBe(false);
    expect(second.meta.status).toBe("DUPLICATE_OPERATION");
    expect(await prisma.modelGenerationReservation.count({ where: { operationId: `${suffix}-duplicate` } })).toBe(1);
  });

  it("serializes parallel operations and does not exceed the call budget", async () => {
    await resetUsage();
    await setBudgets({ callCount: 1, inputTokens: 10000, outputTokens: 5000 });
    const results = await Promise.allSettled([call(`${suffix}-parallel-a`), call(`${suffix}-parallel-b`)]);
    const values = results.map((result) => (result.status === "fulfilled" ? result.value : null));
    expect(values.filter((value) => value?.ok).length).toBe(1);
    expect(providerCalls).toBeLessThanOrEqual(1);
    await setBudgets({ callCount: 10, inputTokens: 10000, outputTokens: 5000 });
  });

  it("records reviewer as configuration-only: no separate reviewer call or trace", async () => {
    await resetUsage();
    await call(`${suffix}-reviewer`);
    const traces = await prisma.modelCallTrace.findMany({ where: { projectId } });
    expect(traces).toHaveLength(1);
    expect(traces[0].requestedModelId).toBe("budget-writer");
  });

  it("treats retries as separate calls in configuration notes", async () => {
    await resetUsage();
    const readiness = await assessModelBackedReadiness({
      projectId, environment: "TEST", role: "WRITER_MODEL", taskType: MODEL_BACKED_TASK_TYPES.FACTORY_TITLES,
      modelConfigurationId: null, system: "system", user: "user",
      roleLimits: { maxOutputTokens: 2000, monthlyCallLimit: 100, monthlyTokenLimit: 1_000_000, timeoutSeconds: 120, maxRetries: 1, concurrency: 1 },
    });
    expect(readiness.notes.join(" ")).toContain("каждый retry является отдельным вызовом");
  });

  it("reserveModelGeneration writes an explainable blocked decision", async () => {
    await resetUsage();
    await setBudgets({ callCount: 0, inputTokens: 10000, outputTokens: 5000 });
    const result = await reserveModelGeneration({
      projectId, environment: "TEST", role: "WRITER_MODEL", taskType: MODEL_BACKED_TASK_TYPES.FACTORY_TITLES,
      modelConfigurationId: null, system: "system", user: "user", operationId: `${suffix}-direct-block`,
      roleLimits: { maxOutputTokens: 2000, monthlyCallLimit: 100, monthlyTokenLimit: 1_000_000, timeoutSeconds: 120, maxRetries: 0, concurrency: 1 },
    });
    expect(result.ok).toBe(false);
    expect(result.assessment.blockers.join(" ")).toContain("evaluateTokenBudgets");
    await setBudgets({ callCount: 10, inputTokens: 10000, outputTokens: 5000 });
  });
});
