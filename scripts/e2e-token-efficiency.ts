#!/usr/bin/env node
/**
 * Token Efficiency E2E.
 *
 * TEST only. Mock model calls и Mock context; не доказательство реальной экономии.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  approveContextPackage,
  buildResponseCacheKey,
  createContextPackage,
  createTokenExperiment,
  evaluateTokenBudgets,
  evaluateTokenExperimentById,
  recordModelCallTrace,
  rollbackContextPackage,
  updateRecommendationStatus,
  upsertTokenBudget,
} from "../src/lib/token-efficiency-service";
import { runTokenEfficiencyAnalysis } from "../src/lib/token-efficiency-analysis";
import { hashText } from "../src/lib/token-efficiency-service";
import { cleanupTestRunData } from "../src/lib/test-run-service";

const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const steps: Array<{ name: string; ok: boolean; detail: string }> = [];

function step(name: string, ok: boolean, detail: string) {
  steps.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
  if (!ok) throw new Error(`${name}: ${detail}`);
}

async function loadEnv() {
  try {
    process.loadEnvFile(path.join(process.cwd(), ".env"));
  } catch {
    const content = await readFile(path.join(process.cwd(), ".env"), "utf8").catch(() => "");
    for (const line of content.split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
    }
  }
}

async function main() {
  await loadEnv();
  const prisma = new PrismaClient();
  let projectId: string | null = null;
  let testRunId: string | null = null;
  try {
    const project = await prisma.project.create({
      data: {
        name: `Token E2E ${suffix}`,
        slug: `token-e2e-${suffix}`,
        defaultLocale: "ru-RU",
        environment: "TEST",
      },
    });
    projectId = project.id;
    const testRun = await prisma.testRun.create({
      data: { projectId, label: `token-e2e-${suffix}`, status: "active" },
    });
    testRunId = testRun.id;
    await prisma.project.update({ where: { id: projectId }, data: { activeTestRunId: testRunId } });
    await prisma.modelConfiguration.create({
      data: {
        projectId,
        name: "E2E Token Model",
        slot: `token-e2e-${suffix}`,
        provider: "mock",
        modelId: "mock-token-model",
        enabled: true,
        supportsReasoning: true,
        testRunId,
      },
    });
    await prisma.modelRoleConfiguration.create({
      data: {
        projectId,
        environment: "TEST",
        role: "TOKEN_OPTIMIZER_MODEL",
        enabled: true,
        status: "PARTIALLY_CONFIGURED",
        minimumCallsForAnalysis: 3,
        minimumTokensForAnalysis: 1,
        qualityTolerance: 0.1,
        humanApprovalRequired: true,
        autoAnalysisEnabled: false,
        testRunId,
      },
    });
    step("1-3. TEST, TestRun, mock ModelConfiguration", true, `project=${projectId}`);

    const staticPrefix = "SYSTEM safety\nAGENT article-writer\nTOOL schema\nOUTPUT schema\nEDITORIAL policy";
    const staticPrefixHash = hashText(staticPrefix);
    const promptHash = hashText("prompt-article-writing");
    const cacheKey = buildResponseCacheKey({
      taskType: "ARTICLE_WRITING",
      promptHash,
      staticPrefixHash,
      dynamicContextHash: hashText("same dynamic context"),
      modelId: "mock-token-model",
      parametersHash: hashText("temperature=0.2"),
      toolSchemaVersion: "tools-v1",
      outputSchemaVersion: "output-v1",
      preferenceProfileVersion: 1,
      articleVersionId: "article-v1",
      sourceVersionHash: "sources-v1",
    });
    const manifests = [
      {
        contextItemType: "SYSTEM_INSTRUCTION" as const,
        sourceEntityType: "system",
        sourceEntityId: "safety",
        tokenEstimate: 100,
        required: true,
        selectedReason: "Safety and evidence requirements.",
        contentHash: hashText("safety"),
        orderIndex: 0,
        cacheable: true,
      },
      {
        contextItemType: "OUTPUT_SCHEMA" as const,
        sourceEntityType: "schema",
        sourceEntityId: "article-output",
        tokenEstimate: 120,
        required: true,
        selectedReason: "Required output schema.",
        contentHash: hashText("schema"),
        orderIndex: 1,
        cacheable: true,
      },
      {
        contextItemType: "SOURCE" as const,
        sourceEntityType: "source",
        sourceEntityId: "source-1",
        tokenEstimate: 700,
        required: false,
        selectedReason: "Optional background; can be passages.",
        contentHash: hashText("source-1"),
        orderIndex: 2,
        cacheable: true,
      },
    ];
    const trace1 = await recordModelCallTrace(
      {
        projectId, environment: "TEST", testRunId, jobId: `job-${suffix}`,
        agentId: "article-writer", taskType: "ARTICLE_WRITING", modelRole: "WRITER_MODEL",
        requestedModelId: "mock-token-model", actualResponseModel: "mock-token-model",
        promptHash, staticPrefixHash, dynamicContextHash: hashText("same dynamic context"),
        responseCacheKey: cacheKey, cacheEligible: true,
        inputTokens: 1_000, outputTokens: 200, totalTokens: 1_200,
        reasoningTokens: 40, listCost: 0.002, latencyMs: 900, status: "PASS",
      },
      manifests,
    );
    await recordModelCallTrace(
      {
        projectId, environment: "TEST", testRunId, jobId: `job-${suffix}`,
        agentId: "article-writer", taskType: "ARTICLE_WRITING", modelRole: "WRITER_MODEL",
        requestedModelId: "mock-token-model", actualResponseModel: "mock-token-model",
        promptHash, staticPrefixHash, dynamicContextHash: hashText("same dynamic context"),
        responseCacheKey: cacheKey, cacheEligible: true,
        inputTokens: 1_000, outputTokens: 200, totalTokens: 1_200,
        reasoningTokens: 40, listCost: 0.002, latencyMs: 950, status: "PASS",
      },
      manifests,
    );
    await recordModelCallTrace(
      {
        projectId, environment: "TEST", testRunId,
        agentId: "article-writer", taskType: "ARTICLE_WRITING", modelRole: "WRITER_MODEL",
        requestedModelId: "mock-token-model", actualResponseModel: "mock-token-model",
        promptHash: hashText("unknown-usage"), staticPrefixHash, dynamicContextHash: hashText("unknown"),
        inputTokens: null, outputTokens: null, totalTokens: null, status: "UNKNOWN",
      },
      [
        {
          contextItemType: "SOURCE",
          sourceEntityType: "source",
          sourceEntityId: "source-2",
          tokenEstimate: 900,
          required: false,
          selectedReason: "Optional source",
          contentHash: hashText("source-2"),
          orderIndex: 0,
        },
      ],
    );
    await recordModelCallTrace(
      {
        projectId, environment: "TEST", testRunId,
        agentId: "article-writer", taskType: "ARTICLE_WRITING", modelRole: "WRITER_MODEL",
        requestedModelId: "mock-token-model", actualResponseModel: "mock-token-model",
        promptHash: hashText("output-schema-large"), staticPrefixHash, dynamicContextHash: hashText("dynamic-2"),
        inputTokens: 800, outputTokens: 100, totalTokens: 900, listCost: 0.001, status: "PASS",
      },
      [
        {
          contextItemType: "OUTPUT_SCHEMA",
          sourceEntityType: "schema",
          sourceEntityId: "large-output",
          tokenEstimate: 500,
          required: true,
          selectedReason: "Large output schema",
          contentHash: hashText("large-output"),
          orderIndex: 0,
          cacheable: true,
        },
        {
          contextItemType: "CRITIC_FINDING",
          sourceEntityType: "critic",
          sourceEntityId: "finding-1",
          tokenEstimate: 100,
          required: true,
          selectedReason: "Required evidence finding",
          contentHash: hashText("finding-1"),
          orderIndex: 1,
        },
      ],
    );
    step("4-5. Traces, manifests, duplicate, optional context и UNKNOWN usage", true, `trace=${trace1.id}`);

    const analysis = await runTokenEfficiencyAnalysis({
      projectId,
      environment: "TEST",
      testRunId,
      actorId: "e2e",
    });
    const types = analysis.recommendations.map((row) => row.recommendationType);
    step(
      "6-7. Анализ и рекомендации",
      analysis.status === "COMPLETED" &&
        types.includes("USE_CACHE") &&
        analysis.recommendations.every((row) => row.status === "PROPOSED"),
      `recommendations=${types.join(", ")}`,
    );
    const cacheRec = analysis.recommendations.find((row) => row.recommendationType === "USE_CACHE")!;
    await updateRecommendationStatus({
      projectId,
      recommendationId: cacheRec.id,
      environment: "TEST",
      status: "ACCEPTED_FOR_TEST",
      expectedVersion: cacheRec.version,
      actorId: "e2e",
    });
    const experiment = await createTokenExperiment({
      projectId,
      environment: "TEST",
      recommendationId: cacheRec.id,
      testRunId,
      factorChanged: "USE_CACHE",
      sampleSize: 6,
      actorId: "e2e",
    });
    step("8-9. Recommendation принята для теста, BASELINE/OPTIMIZED experiment создан", true, experiment.id);

    const passed = await evaluateTokenExperimentById({
      projectId,
      experimentId: experiment.id,
      metrics: {
        sampleSize: 6,
        requiredContextPreserved: true,
        baseline: { totalTokens: 6000, listCost: 0.02, completeness: 0.9, evidenceCoverage: 0.9, humanScore: 4, newHigh: 0, newCritical: 0 },
        optimized: { totalTokens: 4000, listCost: 0.013, completeness: 0.9, evidenceCoverage: 0.9, humanScore: 4, newHigh: 0, newCritical: 0 },
      },
      actorId: "e2e",
    });
    step(
      "10-12. Экономия и quality gates",
      passed.evaluation.verdict === "PASSED" && passed.evaluation.savingsTokens === 2000,
      passed.evaluation.verdict,
    );
    const regressed = await createTokenExperiment({
      projectId,
      environment: "TEST",
      recommendationId: cacheRec.id,
      testRunId,
      factorChanged: "USE_CACHE",
      sampleSize: 6,
      actorId: "e2e",
    });
    const failed = await evaluateTokenExperimentById({
      projectId,
      experimentId: regressed.id,
      metrics: {
        sampleSize: 6,
        baseline: { totalTokens: 6000, completeness: 0.9, evidenceCoverage: 0.9, humanScore: 4 },
        optimized: { totalTokens: 4000, completeness: 0.9, evidenceCoverage: 0.9, humanScore: 3, newHigh: 1, newCritical: 0 },
      },
      actorId: "e2e",
    });
    step("13-14. Quality regression → TEST_FAILED", failed.evaluation.verdict === "FAILED", failed.evaluation.verdict);

    const keyV1 = buildResponseCacheKey({
      taskType: "ARTICLE_WRITING", promptHash, staticPrefixHash, dynamicContextHash: hashText("d"),
      modelId: "mock-token-model", parametersHash: "p", preferenceProfileVersion: 1, articleVersionId: "a1",
    });
    const keyV2 = buildResponseCacheKey({
      taskType: "ARTICLE_WRITING", promptHash, staticPrefixHash, dynamicContextHash: hashText("d"),
      modelId: "mock-token-model", parametersHash: "p", preferenceProfileVersion: 2, articleVersionId: "a2",
    });
    step("15. Cache invalidation по profile/article version", keyV1 !== keyV2, "keys differ");

    await upsertTokenBudget({
      projectId, environment: "TEST", scopeType: "PROJECT", periodType: "MONTH",
      limitType: "TOTAL_TOKENS", limitValue: 10_000, warningThreshold: 0.1, action: "WARN", testRunId,
      actorId: "e2e",
    });
    const warning = await evaluateTokenBudgets({ projectId, environment: "TEST" });
    await upsertTokenBudget({
      projectId, environment: "TEST", scopeType: "PROJECT", periodType: "MONTH",
      limitType: "TOTAL_TOKENS", limitValue: 100, warningThreshold: 0.8, action: "BLOCK",
      actorId: "e2e",
    });
    const blocked = await evaluateTokenBudgets({ projectId, environment: "TEST" });
    step(
      "16-17. Budget warning и block",
      warning.budgets.some((row) => row.status === "WARN") && blocked.status === "BLOCK",
      `warning=${warning.budgets.map((row) => row.status).join(",")}; block=${blocked.status}`,
    );
    step("18. Inbox item", Boolean(await prisma.job.findFirst({ where: { projectId, waitingFor: "TOKEN_OPTIMIZATION_REVIEW" } })), "TOKEN_OPTIMIZATION_REVIEW");

    const pkg = await createContextPackage({
      projectId, environment: "TEST", taskType: "ARTICLE_WRITING", agentId: "article-writer", modelRole: "WRITER_MODEL",
      staticPrefix, dynamicContext: "E2E context", requiredItems: [{ type: "SYSTEM_INSTRUCTION", tokenEstimate: 100, reason: "safety" }],
      optionalItems: [{ type: "SOURCE", tokenEstimate: 500, reason: "passages" }], tokenBudget: 1000, outputBudget: 500,
      testRunId, actorId: "e2e",
    });
    await approveContextPackage({ projectId, packageId: pkg.id, environment: "TEST", expectedStatus: "PROPOSED", expectedVersion: pkg.version, actorId: "e2e" });
    const rolled = await rollbackContextPackage({ projectId, packageId: pkg.id, environment: "TEST", actorId: "e2e" });
    step("19. Rollback создаёт новую ContextPackage версию", rolled.version === 2, `version=${rolled.version}`);

    const production = await prisma.tokenOptimizationRecommendation.count({ where: { projectId, environment: "PRODUCTION" } });
    const publications = await prisma.publication.count({ where: { projectId } });
    step("20-21. Нет production changes и publish", production === 0 && publications === 0, `production=${production}, publications=${publications}`);

    await prisma.tokenBudget.updateMany({ where: { projectId }, data: { testRunId } });
    await cleanupTestRunData(projectId, testRunId);
    const tracesAfter = await prisma.modelCallTrace.count({ where: { projectId } });
    step("22. Cleanup", tracesAfter === 0, `traces=${tracesAfter}`);

    console.log("\nE2E Token Efficiency: PASS");
    console.log(JSON.stringify({ projectId, testRunId, steps, note: "Mock E2E not proof of real savings" }, null, 2));
  } finally {
    if (projectId) await prisma.project.delete({ where: { id: projectId } }).catch(() => null);
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("\nE2E Token Efficiency: FAIL");
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
