import { prisma } from "@/lib/db";
import type { MarketSummary } from "@/lib/brand-profile";

export type MarketOverview = MarketSummary & {
  clusters: { name: string; keywords: number; frequency: number }[];
};

export async function getMarketOverview(projectId: string): Promise<MarketOverview> {
  const [keywords, pains, needs, competitors, gaps, runs, clusters] = await Promise.all([
    prisma.keyword.findMany({
      where: { projectId },
      include: { cluster: { select: { name: true } } },
      orderBy: [{ frequency: "desc" }, { phrase: "asc" }],
      take: 25,
    }),
    prisma.painPoint.findMany({
      where: { projectId },
      orderBy: [{ severity: "desc" }, { createdAt: "desc" }],
      take: 30,
    }),
    prisma.audienceNeed.findMany({
      where: { projectId },
      orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
      take: 30,
    }),
    prisma.competitor.findMany({
      where: { projectId },
      include: { solutions: { select: { title: true } } },
      orderBy: { createdAt: "asc" },
      take: 30,
    }),
    prisma.contentGap.findMany({
      where: { projectId },
      orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
      take: 30,
    }),
    prisma.researchRun.findMany({
      where: { projectId },
      include: { _count: { select: { keywords: true } } },
      orderBy: { updatedAt: "desc" },
      take: 12,
    }),
    prisma.keywordCluster.findMany({
      where: { projectId },
      include: {
        _count: { select: { keywords: true } },
        keywords: { select: { frequency: true } },
      },
      orderBy: { createdAt: "asc" },
      take: 30,
    }),
  ]);

  return {
    topKeywords: keywords.map((keyword) => ({
      phrase: keyword.phrase,
      frequency: keyword.frequency,
      cluster: keyword.cluster?.name ?? null,
    })),
    pains: pains.map((pain) => ({
      title: pain.title,
      severity: pain.severity,
      description: pain.description,
    })),
    needs: needs.map((need) => ({ title: need.title, priority: need.priority })),
    competitors: competitors.map((competitor) => ({
      name: competitor.name,
      strengths: competitor.strengths,
      weaknesses: competitor.weaknesses,
      solutions: competitor.solutions.map((solution) => solution.title),
    })),
    improvements: gaps.map((gap) => ({
      title: gap.title,
      opportunity: gap.opportunity,
      priority: gap.priority,
    })),
    runs: runs.map((run) => ({
      name: run.name,
      status: run.status,
      region: run.region,
      keywords: run._count.keywords,
    })),
    clusters: clusters.map((cluster) => ({
      name: cluster.name,
      keywords: cluster._count.keywords,
      frequency: cluster.keywords.reduce((sum, keyword) => sum + (keyword.frequency ?? 0), 0),
    })),
  };
}
