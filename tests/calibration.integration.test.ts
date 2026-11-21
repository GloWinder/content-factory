import { afterAll, beforeAll, describe, expect, it } from "vitest";

type PrismaClientType = import("@prisma/client").PrismaClient;
type Service = typeof import("@/lib/calibration-service");
type Cleanup = typeof import("@/lib/test-run-service");

let prisma: PrismaClientType;
let service: Service;
let cleanup: Cleanup;
let projectId: string;
let testRunId: string;

beforeAll(async () => {
  process.loadEnvFile();
  const { PrismaClient } = await import("@prisma/client");
  prisma = new PrismaClient();
  service = await import("@/lib/calibration-service");
  cleanup = await import("@/lib/test-run-service");

  const slug = `calibration-integration-${Date.now()}`;
  const project = await prisma.project.create({
    data: {
      name: "Calibration integration",
      slug,
      defaultLocale: "ru-RU",
      environment: "TEST",
    },
  });
  projectId = project.id;
  const testRun = await prisma.testRun.create({
    data: { projectId, label: "calibration-integration", status: "active" },
  });
  testRunId = testRun.id;
  await prisma.project.update({
    where: { id: projectId },
    data: { activeTestRunId: testRunId },
  });
});

afterAll(async () => {
  if (prisma && projectId) {
    await cleanup.cleanupTestRunData(projectId, testRunId).catch(() => null);
    await prisma.project.delete({ where: { id: projectId } }).catch(() => null);
  }
  await prisma?.$disconnect();
});

