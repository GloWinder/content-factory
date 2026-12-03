import { prisma } from "@/lib/db";

/**
 * Research Decision Context — компактный контекст исследования с provenance.
 *
 * Активная основа решений фабрики: передаётся в генерацию черновика и в
 * проверку материала. Не передаёт весь raw research: только подтверждённые
 * аудитории, боли, потребности, вопросы, пробелы, ограничения и рекомендации
 * с evidence status и датой исследования.
 */

export type ResearchContextItem = {
  id: string;
  title: string;
  summary: string | null;
  blockKey: string;
  evidenceLevel: string;
  dataOrigin: string;
  usefulFor: string | null;
  sourceUrl: string | null;
};

export type ResearchDecisionContext = {
  researchId: string;
  researchType: "researchRun" | "comprehensiveResearch";
  audience: string;
  channel: string | null;
  contentGoal: string | null;
  region: string;
  completedAt: string | null;
  evidenceStatus: "REAL_SOURCE" | "FIXTURE" | "UNKNOWN";
  /** Что не подтверждено — решения по этим данным менее надёжны. */
  limitations: string[];
  queries: ResearchContextItem[];
  pains: ResearchContextItem[];
  needs: ResearchContextItem[];
  gaps: ResearchContextItem[];
  seasonality: ResearchContextItem[];
  questions: ResearchContextItem[];
  recommendations: ResearchContextItem[];
};

/** Результат выбора актуального исследования проекта. */
export type ResolvedResearch = {
  researchRunId: string | null;
  comprehensiveResearchId: string | null;
  /** true — явно утверждено человеком (approvedAt); false — последнее завершённое, без утверждения. */
  approved: boolean;
  /** Найдено ли какое-либо исследование вообще. */
  found: boolean;
};

const FIXTURE_SOURCES = new Set(["fixture", "demo", "demo_only", "seed"]);

/**
 * Единственный общий resolver актуального исследования проекта.
 * Приоритет:
 * 1) явно переданный researchRunId / comprehensiveResearchId;
 * 2) последнее утверждённое researchRun (approvedAt по убыванию);
 * 3) последнее завершённое researchRun как неподтверждённое;
 * 4) fallback: последнее завершённое comprehensiveResearch.
 */
export async function resolveCurrentResearch(input: {
  projectId: string;
  researchRunId?: string | null;
  comprehensiveResearchId?: string | null;
}): Promise<ResolvedResearch> {
  const resolveFallback = async (): Promise<ResolvedResearch> => {
    const approvedRun = await prisma.researchRun.findFirst({
      where: { projectId: input.projectId, status: "completed", approvedAt: { not: null } },
      orderBy: { approvedAt: "desc" },
      select: { id: true },
    });
    if (approvedRun) {
      return { researchRunId: approvedRun.id, comprehensiveResearchId: null, approved: true, found: true };
    }
    const completedRun = await prisma.researchRun.findFirst({
      where: { projectId: input.projectId, status: "completed" },
      orderBy: { completedAt: "desc" },
      select: { id: true },
    });
    if (completedRun) {
      return { researchRunId: completedRun.id, comprehensiveResearchId: null, approved: false, found: true };
    }
    const comprehensive = await prisma.comprehensiveResearch.findFirst({
      where: { projectId: input.projectId, status: "completed" },
      orderBy: { completedAt: "desc" },
      select: { id: true },
    });
    if (comprehensive) {
      return { researchRunId: null, comprehensiveResearchId: comprehensive.id, approved: false, found: true };
    }
    return { researchRunId: null, comprehensiveResearchId: null, approved: false, found: false };
  };

  if (input.researchRunId) {
    return { researchRunId: input.researchRunId, comprehensiveResearchId: null, approved: true, found: true };
  }
  if (input.comprehensiveResearchId) {
    return {
      researchRunId: null,
      comprehensiveResearchId: input.comprehensiveResearchId,
      approved: true,
      found: true,
    };
  }
  return resolveFallback();
}

const CONTEXT_BLOCK_KEYS = new Set([
  "wordstat",
  "serp",
  "competitors",
  "pains",
  "needs",
  "solutions",
  "gaps",
]);

function toItem(finding: {
  id: string;
  title: string;
  summary?: string | null;
  blockKey: string;
  evidenceLevel: string;
  dataOrigin: string;
  usefulFor?: string | null;
  sourceUrl?: string | null;
}): ResearchContextItem {
  return {
    id: finding.id,
    title: finding.title,
    summary: finding.summary ?? null,
    blockKey: finding.blockKey,
    evidenceLevel: finding.evidenceLevel,
    dataOrigin: finding.dataOrigin,
    usefulFor: finding.usefulFor ?? null,
    sourceUrl: finding.sourceUrl ?? null,
  };
}

