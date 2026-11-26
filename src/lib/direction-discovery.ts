import { prisma } from "@/lib/db";
import { slugify } from "@/lib/format";

export type DirectionCandidate = {
  name: string;
  slug: string;
  description: string | null;
  nicheId: string | null;
  productId: string | null;
  mainPainId: string | null;
  mainNeedId: string | null;
  targetAudience: string | null;
  targetSegment: string | null;
  funnelStage: string;
  goal: string | null;
  commercialLink: string | null;
  expertise: string | null;
  formats: string | null;
  recommendedMaterials: number;
  evidence: string | null;
  assumptions: string | null;
  source: string;
  demandEvidence: string | null;
  freshnessEvidence: string | null;
  score: number | null;
  explanation: string | null;
};

function normalizeName(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Собирает кандидатов направлений из реальных данных проекта:
 * ниши, боли, потребности, продукты, конкуренты, кластеры.
 * Ничего не выдумывает про спрос: если подтверждения нет,
 * источник — MODEL_HYPOTHESIS, а спрос не приравнивается к популярности.
 */
export async function discoverDirectionCandidates(
  projectId: string,
): Promise<DirectionCandidate[]> {
  const [
    niches,
    pains,
    needs,
    products,
    competitors,
    clusters,
  ] = await Promise.all([
    prisma.niche.findMany({
      where: { projectId, status: { not: "ARCHIVED" } },
      select: { id: true, name: true, description: true, audience: true },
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

  const candidates: DirectionCandidate[] = [];

  for (const niche of niches) {
    candidates.push({
      name: `Направление по нише "${niche.name}"`,
      slug: slugify(`direction-niche-${niche.name}`) || `direction-${Date.now()}`,
      description:
        niche.description ??
        `Направление, сформированное на основе ниши «${niche.name}».`,
      nicheId: niche.id,
      productId: null,
      mainPainId: null,
      mainNeedId: null,
      targetAudience: niche.audience ?? null,
      targetSegment: null,
      funnelStage: "consideration",
      goal: null,
      commercialLink: null,
      expertise: null,
      formats: null,
      recommendedMaterials: 3,
      evidence: null,
      assumptions: null,
      source: "NICHE",
      demandEvidence: null,
      freshnessEvidence: null,
      score: null,
      explanation:
        "Направление сформулировано из ниши. Спрос отдельно не оценивался — это ориентир, а не подтверждениеpopularности.",
    });
  }

  for (const pain of pains) {
    candidates.push({
      name: `Направление по боли "${pain.title}"`,
      slug: slugify(`direction-pain-${pain.title}`) || `direction-${Date.now()}`,
      description: pain.description ?? `Направление, сформированное из боли «${pain.title}».`,
      nicheId: null,
      productId: null,
      mainPainId: pain.id,
      mainNeedId: null,
      targetAudience: pain.segment ?? null,
      targetSegment: null,
      funnelStage: "consideration",
      goal: null,
      commercialLink: null,
      expertise: null,
      formats: null,
      recommendedMaterials: 3,
      evidence: null,
      assumptions: null,
      source: "PAIN",
      demandEvidence: null,
      freshnessEvidence: null,
      score: null,
      explanation:
        "Направление сформулировано из подтверждённой боли аудитории. Спрос отдельно не оценивался.",
    });
  }

  for (const need of needs) {
    candidates.push({
      name: `Направление по потребности "${need.title}"`,
      slug: slugify(`direction-need-${need.title}`) || `direction-${Date.now()}`,
      description:
        need.description ?? `Направление, сформированное из потребности «${need.title}».`,
      nicheId: null,
      productId: null,
      mainPainId: null,
      mainNeedId: need.id,
      targetAudience: null,
      targetSegment: null,
      funnelStage: "consideration",
      goal: null,
      commercialLink: null,
      expertise: null,
      formats: null,
      recommendedMaterials: 3,
      evidence: null,
      assumptions: null,
      source: "NEED",
      demandEvidence: null,
      freshnessEvidence: null,
      score: null,
      explanation:
        "Направление сформулировано из подтверждённой потребности аудитории. Спрос отдельно не оценивался.",
    });
  }

  for (const product of products) {
    candidates.push({
      name: `Направление по продукту "${product.name}"`,
      slug: slugify(`direction-product-${product.name}`) || `direction-${Date.now()}`,
      description:
        product.description ?? `Направление, привязанное к продукту «${product.name}».`,
      nicheId: null,
      productId: product.id,
      mainPainId: null,
      mainNeedId: null,
      targetAudience: null,
      targetSegment: null,
      funnelStage: "consideration",
      goal: null,
      commercialLink: null,
      expertise: null,
      formats: null,
      recommendedMaterials: 3,
      evidence: null,
      assumptions: null,
      source: "PRODUCT",
      demandEvidence: null,
      freshnessEvidence: null,
      score: null,
      explanation:
        "Направление привязано к продукту. Спрос по контентным запросам не оценивался.",
    });
  }

  for (const competitor of competitors) {
    candidates.push({
      name: `Направление по конкуренту "${competitor.name}"`,
      slug: slugify(`direction-competitor-${competitor.name}`) || `direction-${Date.now()}`,
      description:
        competitor.description ??
        `Направление, сформулированное на основе конкурента «${competitor.name}».`,
      nicheId: null,
      productId: null,
      mainPainId: null,
      mainNeedId: null,
      targetAudience: null,
      targetSegment: null,
      funnelStage: "consideration",
      goal: null,
      commercialLink: null,
      expertise: null,
      formats: null,
      recommendedMaterials: 3,
      evidence: null,
      assumptions: null,
      source: "COMPETITOR",
      demandEvidence: null,
      freshnessEvidence: null,
      score: null,
      explanation:
        "Направление из поля конкурента. Спрос не оценивался — это ориентир, а не подтверждениеpopularности.",
    });
  }

  for (const cluster of clusters) {
    candidates.push({
      name: `Направление по кластеру "${cluster.name}"`,
      slug: slugify(`direction-cluster-${cluster.name}`) || `direction-${Date.now()}`,
      description:
        cluster.description ?? `Направление, сформированное из кластера запросов «${cluster.name}».`,
      nicheId: null,
      productId: null,
      mainPainId: null,
      mainNeedId: null,
      targetAudience: null,
      targetSegment: null,
      funnelStage: "consideration",
      goal: null,
      commercialLink: null,
      expertise: cluster.intent ?? null,
      formats: null,
      recommendedMaterials: 3,
      evidence: null,
      assumptions: null,
      source: "CLUSTER",
      demandEvidence: null,
      freshnessEvidence: null,
      score: null,
      explanation:
        "Направление сформулировано из кластера ключевых запросов. Спрос отдельно не оценивался.",
    });
  }

  return candidates;
}

export async function findSemanticDuplicateDirection(
  projectId: string,
  name: string,
  ignoreId?: string,
) {
  const normalized = normalizeName(name);
  const existing = await prisma.direction.findMany({
    where: {
      projectId,
      ...(ignoreId ? { id: { not: ignoreId } } : {}),
      status: { not: "merged" },
    },
    select: { id: true, name: true, slug: true },
  });
  const exact = existing.find(
    (direction) => normalizeName(direction.name) === normalized,
  );
  if (exact) return { kind: "exact" as const, direction: exact };
  const close = existing.find((direction) => {
    const other = normalizeName(direction.name);
    return other.includes(normalized) || normalized.includes(other);
  });
  if (close && (normalized.length >= 4 || close.name.length >= 4)) {
    return { kind: "possible" as const, direction: close };
  }
  return null;
}
