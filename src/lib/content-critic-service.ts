import { Prisma } from "@prisma/client";
import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { getCriticSettings } from "@/lib/critic-settings";
import {
  CRITIC_MODES,
  computeCriticFingerprint,
  sha256,
  type CriticMode,
  type CriticSectionType,
} from "@/lib/content-critic";
import {
  analyzeArticleForCritic,
  type CriticAnalysis,
  type CriticFindingOutput,
  type CriticInput,
} from "@/lib/content-critic-analyzer";
import { buildResearchDecisionContext } from "@/lib/research-decision-context";
import { logger } from "@/lib/logger";
import { CRITIC_RULES_VERSION } from "@/lib/critic-settings";

export type CriticInputBundle = {
  input: CriticInput;
  articleVersionId: string;
  articleVersion: number;
  fingerprint: string;
};

function json(value: unknown, max = 20_000): string {
  return JSON.stringify(value ?? null).slice(0, max);
}

export async function buildCriticInput(
  articleId: string,
  projectId: string,
  mode: CriticMode,
  options: { createBaselineVersion?: boolean } = {},
): Promise<CriticInputBundle | null> {
  const [project, settings, article] = await Promise.all([
    prisma.project.findUnique({ where: { id: projectId }, select: { environment: true } }),
    getCriticSettings(projectId),
    prisma.article.findFirst({
      where: { id: articleId, projectId },
      include: {
        versions: { orderBy: { version: "desc" }, take: 1 },
        sources: { orderBy: { createdAt: "asc" } },
        brief: {
          include: {
            expertAnswers: true,
            topic: {
              include: {
                direction: true,
                pain: { include: { solutions: true } },
                need: true,
              },
            },
          },
        },
      },
    }),
  ]);
  if (!project || !article) return null;

  let version = article.versions[0];
  if (!version && options.createBaselineVersion) {
    version = await prisma.articleVersion.create({
      data: {
        articleId: article.id,
        version: 1,
        title: article.title,
        markdown: article.markdown,
        status: article.status,
        changeNote: "Baseline-версия для Content Critic",
      },
    });
  }

  const [otherArticles, competitors, competitorSources] = await Promise.all([
    prisma.article.findMany({
      where: {
        projectId,
        id: { not: article.id },
        status: { notIn: ["archived"] },
        markdown: { not: "" },
      },
      orderBy: { updatedAt: "desc" },
      take: settings.maxInternalArticles,
      select: { id: true, title: true, slug: true, markdown: true, status: true },
    }),
    prisma.competitor.findMany({
      where: { projectId },
      take: settings.maxCompetitors,
      include: { solutions: true },
    }),
    prisma.source.findMany({
      where: {
        projectId,
        type: { in: ["competitor", "competitor-page", "competitor_page"] },
      },
      take: settings.maxCompetitors,
    }),
  ]);

  // Research Decision Context: компактная сводка утверждённого исследования
  // с provenance. Не передаётся в критик целиком — только боли/потребности/
  // запросы/пробелы + статусы. Приоритет: последнее завершённое исследование
  // (researchRun), затем comprehensiveResearch.
  const latestResearchRun = await prisma.researchRun.findFirst({
    where: { projectId, status: "completed" },
    orderBy: [{ approvedAt: "desc" }, { completedAt: "desc" }],
    select: { id: true },
  });
  let researchContext: CriticInput["researchContext"] = null;
  if (latestResearchRun) {
    const built = await buildResearchDecisionContext({
      projectId,
      researchRunId: latestResearchRun.id,
    });
    researchContext = built
      ? {
          researchId: built.researchId,
          researchType: built.researchType,
          audience: built.audience,
          channel: built.channel,
          contentGoal: built.contentGoal,
          region: built.region,
          completedAt: built.completedAt,
          evidenceStatus: built.evidenceStatus,
          limitations: built.limitations,
          pains: built.pains.map((item) => ({ title: item.title })),
          needs: built.needs.map((item) => ({ title: item.title })),
          queries: built.queries.map((item) => ({ title: item.title })),
          gaps: built.gaps.map((item) => ({ title: item.title })),
        }
      : null;
  }
  if (!researchContext) {
    const latestComprehensive = await prisma.comprehensiveResearch.findFirst({
      where: { projectId, status: "completed" },
      orderBy: { completedAt: "desc" },
      select: { id: true },
    });
    if (latestComprehensive) {
      const built = await buildResearchDecisionContext({
        projectId,
        comprehensiveResearchId: latestComprehensive.id,
      });
      researchContext = built
        ? {
            researchId: built.researchId,
            researchType: built.researchType,
            audience: built.audience,
            channel: built.channel,
            contentGoal: built.contentGoal,
            region: built.region,
            completedAt: built.completedAt,
            evidenceStatus: built.evidenceStatus,
            limitations: built.limitations,
            pains: built.pains.map((item) => ({ title: item.title })),
            needs: built.needs.map((item) => ({ title: item.title })),
            queries: built.queries.map((item) => ({ title: item.title })),
            gaps: built.gaps.map((item) => ({ title: item.title })),
          }
        : null;
    }
  }
  const researchContextHash =
    researchContext && researchContext.researchId
      ? sha256(`${researchContext.researchId}:${researchContext.evidenceStatus}:${researchContext.completedAt ?? ""}`)
      : null;

  const competitorMaterials: CriticInput["competitorMaterials"] = [];
  const seenCompetitors = new Set<string>();
  for (const source of competitorSources) {
    const key = `${source.url ?? ""}|${source.title}`;
    if (seenCompetitors.has(key)) continue;
    seenCompetitors.add(key);
    competitorMaterials.push({
      id: source.id,
      title: source.title,
      url: source.url,
      notes: source.notes,
      type: source.type,
      competitorId: source.competitorId ?? null,
      updatedAt: source.updatedAt.toISOString(),
    });
  }
  for (const competitor of competitors) {
    if (competitorMaterials.length >= settings.maxCompetitors) break;
    const key = `${competitor.url ?? ""}|${competitor.name}`;
    if (seenCompetitors.has(key)) continue;
    seenCompetitors.add(key);
    const content = [
      competitor.description,
      competitor.strengths,
      competitor.weaknesses,
      ...competitor.solutions.map(
        (solution) =>
          `${solution.title}${solution.description ? `: ${solution.description}` : ""}${
            solution.url ? ` (${solution.url})` : ""
          }`,
      ),
    ]
      .filter(Boolean)
      .join("\n");
    competitorMaterials.push({
      id: competitor.id,
      title: competitor.name,
      url: competitor.url,
      notes: content,
      type: "competitor-profile",
      competitorId: competitor.id,
      updatedAt: competitor.updatedAt.toISOString(),
    });
  }

  const brief = article.brief
    ? {
        id: article.brief.id,
        mainQuery: article.brief.mainQuery,
        additionalQueries: article.brief.additionalQueries,
        searchIntent: article.brief.searchIntent,
        expectedResult: article.brief.expectedResult,
        pain: article.brief.pain ?? article.brief.topic.pain?.title ?? null,
        need: article.brief.need ?? article.brief.topic.need?.title ?? null,
        competitorSolutions: article.brief.competitorSolutions,
        competitorWeaknesses: article.brief.competitorWeaknesses,
        informationGap: article.brief.informationGap,
        uniqueAngle: article.brief.uniqueAngle ?? article.brief.topic.angle,
        outline: article.brief.outline,
        faq: article.brief.faq,
        practicalMaterials: article.brief.practicalMaterials,
        cta: article.brief.cta,
        expertQuestions: article.brief.expertQuestions,
        expertDataKind: article.brief.expertDataKind,
      }
    : null;
  const expertAnswers = (article.brief?.expertAnswers ?? []).map((answer) => ({
    id: answer.id,
    question: answer.question,
    answer: answer.answer,
    expertName: answer.expertName,
    status: answer.status,
    updatedAt: answer.updatedAt.toISOString(),
  }));

  const fingerprint = computeCriticFingerprint({
    articleId: article.id,
    articleVersionId: version?.id ?? "no-version",
    markdown: article.markdown,
    brief: brief
      ? {
          id: brief.id,
          updatedAt: article.brief?.updatedAt.toISOString(),
          mainQuery: brief.mainQuery,
          pain: brief.pain,
          need: brief.need,
          uniqueAngle: brief.uniqueAngle,
          expertDataKind: brief.expertDataKind,
        }
      : null,
    expertAnswers: expertAnswers.map((answer) => ({
      id: answer.id,
      status: answer.status,
      answerHash: sha256(answer.answer ?? ""),
      updatedAt: answer.updatedAt,
    })),
    sources: article.sources.map((source) => ({
      id: source.id,
      url: source.url,
      type: source.type,
      contentHash: sha256(source.notes ?? ""),
      accessedAt: source.accessedAt?.toISOString() ?? null,
    })),
    competitorMaterials: competitorMaterials.map((material) => ({
      id: material.id,
      url: material.url,
      contentHash: sha256(`${material.title}\n${material.notes ?? ""}`),
      updatedAt: material.updatedAt,
    })),
    mode,
    rulesVersion: settings.rulesVersion || CRITIC_RULES_VERSION,
    researchContextHash,
  });

  return {
    articleVersionId: version?.id ?? "no-version",
    articleVersion: version?.version ?? 0,
    fingerprint,
    input: {
      mode,
      article: {
        id: article.id,
        title: article.title,
        slug: article.slug,
        markdown: article.markdown,
        status: article.status,
        seoTitle: article.seoTitle,
        seoDescription: article.seoDescription,
        articleVersionId: version?.id ?? "no-version",
        articleVersion: version?.version ?? 0,
        testRunId: article.testRunId,
      },
      brief,
      expertAnswers,
      sources: article.sources.map((source) => ({
        id: source.id,
        title: source.title,
        url: source.url,
        notes: source.notes,
        type: source.type,
        competitorId: source.competitorId ?? null,
        updatedAt: source.updatedAt.toISOString(),
      })),
      competitorMaterials,
      otherArticles,
      settings,
      environment: project.environment,
      researchContext,
    },
  };
}

