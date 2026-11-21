import { prisma } from "@/lib/db";
import { BRAND_FIELD_KEYS, type BrandFieldKey } from "@/lib/brand-profile";
import type { KnowledgeBundleInput } from "@/lib/validation";

export type ImportStats = {
  projectId: string;
  projectCreated: boolean;
  channels: number;
  research: number;
  directions: number;
  topics: number;
  articles: number;
};

function clean(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export async function importKnowledge(input: KnowledgeBundleInput): Promise<ImportStats> {
  const existing = await prisma.project.findUnique({
    where: { slug: input.project.slug },
    select: { id: true },
  });

  return prisma.$transaction(
    async (tx) => {
      let projectId: string;
      const projectCreated = !existing;

      if (existing) {
        projectId = existing.id;
        await tx.project.update({
          where: { id: projectId },
          data: {
            name: input.project.name,
            description: clean(input.project.description),
            mission: clean(input.project.mission),
            siteUrl: clean(input.project.siteUrl),
            defaultLocale: input.project.defaultLocale || "ru-RU",
          },
        });
      } else {
        const created = await tx.project.create({
          data: {
            name: input.project.name,
            slug: input.project.slug,
            description: clean(input.project.description),
            mission: clean(input.project.mission),
            siteUrl: clean(input.project.siteUrl),
            defaultLocale: input.project.defaultLocale || "ru-RU",
          },
        });
        projectId = created.id;
      }

      // Бренд: обновляем только переданные поля, остальные не трогаем.
      const brandData: Partial<Record<BrandFieldKey, string | null>> = {};
      for (const key of BRAND_FIELD_KEYS) {
        const value = input.brand?.[key];
        if (typeof value === "string") brandData[key] = clean(value);
      }

      const profile = await tx.brandProfile.upsert({
        where: { projectId },
        create: {
          projectId,
          siteUrl: clean(input.project.siteUrl),
          ...brandData,
        },
        update: brandData,
      });

      if (clean(input.project.siteUrl) && input.brand?.siteUrl === undefined) {
        await tx.brandProfile.update({
          where: { projectId },
          data: { siteUrl: clean(input.project.siteUrl) },
        });
      }

      await tx.brandProfile.update({
        where: { projectId },
        data: {
          completedSteps: JSON.stringify(
            BRAND_FIELD_KEYS.filter((key) => Boolean((profile[key] ?? brandData[key])?.trim())),
          ),
        },
      });

      const channelIds = new Map<string, string>();
      for (const channel of input.channels) {
        const saved = await tx.channel.upsert({
          where: { projectId_name: { projectId, name: channel.name } },
          create: {
            projectId,
            name: channel.name,
            type: channel.type,
            url: clean(channel.url),
            platform: clean(channel.platform),
            description: clean(channel.description),
            audience: clean(channel.audience),
            status: channel.status,
            priority: channel.priority,
          },
          update: {
            type: channel.type,
            url: clean(channel.url),
            platform: clean(channel.platform),
            description: clean(channel.description),
            audience: clean(channel.audience),
            status: channel.status,
            priority: channel.priority,
          },
        });
        channelIds.set(saved.name, saved.id);
      }

      let researchCount = 0;
      for (const run of input.research) {
        const found = await tx.researchRun.findFirst({
          where: { projectId, name: run.name },
          select: { id: true },
        });

        const savedRun = found
          ? await tx.researchRun.update({
              where: { id: found.id },
              data: {
                goal: clean(run.goal),
                region: run.region,
                status: run.status,
                source: run.source,
                notes: clean(run.notes),
              },
            })
          : await tx.researchRun.create({
              data: {
                projectId,
                name: run.name,
                goal: clean(run.goal),
                region: run.region,
                status: run.status,
                source: run.source,
                notes: clean(run.notes),
              },
            });
        researchCount += 1;

        const clusterIds = new Map<string, string>();
        for (const cluster of run.clusters) {
          const saved = await tx.keywordCluster.upsert({
            where: { researchRunId_name: { researchRunId: savedRun.id, name: cluster.name } },
            create: {
              projectId,
              researchRunId: savedRun.id,
              name: cluster.name,
              intent: clean(cluster.intent),
            },
            update: { intent: clean(cluster.intent) },
          });
          clusterIds.set(saved.name, saved.id);
        }

        for (const keyword of run.keywords) {
          const clusterId = keyword.clusterName ? clusterIds.get(keyword.clusterName) ?? null : null;
          await tx.keyword.upsert({
            where: {
              researchRunId_phrase_region: {
                researchRunId: savedRun.id,
                phrase: keyword.phrase,
                region: keyword.region,
              },
            },
            create: {
              projectId,
              researchRunId: savedRun.id,
              clusterId,
              phrase: keyword.phrase,
              normalized: keyword.phrase.toLowerCase().trim(),
              frequency: keyword.frequency ?? null,
              broadFrequency: keyword.broadFrequency ?? null,
              region: keyword.region,
              intent: clean(keyword.intent),
              priority: keyword.priority,
              status: keyword.status,
            },
            update: {
              clusterId: clusterId ?? undefined,
              frequency: keyword.frequency ?? undefined,
              broadFrequency: keyword.broadFrequency ?? undefined,
              intent: clean(keyword.intent),
              priority: keyword.priority,
              status: keyword.status,
            },
          });
        }

        for (const seed of run.seedQueries) {
          await tx.seedQuery.upsert({
            where: { researchRunId_query: { researchRunId: savedRun.id, query: seed.query } },
            create: {
              researchRunId: savedRun.id,
              query: seed.query,
              region: seed.region,
              status: seed.status,
              resultCount: seed.resultCount ?? null,
            },
            update: {
              region: seed.region,
              status: seed.status,
              resultCount: seed.resultCount ?? null,
            },
          });
        }

        const painIds = new Map<string, string>();
        for (const pain of run.pains) {
          const foundPain = await tx.painPoint.findFirst({
            where: { projectId, title: pain.title },
            select: { id: true },
          });
          const savedPain = foundPain
            ? await tx.painPoint.update({
                where: { id: foundPain.id },
                data: {
                  researchRunId: savedRun.id,
                  description: clean(pain.description),
                  severity: pain.severity,
                  frequency: pain.frequency ?? null,
                  status: pain.status,
                },
              })
            : await tx.painPoint.create({
                data: {
                  projectId,
                  researchRunId: savedRun.id,
                  title: pain.title,
                  description: clean(pain.description),
                  severity: pain.severity,
                  frequency: pain.frequency ?? null,
                  status: pain.status,
                },
              });
          painIds.set(pain.title, savedPain.id);
        }

        for (const need of run.needs) {
          const foundNeed = await tx.audienceNeed.findFirst({
            where: { projectId, title: need.title },
            select: { id: true },
          });
          if (foundNeed) {
            await tx.audienceNeed.update({
              where: { id: foundNeed.id },
              data: {
                researchRunId: savedRun.id,
                description: clean(need.description),
                priority: need.priority,
                status: need.status,
              },
            });
          } else {
            await tx.audienceNeed.create({
              data: {
                projectId,
                researchRunId: savedRun.id,
                title: need.title,
                description: clean(need.description),
                priority: need.priority,
                status: need.status,
              },
            });
          }
        }

        for (const solution of run.competitorSolutions) {
          const competitor = await tx.competitor.upsert({
            where: { projectId_name: { projectId, name: solution.competitorName } },
            create: { projectId, name: solution.competitorName },
            update: {},
          });
          const painId = solution.painTitle ? painIds.get(solution.painTitle) ?? null : null;
          const foundSolution = await tx.competitorSolution.findFirst({
            where: { projectId, title: solution.title },
            select: { id: true },
          });
          if (foundSolution) {
            await tx.competitorSolution.update({
              where: { id: foundSolution.id },
              data: {
                competitorId: competitor.id,
                painPointId: painId,
                researchRunId: savedRun.id,
                description: clean(solution.description),
                url: clean(solution.url),
                format: clean(solution.format),
                effectiveness: solution.effectiveness ?? null,
              },
            });
          } else {
            await tx.competitorSolution.create({
              data: {
                projectId,
                competitorId: competitor.id,
                painPointId: painId,
                researchRunId: savedRun.id,
                title: solution.title,
                description: clean(solution.description),
                url: clean(solution.url),
                format: clean(solution.format),
                effectiveness: solution.effectiveness ?? null,
              },
            });
          }
        }

        for (const gap of run.gaps) {
          const competitorId = gap.competitorName
            ? (
                await tx.competitor.upsert({
                  where: { projectId_name: { projectId, name: gap.competitorName } },
                  create: { projectId, name: gap.competitorName },
                  update: {},
                })
              ).id
            : null;
          const keywordId = gap.keywordPhrase
            ? (
                await tx.keyword.findFirst({
                  where: { projectId, phrase: gap.keywordPhrase },
                  select: { id: true },
                })
              )?.id ?? null
            : null;

          const foundGap = await tx.contentGap.findFirst({
            where: { projectId, title: gap.title },
            select: { id: true },
          });
          if (foundGap) {
            await tx.contentGap.update({
              where: { id: foundGap.id },
              data: {
                researchRunId: savedRun.id,
                keywordId,
                competitorId,
                description: clean(gap.description),
                opportunity: clean(gap.opportunity),
                priority: gap.priority,
                status: gap.status,
              },
            });
          } else {
            await tx.contentGap.create({
              data: {
                projectId,
                researchRunId: savedRun.id,
                keywordId,
                competitorId,
                title: gap.title,
                description: clean(gap.description),
                opportunity: clean(gap.opportunity),
                priority: gap.priority,
                status: gap.status,
              },
            });
          }
        }
      }

      const directionIds = new Map<string, string>();
      for (const direction of input.directions) {
        const saved = await tx.direction.upsert({
          where: { projectId_slug: { projectId, slug: direction.slug } },
          create: {
            projectId,
            name: direction.name,
            slug: direction.slug,
            description: clean(direction.description),
            targetAudience: clean(direction.targetAudience),
            goal: clean(direction.goal),
            priority: direction.priority,
            status: direction.status,
          },
          update: {
            name: direction.name,
            description: clean(direction.description),
            targetAudience: clean(direction.targetAudience),
            goal: clean(direction.goal),
            priority: direction.priority,
            status: direction.status,
          },
        });
        directionIds.set(saved.slug, saved.id);
      }

      const topicIds = new Map<string, string>();
      for (const topic of input.topics) {
        const directionId = topic.directionSlug
          ? directionIds.get(topic.directionSlug) ?? null
          : null;
        const channelId = topic.channelName ? channelIds.get(topic.channelName) ?? null : null;
        const saved = await tx.topic.upsert({
          where: { projectId_slug: { projectId, slug: topic.slug } },
          create: {
            projectId,
            directionId,
            channelId,
            title: topic.title,
            slug: topic.slug,
            angle: clean(topic.angle),
            targetQuery: clean(topic.targetQuery),
            intent: clean(topic.intent),
            priority: topic.priority,
            status: topic.status,
          },
          update: {
            directionId,
            channelId,
            title: topic.title,
            angle: clean(topic.angle),
            targetQuery: clean(topic.targetQuery),
            intent: clean(topic.intent),
            priority: topic.priority,
            status: topic.status,
          },
        });
        topicIds.set(saved.slug, saved.id);
      }

      let articleCount = 0;
      for (const article of input.articles) {
        const topicId = article.topicSlug ? topicIds.get(article.topicSlug) ?? null : null;
        const channelId = article.channelName ? channelIds.get(article.channelName) ?? null : null;
        const saved = await tx.article.upsert({
          where: { projectId_slug: { projectId, slug: article.slug } },
          create: {
            projectId,
            topicId,
            channelId,
            title: article.title,
            slug: article.slug,
            excerpt: clean(article.excerpt),
            markdown: article.markdown,
            status: article.status,
            author: clean(article.author),
            editor: clean(article.editor),
            seoTitle: clean(article.seoTitle),
            seoDescription: clean(article.seoDescription),
          },
          update: {
            topicId,
            channelId,
            title: article.title,
            excerpt: clean(article.excerpt),
            markdown: article.markdown,
            status: article.status,
            author: clean(article.author),
            editor: clean(article.editor),
            seoTitle: clean(article.seoTitle),
            seoDescription: clean(article.seoDescription),
          },
        });

        const versionCount = await tx.articleVersion.count({ where: { articleId: saved.id } });
        if (versionCount === 0) {
          await tx.articleVersion.create({
            data: {
              articleId: saved.id,
              version: 1,
              title: saved.title,
              markdown: saved.markdown,
              status: saved.status,
              changeNote: "Импорт базы знаний",
            },
          });
        }
        articleCount += 1;
      }

      return {
        projectId,
        projectCreated,
        channels: input.channels.length,
        research: researchCount,
        directions: input.directions.length,
        topics: input.topics.length,
        articles: articleCount,
      };
    },
    { timeout: 30_000 },
  );
}
