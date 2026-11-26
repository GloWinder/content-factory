export type ResearchFindingLike = {
  id: string;
  blockKey: string;
  title: string;
  summary?: string | null;
  evidenceLevel: string;
  dataOrigin: string;
  usefulFor?: string | null;
  payload?: string | null;
};

export type SummaryItem = {
  id: string;
  title: string;
  evidenceLevel: string;
  dataOrigin: string;
  sourceFindingIds: string[];
  usefulFor: string | null;
};

export type DecisionSummary = {
  productService: string;
  audience: string;
  region: string;
  queries: SummaryItem[];
  pains: SummaryItem[];
  needs: SummaryItem[];
  competitorApproaches: SummaryItem[];
  gaps: SummaryItem[];
  usedFindingIds: string[];
};

const HUMAN_LABELS: Record<string, string> = {
  FOUND: "Подтверждено",
  INFERRED: "Аналитический вывод",
  EXPERT: "Экспертная гипотеза",
  UNKNOWN: "Нужно проверить",
  DEMO_ONLY: "Демонстрационные данные",
  PARTIAL: "Исследование завершено частично",
};

export function researchHumanLabel(value: string) {
  return HUMAN_LABELS[value] ?? value;
}

export function isImportantFinding(findingId: string, usedFindingIds: string[]) {
  return usedFindingIds.includes(findingId);
}

function toItem(finding: ResearchFindingLike): SummaryItem {
  return {
    id: finding.id,
    title: finding.title,
    evidenceLevel: finding.evidenceLevel,
    dataOrigin: finding.dataOrigin,
    sourceFindingIds: [finding.id],
    usefulFor: finding.usefulFor ?? null,
  };
}

function first(items: ResearchFindingLike[], count = 5) {
  return items.slice(0, count).map(toItem);
}

export function buildResearchDecisionSummary(input: {
  productService: string;
  targetAudience: string;
  region: string;
  findings: ResearchFindingLike[];
}): DecisionSummary {
  const byBlock = (key: string) => input.findings.filter((finding) => finding.blockKey === key);
  const queries = first(byBlock("wordstat"));
  const pains = first(byBlock("pains"));
  const needs = first(byBlock("needs"));
  const competitorApproaches = first([...byBlock("competitors"), ...byBlock("solutions")], 4);
  const gaps = first(byBlock("gaps"));
  return {
    productService: input.productService,
    audience: input.targetAudience,
    region: input.region,
    queries,
    pains,
    needs,
    competitorApproaches,
    gaps,
    usedFindingIds: [...queries, ...pains, ...needs, ...competitorApproaches, ...gaps]
      .flatMap((item) => item.sourceFindingIds),
  };
}

export function buildTopicRecommendations(
  summary: DecisionSummary,
  options: { channel: string; primaryGoal: string },
) {
  const gaps = summary.gaps.length ? summary.gaps : summary.competitorApproaches;
  const needs = summary.needs.length ? summary.needs : summary.queries;
  const painBasis: SummaryItem[] = [...summary.pains];
  for (const gap of gaps) {
    if (painBasis.length >= 3) break;
    painBasis.push({
      id: gap.id,
      title: `Пробел: ${gap.title}`,
      evidenceLevel: gap.evidenceLevel,
      dataOrigin: gap.dataOrigin,
      sourceFindingIds: gap.sourceFindingIds,
      usefulFor: gap.usefulFor,
    });
  }
  return painBasis.slice(0, 5).map((pain, index) => {
    const need = needs[index % needs.length];
    const gap = gaps[index % gaps.length];
    const quick = /20|30|минут/i.test(need?.title ?? "");
    const title = `${pain.title}: ${quick ? "быстрый практический разбор" : "практический разбор по шагам"}`;
    const evidence = pain.evidenceLevel === "FOUND" ? "HIGH" : pain.evidenceLevel === "UNKNOWN" ? "LOW" : "MEDIUM";
    return {
      id: `research-topic-${index + 1}`,
      title,
      audience: summary.audience,
      pain: pain.title,
      need: need?.title ?? "Понять следующий шаг",
      reason: `Боль «${pain.title}» подтверждена демонстрационной находкой; потребность «${need?.title ?? "понять следующий шаг"}» и пробел «${gap?.title ?? "нет данных"}» делают тему полезной.`,
      gap: gap?.title ?? "Пробел требует проверки по реальным источникам",
      basisFindingIds: [pain.id, need?.id, gap?.id].filter((value): value is string => Boolean(value)),
      format: options.primaryGoal === "SEARCH_TRAFFIC" ? "SEO-статья" : options.channel === "DZEN" ? "Практический разбор" : "Пошаговое руководство",
      channel: options.channel,
      channelFit: options.channel,
      confidence: evidence,
      unknowns: ["Реальные источники не запрашивались", "Спрос отдельно не подтверждён"],
      evidenceStatus: summary.usedFindingIds.length ? "FIXTURE" : "UNKNOWN",
      userCreated: false,
    };
  });
}