function classifyFindings(
  findings: ResearchContextItem[],
): Pick<ResearchDecisionContext, "queries" | "pains" | "needs" | "gaps" | "seasonality" | "questions" | "recommendations"> {
  const queries: ResearchContextItem[] = [];
  const pains: ResearchContextItem[] = [];
  const needs: ResearchContextItem[] = [];
  const gaps: ResearchContextItem[] = [];
  const seasonality: ResearchContextItem[] = [];
  const questions: ResearchContextItem[] = [];
  const recommendations: ResearchContextItem[] = [];
  for (const finding of findings) {
    if (!CONTEXT_BLOCK_KEYS.has(finding.blockKey)) continue;
    switch (finding.blockKey) {
      case "wordstat":
        queries.push(finding);
        break;
      case "serp":
        questions.push(finding);
        seasonality.push(finding);
        break;
      case "pains":
        pains.push(finding);
        break;
      case "needs":
        needs.push(finding);
        break;
      case "solutions":
        recommendations.push(finding);
        break;
      case "gaps":
        gaps.push(finding);
        break;
    }
  }
  return { queries, pains, needs, gaps, seasonality, questions, recommendations };
}

function evidenceStatusOf(dataOrigins: string[]): ResearchDecisionContext["evidenceStatus"] {
  if (dataOrigins.length === 0) return "UNKNOWN";
  const hasReal = dataOrigins.some((origin) => origin === "REAL_SOURCE");
  const hasFixture = dataOrigins.some((origin) => origin === "FIXTURE" || origin === "DEMO_ONLY");
  if (hasReal) return "REAL_SOURCE";
  if (hasFixture) return "FIXTURE";
  return "UNKNOWN";
}

/**
 * Собирает компактный Research Decision Context по researchRun или
 * comprehensiveResearch. Возвращает null, если исследование не найдено.
 */
