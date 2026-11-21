#!/usr/bin/env node
/**
 * Critic Ground Truth Benchmark safe E2E.
 *
 * TEST only. Uses mock writer/critic configurations and fixtures.
 * This verifies benchmark infrastructure, NOT a real model benchmark.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  analyzeBenchmark,
  approveGoldArticle,
  completeBenchmarkRun,
  createBenchmarkRun,
  exportBenchmarkReport,
  generateBenchmarkMutations,
  generateWriterArena,
  runBenchmarkCriticArena,
  saveBenchmarkHumanValidation,
  saveWriterEvaluation,
  updateBenchmarkTopic,
} from "../src/lib/benchmark-service";
import { cleanupTestRunData } from "../src/lib/test-run-service";

const steps: Array<{ name: string; ok: boolean; detail: string }> = [];

function step(name: string, ok: boolean, detail: string) {
  steps.push({ name, ok, detail });
  console.log(`${ok ? "✓" : "✗"} ${name}: ${detail}`);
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
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL не задан.");
  const prisma = new PrismaClient();
  const project = await prisma.project.findFirst({ orderBy: { createdAt: "asc" } });
  if (!project) throw new Error("Проект не найден.");
  if (project.activeTestRunId) throw new Error("Уже активен TestRun.");
  const previousEnv = project.environment;
  const previousSettings = await prisma.setting.findMany({
    where: { projectId: project.id, key: { startsWith: "critic." } },
    select: { key: true, value: true },
  });
  const testRun = await prisma.testRun.create({
    data: { projectId: project.id, label: "critic-benchmark-e2e", status: "active" },
  });
  const mockSlots: string[] = [];
  const previousWriterStates = await prisma.modelConfiguration.findMany({
    where: { projectId: project.id, role: { in: ["WRITER", "BOTH"] } },
    select: { id: true, enabled: true },
  });

  try {
    await prisma.project.update({
      where: { id: project.id },
      data: { environment: "TEST", activeTestRunId: testRun.id },
    });
    // E2E must never call real configured writer models.
    await prisma.modelConfiguration.updateMany({
      where: { projectId: project.id, role: { in: ["WRITER", "BOTH"] } },
      data: { enabled: false },
    });
    for (const model of [
      { name: "E2E Writer Strong", slot: "e2e-writer-strong", role: "WRITER", provider: "mock" },
      { name: "E2E Writer Weak", slot: "e2e-writer-weak", role: "WRITER", provider: "mock" },
      { name: "E2E Critic Strict", slot: "e2e-critic-strict", role: "CRITIC", provider: "mock" },
      { name: "E2E Critic Lenient", slot: "e2e-critic-lenient", role: "CRITIC", provider: "mock" },
    ]) {
      await prisma.modelConfiguration.create({
        data: {
          projectId: project.id,
          testRunId: testRun.id,
          name: model.name,
          slot: `${model.slot}-${testRun.id.slice(-6)}`,
          role: model.role,
          provider: model.provider,
          enabled: true,
        },
      });
      mockSlots.push(model.slot);
    }
    const { run, approximateCalls } = await createBenchmarkRun({
      projectId: project.id,
      name: `Critic Ground Truth Benchmark E2E ${testRun.id}`,
      description: "Синтетический E2E: mock writers/critics и известный Ground Truth.",
      topicsRequested: 10,
      topicsSelected: 3,
      createdBy: "e2e",
    });
    step("BenchmarkRun создан", run.status === "topic-selection", run.id);
    step(
      "10 тем предложены",
      (await prisma.benchmarkTopic.count({ where: { benchmarkRunId: run.id } })) === 10,
      "topics=10",
    );
    step(
      "Модели учтены в approximate calls",
      approximateCalls.configuredWriters >= 2 && approximateCalls.configuredCritics >= 2,
      JSON.stringify(approximateCalls),
    );

    const topics = await prisma.benchmarkTopic.findMany({
      where: { benchmarkRunId: run.id },
      orderBy: { createdAt: "asc" },
    });
    for (const topic of topics.slice(0, 3)) {
      await updateBenchmarkTopic({
        runId: run.id,
        projectId: project.id,
        topicId: topic.id,
        selectionStatus: "selected",
        expectedStatus: "topic-selection",
      });
    }
    step("Выбрано 3 темы", true, topics.slice(0, 3).map((topic) => topic.articleType ?? "").join(", "));

    const writerArena = await generateWriterArena({
      runId: run.id,
      projectId: project.id,
      expectedStatus: "topic-selection",
    });
    step("Writer Arena создана", writerArena.created >= 6, `generated=${writerArena.created}, errors=${writerArena.errors.length}`);
    const variants = await prisma.writerArenaVariant.findMany({
      where: { benchmarkRunId: run.id },
      include: { evaluations: true },
      orderBy: [{ benchmarkTopicId: "asc" }, { randomizedOrder: "asc" }],
    });
    step(
      "Blind labels и model snapshots",
      variants.some((variant) => variant.blindLabel === "A") &&
        variants.every((variant) => Boolean(variant.modelNameSnapshot)) &&
        variants.every((variant) => variant.status === "generated"),
      `variants=${variants.length}`,
    );
    const generated = variants.filter((variant) => variant.status === "generated" && variant.articleId);
    step("У generated вариантов есть Article", generated.length >= 6, `generated=${generated.length}`);
    step(
      "productionReady=false и testRunId",
      (await prisma.article.count({ where: { id: { in: generated.map((variant) => variant.articleId!) }, productionReady: true, testRunId: testRun.id } })) === 0,
      "productionReady=false",
    );

    const strongVariants = generated.filter((variant) => variant.modelNameSnapshot.includes("Strong"));
    for (const variant of generated) {
      const strong = variant.modelNameSnapshot.includes("Strong");
      await saveWriterEvaluation({
        runId: run.id,
        projectId: project.id,
        writerVariantId: variant.id,
        reviewer: "e2e",
        overallQuality: strong ? 5 : 2,
        usefulness: strong ? 5 : 2,
        naturalness: strong ? 4 : 3,
        specificity: strong ? 5 : 1,
        practicality: strong ? 5 : 2,
        water: strong ? 0 : 4,
        wouldRead: strong,
        wouldPublishAfterEditing: strong,
        rank: strong ? 1 : 2,
        comments: "E2E synthetic writer evaluation",
      });
    }
    step("Writer evaluations созданы", true, `evaluated=${generated.length}`);
    for (const [index, topic] of topics.slice(0, 3).entries()) {
      const best = strongVariants.find((variant) => variant.benchmarkTopicId === topic.id);
      if (!best) throw new Error("Strong variant не найден для темы.");
      await approveGoldArticle({
        runId: run.id,
        projectId: project.id,
        benchmarkTopicId: topic.id,
        writerVariantId: best.id,
        note: "E2E APPROVE AS GOLD",
        expectedStatus: index === 0 ? "writer-arena" : "gold-selection",
      });
    }
    step("APPROVE AS GOLD выполнен", true, "3 gold");
    step(
      "GoldArticle имеет explicit approval",
      (await prisma.goldArticle.count({ where: { benchmarkRunId: run.id, status: "APPROVED" } })) === 3,
      "gold=3",
    );

    const mutations = await generateBenchmarkMutations({
      runId: run.id,
      projectId: project.id,
      expectedStatus: "gold-selection",
    });
    step("Мутации созданы", mutations.createdMutations === 36, `mutations=${mutations.createdMutations}`);
    step("Ground Truth defects созданы", mutations.createdDefects === 24, `defects=${mutations.createdDefects}`);
    const mutationRecords = await prisma.benchmarkMutation.findMany({
      where: { benchmarkRunId: run.id },
      include: { defects: true },
    });
    step(
      "V0 без искусственных defects, V9–V11 negative controls",
      mutationRecords.filter((mutation) => mutation.mutationType === "V0_GOLD_CONTROL").every((mutation) => mutation.defects.length === 0) &&
        mutationRecords.filter((mutation) => ["V9_SHORT_EXCELLENT", "V10_PROFESSIONAL_TERMINOLOGY", "V11_STANDARD_HOWTO_STRUCTURE"].includes(mutation.mutationType)).every((mutation) => mutation.defects.length === 0 && Boolean(mutation.negativeControlCategory)),
      "V0/V9/V10/V11 ok",
    );

    const criticArena = await runBenchmarkCriticArena({
      runId: run.id,
      projectId: project.id,
      expectedStatus: "mutations",
    });
    step("Critic Arena запущена", criticArena.results >= 100, `results=${criticArena.results}, errors=${criticArena.errors.length}`);
    const results = await prisma.benchmarkCriticResult.findMany({
      where: { benchmarkRunId: run.id },
      include: { findings: true, matches: true },
    });
    step(
      "Matching создан для каждой модели",
      results.every((result) => result.matches.length > 0 || result.findings.length === 0),
      `results=${results.length}, findings=${results.reduce((sum, result) => sum + result.findings.length, 0)}`,
    );

    const strictResults = results.filter((result) => result.criticModelNameSnapshot.includes("Strict"));
    for (const result of strictResults) {
      for (const match of result.matches) {
        if (match.criticFindingId) {
          const kind = match.matchType;
          await saveBenchmarkHumanValidation({
            runId: run.id,
            projectId: project.id,
            criticResultId: result.id,
            criticFindingId: match.criticFindingId,
            machineDefectId: match.machineDefectId,
            reviewer: "e2e",
            validation:
              kind === "FALSE_POSITIVE"
                ? "FALSE_POSITIVE"
                : kind === "PARTIAL_MATCH"
                  ? "PARTIALLY_CORRECT"
                  : "CORRECT",
            usefulness:
              kind === "FALSE_POSITIVE"
                ? "NOISY"
                : kind === "PARTIAL_MATCH"
                  ? "PARTIALLY_USEFUL"
                  : "USEFUL",
            severity: kind === "FALSE_POSITIVE" ? "SHOULD_NOT_EXIST" : "CORRECT",
            reason: "E2E synthetic human validation",
          });
        } else if (match.matchType === "FALSE_NEGATIVE" && match.machineDefectId) {
          await saveBenchmarkHumanValidation({
            runId: run.id,
            projectId: project.id,
            criticResultId: result.id,
            machineDefectId: match.machineDefectId,
            mutationId: result.mutationId,
            reviewer: "e2e",
            validation: "TRUE_MISS",
            usefulness: "USEFUL",
            severity: "CORRECT",
            reason: "E2E TRUE_MISS",
          });
        }
      }
    }
    step("Human validation создана", true, `strictResults=${strictResults.length}`);

    const analysis = await analyzeBenchmark(run.id, project.id);
    step(
      "Метрики рассчитаны",
      analysis.summary.criticLeaderboard.length >= 2 && analysis.summary.writerLeaderboard.length >= 2,
      `critics=${analysis.summary.criticLeaderboard.length}, writers=${analysis.summary.writerLeaderboard.length}`,
    );
    step(
      "Rule diagnostics и recommendations созданы",
      analysis.summary.ruleDiagnostics.length > 0 &&
        (await prisma.benchmarkRecommendation.count({ where: { benchmarkRunId: run.id } })) > 0,
      `rules=${analysis.summary.ruleDiagnostics.length}`,
    );
    step(
      "Score freeze PASS/WARN/FAIL/UNKNOWN",
      analysis.summary.criticLeaderboard.every((row) => ["PASS", "WARN", "FAIL", "UNKNOWN"].includes(row.verdict)),
      "freeze verdicts",
    );

    const report = await exportBenchmarkReport(run.id, project.id);
    step("Отчёт Markdown создан", report.file.endsWith(`critic-ground-truth-benchmark-${run.id}.md`), report.file);
    const completed = await completeBenchmarkRun(run.id, project.id);
    step("Benchmark завершён", completed.status === "completed", completed.status);
    const publicationCount = await prisma.publication.count({ where: { testRunId: testRun.id } });
    step("Публикаций нет", publicationCount === 0, `publications=${publicationCount}`);
    const optionsAfter = await prisma.modelConfiguration.count({
      where: { projectId: project.id, testRunId: { not: null } },
    });
    step("Mock model configurations помечены testRunId", optionsAfter >= 4, `models=${optionsAfter}`);
  } finally {
    const counts = await cleanupTestRunData(project.id, testRun.id);
    step("TestRun cleanup выполнен", true, JSON.stringify(counts));
    const remaining = await prisma.benchmarkRun.count({ where: { testRunId: testRun.id } });
    const remainingMutations = await prisma.benchmarkMutation.count({ where: { testRunId: testRun.id } });
    step(
      "Benchmark-сущностей не осталось",
      remaining === 0 && remainingMutations === 0,
      `runs=${remaining}, mutations=${remainingMutations}`,
    );
    for (const state of previousWriterStates) {
      await prisma.modelConfiguration.update({
        where: { id: state.id },
        data: { enabled: state.enabled },
      }).catch(() => null);
    }
    await prisma.project.update({
      where: { id: project.id },
      data: { environment: previousEnv, activeTestRunId: null },
    });
    for (const setting of previousSettings) {
      await prisma.setting.upsert({
        where: { projectId_key: { projectId: project.id, key: setting.key } },
        create: { projectId: project.id, key: setting.key, value: setting.value },
        update: { value: setting.value },
      });
    }
    await prisma.$disconnect().catch(() => null);
    void mockSlots;
  }
}

main()
  .then(() => {
    console.log(JSON.stringify({ ok: steps.every((item) => item.ok), test: "critic-benchmark-e2e", steps }, null, 2));
    process.exitCode = steps.every((item) => item.ok) ? 0 : 1;
  })
  .catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    console.log(JSON.stringify({ ok: false, test: "critic-benchmark-e2e", steps, error: error instanceof Error ? error.message : String(error) }, null, 2));
    process.exitCode = 1;
  });
