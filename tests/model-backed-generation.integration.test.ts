import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { runModelBackedGeneration } from "@/lib/model-backed/generation-service";
import { MODEL_BACKED_TASK_TYPES } from "@/lib/model-backed/prompt-registry";
import { cleanupTestRunData } from "@/lib/test-run-service";

const PORT = 4014;
const KEY = "MODEL_BACKED_TEST_KEY";
const suffix = `mb-${process.pid}-${Date.now()}`;
let server: http.Server;
let projectId: string;
let testRunId: string;
let modelId: string;

const titlesPayload = JSON.stringify({
  titles: [1, 2, 3].map((index) => ({
    text: `Честный заголовок ${index} о семейном бюджете`,
    titleType: "DIRECT_USEFUL",
    readerPromise: "Понять расходы",
    appeal: "Практическая польза",
    explanation: "Без гарантий и неподтверждённых чисел",
  })),
});

beforeAll(async () => {
  server = http.createServer((request, response) => {
    void (async () => {
      let body: { model?: string } = {};
      let raw = "";
      for await (const chunk of request) raw += chunk;
      try { body = JSON.parse(raw) as { model?: string }; } catch { /* empty */ }
      const actual = body.model === "mismatch-model" ? "different-model" : body.model ?? "unknown";
      response.writeHead(200, {
        "Content-Type": "application/json",
        "x-zen-model": actual,
      });
      response.end(JSON.stringify({
        model: actual,
        choices: [{ message: { content: titlesPayload }, finish_reason: "stop" }],
        usage: {
          prompt_tokens: 120, completion_tokens: 80, total_tokens: 200,
          opencode: { list_cost: 0.0002, allowance: 0.0002, billing_source: "test" },
        },
      }));
    })();
  });
  await new Promise<void>((resolve) => server.listen(PORT, "127.0.0.1", resolve));

  const project = await prisma.project.create({
    data: { name: `MODEL_BACKED TEST ${suffix}`, slug: `mb-test-${suffix}`, environment: "TEST" },
  });
  projectId = project.id;
  const testRun = await prisma.testRun.create({
    data: { projectId, label: `mb-test-${suffix}`, status: "active" },
  });
  testRunId = testRun.id;
  await prisma.project.update({ where: { id: projectId }, data: { activeTestRunId: testRunId } });
  const model = await prisma.modelConfiguration.create({
    data: {
      projectId,
      name: "MB Mock Writer",
      slot: `mb-writer-${suffix}`,
      role: "WRITER",
      provider: "openai-compatible",
      modelId: "mb-test-model",
      baseUrl: `http://127.0.0.1:${PORT}/v1`,
      apiKeyEnv: KEY,
      temperature: 0.2,
      enabled: true,
      supportsStructuredOutput: true,
      testRunId,
    },
  });
  modelId = model.id;
  const reviewer = await prisma.modelConfiguration.create({
    data: {
      projectId,
      name: "MB Mock Reviewer",
      slot: `mb-reviewer-${suffix}`,
      role: "WRITER",
      provider: "openai-compatible",
      modelId: "mb-reviewer-model",
      baseUrl: `http://127.0.0.1:${PORT}/v1`,
      apiKeyEnv: KEY,
      temperature: 0.2,
      enabled: true,
      supportsStructuredOutput: true,
      testRunId,
    },
  });
  await prisma.modelRoleConfiguration.create({
    data: {
      projectId,
      environment: "TEST",
      role: "WRITER_MODEL",
      enabled: true,
      primaryModelConfigurationId: modelId,
      reviewerModelConfigurationId: reviewer.id,
      requireDifferentReviewer: true,
      maxOutputTokens: 2000,
      monthlyCallLimit: 10,
      monthlyTokenLimit: 100000,
      testRunId,
    },
  });
  for (const [limitType, limitValue] of [["CALL_COUNT", 10], ["INPUT_TOKENS", 50000], ["OUTPUT_TOKENS", 20000]] as const) {
    await prisma.tokenBudget.create({
      data: {
        projectId,
        environment: "TEST",
        scopeType: "PROJECT",
        periodType: "MONTH",
        limitType,
        limitValue,
        action: "BLOCK",
        enabled: true,
        testRunId,
      },
    });
  }
  process.env[KEY] = "test-key-value";
  process.env.CONTENT_FACTORY_MODEL_BACKED_ENABLED = "true";
});

