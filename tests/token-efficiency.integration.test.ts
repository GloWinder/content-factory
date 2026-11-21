import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import {
  approveContextPackage,
  createContextPackage,
  createTokenExperiment,
  evaluateTokenBudgets,
  evaluateTokenExperimentById,
  getCacheStats,
  getModelCallTrace,
  getTokenOverview,
  recordModelCallTrace,
  rollbackContextPackage,
  updateRecommendationStatus,
  upsertTokenBudget,
} from "@/lib/token-efficiency-service";
import { runTokenEfficiencyAnalysis } from "@/lib/token-efficiency-analysis";
import { snapshotRoutingForJob } from "@/lib/model-routing-admin";
import { cleanupTestRunData } from "@/lib/test-run-service";
import { hashText } from "@/lib/token-efficiency-service";

let prisma: PrismaClient;
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const projectIds: string[] = [];

async function createFixture(label: string) {
  const project = await prisma.project.create({
    data: {
      name: `Token ${label} ${suffix}`,
      slug: `token-${label}-${suffix}-${Math.random().toString(16).slice(2, 6)}`,
      defaultLocale: "ru-RU",
      environment: "TEST",
    },
  });
  projectIds.push(project.id);
  const testRun = await prisma.testRun.create({
    data: { projectId: project.id, label: `token-${label}`, status: "active" },
  });
  await prisma.modelRoleConfiguration.create({
    data: {
      projectId: project.id,
      environment: "TEST",
      role: "TOKEN_OPTIMIZER_MODEL",
      enabled: true,
      status: "PARTIALLY_CONFIGURED",
      minimumCallsForAnalysis: 2,
      minimumTokensForAnalysis: 1,
      humanApprovalRequired: true,
      autoAnalysisEnabled: false,
    },
  });
  return { project, testRun };
}

async function trace(input: {
  projectId: string;
  testRunId: string;
  cacheKey?: string;
  promptHash?: string;
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
  reasoningTokens?: number | null;
  cacheReported?: boolean;
  cachedInputTokens?: number | null;
  listCost?: number | null;
  status?: string;
}) {
  return recordModelCallTrace({
    projectId: input.projectId,
    environment: "TEST",
    testRunId: input.testRunId,
    agentId: "article-writer",
    taskType: "ARTICLE_WRITING",
    modelRole: "WRITER_MODEL",
    requestedModelId: "mock-writer",
    actualResponseModel: "mock-writer",
    promptHash: input.promptHash ?? hashText(`prompt-${Math.random()}`),
    staticPrefixHash: hashText("static-prefix"),
    dynamicContextHash: hashText("dynamic-context"),
    responseCacheKey: input.cacheKey ?? null,
    cacheEligible: Boolean(input.cacheKey),
    cacheReported: input.cacheReported ?? false,
    cachedInputTokens: input.cachedInputTokens ?? null,
    inputTokens: input.inputTokens ?? 100,
    outputTokens: input.outputTokens ?? 20,
    totalTokens: input.totalTokens,
    reasoningTokens: input.reasoningTokens ?? 0,
    listCost: input.listCost ?? 0.001,
    latencyMs: 1_000,
    status: input.status ?? "PASS",
  });
}

beforeAll(async () => {
  process.loadEnvFile();
  const { PrismaClient: Client } = await import("@prisma/client");
  prisma = new Client();
});

afterAll(async () => {
  for (const id of projectIds) {
    await prisma.project.delete({ where: { id } }).catch(() => null);
  }
  await prisma.$disconnect();
});