export async function findFreshCriticReport(
  articleId: string,
  mode: CriticMode,
  fingerprint: string,
) {
  return prisma.contentCriticReport.findFirst({
    where: {
      articleId,
      mode,
      inputFingerprint: fingerprint,
      status: { in: ["queued", "running", "waiting-user", "completed"] },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function startCriticReview(input: {
  articleId: string;
  projectId: string;
  mode: CriticMode;
  force?: boolean;
  createdBy?: string;
}) {
  const settings = await getCriticSettings(input.projectId);
  if (!settings.enabled) throw new Error("Content Critic отключён в настройках проекта.");
  if (!CRITIC_MODES.includes(input.mode)) throw new Error("Неизвестный режим Content Critic.");

  const bundle = await buildCriticInput(input.articleId, input.projectId, input.mode, {
    createBaselineVersion: true,
  });
  if (!bundle) throw new Error("Статья не найдена.");
  if (!bundle.input.article.markdown.trim()) {
    throw new Error("Статья пуста: Content Critic не может анализировать пустой текст.");
  }

  const fresh = await findFreshCriticReport(input.articleId, input.mode, bundle.fingerprint);
  if (fresh && !input.force) {
    return { reportId: fresh.id, existing: true, fingerprint: bundle.fingerprint };
  }

  const latest = await prisma.contentCriticReport.findFirst({
    where: { articleId: input.articleId, projectId: input.projectId, mode: input.mode },
    orderBy: { reportVersion: "desc" },
    select: { reportVersion: true },
  });
  const reportVersion = (latest?.reportVersion ?? 0) + 1;

  const project = await prisma.project.findUnique({
    where: { id: input.projectId },
    select: { activeTestRunId: true },
  });

  const report = await prisma.$transaction(async (tx) => {
    const superseded = await tx.contentCriticReport.updateMany({
      where: {
        articleId: input.articleId,
        mode: input.mode,
        status: { in: ["queued", "running", "waiting-user", "completed"] },
      },
      data: { status: "superseded" },
    });
    if (superseded.count > 0) {
      await recordAudit(tx, {
        projectId: input.projectId,
        action: "content_critic.superseded",
        entityType: "contentCriticReport",
        entityId: input.articleId,
        summary: `Помечено superseded отчётов: ${superseded.count}`,
        details: { articleId: input.articleId, mode: input.mode },
      });
    }
    const created = await tx.contentCriticReport.create({
      data: {
        projectId: input.projectId,
        articleId: input.articleId,
        articleVersionId: bundle.articleVersionId,
        testRunId: project?.activeTestRunId ?? null,
        mode: input.mode,
        status: "queued",
        inputFingerprint: bundle.fingerprint,
        reportVersion,
        createdBy: input.createdBy ?? "local-user",
      },
    });
    const dedupeKey = `critic:${input.articleId}:${input.mode}:${bundle.fingerprint}`;
    const existingJob = await tx.job.findFirst({
      where: { projectId: input.projectId, dedupeKey },
    });
    if (existingJob) {
      await tx.job.update({
        where: { id: existingJob.id },
        data: {
          reportId: created.id,
          status: "queued",
          error: null,
          waitingFor: null,
          finishedAt: null,
        },
      });
    } else {
      await tx.job.create({
        data: {
          projectId: input.projectId,
          type: "content-critic-review",
          status: "queued",
          title: `Content Critic: ${bundle.input.article.title} (${input.mode})`,
          payload: JSON.stringify({
            articleId: input.articleId,
            articleVersionId: bundle.articleVersionId,
            reportId: created.id,
            mode: input.mode,
            inputFingerprint: bundle.fingerprint,
          }),
          dedupeKey,
          relatedType: "article",
          relatedId: input.articleId,
          mode: input.mode,
          reportId: created.id,
          inputFingerprint: bundle.fingerprint,
          testRunId: project?.activeTestRunId ?? null,
        },
      });
    }
    await recordAudit(tx, {
      projectId: input.projectId,
      action: "content_critic.start",
      entityType: "contentCriticReport",
      entityId: created.id,
      summary: `Запущен Content Critic: ${input.mode}`,
      details: {
        articleId: input.articleId,
        articleVersionId: bundle.articleVersionId,
        mode: input.mode,
        inputFingerprint: bundle.fingerprint,
        reportVersion,
        rerun: reportVersion > 1,
      },
    });
    return created;
  });

  await executeCriticReport(report.id);
  return { reportId: report.id, existing: false, fingerprint: bundle.fingerprint };
}

export async function executeCriticReport(reportId: string) {
  const report = await prisma.contentCriticReport.findUnique({
    where: { id: reportId },
    include: { article: { select: { title: true } } },
  });
  if (!report) throw new Error("Отчёт Content Critic не найден.");
  const job = await prisma.job.findFirst({
    where: { projectId: report.projectId, reportId: report.id },
  });

  try {
    await prisma.$transaction(async (tx) => {
      await tx.contentCriticReport.update({
        where: { id: report.id },
        data: { status: "running", errorMessage: null },
      });
      if (job) {
        await tx.job.update({
          where: { id: job.id },
          data: {
            status: "running",
            progress: 10,
            currentStage: "Сбор входных данных",
            lockedBy: "content-critic",
            lockedAt: new Date(),
            heartbeatAt: new Date(),
            error: null,
          },
        });
      }
    });

    const bundle = await buildCriticInput(
      report.articleId,
      report.projectId,
      report.mode as CriticMode,
      { createBaselineVersion: false },
    );
    if (!bundle) throw new Error("Не удалось собрать входные данные статьи.");

    if (job) {
      await prisma.job.update({
        where: { id: job.id },
        data: { progress: 40, currentStage: "Анализ четырёх направлений" },
      });
    }

    const analysis = analyzeArticleForCritic(bundle.input);
    await persistCriticAnalysis(report.id, report.projectId, analysis, bundle);

    const status =
      analysis.completeness === "INSUFFICIENT_DATA" || analysis.overallVerdict === "RESEARCH_MORE"
        ? "waiting-user"
        : "completed";
    const severityCounts = countSeverities(analysis.sections.flatMap((section) => section.findings));
    const waitingFor =
      status === "waiting-user"
        ? "CRITIC_RESEARCH_REQUIRED"
        : (severityCounts.CRITICAL ?? 0) > 0
          ? "CRITIC_CRITICAL_FINDINGS"
          : (severityCounts.HIGH ?? 0) > 0
            ? "CRITIC_HIGH_FINDINGS"
            : null;

    await prisma.$transaction(async (tx) => {
      await tx.contentCriticReport.update({
        where: { id: report.id },
        data: {
          status,
          overallVerdict: analysis.overallVerdict,
          completeness: analysis.completeness,
          summary: analysis.summary.slice(0, 20_000),
          missingInputs: json(analysis.missingInputs),
          modelInfo: json(analysis.modelInfo),
          completedAt: new Date(),
          errorMessage: null,
        },
      });
      if (job) {
        await tx.job.update({
          where: { id: job.id },
          data: {
            status: waitingFor ? "waiting-user" : "completed",
            progress: 100,
            currentStage: waitingFor ? "Нужно решение оператора" : "Отчёт готов",
            waitingFor,
            result: json({
              reportId: report.id,
              verdict: analysis.overallVerdict,
              completeness: analysis.completeness,
              severities: severityCounts,
            }),
            finishedAt: waitingFor ? null : new Date(),
            lockedBy: null,
            lockedAt: null,
            heartbeatAt: null,
          },
        });
      }
      await recordAudit(tx, {
        projectId: report.projectId,
        action: "content_critic.report_created",
        entityType: "contentCriticReport",
        entityId: report.id,
        summary: `Content Critic отчёт: ${analysis.overallVerdict} (${analysis.completeness})`,
        details: {
          mode: report.mode,
          articleVersionId: report.articleVersionId,
          inputFingerprint: report.inputFingerprint,
          severities: severityCounts,
          waitingFor,
        },
      });
      if (waitingFor) {
        await recordAudit(tx, {
          projectId: report.projectId,
          action: "content_critic.waiting_user",
          entityType: "contentCriticReport",
          entityId: report.id,
          summary: `Content Critic ждёт оператора: ${waitingFor}`,
          details: { reportId: report.id, waitingFor },
        });
      }
    });

    return { reportId: report.id, analysis };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await prisma.$transaction(async (tx) => {
      await tx.contentCriticReport.update({
        where: { id: report.id },
        data: { status: "failed", errorMessage: message.slice(0, 5000), completedAt: new Date() },
      });
      if (job) {
        await tx.job.update({
          where: { id: job.id },
          data: {
            status: "failed",
            error: message.slice(0, 5000),
            currentStage: "Ошибка Content Critic",
            finishedAt: new Date(),
            lockedBy: null,
            lockedAt: null,
          },
        });
      }
      await recordAudit(tx, {
        projectId: report.projectId,
        action: "content_critic.error",
        entityType: "contentCriticReport",
        entityId: report.id,
        summary: `Content Critic ошибка: ${message.slice(0, 500)}`,
        details: { reportId: report.id },
      });
    });
    await logger.error("content_critic.failed", { reportId: report.id, error: message });
    throw error;
  }
}

async function persistCriticAnalysis(
  reportId: string,
  projectId: string,
  analysis: CriticAnalysis,
  bundle: CriticInputBundle,
) {
  await prisma.$transaction(async (tx) => {
    await tx.criticFinding.deleteMany({ where: { reportId } });
    await tx.criticSection.deleteMany({ where: { reportId } });

    for (const section of analysis.sections) {
      const created = await tx.criticSection.create({
        data: {
          reportId,
          sectionType: section.sectionType,
          score: section.score,
          riskLevel: section.riskLevel,
          completeness: section.completeness,
          summary: section.summary.slice(0, 20_000),
          metrics: json(section.metrics),
          evidence: json({
            articleVersion: bundle.articleVersion,
            articleVersionId: bundle.articleVersionId,
            findings: section.findings.length,
          }),
          recommendations: json(section.recommendations),
        },
      });
      if (section.findings.length === 0) continue;
      await tx.criticFinding.createMany({
        data: section.findings.map((finding) => findingData(reportId, created.id, finding)),
      });
    }

    await recordAudit(tx, {
      projectId,
      action: "content_critic.sections_created",
      entityType: "contentCriticReport",
      entityId: reportId,
      summary: `Созданы разделы Content Critic: ${analysis.sections.length}`,
      details: { mode: analysis.mode, sections: analysis.sections.map((section) => section.sectionType) },
    });
  });
}

function findingData(
  reportId: string,
  sectionId: string,
  finding: CriticFindingOutput,
): Prisma.CriticFindingCreateManyInput {
  return {
    reportId,
    sectionId,
    category: finding.category,
    severity: finding.severity,
    status: finding.status,
    title: finding.title.slice(0, 500),
    description: finding.description.slice(0, 10_000),
    articleExcerpt: finding.articleExcerpt?.slice(0, 2000) ?? null,
    articleStart: finding.articleStart ?? null,
    articleEnd: finding.articleEnd ?? null,
    comparisonExcerpt: finding.comparisonExcerpt?.slice(0, 2000) ?? null,
    sourceId: finding.sourceId ?? null,
    sourceUrl: finding.sourceUrl?.slice(0, 2000) ?? null,
    competitorId: finding.competitorId ?? null,
    evidence: json(finding.evidence),
    recommendation: finding.recommendation?.slice(0, 5000) ?? null,
  };
}

function countSeverities(findings: CriticFindingOutput[]): Record<string, number> {
  return findings.reduce<Record<string, number>>((acc, finding) => {
    acc[finding.severity] = (acc[finding.severity] ?? 0) + 1;
    return acc;
  }, {});
}

export async function supersedeCriticReportsForArticle(
  articleId: string,
  projectId: string,
  currentVersionId: string,
) {
  return prisma.$transaction(async (tx) => {
    const reports = await tx.contentCriticReport.findMany({
      where: {
        articleId,
        projectId,
        articleVersionId: { not: currentVersionId },
        status: { in: ["queued", "running", "waiting-user", "completed"] },
      },
      select: { id: true },
    });
    if (reports.length === 0) return 0;
    await tx.contentCriticReport.updateMany({
      where: { id: { in: reports.map((report) => report.id) } },
      data: { status: "superseded" },
    });
    await recordAudit(tx, {
      projectId,
      action: "content_critic.superseded",
      entityType: "contentCriticReport",
      entityId: articleId,
      summary: `Старая версия статьи сделала отчёты superseded: ${reports.length}`,
      details: { articleId, currentVersionId, reportIds: reports.map((report) => report.id) },
    });
    return reports.length;
  });
}

export async function getCriticReadinessSnapshot(articleId: string, projectId: string) {
  const [report, settings, current] = await Promise.all([
    prisma.contentCriticReport.findFirst({
      where: { articleId, projectId, mode: "full-review", status: { not: "superseded" } },
      orderBy: { createdAt: "desc" },
      include: { findings: true, sections: true },
    }),
    getCriticSettings(projectId),
    buildCriticInput(articleId, projectId, "full-review"),
  ]);

  if (!report) {
    return {
      required: settings.requiredFullReview,
      enabled: settings.enabled,
      report: null,
    };
  }

  const currentFingerprint = current?.fingerprint ?? null;
  const openCritical = report.findings.filter(
    (finding) => finding.severity === "CRITICAL" && finding.status === "OPEN",
  ).length;
  const openHigh = report.findings.filter(
    (finding) => finding.severity === "HIGH" && finding.status === "OPEN",
  ).length;
  const acceptedWithoutNote = report.findings.filter(
    (finding) => finding.status === "ACCEPTED" && !finding.resolutionNote?.trim(),
  ).length;

  return {
    required: settings.requiredFullReview,
    enabled: settings.enabled,
    report: {
      id: report.id,
      status: report.status,
      mode: report.mode,
      overallVerdict: report.overallVerdict,
      completeness: report.completeness,
      inputFingerprint: report.inputFingerprint,
      articleVersionId: report.articleVersionId,
      currentFingerprint,
      outdated: Boolean(currentFingerprint && currentFingerprint !== report.inputFingerprint),
      openCritical,
      openHigh,
      acceptedWithoutNote,
      hasOpenRisks: report.findings.some(
        (finding) => finding.status === "ACCEPTED" && !finding.resolutionNote?.trim(),
      ),
      summary: report.summary,
      createdAt: report.createdAt,
      completedAt: report.completedAt,
    },
    settings,
  };
}

export function criticModeList() {
  return [...CRITIC_MODES];
}

export type CriticSectionWithFindings = {
  sectionType: CriticSectionType;
  findings: CriticFindingOutput[];
};
