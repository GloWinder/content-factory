import { rm } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

type PrismaClientType = import("@prisma/client").PrismaClient;
type Service = typeof import("@/lib/benchmark-service");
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
  service = await import("@/lib/benchmark-service");
  cleanup = await import("@/lib/test-run-service");
  const project = await prisma.project.create({
    data: {
      name: "Benchmark integration",
      slug: `benchmark-integration-${Date.now()}`,
      defaultLocale: "ru-RU",
      environment: "TEST",
    },
  });
  projectId = project.id;
  const testRun = await prisma.testRun.create({
    data: { projectId, label: "benchmark-integration", status: "active" },
  });
  testRunId = testRun.id;
  await prisma.project.update({
    where: { id: projectId },
    data: { activeTestRunId: testRunId },
  });
  await prisma.modelConfiguration.createMany({
    data: [
      {
        projectId,
        testRunId,
        name: "Integration Writer Strong",
        slot: `integration-writer-strong-${testRunId.slice(-6)}`,
        role: "WRITER",
        provider: "mock",
      },
      {
        projectId,
        testRunId,
        name: "Integration Writer Weak",
        slot: `integration-writer-weak-${testRunId.slice(-6)}`,
        role: "WRITER",
        provider: "mock",
      },
      {
        projectId,
        testRunId,
        name: "Integration Critic Strict",
        slot: `integration-critic-strict-${testRunId.slice(-6)}`,
        role: "CRITIC",
        provider: "mock",
      },
    ],
  });
});

afterAll(async () => {
  if (prisma && projectId) {
    await cleanup.cleanupTestRunData(projectId, testRunId).catch(() => null);
    await prisma.project.delete({ where: { id: projectId } }).catch(() => null);
  }
  await prisma?.$disconnect();
});