export async function buildResearchDecisionContext(input: {
  projectId: string;
  researchRunId?: string | null;
  comprehensiveResearchId?: string | null;
}): Promise<ResearchDecisionContext | null> {
  if (input.comprehensiveResearchId) {
    const research = await prisma.comprehensiveResearch.findFirst({
      where: { id: input.comprehensiveResearchId, projectId: input.projectId },
      include: {
        findings: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true, title: true, summary: true, blockKey: true,
            evidenceLevel: true, dataOrigin: true, usefulFor: true, sourceUrl: true,
          },
        },
      },
    });
    if (!research) return null;
    const findings = research.findings.map(toItem);
    const classified = classifyFindings(findings);
    const limitations: string[] = [];
    if (research.status !== "completed") {
      limitations.push(`Исследование в статусе «${research.status}», а не «completed».`);
    }
    if (research.marketCompleteness && research.marketCompleteness !== "COMPLETE") {
      limitations.push(`Полнота рынка: ${research.marketCompleteness}.`);
    }
    const unconfirmed = findings.filter((item) => item.evidenceLevel === "UNKNOWN");
    if (unconfirmed.length > 0) {
      limitations.push(`Находок с evidenceLevel=UNKNOWN: ${unconfirmed.length}.`);
    }
    return {
      researchId: research.id,
      researchType: "comprehensiveResearch",
      audience: research.targetAudience,
      channel: research.channel ?? null,
      contentGoal: research.contentGoal ?? null,
      region: research.region,
      completedAt: research.completedAt ? research.completedAt.toISOString() : null,
      evidenceStatus: evidenceStatusOf([
        research.dataOrigin,
        ...research.findings.map((finding) => finding.dataOrigin),
      ]),
      limitations,
      ...classified,
    };
  }

  if (input.researchRunId) {
    const run = await prisma.researchRun.findFirst({
      where: { id: input.researchRunId, projectId: input.projectId },
      include: {
        keywords: { select: { id: true, phrase: true, cluster: { select: { name: true } } } },
        painPoints: { where: { excluded: false }, select: { id: true, title: true, description: true, status: true, evidenceLevel: true } },
        needs: { select: { id: true, title: true, description: true, status: true } },
        gaps: { select: { id: true, title: true, opportunity: true } },
      },
    });
    if (!run) return null;
    const queries: ResearchContextItem[] = run.keywords.map((keyword) => ({
      id: keyword.id,
      title: keyword.phrase,
      summary: keyword.cluster?.name ?? null,
      blockKey: "wordstat",
      evidenceLevel: "UNKNOWN",
      dataOrigin: "RESEARCH_RUN",
      usefulFor: null,
      sourceUrl: null,
    }));
    const pains: ResearchContextItem[] = run.painPoints.map((pain) => ({
      id: pain.id,
      title: pain.title,
      summary: pain.description ?? null,
      blockKey: "pains",
      evidenceLevel: pain.evidenceLevel,
      dataOrigin: "RESEARCH_RUN",
      usefulFor: null,
      sourceUrl: null,
    }));
    const needs: ResearchContextItem[] = run.needs.map((need) => ({
      id: need.id,
      title: need.title,
      summary: need.description ?? null,
      blockKey: "needs",
      evidenceLevel: need.status === "confirmed" ? "FOUND" : "UNKNOWN",
      dataOrigin: "RESEARCH_RUN",
      usefulFor: null,
      sourceUrl: null,
    }));
    const gaps: ResearchContextItem[] = run.gaps.map((gap) => ({
      id: gap.id,
      title: gap.title,
      summary: gap.opportunity ?? null,
      blockKey: "gaps",
      evidenceLevel: "INFERRED",
      dataOrigin: "RESEARCH_RUN",
      usefulFor: null,
      sourceUrl: null,
    }));
    const limitations: string[] = [];
    if (run.status !== "completed") {
      limitations.push(`Исследование в статусе «${run.status}», а не «completed».`);
    }
    const unconfirmedPains = run.painPoints.filter((pain) => pain.status !== "confirmed" && pain.status !== "rejected");
    if (unconfirmedPains.length > 0) {
      limitations.push(`Неподтверждённых болей: ${unconfirmedPains.length}.`);
    }
    const unconfirmedNeeds = run.needs.filter((need) => need.status !== "confirmed" && need.status !== "rejected");
    if (unconfirmedNeeds.length > 0) {
      limitations.push(`Неподтверждённых потребностей: ${unconfirmedNeeds.length}.`);
    }
    // evidenceStatus по происхождению данных: source известен у каждого run
    // (default «wordstat-browser»), поэтому UNKNOWN вслепую не ставим.
    const runEvidenceStatus = FIXTURE_SOURCES.has(run.source.toLowerCase())
      ? ("FIXTURE" as const)
      : ("REAL_SOURCE" as const);
    return {
      researchId: run.id,
      researchType: "researchRun",
      audience: "",
      channel: null,
      contentGoal: null,
      region: run.region,
      completedAt: run.completedAt ? run.completedAt.toISOString() : null,
      evidenceStatus: runEvidenceStatus,
      limitations,
      queries,
      pains,
      needs,
      gaps,
      seasonality: [],
      questions: [],
      recommendations: [],
    };
  }

  return null;
}

/**
 * Рендер Research Decision Context в компактный markdown-блок для передачи
 * в генерацию черновика (не весь raw research).
 */
export function renderResearchDecisionContext(context: ResearchDecisionContext | null): string {
  if (!context) return "Исследование: данных нет.";
  const lines: string[] = [];
  lines.push(`Исследование: ${context.researchType === "comprehensiveResearch" ? "comprehensive" : "researchRun"} ${context.researchId}`);
  if (context.audience) lines.push(`Аудитория: ${context.audience}`);
  if (context.channel) lines.push(`Канал: ${context.channel}`);
  if (context.contentGoal) lines.push(`Цель контента: ${context.contentGoal}`);
  lines.push(`Регион: ${context.region}`);
  if (context.completedAt) lines.push(`Дата исследования: ${context.completedAt.slice(0, 10)}`);
  lines.push(`Evidence status: ${context.evidenceStatus}`);
  const section = (label: string, items: ResearchContextItem[]) => {
    if (items.length === 0) return;
    lines.push(`${label}:`);
    for (const item of items.slice(0, 5)) {
      lines.push(`- ${item.title}${item.summary ? ` — ${item.summary}` : ""} [${item.evidenceLevel}/${item.dataOrigin}]`);
    }
  };
  section("Подтверждённые боли", context.pains);
  section("Потребности", context.needs);
  section("Частые вопросы", context.questions);
  section("Контентные пробелы", context.gaps);
  section("Актуальные темы/запросы", context.queries.slice(0, 5));
  section("Сезонность", context.seasonality.slice(0, 3));
  section("Рекомендации", context.recommendations.slice(0, 5));
  if (context.limitations.length > 0) {
    lines.push("Ограничения:");
    for (const limitation of context.limitations) lines.push(`- ${limitation}`);
  }
  return lines.join("\n");
}