afterAll(async () => {
  delete process.env[KEY];
  delete process.env.CONTENT_FACTORY_MODEL_BACKED_ENABLED;
  if (projectId) await prisma.modelGenerationReservation.deleteMany({ where: { projectId } });
  if (projectId && testRunId) await cleanupTestRunData(projectId, testRunId);
  await prisma.project.deleteMany({ where: { id: projectId } }).catch(() => null);
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
});

describe("MODEL_BACKED generation service (mock provider)", () => {
  it("records requested/actual model, usage and cost through existing routing and trace", async () => {
    const result = await runModelBackedGeneration({
      projectId,
      environment: "TEST",
      taskType: MODEL_BACKED_TASK_TYPES.FACTORY_TITLES,
      variables: { topic: "Семейный бюджет", audience: "женщины 30–55" },
      factoryRunId: `run-${suffix}`,
      testRunId,
      operationId: `${suffix}-ok`,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.meta.status).toBe("OK");
    expect(result.meta.routingSource).toBe("ROLE_PRIMARY");
    expect(result.meta.requestedModel).toBe("mb-test-model");
    expect(result.meta.actualModel).toBe("mb-test-model");
    expect(result.meta.mismatch).toBe(false);
    expect(result.meta.costStatus).toBe("KNOWN");
    expect(result.meta.usage.totalTokens).toBe(200);
    expect(result.meta.traceId).toBeTruthy();
    const traces = await prisma.modelCallTrace.count({ where: { projectId, taskType: "FACTORY_TITLES" } });
    expect(traces).toBe(1);
  });

  it("never calls the model without explicit opt-in", async () => {
    delete process.env.CONTENT_FACTORY_MODEL_BACKED_ENABLED;
    const before = await prisma.modelCallTrace.count({ where: { projectId } });
    const result = await runModelBackedGeneration({
      projectId, environment: "TEST", taskType: MODEL_BACKED_TASK_TYPES.FACTORY_TITLES, variables: {}, operationId: `${suffix}-disabled`,
    });
    expect(result.ok).toBe(false);
    expect(result.meta.status).toBe("MODEL_BACKED_DISABLED");
    expect(await prisma.modelCallTrace.count({ where: { projectId } })).toBe(before);
    process.env.CONTENT_FACTORY_MODEL_BACKED_ENABLED = "true";
  });

  it("reports missing credentials instead of silently falling back", async () => {
    delete process.env[KEY];
    const result = await runModelBackedGeneration({
      projectId, environment: "TEST", taskType: MODEL_BACKED_TASK_TYPES.FACTORY_TITLES, variables: {}, operationId: `${suffix}-credentials`,
    });
    expect(result.ok).toBe(false);
    expect(result.meta.status).toBe("BLOCKED_BY_MISSING_CREDENTIALS");
    process.env[KEY] = "test-key-value";
  });

  it("rejects actual model mismatch without creating content", async () => {
    await prisma.modelConfiguration.update({ where: { id: modelId }, data: { modelId: "mismatch-model" } });
    const result = await runModelBackedGeneration({
      projectId, environment: "TEST", taskType: MODEL_BACKED_TASK_TYPES.FACTORY_TITLES, variables: {}, operationId: `${suffix}-mismatch`,
    });
    expect(result.ok).toBe(false);
    expect(result.meta.status).toBe("MODEL_MISMATCH");
    expect(result.meta.mismatch).toBe(true);
    expect(result.meta.error).toContain("MODEL_MISMATCH");
  });
});