describe("token efficiency integration", () => {
  it("1. trace сохраняет usage, UNKNOWN остаётся null; manifests объясняют блоки", async () => {
    const { project, testRun } = await createFixture("trace");
    const withUsage = await trace({
      projectId: project.id,
      testRunId: testRun.id,
      inputTokens: 100,
      outputTokens: 20,
      totalTokens: 120,
      reasoningTokens: 5,
    });
    expect(withUsage.inputTokens).toBe(100);
    expect(withUsage.outputTokens).toBe(20);
    expect(withUsage.totalTokens).toBe(120);
    const unknown = await recordModelCallTrace({
      projectId: project.id,
      environment: "TEST",
      testRunId: testRun.id,
      taskType: "UNKNOWN_USAGE",
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
      status: "UNKNOWN",
    });
    expect(unknown.totalTokens).toBeNull();
    const detailed = await getModelCallTrace(project.id, withUsage.id);
    expect(detailed.trace.id).toBe(withUsage.id);
  });

  it("2, 11-12. cache hit только при provider evidence; overview не смешивает UNKNOWN с нулём", async () => {
    const { project, testRun } = await createFixture("cache-evidence");
    await trace({
      projectId: project.id,
      testRunId: testRun.id,
      inputTokens: 100,
      cachedInputTokens: 40,
      cacheReported: false,
    });
    const noEvidence = await getCacheStats(project.id, "TEST");
    expect(noEvidence.cacheHits).toBe(0);
    expect(noEvidence.cacheReported).toBe(0);
    await trace({
      projectId: project.id,
      testRunId: testRun.id,
      inputTokens: 100,
      cachedInputTokens: 40,
      cacheReported: true,
    });
    const withEvidence = await getCacheStats(project.id, "TEST");
    expect(withEvidence.cacheHits).toBe(1);
    expect(withEvidence.cacheReported).toBe(1);
    await recordModelCallTrace({
      projectId: project.id,
      environment: "TEST",
      testRunId: testRun.id,
      status: "UNKNOWN",
      inputTokens: null,
      totalTokens: null,
    });
    const overview = await getTokenOverview({ projectId: project.id, environment: "TEST" });
    expect(overview.unknownUsageCalls).toBe(1);
    expect(overview.totalTokens).toBe(240);
  });

  it("3-5, 13. context manifest обязателен для объяснения; exact duplicate становится рекомендацией, но не применяется", async () => {
    const { project, testRun } = await createFixture("analysis");
    const cacheKey = hashText("same-response");
    const promptHash = hashText("same-prompt");
    const first = await trace({
      projectId: project.id,
      testRunId: testRun.id,
      cacheKey,
      promptHash,
      totalTokens: 600,
    });
    const second = await trace({
      projectId: project.id,
      testRunId: testRun.id,
      cacheKey,
      promptHash,
      totalTokens: 600,
    });
    await prisma.contextManifest.create({
      data: {
        projectId: project.id,
        modelCallTraceId: first.id,
        contextItemType: "SYSTEM_INSTRUCTION",
        sourceEntityType: "system",
        tokenEstimate: 100,
        required: true,
        selectedReason: "Safety instructions",
        contentHash: hashText("system"),
        orderIndex: 0,
        cacheable: true,
        testRunId: testRun.id,
      },
    });
    const detail = await getModelCallTrace(project.id, first.id);
    expect(detail.manifests[0].required).toBe(true);
    expect(detail.manifests[0].selectedReason).toContain("Safety");
    const analysis = await runTokenEfficiencyAnalysis({
      projectId: project.id,
      environment: "TEST",
      testRunId: testRun.id,
    });
    expect(analysis.recommendations.some((row) => row.recommendationType === "USE_CACHE")).toBe(true);
    const rec = analysis.recommendations.find((row) => row.recommendationType === "USE_CACHE")!;
    expect(rec.status).toBe("PROPOSED");
    expect(await prisma.tokenOptimizationRecommendation.count({ where: { projectId: project.id, status: "APPROVED_TEST" } })).toBe(0);
    expect(second.id).not.toBe(first.id);
  });

  it("6-7. accept-test создаёт experiment; quality regression и insufficient sample дают правильный verdict", async () => {
    const { project, testRun } = await createFixture("experiment");
    const rec = await prisma.tokenOptimizationRecommendation.create({
      data: {
        projectId: project.id,
        environment: "TEST",
        testRunId: testRun.id,
        recommendationType: "SELECT_PASSAGES",
        taskType: "ARTICLE_WRITING",
        status: "PROPOSED",
        rationale: "Passages test",
        riskLevel: "MEDIUM",
        confidence: 0.6,
      },
    });
    await updateRecommendationStatus({
      projectId: project.id,
      recommendationId: rec.id,
      environment: "TEST",
      status: "ACCEPTED_FOR_TEST",
      expectedVersion: rec.version,
      actorId: "test",
    });
    const experiment = await createTokenExperiment({
      projectId: project.id,
      environment: "TEST",
      recommendationId: rec.id,
      testRunId: testRun.id,
      factorChanged: "SELECT_PASSAGES",
      sampleSize: 6,
    });
    expect(experiment.status).toBe("DRAFT");
    const failed = await evaluateTokenExperimentById({
      projectId: project.id,
      experimentId: experiment.id,
      metrics: {
        sampleSize: 6,
        requiredContextPreserved: true,
        baseline: { totalTokens: 5000, completeness: 0.9, evidenceCoverage: 0.9, humanScore: 4 },
        optimized: { totalTokens: 3000, completeness: 0.9, evidenceCoverage: 0.9, humanScore: 3.5, newHigh: 0, newCritical: 0 },
      },
      actorId: "test",
    });
    expect(failed.evaluation.verdict).toBe("FAILED");
    const insufficient = await createTokenExperiment({
      projectId: project.id,
      environment: "TEST",
      recommendationId: rec.id,
      testRunId: testRun.id,
      factorChanged: "SELECT_PASSAGES",
      sampleSize: 2,
    });
    const small = await evaluateTokenExperimentById({
      projectId: project.id,
      experimentId: insufficient.id,
      metrics: { sampleSize: 2, baseline: { totalTokens: 5000 }, optimized: { totalTokens: 3000 } },
      actorId: "test",
    });
    expect(small.evaluation.verdict).toBe("INSUFFICIENT_DATA");
  });

  it("8-9. context package версионируется, rollback создаёт новую версию, Job сохраняет версию", async () => {
    const { project, testRun } = await createFixture("context");
    const pkg = await createContextPackage({
      projectId: project.id,
      environment: "TEST",
      taskType: "ARTICLE_WRITING",
      agentId: "article-writer",
      modelRole: "WRITER_MODEL",
      staticPrefix: "SYSTEM\nAGENT\nOUTPUT_SCHEMA",
      dynamicContext: "ARTICLE_WRITING",
      requiredItems: [
        { type: "SYSTEM_INSTRUCTION", tokenEstimate: 100, reason: "safety" },
        { type: "OUTPUT_SCHEMA", tokenEstimate: 50, reason: "schema" },
      ],
      optionalItems: [{ type: "SOURCE", tokenEstimate: 300, reason: "passages" }],
      tokenBudget: 1000,
      outputBudget: 500,
      testRunId: testRun.id,
    });
    const approved = await approveContextPackage({
      projectId: project.id,
      packageId: pkg.id,
      environment: "TEST",
      expectedStatus: "PROPOSED",
      expectedVersion: pkg.version,
      actorId: "test",
    });
    expect(approved.status).toBe("APPROVED_TEST");
    const { job } = await snapshotRoutingForJob({
      projectId: project.id,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
      type: "token-e2e",
      title: "Token context snapshot",
      testRunId: testRun.id,
    });
    expect(job.contextPackageId).toBe(pkg.id);
    expect(job.contextPackageVersion).toBe(pkg.version);
    const rolled = await rollbackContextPackage({
      projectId: project.id,
      packageId: pkg.id,
      environment: "TEST",
      reason: "test rollback",
      actorId: "test",
    });
    expect(rolled.version).toBe(2);
    expect(await prisma.contextPackage.findUniqueOrThrow({ where: { id: pkg.id } })).toMatchObject({ status: "SUPERSEDED" });
  });

  it("10, 19-20. budget WARN/BLOCK и версия защищены", async () => {
    const { project, testRun } = await createFixture("budget");
    await trace({
      projectId: project.id,
      testRunId: testRun.id,
      inputTokens: 150,
      totalTokens: 150,
    });
    const budget = await upsertTokenBudget({
      projectId: project.id,
      environment: "TEST",
      scopeType: "PROJECT",
      periodType: "MONTH",
      limitType: "TOTAL_TOKENS",
      limitValue: 100,
      warningThreshold: 0.8,
      action: "BLOCK",
      actorId: "test",
    });
    const evaluation = await evaluateTokenBudgets({
      projectId: project.id,
      environment: "TEST",
    });
    expect(evaluation.status).toBe("BLOCK");
    const current = evaluation.budgets.find((row) => row.budgetId === budget.id)!;
    expect(current.used).toBe(150);
    await expect(
      upsertTokenBudget({
        projectId: project.id,
        budgetId: budget.id,
        environment: "TEST",
        scopeType: "PROJECT",
        periodType: "MONTH",
        limitType: "TOTAL_TOKENS",
        limitValue: 200,
        action: "WARN",
        expectedVersion: 999,
        actorId: "test",
      }),
    ).rejects.toMatchObject({ code: "STALE_VERSION" });
    const production = await evaluateTokenBudgets({
      projectId: project.id,
      environment: "PRODUCTION",
    });
    expect(production.status).toBe("OK");
  });

  it("14. TEST и PRODUCTION recommendations разделены", async () => {
    const { project, testRun } = await createFixture("env");
    await prisma.tokenOptimizationRecommendation.create({
      data: {
        projectId: project.id,
        environment: "TEST",
        testRunId: testRun.id,
        recommendationType: "NO_CHANGE",
        status: "PROPOSED",
        rationale: "test",
        riskLevel: "LOW",
        confidence: 0.5,
      },
    });
    expect(await prisma.tokenOptimizationRecommendation.count({ where: { projectId: project.id, environment: "PRODUCTION" } })).toBe(0);
  });

  it("16. TestRun cleanup удаляет тестовые traces и manifests, постоянные остаются", async () => {
    const { project, testRun } = await createFixture("cleanup");
    const permanent = await trace({
      projectId: project.id,
      testRunId: "",
      totalTokens: 100,
    });
    const testTrace = await trace({
      projectId: project.id,
      testRunId: testRun.id,
      totalTokens: 100,
    });
    await cleanupTestRunData(project.id, testRun.id);
    expect(await prisma.modelCallTrace.findUnique({ where: { id: permanent.id } })).toBeTruthy();
    expect(await prisma.modelCallTrace.findUnique({ where: { id: testTrace.id } })).toBeNull();
    expect(await prisma.contextManifest.count({ where: { testRunId: testRun.id } })).toBe(0);
  });

  it("17. AuditLog не содержит полный prompt", async () => {
    const { project, testRun } = await createFixture("audit");
    const secretPrompt = "FULL PROMPT SHOULD NOT BE IN AUDIT " + suffix;
    await recordModelCallTrace({
      projectId: project.id,
      environment: "TEST",
      testRunId: testRun.id,
      promptHash: hashText(secretPrompt),
      inputTokens: 10,
      outputTokens: 5,
      status: "PASS",
    });
    const audit = await prisma.auditLog.findFirst({
      where: { projectId: project.id, action: "token.trace.create" },
    });
    expect(audit?.details ?? "").not.toContain(secretPrompt);
    expect(audit?.details ?? "").toContain("promptHash");
  });
});
