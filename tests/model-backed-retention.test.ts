import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import {
  RETAIN_FOR_REVIEW_ENV,
  cleanupRetainedRun,
  markRunAwaitingManualReview,
  retentionPolicy,
  retainedArtifactSummary,
  validateRetentionUsage,
} from "@/lib/model-backed/retention";
import { cleanupTestRunData } from "@/lib/test-run-service";

const suffix = `retention-${process.pid}-${Date.now()}`;
let projectId: string;
let runId: string;
let otherRunId: string;

beforeAll(async () => {
  const project = await prisma.project.create({
    data: { name: `Retention test ${suffix}`, slug: `retention-${suffix}`, environment: "TEST" },
  });
  projectId = project.id;
  const run = await prisma.testRun.create({ data: { projectId, label: `${suffix}-retained`, status: "active" } });
  runId = run.id;
  const other = await prisma.testRun.create({ data: { projectId, label: `${suffix}-other`, status: "active" } });
  otherRunId = other.id;

  const factoryRun = await prisma.factoryRun.create({
    data: { projectId, channel: "DZEN", primaryGoal: "PRACTICAL_SOLUTION", generationMode: "MODEL_BACKED", testRunId: runId },
  });
  const topic = await prisma.topic.create({ data: { projectId, title: "Семейный бюджет", slug: `topic-${suffix}`, testRunId: runId } });
  for (let i = 0; i < 5; i += 1) {
    await prisma.titleVariant.create({
      data: { projectId, topicId: topic.id, title: `Заголовок ${i}`, slug: `title-${i}-${suffix}`, testRunId: runId },
    });
  }
  const otherTopic = await prisma.topic.create({
    data: { projectId, title: "Чужая тема", slug: `other-topic-${suffix}`, status: "approved", testRunId: otherRunId },
  });
  await prisma.titleVariant.create({
    data: { projectId, topicId: otherTopic.id, title: "Чужой заголовок", slug: `other-${suffix}`, testRunId: otherRunId },
  });
  const brief = await prisma.brief.create({
    data: { projectId, topicId: topic.id, title: "Brief", status: "draft", testRunId: runId },
  });
  await prisma.factoryVariant.create({
    data: {
      projectId, factoryRunId: factoryRun.id, sourceTopicId: topic.id, topicId: topic.id,
      conceptId: "concept-1", conceptSnapshot: "{}", briefSnapshot: "{}", briefId: brief.id,
      channelProfileVersion: "dzen-v1",
    },
  });
  const article = await prisma.article.create({
    data: { projectId, topicId: topic.id, title: "Статья", slug: `article-${suffix}`, status: "draft", markdown: "# Статья", testRunId: runId },
  });
  await prisma.articleVersion.create({
    data: { articleId: article.id, version: 1, title: "Статья", markdown: "# Статья", status: "draft" },
  });
  await prisma.modelCallTrace.create({ data: { projectId, testRunId: runId, taskType: "FACTORY_TITLES", status: "OK" } });
  await prisma.modelGenerationReservation.create({
    data: {
      projectId, operationId: `${suffix}-operation`, environment: "TEST", role: "WRITER_MODEL",
      taskType: "FACTORY_TITLES", estimatedInputTokens: 100, requestedOutputTokens: 100,
      status: "COMMITTED", testRunId: runId,
    },
  });
  await prisma.source.create({ data: { projectId, title: "Источник", url: "https://example.invalid", testRunId: runId } });
  await prisma.claim.create({ data: { projectId, text: "Утверждение", status: "unverified", testRunId: runId } });
  await prisma.modelConfiguration.create({
    data: { projectId, name: "Config", slot: `config-${suffix}`, provider: "openai-compatible", enabled: true },
  });
  await prisma.tokenBudget.create({
    data: {
      projectId, environment: "TEST", scopeType: "PROJECT", periodType: "MONTH",
      limitType: "CALL_COUNT", limitValue: 4, action: "BLOCK", enabled: true,
    },
  });
});

afterAll(async () => {
  await prisma.testRun.deleteMany({ where: { projectId } });
  await prisma.project.delete({ where: { id: projectId } }).catch(() => null);
});

describe("MODEL_BACKED retention policy", () => {
  it("uses auto-cleanup by default", () => {
    expect(retentionPolicy({ e2eEnabled: true, env: {} })).toEqual({ enabled: false, reason: "AUTO_CLEANUP" });
  });

  it("rejects retention outside the dedicated E2E flag", () => {
    expect(retentionPolicy({ e2eEnabled: false, env: { [RETAIN_FOR_REVIEW_ENV]: "true" } })).toEqual({
      enabled: false,
      reason: "RETAIN_REQUIRES_E2E_FLAG",
    });
    expect(validateRetentionUsage({ e2eEnabled: false, retainEnabled: true, realEnabled: true }).allowed).toBe(false);
  });

  it("allows mock retain E2E and real retain E2E explicitly", () => {
    expect(retentionPolicy({ e2eEnabled: true, env: { [RETAIN_FOR_REVIEW_ENV]: "true" } }).enabled).toBe(true);
    expect(validateRetentionUsage({ e2eEnabled: true, retainEnabled: true, realEnabled: false }).reason).toBe("MOCK_RETAIN_E2E");
    expect(validateRetentionUsage({ e2eEnabled: true, retainEnabled: true, realEnabled: true }).reason).toBe("REAL_RETAIN");
  });

  it("marks a run as awaiting manual review", async () => {
    const marked = await markRunAwaitingManualReview({ testRunId: runId });
    expect(marked.status).toBe("AWAITING_MANUAL_REVIEW");
    expect(marked.retainedForManualReview).toBe(true);
    expect(marked.reviewStatus).toBe("PENDING_MANUAL_REVIEW");
    expect(marked.cleanupEligibleAt).toBeTruthy();
  });

  it("keeps all retained artifacts visible before cleanup", async () => {
    const summary = await retainedArtifactSummary(runId);
    expect(summary).toMatchObject({
      testRunStatus: "AWAITING_MANUAL_REVIEW",
      factoryRuns: 1,
      topics: 1,
      titleVariants: 5,
      briefs: 1,
      factoryVariants: 1,
      articles: 1,
      articleVersions: 1,
      modelCallTraces: 1,
      reservations: 1,
      sources: 1,
      claims: 1,
      retainedForManualReview: true,
    });
  });

  it("cleans only the requested TestRun and preserves configs and budgets", async () => {
    const result = await cleanupRetainedRun(runId);
    expect(result.idempotent).toBe(false);
    const after = await retainedArtifactSummary(runId);
    expect(after.testRunStatus).toBe("cleaned");
    expect(after.titleVariants).toBe(0);
    expect(after.modelCallTraces).toBe(0);
    expect(after.reservations).toBe(0);
    expect(await prisma.titleVariant.count({ where: { testRunId: otherRunId } })).toBe(1);
    expect(await prisma.modelConfiguration.count({ where: { projectId } })).toBe(1);
    expect(await prisma.tokenBudget.count({ where: { projectId } })).toBe(1);
  });

  it("is idempotent when the retained run is already cleaned", async () => {
    const second = await cleanupRetainedRun(runId);
    expect(second.idempotent).toBe(true);
  });

  it("refuses explicit cleanup for non-retention runs", async () => {
    await expect(cleanupRetainedRun(otherRunId)).rejects.toThrow("не помечен как retention-run");
    await cleanupTestRunData(projectId, otherRunId);
  });
});
