#!/usr/bin/env node
/**
 * Content Critic Calibration safe E2E.
 *
 * TEST only. Creates a TestRun, a CalibrationRun, synthetic topics,
 * 4 variants per topic, synthetic competitors, Critic full-reviews,
 * synthetic human evaluations, findings evaluations, metrics and
 * recommendations. Then cleans everything through the existing
 * TestRun cleanup service. No CMS draft, no publish.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  analyzeCalibration,
  completeCalibration,
  createCalibrationRun,
  exportCalibrationFile,
  exportCalibrationMarkdown,
  generateCalibrationRun,
  getCalibrationReadiness,
  saveHumanArticleEvaluation,
  saveHumanFindingEvaluation,
  setPreferredCalibrationVariant,
  updateCalibrationTopic,
} from "../src/lib/calibration-service";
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
    data: { projectId: project.id, label: "critic-calibration-e2e", status: "active" },
  });

  try {
    await prisma.project.update({
      where: { id: project.id },
      data: { environment: "TEST", activeTestRunId: testRun.id },
    });
    const { run } = await createCalibrationRun({
      projectId: project.id,
      name: `Critic calibration E2E ${testRun.id}`,
      description: "Синтетический технический прогон; не реальная калибровка.",
      topicsRequested: 10,
      topicsSelected: 5,
      variantsPerTopic: 4,
      articleTypes: ["HOW_TO", "COMPARISON", "EXPERT_ARTICLE", "CHECKLIST", "CASE", "FAQ", "REVIEW", "PROBLEM_SOLUTION", "DECISION_GUIDE", "ANALYTICAL"],
      includeSyntheticCompetitors: true,
      includeExpertVariants: true,
      includeWeakVariants: true,
      includeBorderlineVariants: true,
      runFullReview: true,
      requireAllFindings: false,
      maxFindingsPerArticle: 30,
      randomSeed: "e2e-fixed-seed",
      createdBy: "e2e",
    });
    step("CalibrationRun создан", run.status === "topic-selection", run.id);

    const topics = await prisma.calibrationTopic.findMany({
      where: { calibrationRunId: run.id },
      orderBy: { createdAt: "asc" },
    });
    step("Предложено тем", topics.length >= 5, `topics=${topics.length}`);
    step(
      "Разные articleTypes",
      new Set(topics.map((topic) => topic.articleType)).size >= 5,
      [...new Set(topics.map((topic) => topic.articleType))].join(", "),
    );
    const selected = topics.slice(0, 5);
    for (const topic of selected) {
      await updateCalibrationTopic({
        runId: run.id,
        topicId: topic.id,
        projectId: project.id,
        selectionStatus: "selected",
        expectedStatus: "topic-selection",
      });
    }
    step("Выбрано 5 тем", true, selected.map((topic) => topic.articleType).join(", "));

    const generation = await generateCalibrationRun({
      runId: run.id,
      projectId: project.id,
      expectedStatus: "topic-selection",
    });
    const articles = await prisma.calibrationArticle.findMany({
      where: { calibrationRunId: run.id },
      include: {
        evaluations: true,
        article: { select: { markdown: true, productionReady: true, testRunId: true } },
      },
      orderBy: { createdAt: "asc" },
    });
    step("Сгенерировано статей", articles.length >= 20, `articles=${articles.length}, errors=${generation.errors.length}`);
    step(
      "У каждой статьи есть variantType и expectedProfile",
      articles.every((article) => Boolean(article.variantType && article.expectedProfile)),
      "variantType/expectedProfile",
    );
    step(
      "Все статьи testRunId и productionReady=false",
      articles.every((article) => article.testRunId === testRun.id && article.article.productionReady === false),
      "testRunId/prod=false",
    );

    const competitors = await prisma.competitor.findMany({ where: { testRunId: testRun.id } });
    const competitorSources = await prisma.source.findMany({
      where: { testRunId: testRun.id, type: "competitor" },
    });
    step(
      "Synthetic competitors помечены",
      competitors.length >= 2 && competitorSources.every((source) => source.url?.startsWith("fixture://")),
      `competitors=${competitors.length}, sources=${competitorSources.length}`,
    );
    step(
      "Synthetic competitors уникальны по прогону",
      competitors.every((competitor) => competitor.name.includes(run.id.slice(-8))),
      `suffix=${run.id.slice(-8)}`,
    );

    const reports = await prisma.contentCriticReport.findMany({
      where: { id: { in: articles.map((article) => article.criticReportId).filter(Boolean) as string[] } },
      include: { sections: true, findings: true },
    });
    step("Critic reports созданы", reports.length === articles.length, `reports=${reports.length}`);
    step("У каждого отчёта 4 раздела", reports.every((report) => report.sections.length === 4), "sections=4");
    step(
      "Findings имеют evidence",
      reports.every((report) => report.findings.every((finding) => Boolean(finding.evidence))),
      `findings=${reports.reduce((sum, report) => sum + report.findings.length, 0)}`,
    );
    step(
      "Completeness определена",
      reports.every((report) => ["COMPLETE", "PARTIAL", "INSUFFICIENT_DATA"].includes(report.completeness)),
      [...new Set(reports.map((report) => report.completeness))].join(", "),
    );

    // Blind review: first evaluation must not expose variant before save.
    const first = articles[0];
    const initial = await saveHumanArticleEvaluation({
      runId: run.id,
      projectId: project.id,
      calibrationArticleId: first.id,
      reviewer: "e2e",
      overallQuality: 72,
      originality: 70,
      templateStyleRisk: 28,
      expertContribution: 60,
      practicalValue: 75,
      competitorAdvantage: 62,
      publishDecision: "PUBLISH",
      confidence: "medium",
      simplifiedVerdict: "GOOD",
      usefulSections: "Практические шаги",
      weakSections: "Ограничения",
      comments: "Первоначальная blind-оценка",
    });
    step(
      "Blind evaluation сохраняет initialJson",
      Boolean(initial.evaluation.initialJson) && Boolean(initial.evaluation.revealedAt),
      `revealedAt=${initial.evaluation.revealedAt?.toISOString() ?? "none"}`,
    );
    const revised = await saveHumanArticleEvaluation({
      runId: run.id,
      projectId: project.id,
      calibrationArticleId: first.id,
      reviewer: "e2e",
      overallQuality: 76,
      originality: 74,
      templateStyleRisk: 24,
      expertContribution: 64,
      practicalValue: 78,
      competitorAdvantage: 65,
      publishDecision: "PUBLISH",
      confidence: "high",
      simplifiedVerdict: "GOOD",
      comments: "Пересмотренная оценка",
    });
    step(
      "Пересмотр сохраняет initial и revised отдельно",
      Boolean(revised.evaluation.initialJson && revised.evaluation.revisedJson),
      "initialJson + revisedJson",
    );

    for (const article of articles) {
      if (article.id === first.id) continue;
      const variant = article.variantType;
      const highQuality = variant === "HUMAN_LIKE_EXPERT" || variant === "SHORT_EXCELLENT" || variant === "STRUCTURED_HOW_TO";
      const weak = variant === "GENERIC_AI_STYLE" || variant === "WELL_WRITTEN_BUT_EMPTY";
      await saveHumanArticleEvaluation({
        runId: run.id,
        projectId: project.id,
        calibrationArticleId: article.id,
        reviewer: "e2e",
        overallQuality: highQuality ? 78 : weak ? 28 : 55,
        originality: highQuality ? 76 : weak ? 22 : 48,
        templateStyleRisk: highQuality ? 24 : weak ? 78 : 52,
        expertContribution: highQuality ? 72 : weak ? 15 : 42,
        practicalValue: highQuality ? 80 : weak ? 25 : 58,
        competitorAdvantage: highQuality ? 68 : weak ? 25 : 45,
        publishDecision: highQuality ? "PUBLISH" : weak ? "DO_NOT_PUBLISH" : "REVISE",
        confidence: "medium",
        simplifiedVerdict: highQuality ? "GOOD" : weak ? "WEAK" : "MEDIUM",
      });
    }
    step("Синтетические human evaluations созданы", true, `articles=${articles.length}`);

    const allFindings = reports.flatMap((report) => report.findings);
    for (const [index, finding] of allFindings.entries()) {
      const high = ["HIGH", "CRITICAL"].includes(finding.severity);
      const categoryNoise = finding.category === "STRUCTURAL_SIMILARITY" && index % 3 === 0;
      await saveHumanFindingEvaluation({
        runId: run.id,
        projectId: project.id,
        criticFindingId: finding.id,
        reviewer: "e2e",
        evaluation: categoryNoise ? "FALSE_POSITIVE" : high ? "TRUE_POSITIVE" : index % 4 === 0 ? "PARTIALLY_CORRECT" : "TRUE_POSITIVE",
        severityAssessment: categoryNoise ? "SHOULD_NOT_EXIST" : high ? "CORRECT" : index % 5 === 0 ? "TOO_HIGH" : "CORRECT",
        usefulness: categoryNoise ? "NOISY" : high ? "USEFUL" : index % 4 === 0 ? "PARTIALLY_USEFUL" : "USEFUL",
        reason: categoryNoise ? "Синтетическая проверка false positive" : "Синтетическая оценка E2E",
        suggestedSeverity: categoryNoise ? "LOW" : null,
        keepRule: !categoryNoise,
        changeRule: categoryNoise,
        disableRule: categoryNoise,
        articleTypeDependent: categoryNoise,
      });
    }
    step("Оценки findings созданы", true, `findings=${allFindings.length}`);

    const topicsAfter = await prisma.calibrationTopic.findMany({
      where: { calibrationRunId: run.id, selectionStatus: "selected" },
      include: { articles: { include: { evaluations: true } } },
    });
    for (const topic of topicsAfter) {
      const ranked = [...topic.articles].sort(
        (left, right) =>
          (right.evaluations[0]?.overallQuality ?? 0) - (left.evaluations[0]?.overallQuality ?? 0),
      );
      await setPreferredCalibrationVariant({
        runId: run.id,
        projectId: project.id,
        calibrationTopicId: topic.id,
        preferredVariantId: ranked[0]?.id ?? null,
        secondBestVariantId: ranked[1]?.id ?? null,
        rejectedAll: !ranked[0],
        selectionReason: "E2E: выбран лучший по синтетической human-оценке",
      });
    }
    step("Preferred variants сохранены", true, `topics=${topicsAfter.length}`);
    const readiness = await getCalibrationReadiness(run.id, project.id);
    step(
      "Readiness: можно завершать",
      readiness.canComplete && readiness.nextWaitingFor === "CALIBRATION_READY_TO_COMPLETE",
      `articles=${readiness.articlesEvaluated}/${readiness.articlesTotal}, findings=${readiness.findingsEvaluated}/${readiness.findingsTotal}, next=${readiness.nextWaitingFor}`,
    );

    const analysis = await analyzeCalibration(run.id, project.id);
    const recommendations = await prisma.calibrationRecommendation.findMany({
      where: { calibrationRunId: run.id },
    });
    step("Метрики рассчитаны", Boolean(analysis.summary), `sample=${analysis.summary.sampleSize}`);
    step("Рекомендации созданы", recommendations.length > 0, `recommendations=${recommendations.length}`);
    step(
      "Рекомендации только PROPOSED",
      recommendations.every((recommendation) => recommendation.status === "PROPOSED"),
      "statuses=PROPOSED",
    );
    step(
      "Рекомендации не меняют PRODUCTION",
      recommendations.every(
        (recommendation) => recommendation.status !== "APPLIED_TO_PRODUCTION",
      ),
      "no production apply",
    );

    const job = await prisma.job.findFirst({
      where: { projectId: project.id, relatedType: "calibrationRun", relatedId: run.id },
    });
    step(
      "Operator Inbox: waiting-user",
      job?.status === "waiting-user" && ["CALIBRATION_HUMAN_REVIEW", "CALIBRATION_RECOMMENDATION_REVIEW"].includes(job.waitingFor ?? ""),
      `waitingFor=${job?.waitingFor ?? "none"}`,
    );

    const markdown = await exportCalibrationMarkdown(run.id, project.id);
    step("Markdown-отчёт создан", markdown.file.endsWith(`critic-calibration-${run.id}.md`), markdown.file);
    const jsonExport = await exportCalibrationFile(run.id, project.id, "json");
    const jsonPayload = JSON.parse(await readFile(jsonExport.file, "utf8")) as {
      topics?: unknown[];
      recommendations?: unknown[];
    };
    step(
      "JSON-отчёт создан",
      Array.isArray(jsonPayload.topics) && Array.isArray(jsonPayload.recommendations),
      `topics=${jsonPayload.topics?.length ?? 0}, recommendations=${jsonPayload.recommendations?.length ?? 0}`,
    );
    const csvExport = await exportCalibrationFile(run.id, project.id, "csv");
    const csvText = await readFile(csvExport.file, "utf8");
    step(
      "CSV-отчёт создан",
      csvExport.file.endsWith(`critic-calibration-${run.id}.csv`) && csvText.split(/\r?\n/).length > 5,
      `rows=${csvText.split(/\r?\n/).length - 1}`,
    );

    await completeCalibration(run.id, project.id);
    const completed = await prisma.calibrationRun.findUniqueOrThrow({ where: { id: run.id } });
    step("CalibrationRun завершён", completed.status === "completed", completed.status);

    const publicationCount = await prisma.publication.count({ where: { testRunId: testRun.id } });
    step("Публикаций нет", publicationCount === 0, `publications=${publicationCount}`);
    const articleCountBefore = await prisma.article.count({ where: { testRunId: testRun.id } });
    step("Полные тексты доступны", articleCountBefore > 0, `articles=${articleCountBefore}`);
  } finally {
    const counts = await cleanupTestRunData(project.id, testRun.id);
    step("TestRun cleanup выполнен", true, JSON.stringify(counts));
    const remaining = await prisma.article.count({ where: { testRunId: testRun.id } });
    const remainingCalibration = await prisma.calibrationRun.count({ where: { testRunId: testRun.id } });
    step("Тестовых сущностей не осталось", remaining === 0 && remainingCalibration === 0, `articles=${remaining}, calibration=${remainingCalibration}`);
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
  }
}

main()
  .then(() => {
    console.log(JSON.stringify({ ok: steps.every((item) => item.ok), test: "critic-calibration-e2e", steps }, null, 2));
    process.exitCode = steps.every((item) => item.ok) ? 0 : 1;
  })
  .catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    console.log(JSON.stringify({ ok: false, test: "critic-calibration-e2e", steps, error: error instanceof Error ? error.message : String(error) }, null, 2));
    process.exitCode = 1;
  });
