import { prisma } from "@/lib/db";
import { BRAND_FIELD_KEYS, type BrandFieldKey } from "@/lib/brand-profile";

export const KNOWLEDGE_FORMAT = "content-factory-knowledge";
export const KNOWLEDGE_VERSION = 1;

export async function exportKnowledge(projectId: string) {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new Error("Проект не найден.");

  const [profile, channels, research, directions, topics, articles] = await Promise.all([
    prisma.brandProfile.findUnique({ where: { projectId } }),
    prisma.channel.findMany({ where: { projectId }, orderBy: { createdAt: "asc" } }),
    prisma.researchRun.findMany({
      where: { projectId },
      orderBy: { createdAt: "asc" },
      include: {
        seedQueries: { orderBy: { createdAt: "asc" } },
        clusters: { orderBy: { createdAt: "asc" } },
        keywords: { orderBy: { phrase: "asc" }, include: { cluster: { select: { name: true } } } },
        painPoints: { orderBy: { createdAt: "asc" } },
        needs: { orderBy: { createdAt: "asc" } },
        competitorSolutions: {
          include: { competitor: { select: { name: true } }, painPoint: { select: { title: true } } },
        },
        gaps: {
          include: { competitor: { select: { name: true } }, keyword: { select: { phrase: true } } },
        },
      },
    }),
    prisma.direction.findMany({ where: { projectId }, orderBy: { createdAt: "asc" } }),
    prisma.topic.findMany({
      where: { projectId },
      orderBy: { createdAt: "asc" },
      include: { direction: { select: { slug: true } }, channel: { select: { name: true } } },
    }),
    prisma.article.findMany({
      where: { projectId },
      orderBy: { createdAt: "asc" },
      include: { topic: { select: { slug: true } }, channel: { select: { name: true } } },
    }),
  ]);

  const brand = Object.fromEntries(
    BRAND_FIELD_KEYS.map((key: BrandFieldKey) => [key, profile?.[key] ?? null]),
  );

  return {
    format: KNOWLEDGE_FORMAT,
    version: KNOWLEDGE_VERSION,
    exportedAt: new Date().toISOString(),
    project: {
      name: project.name,
      slug: project.slug,
      description: project.description,
      mission: project.mission,
      siteUrl: project.siteUrl,
      defaultLocale: project.defaultLocale,
    },
    brand,
    channels: channels.map((channel) => ({
      name: channel.name,
      type: channel.type,
      url: channel.url,
      platform: channel.platform,
      description: channel.description,
      audience: channel.audience,
      status: channel.status,
      priority: channel.priority,
    })),
    research: research.map((run) => ({
      name: run.name,
      goal: run.goal,
      region: run.region,
      status: run.status,
      source: run.source,
      notes: run.notes,
      seedQueries: run.seedQueries.map((seed) => ({
        query: seed.query,
        region: seed.region,
        status: seed.status,
        resultCount: seed.resultCount,
      })),
      clusters: run.clusters.map((cluster) => ({
        name: cluster.name,
        intent: cluster.intent,
      })),
      keywords: run.keywords.map((keyword) => ({
        phrase: keyword.phrase,
        frequency: keyword.frequency,
        broadFrequency: keyword.broadFrequency,
        region: keyword.region,
        intent: keyword.intent,
        priority: keyword.priority,
        status: keyword.status,
        clusterName: keyword.cluster?.name ?? null,
      })),
      pains: run.painPoints.map((pain) => ({
        title: pain.title,
        description: pain.description,
        severity: pain.severity,
        frequency: pain.frequency,
        status: pain.status,
      })),
      needs: run.needs.map((need) => ({
        title: need.title,
        description: need.description,
        priority: need.priority,
        status: need.status,
      })),
      competitorSolutions: run.competitorSolutions.map((solution) => ({
        title: solution.title,
        description: solution.description,
        url: solution.url,
        format: solution.format,
        effectiveness: solution.effectiveness,
        competitorName: solution.competitor.name,
        painTitle: solution.painPoint?.title ?? null,
      })),
      gaps: run.gaps.map((gap) => ({
        title: gap.title,
        description: gap.description,
        opportunity: gap.opportunity,
        priority: gap.priority,
        status: gap.status,
        competitorName: gap.competitor?.name ?? null,
        keywordPhrase: gap.keyword?.phrase ?? null,
      })),
    })),
    directions: directions.map((direction) => ({
      name: direction.name,
      slug: direction.slug,
      description: direction.description,
      targetAudience: direction.targetAudience,
      goal: direction.goal,
      priority: direction.priority,
      status: direction.status,
    })),
    topics: topics.map((topic) => ({
      title: topic.title,
      slug: topic.slug,
      angle: topic.angle,
      targetQuery: topic.targetQuery,
      intent: topic.intent,
      priority: topic.priority,
      status: topic.status,
      directionSlug: topic.direction?.slug ?? null,
      channelName: topic.channel?.name ?? null,
    })),
    articles: articles.map((article) => ({
      title: article.title,
      slug: article.slug,
      excerpt: article.excerpt,
      markdown: article.markdown,
      status: article.status,
      author: article.author,
      editor: article.editor,
      seoTitle: article.seoTitle,
      seoDescription: article.seoDescription,
      topicSlug: article.topic?.slug ?? null,
      channelName: article.channel?.name ?? null,
    })),
  };
}