describe("Critic Ground Truth Benchmark integration", () => {
  it("создаёт только в TEST и не запускает статьи без выбора тем", async () => {
    const production = await prisma.project.create({
      data: {
        name: "Benchmark prod guard",
        slug: `benchmark-prod-${Date.now()}`,
        defaultLocale: "ru-RU",
        environment: "PRODUCTION",
      },
    });
    await expect(
      service.createBenchmarkRun({
        projectId: production.id,
        name: "Нельзя",
        topicsRequested: 3,
        topicsSelected: 1,
      }),
    ).rejects.toThrow(/TEST/);
    await prisma.project.delete({ where: { id: production.id } });
  });

  it("проходит Writer Arena, Gold, мутации, Critic Arena, Human Validation и анализ", async () => {
    const { run } = await service.createBenchmarkRun({
      projectId,
      name: "Integration benchmark",
      topicsRequested: 3,
      topicsSelected: 1,
    });
    const topics = await prisma.benchmarkTopic.findMany({
      where: { benchmarkRunId: run.id },
      orderBy: { createdAt: "asc" },
    });
    await expect(
      service.generateWriterArena({
        runId: run.id,
        projectId,
        expectedStatus: "topic-selection",
      }),
    ).rejects.toThrow(/Не выбрано/);
    await service.updateBenchmarkTopic({
      runId: run.id,
      projectId,
      topicId: topics[0].id,
      selectionStatus: "selected",
      expectedStatus: "topic-selection",
    });
    const arena = await service.generateWriterArena({
      runId: run.id,
      projectId,
      expectedStatus: "topic-selection",
    });
    expect(arena.created).toBeGreaterThanOrEqual(2);
    const variants = await prisma.writerArenaVariant.findMany({
      where: { benchmarkRunId: run.id, status: "generated" },
      include: { evaluations: true },
    });
    expect(variants.length).toBeGreaterThanOrEqual(2);
    expect(variants.every((variant) => variant.blindLabel)).toBe(true);
    expect(
      await prisma.article.count({
        where: {
          id: { in: variants.map((variant) => variant.articleId!).filter(Boolean) },
          productionReady: true,
        },
      }),
    ).toBe(0);

    for (const variant of variants) {
      const strong = variant.modelNameSnapshot.includes("Strong");
      await service.saveWriterEvaluation({
        runId: run.id,
        projectId,
        writerVariantId: variant.id,
        reviewer: "vitest",
        overallQuality: strong ? 5 : 2,
        usefulness: strong ? 5 : 2,
        naturalness: strong ? 4 : 3,
        specificity: strong ? 5 : 1,
        practicality: strong ? 5 : 2,
        water: strong ? 0 : 4,
        wouldRead: strong,
        wouldPublishAfterEditing: strong,
        rank: strong ? 1 : 2,
      });
    }
    const best = variants.find((variant) => variant.modelNameSnapshot.includes("Strong"));
    expect(best).toBeTruthy();
    const gold = await service.approveGoldArticle({
      runId: run.id,
      projectId,
      benchmarkTopicId: topics[0].id,
      writerVariantId: best!.id,
      expectedStatus: "writer-arena",
    });
    expect(gold.status).toBe("APPROVED");

    const mutations = await service.generateBenchmarkMutations({
      runId: run.id,
      projectId,
      expectedStatus: "gold-selection",
    });
    expect(mutations.createdMutations).toBe(12);
    expect(mutations.createdDefects).toBe(8);
    expect(
      await prisma.machineKnownDefect.count({ where: { benchmarkRunId: run.id } }),
    ).toBe(8);

    const critic = await service.runBenchmarkCriticArena({
      runId: run.id,
      projectId,
      expectedStatus: "mutations",
    });
    expect(critic.results).toBeGreaterThanOrEqual(12);
    const results = await prisma.benchmarkCriticResult.findMany({
      where: { benchmarkRunId: run.id },
      include: { findings: true, matches: true },
    });
    expect(results.every((result) => result.matches.length > 0 || result.findings.length === 0)).toBe(true);

    const strict = results.find((result) => result.criticModelNameSnapshot.includes("Strict"));
    expect(strict).toBeTruthy();
    for (const match of strict!.matches) {
      if (match.criticFindingId) {
        await service.saveBenchmarkHumanValidation({
          runId: run.id,
          projectId,
          criticResultId: strict!.id,
          criticFindingId: match.criticFindingId,
          machineDefectId: match.machineDefectId,
          reviewer: "vitest",
          validation: match.matchType === "FALSE_POSITIVE" ? "FALSE_POSITIVE" : "CORRECT",
          usefulness: match.matchType === "FALSE_POSITIVE" ? "NOISY" : "USEFUL",
          severity: match.matchType === "FALSE_POSITIVE" ? "SHOULD_NOT_EXIST" : "CORRECT",
        });
      } else if (match.matchType === "FALSE_NEGATIVE" && match.machineDefectId) {
        await service.saveBenchmarkHumanValidation({
          runId: run.id,
          projectId,
          criticResultId: strict!.id,
          machineDefectId: match.machineDefectId,
          mutationId: strict!.mutationId,
          reviewer: "vitest",
          validation: "TRUE_MISS",
          usefulness: "USEFUL",
          severity: "CORRECT",
        });
      }
    }

    const analysis = await service.analyzeBenchmark(run.id, projectId);
    expect(analysis.summary.criticLeaderboard.length).toBeGreaterThanOrEqual(2);
    expect(analysis.summary.ruleDiagnostics.length).toBeGreaterThan(0);
    expect(
      await prisma.benchmarkRecommendation.count({ where: { benchmarkRunId: run.id } }),
    ).toBeGreaterThan(0);
    const completed = await service.completeBenchmarkRun(run.id, projectId);
    expect(completed.status).toBe("completed");
    const report = await service.exportBenchmarkReport(run.id, projectId);
    expect(report.file).toContain("critic-ground-truth-benchmark-");
    await rm(report.file, { force: true });
  }, 60_000);
});