describe("Calibration integration", () => {
  it("создаёт только в TEST и требует подтверждения тем", async () => {
    const productionProject = await prisma.project.create({
      data: {
        name: "Calibration prod guard",
        slug: `calibration-prod-${Date.now()}`,
        defaultLocale: "ru-RU",
        environment: "PRODUCTION",
      },
    });
    await expect(
      service.createCalibrationRun({
        projectId: productionProject.id,
        name: "Нельзя",
        topicsRequested: 3,
        topicsSelected: 1,
        variantsPerTopic: 1,
        articleTypes: ["HOW_TO"],
        includeSyntheticCompetitors: true,
        includeExpertVariants: true,
        includeWeakVariants: false,
        includeBorderlineVariants: false,
        runFullReview: true,
        requireAllFindings: false,
        maxFindingsPerArticle: 10,
      }),
    ).rejects.toThrow(/TEST/);
    await prisma.project.delete({ where: { id: productionProject.id } });
  });

  it("генерирует статью, сохраняет blind evaluation и рекомендации", async () => {
    const { run } = await service.createCalibrationRun({
      projectId,
      name: "Integration calibration",
      topicsRequested: 3,
      topicsSelected: 1,
      variantsPerTopic: 1,
      articleTypes: ["HOW_TO"],
      includeSyntheticCompetitors: true,
      includeExpertVariants: true,
      includeWeakVariants: false,
      includeBorderlineVariants: false,
      runFullReview: true,
      requireAllFindings: false,
      maxFindingsPerArticle: 10,
      randomSeed: "integration-seed",
    });
    const topics = await prisma.calibrationTopic.findMany({
      where: { calibrationRunId: run.id },
      orderBy: { createdAt: "asc" },
    });
    expect(topics.length).toBeGreaterThanOrEqual(3);
    await expect(
      service.generateCalibrationRun({ runId: run.id, projectId, expectedStatus: "topic-selection" }),
    ).rejects.toThrow(/Не выбрано/);

    const replaced = await service.replaceCalibrationTopic({
      runId: run.id,
      projectId,
      topicId: topics[1].id,
      expectedStatus: "topic-selection",
    });
    expect(replaced.title).toContain("альтернативный разбор");
    const recommended = await service.selectRecommendedCalibrationTopics({
      runId: run.id,
      projectId,
      expectedStatus: "topic-selection",
    });
    expect(recommended.totalSelected).toBe(1);
    const generation = await service.generateCalibrationRun({
      runId: run.id,
      projectId,
      expectedStatus: "topic-selection",
    });
    expect(generation.createdArticles).toBe(1);
    const article = await prisma.calibrationArticle.findFirstOrThrow({
      where: { calibrationRunId: run.id },
      include: { article: true },
    });
    expect(article.variantType).toBe("HUMAN_LIKE_EXPERT");
    expect(article.expectedProfile).toBeTruthy();
    expect(article.testRunId).toBe(testRunId);
    expect(article.article.productionReady).toBe(false);
    expect(article.criticReportId).toBeTruthy();

    await expect(
      service.generateCalibrationRun({ runId: run.id, projectId, expectedStatus: "completed" }),
    ).rejects.toThrow(/Статус/);
    const afterStaleStatus = await prisma.calibrationRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(afterStaleStatus.status).toBe("waiting-user");

    await prisma.calibrationRun.update({
      where: { id: run.id },
      data: { status: "topic-selection" },
    });
    const retry = await service.generateCalibrationRun({
      runId: run.id,
      projectId,
      expectedStatus: "topic-selection",
    });
    expect(retry.createdArticles).toBe(1);
    expect(
      await prisma.calibrationArticle.count({ where: { calibrationRunId: run.id } }),
    ).toBe(1);
    expect(await prisma.competitor.count({ where: { testRunId } })).toBe(3);
    expect(await prisma.brief.count({ where: { testRunId } })).toBe(1);

    const evaluation = await service.saveHumanArticleEvaluation({
      runId: run.id,
      projectId,
      calibrationArticleId: article.id,
      reviewer: "vitest",
      overallQuality: 80,
      originality: 78,
      templateStyleRisk: 25,
      expertContribution: 70,
      practicalValue: 82,
      competitorAdvantage: 60,
      publishDecision: "PUBLISH",
      confidence: "medium",
      simplifiedVerdict: "GOOD",
      comments: "Initial",
    });
    expect(evaluation.evaluation.initialJson).toBeTruthy();
    const revised = await service.saveHumanArticleEvaluation({
      runId: run.id,
      projectId,
      calibrationArticleId: article.id,
      reviewer: "vitest",
      overallQuality: 84,
      originality: 82,
      templateStyleRisk: 20,
      expertContribution: 72,
      practicalValue: 84,
      competitorAdvantage: 62,
      publishDecision: "PUBLISH",
      confidence: "high",
      simplifiedVerdict: "GOOD",
      comments: "Revised",
    });
    expect(revised.evaluation.initialJson).not.toBe(revised.evaluation.revisedJson);
    const readinessAfterArticles = await service.getCalibrationReadiness(run.id, projectId);
    expect(readinessAfterArticles.articlesEvaluated).toBe(1);
    expect(readinessAfterArticles.nextWaitingFor).toBe("CALIBRATION_FINDING_REVIEW");

    const report = await prisma.contentCriticReport.findUniqueOrThrow({
      where: { id: article.criticReportId! },
      include: { findings: true },
    });
    for (const finding of report.findings) {
      await service.saveHumanFindingEvaluation({
        runId: run.id,
        projectId,
        criticFindingId: finding.id,
        reviewer: "vitest",
        evaluation: "TRUE_POSITIVE",
        severityAssessment: "CORRECT",
        usefulness: "USEFUL",
        reason: "Integration fixture",
      });
    }
    const categoryBulk = await service.bulkEvaluateCalibrationFindings({
      runId: run.id,
      projectId,
      reviewer: "vitest-bulk",
      category: report.findings[0]?.category ?? "TEXTUAL_SIMILARITY",
      evaluation: "TRUE_POSITIVE",
      severityAssessment: "CORRECT",
      usefulness: "USEFUL",
      reason: "Integration bulk fixture",
    });
    expect(categoryBulk.updated).toBeGreaterThan(0);
    await service.setPreferredCalibrationVariant({
      runId: run.id,
      projectId,
      calibrationTopicId: article.calibrationTopicId,
      preferredVariantId: article.id,
      secondBestVariantId: null,
      rejectedAll: false,
      selectionReason: "Integration",
    });
    const ready = await service.getCalibrationReadiness(run.id, projectId);
    expect(ready.canComplete).toBe(true);
    expect(ready.nextWaitingFor).toBe("CALIBRATION_READY_TO_COMPLETE");
    const analysis = await service.analyzeCalibration(run.id, projectId);
    expect(analysis.summary.sampleSize).toBe(1);
    const recommendations = await prisma.calibrationRecommendation.findMany({
      where: { calibrationRunId: run.id },
    });
    expect(recommendations.length).toBeGreaterThan(0);
    expect(recommendations.every((item) => item.status === "PROPOSED")).toBe(true);
    const completed = await service.completeCalibration(run.id, projectId);
    expect(completed.status).toBe("completed");

    const { run: cancellable } = await service.createCalibrationRun({
      projectId,
      name: "Cancellation calibration",
      topicsRequested: 3,
      topicsSelected: 1,
      variantsPerTopic: 1,
      articleTypes: ["HOW_TO"],
      includeSyntheticCompetitors: false,
      includeExpertVariants: true,
      includeWeakVariants: false,
      includeBorderlineVariants: false,
      runFullReview: true,
      requireAllFindings: false,
      maxFindingsPerArticle: 10,
    });
    const cancelled = await service.cancelCalibration({
      runId: cancellable.id,
      projectId,
      expectedStatus: "topic-selection",
    });
    expect(cancelled.status).toBe("cancelled");
  }, 60_000);
});
