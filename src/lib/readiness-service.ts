import { getCmsSettings } from "@/lib/cms/settings";
import { prisma } from "@/lib/db";
import { evaluateBriefReadiness } from "@/lib/brief-readiness";
import {
  evaluateArticleReadiness,
  evaluatePublicationReadiness,
  type ReadinessResult,
} from "@/lib/readiness";
import { getCriticReadinessSnapshot } from "@/lib/content-critic-service";

export async function getArticleReadiness(articleId: string, projectId: string) {
  const [project, article] = await Promise.all([
    prisma.project.findUnique({ where: { id: projectId }, select: { environment: true } }),
    prisma.article.findFirst({
      where: { id: articleId, projectId },
      include: {
        brief: {
          include: {
            expertAnswers: true,
            topic: {
              include: {
                direction: true,
                pain: { include: { solutions: { select: { id: true } } } },
                need: true,
              },
            },
          },
        },
        comments: { where: { status: "open" }, select: { id: true } },
        images: {
          select: { status: true, productionReady: true, sourceType: true },
        },
      },
    }),
  ]);
  if (!project || !article) return null;

  const brief = article.brief;
  const briefReadiness = brief
    ? evaluateBriefReadiness({
        direction: brief.topic.direction,
        topic: brief.topic,
        pain: brief.topic.pain,
        need: brief.topic.need,
        brief,
      })
    : null;

  const criticSnapshot = await getCriticReadinessSnapshot(articleId, projectId);

  const readiness = evaluateArticleReadiness({
    environment: project.environment,
    article,
    hasBrief: Boolean(brief),
    briefReady: briefReadiness?.ok ?? false,
    expertDataKind: brief?.expertDataKind ?? "NONE",
    openComments: article.comments.length,
    images: article.images,
    criticRequired: criticSnapshot.required,
    critic: criticSnapshot.report
      ? {
          reportId: criticSnapshot.report.id,
          status: criticSnapshot.report.status,
          completeness: criticSnapshot.report.completeness,
          overallVerdict: criticSnapshot.report.overallVerdict,
          outdated: criticSnapshot.report.outdated,
          openCritical: criticSnapshot.report.openCritical,
          openHigh: criticSnapshot.report.openHigh,
          acceptedWithoutNote: criticSnapshot.report.acceptedWithoutNote,
          reportVersionId: criticSnapshot.report.articleVersionId,
        }
      : null,
  });

  return {
    article,
    briefReadiness,
    readiness,
    environment: project.environment,
    critic: criticSnapshot.report,
  };
}

export async function refreshArticleReadiness(articleId: string, projectId: string) {
  const result = await getArticleReadiness(articleId, projectId);
  if (!result) return null;
  await prisma.article.update({
    where: { id: articleId },
    data: {
      productionReady: result.readiness.productionReady,
      readinessJson: JSON.stringify(result.readiness.checks),
    },
  });
  return result.readiness;
}

export async function getPublicationReadiness(publicationId: string, projectId: string) {
  const publication = await prisma.publication.findFirst({
    where: { id: publicationId, projectId },
    include: {
      article: {
        select: {
          id: true,
          status: true,
          productionReady: true,
          testRunId: true,
        },
      },
    },
  });
  if (!publication) return null;

  const articleReadiness = await getArticleReadiness(publication.article.id, projectId);
  if (!articleReadiness) return null;
  const settings = await getCmsSettings(projectId);
  const readiness: ReadinessResult = evaluatePublicationReadiness({
    environment: articleReadiness.environment,
    publication,
    article: publication.article,
    articleReadiness: articleReadiness.readiness,
    cmsConfigured: settings.wordpress.connected,
    publishConfirmationRequired: settings.publishConfirmationRequired,
  });

  return {
    publication,
    articleReadiness: articleReadiness.readiness,
    readiness,
    environment: articleReadiness.environment,
  };
}

export async function refreshPublicationReadiness(
  publicationId: string,
  projectId: string,
) {
  const result = await getPublicationReadiness(publicationId, projectId);
  if (!result) return null;
  await prisma.publication.update({
    where: { id: publicationId },
    data: {
      productionReady: result.readiness.productionReady,
      readinessJson: JSON.stringify(result.readiness.checks),
    },
  });
  return result.readiness;
}
