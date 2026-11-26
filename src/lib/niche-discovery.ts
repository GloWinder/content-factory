import { prisma } from "@/lib/db";
import { slugify } from "@/lib/format";

export type NicheCandidate = {
  name: string;
  description: string | null;
  audience: string | null;
  region: string | null;
  language: string;
  productId: string | null;
  contentGoal: string | null;
  seedKeywords: string | null;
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
 * Собирает кандидатов ниш из реальных данных проекта: кластеры ключевых слов,
 * боли, продукты и конкуренты. Ничего не выдумывает про спрос: если частотности
 * нет, demandEvidence остаётся null, а источник — тем, откуда взято.
 */
export async function discoverNicheCandidates(projectId: string): Promise<NicheCandidate[]> {
  const [clusters, pains, products, competitors] = await Promise.all([
    prisma.keywordCluster.findMany({
      where: { projectId },
      include: {
        keywords: {
          select: { phrase: true, frequency: true },
          orderBy: { frequency: "desc" },
          take: 5,
        },
      },
      orderBy: { createdAt: "asc" },
      take: 20,
    }),
    prisma.painPoint.findMany({
      where: { projectId, excluded: false, mergedIntoId: null },
      select: { title: true, description: true, segment: true },
      orderBy: [{ severity: "desc" }, { title: "asc" }],
      take: 15,
    }),
    prisma.product.findMany({
      where: { projectId },
      select: { id: true, name: true, description: true },
      orderBy: { name: "asc" },
    }),
    prisma.competitor.findMany({
      where: { projectId },
      select: { name: true, description: true },
      orderBy: { name: "asc" },
      take: 10,
    }),
  ]);

  const candidates: NicheCandidate[] = [];

  for (const cluster of clusters) {
    const top = cluster.keywords.filter((keyword) => keyword.phrase?.trim());
    if (top.length === 0) continue;
    const hasFrequency = top.some((keyword) => keyword.frequency !== null);
    const topPhrase = top[0].phrase;
    const maxFrequency = Math.max(...top.map((keyword) => keyword.frequency ?? 0));
    candidates.push({
      name: cluster.name,
      description: cluster.description ?? `Кластер запросов: ${top.map((k) => k.phrase).join(", ")}`,
      audience: null,
      region: null,
      language: "ru-RU",
      productId: null,
      contentGoal: null,
      seedKeywords: top.map((keyword) => keyword.phrase).join("\n"),
      source: hasFrequency ? "WORDSTAT" : "MODEL_HYPOTHESIS",
      demandEvidence: hasFrequency
        ? `Частотность ведущего запроса «${topPhrase}»: ${maxFrequency > 0 ? maxFrequency : "нет данных"}`
        : null,
      freshnessEvidence: null,
      score: null,
      explanation: `Ниша сформирована из кластера «${cluster.name}». Спрос — по данным Wordstat; если частотность отсутствует, спрос не оценивался.`,
    });
  }

  for (const pain of pains) {
    candidates.push({
      name: pain.title,
      description: pain.description ?? null,
      audience: pain.segment ?? null,
      region: null,
      language: "ru-RU",
      productId: null,
      contentGoal: null,
      seedKeywords: null,
      source: "AUDIENCE",
      demandEvidence: null,
      freshnessEvidence: null,
      score: null,
      explanation: "Ниша сформирована из подтверждённой боли аудитории. Спрос отдельно не оценивался.",
    });
  }

  for (const product of products) {
    candidates.push({
      name: product.name,
      description: product.description ?? null,
      audience: null,
      region: null,
      language: "ru-RU",
      productId: product.id,
      contentGoal: null,
      seedKeywords: null,
      source: "PRODUCT",
      demandEvidence: null,
      freshnessEvidence: null,
      score: null,
      explanation: "Ниша привязана к продукту. Спрос по контентным запросам не оценивался.",
    });
  }

  for (const competitor of competitors) {
    candidates.push({
      name: competitor.name,
      description: competitor.description ?? null,
      audience: null,
      region: null,
      language: "ru-RU",
      productId: null,
      contentGoal: null,
      seedKeywords: null,
      source: "COMPETITOR",
      demandEvidence: null,
      freshnessEvidence: null,
      score: null,
      explanation: "Ниша из поля конкурента. Спрос не оценивался — это ориентир, а не подтверждение спроса.",
    });
  }

  return candidates;
}

export async function findSemanticDuplicate(
  projectId: string,
  name: string,
  ignoreId?: string,
) {
  const normalized = normalizeName(name);
  const existing = await prisma.niche.findMany({
    where: { projectId, ...(ignoreId ? { id: { not: ignoreId } } : {}), status: { not: "ARCHIVED" } },
    select: { id: true, name: true, slug: true },
  });
  const exact = existing.find((niche) => normalizeName(niche.name) === normalized);
  if (exact) return { kind: "exact" as const, niche: exact };
  const close = existing.find((niche) => {
    const other = normalizeName(niche.name);
    return other.includes(normalized) || normalized.includes(other);
  });
  if (close && (normalized.length >= 4 || close.name.length >= 4)) {
    return { kind: "possible" as const, niche: close };
  }
  return null;
}

export function normalizeSeedKeywords(value: string): string[] {
  return value
    .split(/[\n,;]+/)
    .map((item) => item.replace(/^[-*•\d.\s]+/, "").trim())
    .filter(Boolean);
}

export function slugKey(name: string): string {
  return slugify(name) || `niche-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}