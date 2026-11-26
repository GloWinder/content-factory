import { prisma } from "@/lib/db";
import { slugify } from "@/lib/format";
import { initialTopicScoreValues } from "@/lib/topic-score";

export type TopicCandidate = {
  title: string;
  slug: string;
  angle: string | null;
  directionId: string | null;
  keywordClusterId: string | null;
  painId: string | null;
  needId: string | null;
  productId: string | null;
  targetQuery: string | null;
  additionalQueries: string | null;
  frequency: number | null;
  region: string | null;
  segment: string | null;
  intent: string | null;
  competitorSolutions: string | null;
  gap: string | null;
  format: string;
  expertInfo: string | null;
  complexity: number;
  scoreDemand: number;
  scorePain: number;
  scoreNeed: number;
  scoreProduct: number;
  scoreExpertise: number;
  scoreCompetitorWeakness: number;
  scoreGap: number;
  scoreCommercial: number;
  scoreUniqueness: number;
  priority: number;
  source: string;
  demandEvidence: string | null;
  serpEvidence: string | null;
  competitorEvidence: string | null;
  gapEvidence: string | null;
  explanation: string | null;
};

function normalizeName(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

export function mapScores(scores: {
  demand: number;
  pain: number;
  need: number;
  product: number;
  expertise: number;
  competitorWeakness: number;
  gap: number;
  commercial: number;
  uniqueness: number;
}) {
  return {
    scoreDemand: scores.demand,
    scorePain: scores.pain,
    scoreNeed: scores.need,
    scoreProduct: scores.product,
    scoreExpertise: scores.expertise,
    scoreCompetitorWeakness: scores.competitorWeakness,
    scoreGap: scores.gap,
    scoreCommercial: scores.commercial,
    scoreUniqueness: scores.uniqueness,
  };
}

/**
 * Собирает кандидатов тем из реальных данных проекта:
 * направления, ниши, кластеры, боли, потребности, продукты, конкуренты.
 * Ничего не выдумывает про спрос: если подтверждения нет,
 * источник — MODEL_HYPOTHESIS, а спрос не приравнивается к популярности.
 */
export async function discoverTopicCandidates(
  projectId: string,
): Promise<TopicCandidate[]> {
  const [
    directions,
    niches,
    pains,
    needs,
    products,
    competitors,
    clusters,
  ] = await Promise.all([
    prisma.direction.findMany({
      where: { projectId, status: "approved" },
      select: {
        id: true,
        name: true,
        description: true,
        targetSegment: true,
        targetAudience: true,
        mainPainId: true,
        mainNeedId: true,
        productId: true,
        nicheId: true,
        expertise: true,
        assumptions: true,
        priority: true,
      },
      orderBy: { createdAt: "asc" },
      take: 20,
    }),
    prisma.niche.findMany({
      where: { projectId, status: { not: "ARCHIVED" } },
      select: { id: true, name: true, audience: true },
      orderBy: { createdAt: "asc" },
      take: 20,
    }),
    prisma.painPoint.findMany({
      where: { projectId, excluded: false, mergedIntoId: null },
      select: { id: true, title: true, description: true, segment: true },
      orderBy: [{ severity: "desc" }, { title: "asc" }],
      take: 15,
    }),
    prisma.audienceNeed.findMany({
      where: { projectId },
      select: { id: true, title: true, description: true, priority: true },
      orderBy: [{ priority: "desc" }, { title: "asc" }],
      take: 15,
    }),
    prisma.product.findMany({
      where: { projectId },
      select: { id: true, name: true, description: true },
      orderBy: { name: "asc" },
    }),
    prisma.competitor.findMany({
      where: { projectId },
      select: { id: true, name: true, description: true },
      orderBy: { name: "asc" },
      take: 10,
    }),
    prisma.keywordCluster.findMany({
      where: { projectId },
      select: { id: true, name: true, description: true, intent: true },
      orderBy: { createdAt: "asc" },
      take: 20,
    }),
  ]);

  const candidates: TopicCandidate[] = [];

  for (const direction of directions) {
    const hasProduct = Boolean(direction.productId);
    const hasPain = Boolean(direction.mainPainId);
    const hasNeed = Boolean(direction.mainNeedId);
    const hasExpertise = Boolean(direction.expertise);
    const hasCompetitorWeakness = false;
    const hasGap = Boolean(direction.assumptions);
    const scores = initialTopicScoreValues({
      frequency: null,
      hasProduct,
      hasPain,
      hasNeed,
      hasExpertise,
      hasCompetitorWeakness,
      hasGap,
      commercialIntent: false,
      hasAngle: Boolean(direction.description),
    });

    candidates.push({
      title: `Тема из направления "${direction.name}"`,
      slug: slugify(`topic-direction-${direction.name}`) || `topic-${Date.now()}`,
      angle: direction.description ?? null,
      directionId: direction.id,
      keywordClusterId: null,
      painId: direction.mainPainId ?? null,
      needId: direction.mainNeedId ?? null,
      productId: direction.productId ?? null,
      targetQuery: null,
      additionalQueries: null,
      frequency: null,
      region: null,
      segment: direction.targetSegment ?? direction.targetAudience ?? null,
      intent: null,
      competitorSolutions: null,
      gap: direction.assumptions ?? null,
      format: "article",
      expertInfo: direction.expertise ?? null,
      complexity: 3,
      ...mapScores(scores),
      priority: direction.priority ?? 3,
      source: "DIRECTION",
      demandEvidence: null,
      serpEvidence: null,
      competitorEvidence: null,
      gapEvidence: direction.assumptions ?? null,
      explanation:
        "Тема сформулирована из утверждённого направления. Спрос отдельно не оценивался.",
    });
  }

  for (const niche of niches) {
    const scores = initialTopicScoreValues({
      frequency: null,
      hasProduct: false,
      hasPain: false,
      hasNeed: false,
      hasExpertise: false,
      hasCompetitorWeakness: false,
      hasGap: false,
      commercialIntent: false,
      hasAngle: false,
    });

    candidates.push({
      title: `Тема по нише "${niche.name}"`,
      slug: slugify(`topic-niche-${niche.name}`) || `topic-${Date.now()}`,
      angle: null,
      directionId: null,
      keywordClusterId: null,
      painId: null,
      needId: null,
      productId: null,
      targetQuery: null,
      additionalQueries: null,
      frequency: null,
      region: null,
      segment: niche.audience ?? null,
      intent: null,
      competitorSolutions: null,
      gap: null,
      format: "article",
      expertInfo: null,
      complexity: 3,
      ...mapScores(scores),
      priority: 3,
      source: "NICHE",
      demandEvidence: null,
      serpEvidence: null,
      competitorEvidence: null,
      gapEvidence: null,
      explanation:
        "Тема сформулирована из ниши. Спрос отдельно не оценивался.",
    });
  }

  for (const pain of pains) {
    const scores = initialTopicScoreValues({
      frequency: null,
      hasProduct: false,
      hasPain: true,
      hasNeed: false,
      hasExpertise: false,
      hasCompetitorWeakness: false,
      hasGap: false,
      commercialIntent: false,
      hasAngle: false,
    });

    candidates.push({
      title: `Тема по боли "${pain.title}"`,
      slug: slugify(`topic-pain-${pain.title}`) || `topic-${Date.now()}`,
      angle: pain.description ?? null,
      directionId: null,
      keywordClusterId: null,
      painId: pain.id,
      needId: null,
      productId: null,
      targetQuery: null,
      additionalQueries: null,
      frequency: null,
      region: null,
      segment: pain.segment ?? null,
      intent: null,
      competitorSolutions: null,
      gap: null,
      format: "article",
      expertInfo: null,
      complexity: 3,
      ...mapScores(scores),
      priority: 3,
      source: "PAIN",
      demandEvidence: null,
      serpEvidence: null,
      competitorEvidence: null,
      gapEvidence: null,
      explanation:
        "Тема сформулирована из подтверждённой боли аудитории. Спрос отдельно не оценивался.",
    });
  }

  for (const need of needs) {
    const scores = initialTopicScoreValues({
      frequency: null,
      hasProduct: false,
      hasPain: false,
      hasNeed: true,
      hasExpertise: false,
      hasCompetitorWeakness: false,
      hasGap: false,
      commercialIntent: false,
      hasAngle: false,
    });

    candidates.push({
      title: `Тема по потребности "${need.title}"`,
      slug: slugify(`topic-need-${need.title}`) || `topic-${Date.now()}`,
      angle: need.description ?? null,
      directionId: null,
      keywordClusterId: null,
      painId: null,
      needId: need.id,
      productId: null,
      targetQuery: null,
      additionalQueries: null,
      frequency: null,
      region: null,
      segment: null,
      intent: null,
      competitorSolutions: null,
      gap: null,
      format: "article",
      expertInfo: null,
      complexity: 3,
      ...mapScores(scores),
      priority: need.priority ?? 3,
      source: "NEED",
      demandEvidence: null,
      serpEvidence: null,
      competitorEvidence: null,
      gapEvidence: null,
      explanation:
        "Тема сформулирована из подтверждённой потребности аудитории. Спрос отдельно не оценивался.",
    });
  }

  for (const product of products) {
    const scores = initialTopicScoreValues({
      frequency: null,
      hasProduct: true,
      hasPain: false,
      hasNeed: false,
      hasExpertise: false,
      hasCompetitorWeakness: false,
      hasGap: false,
      commercialIntent: true,
      hasAngle: false,
    });

    candidates.push({
      title: `Тема по продукту "${product.name}"`,
      slug: slugify(`topic-product-${product.name}`) || `topic-${Date.now()}`,
      angle: product.description ?? null,
      directionId: null,
      keywordClusterId: null,
      painId: null,
      needId: null,
      productId: product.id,
      targetQuery: null,
      additionalQueries: null,
      frequency: null,
      region: null,
      segment: null,
      intent: null,
      competitorSolutions: null,
      gap: null,
      format: "article",
      expertInfo: null,
      complexity: 3,
      ...mapScores(scores),
      priority: 3,
      source: "PRODUCT",
      demandEvidence: null,
      serpEvidence: null,
      competitorEvidence: null,
      gapEvidence: null,
      explanation:
        "Тема привязана к продукту. Спрос по контентным запросам не оценивался.",
    });
  }

  for (const competitor of competitors) {
    const scores = initialTopicScoreValues({
      frequency: null,
      hasProduct: false,
      hasPain: false,
      hasNeed: false,
      hasExpertise: false,
      hasCompetitorWeakness: true,
      hasGap: false,
      commercialIntent: true,
      hasAngle: false,
    });

    candidates.push({
      title: `Тема по конкуренту "${competitor.name}"`,
      slug: slugify(`topic-competitor-${competitor.name}`) || `topic-${Date.now()}`,
      angle: competitor.description ?? null,
      directionId: null,
      keywordClusterId: null,
      painId: null,
      needId: null,
      productId: null,
      targetQuery: null,
      additionalQueries: null,
      frequency: null,
      region: null,
      segment: null,
      intent: null,
      competitorSolutions: null,
      gap: null,
      format: "article",
      expertInfo: null,
      complexity: 3,
      ...mapScores(scores),
      priority: 3,
      source: "COMPETITOR",
      demandEvidence: null,
      serpEvidence: null,
      competitorEvidence: null,
      gapEvidence: null,
      explanation:
        "Тема из поля конкурента. Спрос не оценивался — это ориентир, а не подтверждениеpopularности.",
    });
  }

  for (const cluster of clusters) {
    const scores = initialTopicScoreValues({
      frequency: null,
      hasProduct: false,
      hasPain: false,
      hasNeed: false,
      hasExpertise: Boolean(cluster.intent),
      hasCompetitorWeakness: false,
      hasGap: false,
      commercialIntent: false,
      hasAngle: Boolean(cluster.description),
    });

    candidates.push({
      title: `Тема по кластеру "${cluster.name}"`,
      slug: slugify(`topic-cluster-${cluster.name}`) || `topic-${Date.now()}`,
      angle: cluster.description ?? null,
      directionId: null,
      keywordClusterId: cluster.id,
      painId: null,
      needId: null,
      productId: null,
      targetQuery: null,
      additionalQueries: null,
      frequency: null,
      region: null,
      segment: null,
      intent: cluster.intent ?? null,
      competitorSolutions: null,
      gap: null,
      format: "article",
      expertInfo: null,
      complexity: 3,
      ...mapScores(scores),
      priority: 3,
      source: "CLUSTER",
      demandEvidence: null,
      serpEvidence: null,
      competitorEvidence: null,
      gapEvidence: null,
      explanation:
        "Тема сформулирована из кластера ключевых запросов. Спрос отдельно не оценивался.",
    });
  }

  return candidates;
}

export async function findSemanticDuplicateTopic(
  projectId: string,
  title: string,
  ignoreId?: string,
) {
  const normalized = normalizeName(title);
  const existing = await prisma.topic.findMany({
    where: {
      projectId,
      ...(ignoreId ? { id: { not: ignoreId } } : {}),
      status: { not: "archived" },
    },
    select: { id: true, title: true, slug: true },
  });
  const exact = existing.find(
    (topic) => normalizeName(topic.title) === normalized,
  );
  if (exact) return { kind: "exact" as const, topic: exact };
  const close = existing.find((topic) => {
    const other = normalizeName(topic.title);
    return other.includes(normalized) || normalized.includes(other);
  });
  if (close && (normalized.length >= 4 || close.title.length >= 4)) {
    return { kind: "possible" as const, topic: close };
  }
  return null;
}
