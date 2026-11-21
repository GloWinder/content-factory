"use server";

import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import {
  actionFail,
  actionOk,
  formToObject,
  parseWith,
  runAction,
  type ActionState,
} from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { uniqueDirectionSlug, uniqueTopicSlug } from "@/lib/slugs";
import { cleanQueries, normalizeQuery, suggestComplexity, findTopicConflict } from "@/lib/topics";
import { suggestTopicFormat } from "@/lib/topic-formats";
import { initialTopicScoreValues } from "@/lib/topic-score";
import {
  directionDecisionSchema,
  directionGenerateTopicsSchema,
  directionRejectSchema,
  directionSchema,
  directionSplitSchema,
  directionTopicsSchema,
} from "@/lib/validation";

function revalidateDirections() {
  revalidatePath("/directions");
  revalidatePath("/topics");
  revalidatePath("/articles");
  revalidatePath("/opportunities");
  revalidatePath("/");
}

async function directionData(projectId: string, parsed: {
  productId?: string;
  mainPainId?: string;
  mainNeedId?: string;
  targetAudience?: string;
  targetSegment?: string;
  funnelStage: string;
  commercialLink?: string;
  expertise?: string;
  formats?: string;
  recommendedMaterials: number;
  evidence?: string;
  assumptions?: string;
}) {
  if (parsed.productId) {
    const product = await prisma.product.findFirst({
      where: { id: parsed.productId, projectId },
      select: { id: true },
    });
    if (!product) return null;
  }
  if (parsed.mainPainId) {
    const pain = await prisma.painPoint.findFirst({
      where: { id: parsed.mainPainId, projectId },
      select: { id: true },
    });
    if (!pain) return null;
  }
  if (parsed.mainNeedId) {
    const need = await prisma.audienceNeed.findFirst({
      where: { id: parsed.mainNeedId, projectId },
      select: { id: true },
    });
    if (!need) return null;
  }
  return {
    productId: parsed.productId ?? null,
    mainPainId: parsed.mainPainId ?? null,
    mainNeedId: parsed.mainNeedId ?? null,
    targetAudience: parsed.targetAudience ?? parsed.targetSegment ?? null,
    targetSegment: parsed.targetSegment ?? parsed.targetAudience ?? null,
    funnelStage: parsed.funnelStage,
    commercialLink: parsed.commercialLink ?? null,
    expertise: parsed.expertise ?? null,
    formats: parsed.formats ?? null,
    recommendedMaterials: parsed.recommendedMaterials,
    evidence: parsed.evidence ?? null,
    assumptions: parsed.assumptions ?? null,
  };
}

export async function createDirectionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("direction.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(directionSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const data = await directionData(project.id, parsed.data);
    if (!data) return actionFail("Продукт, боль или потребность не найдены.");

    const slug = parsed.data.slug
      ? await uniqueDirectionSlug(project.id, parsed.data.slug)
      : await uniqueDirectionSlug(project.id, parsed.data.name);
    const clusterIds = formData.getAll("clusterIds").map(String).filter(Boolean);

    const direction = await prisma.$transaction(async (tx) => {
      const created = await tx.direction.create({
        data: {
          projectId: project.id,
          ...data,
          name: parsed.data.name,
          slug,
          description: parsed.data.description ?? null,
          goal: parsed.data.goal ?? null,
          priority: parsed.data.priority,
          status: "draft",
          testRunId: project.activeTestRunId ?? null,
        },
      });
      if (clusterIds.length > 0) {
        await tx.directionCluster.createMany({
          data: clusterIds.map((clusterId) => ({ directionId: created.id, clusterId })),
        });
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "direction.create",
        entityType: "direction",
        entityId: created.id,
        summary: `Создано направление-кандидат «${created.name}»`,
      });
      return created;
    });

    revalidateDirections();
    return actionOk(`Направление «${direction.name}» создано как кандидат. Утвердите его перед темами.`);
  });
}

export async function updateDirectionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("direction.update", async () => {
    const project = await getDefaultProject();
    const directionId = String(formData.get("directionId") ?? "");
    const parsed = parseWith(directionSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const direction = await prisma.direction.findFirst({
      where: { id: directionId, projectId: project.id },
    });
    if (!direction) return actionFail("Направление не найдено.");
    if (direction.status === "merged") return actionFail("Объединённое направление нельзя редактировать.");

    const data = await directionData(project.id, parsed.data);
    if (!data) return actionFail("Продукт, боль или потребность не найдены.");

    const clusterIds = formData.getAll("clusterIds").map(String).filter(Boolean);

    await prisma.$transaction(async (tx) => {
      await tx.direction.update({
        where: { id: direction.id },
        data: {
          ...data,
          name: parsed.data.name,
          description: parsed.data.description ?? null,
          goal: parsed.data.goal ?? null,
          priority: parsed.data.priority,
        },
      });
      await tx.directionCluster.deleteMany({ where: { directionId: direction.id } });
      if (clusterIds.length > 0) {
        await tx.directionCluster.createMany({
          data: clusterIds.map((clusterId) => ({ directionId: direction.id, clusterId })),
        });
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "direction.update",
        entityType: "direction",
        entityId: direction.id,
        summary: `Обновлено направление «${parsed.data.name}»`,
      });
    });

    revalidateDirections();
    return actionOk("Направление обновлено.");
  });
}

export async function approveDirectionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("direction.approve", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(directionDecisionSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const direction = await prisma.direction.findFirst({
      where: { id: parsed.data.directionId, projectId: project.id },
    });
    if (!direction) return actionFail("Направление не найдено.");
    if (direction.status === "merged") return actionFail("Объединённое направление нельзя утвердить.");

    await prisma.$transaction(async (tx) => {
      await tx.direction.update({
        where: { id: direction.id },
        data: {
          status: "approved",
          approvedAt: new Date(),
          approvedBy: "local-user",
          rejectionReason: null,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "direction.approve",
        entityType: "direction",
        entityId: direction.id,
        summary: `Направление утверждено: «${direction.name}»`,
        details: { note: parsed.data.note ?? null },
      });
    });

    revalidateDirections();
    return actionOk("Направление утверждено. Теперь можно создавать темы и статьи.");
  });
}

export async function rejectDirectionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("direction.reject", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(directionRejectSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const direction = await prisma.direction.findFirst({
      where: { id: parsed.data.directionId, projectId: project.id },
    });
    if (!direction) return actionFail("Направление не найдено.");

    await prisma.$transaction(async (tx) => {
      await tx.direction.update({
        where: { id: direction.id },
        data: { status: "rejected", rejectionReason: parsed.data.reason, approvedAt: null },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "direction.reject",
        entityType: "direction",
        entityId: direction.id,
        summary: `Направление отклонено: «${direction.name}»`,
        details: { reason: parsed.data.reason },
      });
    });

    revalidateDirections();
    return actionOk("Направление отклонено. Статьи по нему создавать нельзя.");
  });
}

export async function mergeDirectionsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("direction.merge", async () => {
    const project = await getDefaultProject();
    const primaryId = String(formData.get("primaryId") ?? "");
    const secondaryIds = formData
      .getAll("secondaryIds")
      .map(String)
      .filter((id) => id && id !== primaryId);
    if (!primaryId) return actionFail("Выберите основное направление.");
    if (secondaryIds.length === 0) return actionFail("Выберите направления для объединения.");

    const primary = await prisma.direction.findFirst({
      where: { id: primaryId, projectId: project.id },
    });
    if (!primary) return actionFail("Основное направление не найдено.");

    const secondaries = await prisma.direction.findMany({
      where: { id: { in: secondaryIds }, projectId: project.id },
      include: { clusters: true },
    });
    if (secondaries.length === 0) return actionFail("Направления для объединения не найдены.");

    await prisma.$transaction(async (tx) => {
      for (const direction of secondaries) {
        await tx.direction.update({
          where: { id: direction.id },
          data: { status: "merged", mergedIntoId: primary.id },
        });
        await tx.topic.updateMany({
          where: { directionId: direction.id },
          data: { directionId: primary.id },
        });
        for (const link of direction.clusters) {
          await tx.directionCluster.upsert({
            where: {
              directionId_clusterId: {
                directionId: primary.id,
                clusterId: link.clusterId,
              },
            },
            create: { directionId: primary.id, clusterId: link.clusterId },
            update: {},
          });
        }
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "direction.merge",
        entityType: "direction",
        entityId: primary.id,
        summary: `Объединено направлений: ${secondaries.length} в «${primary.name}»`,
        details: { secondaryIds },
      });
    });

    revalidateDirections();
    return actionOk(`Объединено направлений: ${secondaries.length}.`);
  });
}

export async function splitDirectionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("direction.split", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(directionSplitSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const direction = await prisma.direction.findFirst({
      where: { id: parsed.data.directionId, projectId: project.id },
      include: { clusters: true },
    });
    if (!direction) return actionFail("Направление не найдено.");
    if (parsed.data.mainPainId) {
      const pain = await prisma.painPoint.findFirst({
        where: { id: parsed.data.mainPainId, projectId: project.id },
      });
      if (!pain) return actionFail("Боль не найдена.");
    }
    if (parsed.data.mainNeedId) {
      const need = await prisma.audienceNeed.findFirst({
        where: { id: parsed.data.mainNeedId, projectId: project.id },
      });
      if (!need) return actionFail("Потребность не найдена.");
    }

    const slug = await uniqueDirectionSlug(project.id, parsed.data.name);
    const created = await prisma.$transaction(async (tx) => {
      const child = await tx.direction.create({
        data: {
          projectId: project.id,
          productId: direction.productId,
          mainPainId: parsed.data.mainPainId ?? direction.mainPainId,
          mainNeedId: parsed.data.mainNeedId ?? direction.mainNeedId,
          name: parsed.data.name,
          slug,
          description: direction.description,
          targetAudience: parsed.data.targetSegment ?? direction.targetAudience,
          targetSegment: parsed.data.targetSegment ?? direction.targetSegment,
          funnelStage: direction.funnelStage,
          goal: direction.goal,
          commercialLink: direction.commercialLink,
          expertise: direction.expertise,
          formats: direction.formats,
          recommendedMaterials: direction.recommendedMaterials,
          evidence: direction.evidence,
          assumptions: direction.assumptions,
          priority: parsed.data.priority,
          status: "draft",
          splitFromId: direction.id,
        },
      });
      if (direction.clusters.length > 0) {
        await tx.directionCluster.createMany({
          data: direction.clusters.map((link) => ({
            directionId: child.id,
            clusterId: link.clusterId,
          })),
        });
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "direction.split",
        entityType: "direction",
        entityId: child.id,
        summary: `Направление «${direction.name}» разделено: «${child.name}»`,
      });
      return child;
    });

    revalidateDirections();
    return actionOk(`Создано направление-кандидат «${created.name}».`);
  });
}

export async function requestDirectionResearchAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("direction.research", async () => {
    const project = await getDefaultProject();
    const directionId = String(formData.get("directionId") ?? "");
    const note = String(formData.get("note") ?? "").trim() || null;
    const direction = await prisma.direction.findFirst({
      where: { id: directionId, projectId: project.id },
    });
    if (!direction) return actionFail("Направление не найдено.");

    const job = await prisma.$transaction(async (tx) => {
      const created = await tx.job.create({
        data: {
          projectId: project.id,
          type: "research.direction",
          status: "queued",
          title: `Дополнительное исследование направления: ${direction.name}`,
          testRunId: project.activeTestRunId ?? null,
          payload: JSON.stringify({
            directionId: direction.id,
            name: direction.name,
            segment: direction.targetSegment ?? direction.targetAudience,
            mainPainId: direction.mainPainId,
            mainNeedId: direction.mainNeedId,
            note,
          }),
        },
      });
      await tx.direction.update({
        where: { id: direction.id },
        data: { researchRequestedAt: new Date() },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "direction.research.request",
        entityType: "job",
        entityId: created.id,
        summary: `Запрошено исследование направления «${direction.name}»`,
      });
      return created;
    });

    revalidateDirections();
    return actionOk(`Задание создано: ${job.title}.`);
  });
}

export async function createTopicsFromDirectionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("direction.topics.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(directionTopicsSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const direction = await prisma.direction.findFirst({
      where: { id: parsed.data.directionId, projectId: project.id },
      include: {
        mainPain: { include: { solutions: { include: { competitor: { select: { name: true } } } } } },
        mainNeed: true,
        clusters: {
          include: {
            cluster: {
              include: {
                keywords: {
                  select: { phrase: true, frequency: true },
                  orderBy: { frequency: "desc" },
                },
              },
            },
          },
        },
      },
    });
    if (!direction) return actionFail("Направление не найдено.");
    if (direction.status !== "approved") {
      return actionFail("Создавать темы можно только по утверждённому направлению.");
    }
    if (parsed.data.channelId) {
      const channel = await prisma.channel.findFirst({
        where: { id: parsed.data.channelId, projectId: project.id },
      });
      if (!channel) return actionFail("Канал не найден.");
    }

    const titles = parsed.data.titles
      .split("\n")
      .map((line) => line.replace(/^[-*•\d.\s]+/, "").trim())
      .filter(Boolean)
      .slice(0, 20);
    if (titles.length === 0) return actionFail("Укажите хотя бы одну тему.");

    const queryPool = [
      ...new Map(
        direction.clusters
          .flatMap((link) => link.cluster.keywords)
          .filter((keyword) => keyword.phrase?.trim())
          .map((keyword) => [keyword.phrase.toLowerCase().trim(), keyword]),
      ).values(),
    ];

    const angle =
      direction.mainPain?.description ??
      direction.mainNeed?.title ??
      direction.description ??
      null;
    const competitorSolutions = direction.mainPain?.solutions.length
      ? direction.mainPain.solutions
          .map((solution) => `${solution.competitor.name}: ${solution.title}`)
          .join("; ")
      : null;

    const created = await prisma.$transaction(async (tx) => {
      let count = 0;
      let skipped = 0;
      for (const title of titles) {
        const query = queryPool.shift();
        if (!query) {
          skipped += 1;
          continue;
        }
        const conflict = await findTopicConflict(project.id, query.phrase);
        if (conflict) {
          skipped += 1;
          continue;
        }
        const slug = await uniqueTopicSlug(project.id, title);
        await tx.topic.create({
          data: {
            projectId: project.id,
            directionId: direction.id,
            channelId: parsed.data.channelId ?? null,
            title,
            slug,
            angle,
            targetQuery: query.phrase,
            frequency: query.frequency ?? null,
            segment: direction.targetSegment ?? direction.targetAudience,
            painId: direction.mainPainId,
            needId: direction.mainNeedId,
            productId: direction.productId,
            competitorSolutions,
            gap: direction.assumptions,
            format: parsed.data.format,
            expertInfo: direction.expertise,
            complexity: 3,
            intent: direction.mainPain?.searchIntent ?? null,
            priority: parsed.data.priority,
            status: "idea",
            testRunId: project.activeTestRunId ?? null,
          },
        });
        count += 1;
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "direction.topics.create",
        entityType: "direction",
        entityId: direction.id,
        summary: `Создано тем из направления «${direction.name}»: ${count}, пропущено: ${skipped}`,
      });
      return { count, skipped };
    });

    revalidateDirections();
    return actionOk(
      `Создано тем: ${created.count}. Пропущено: ${created.skipped} (нет свободного запроса или каннибализация).`,
    );
  });
}

export async function generateTopicsFromDirectionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("direction.topics.generate", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(directionGenerateTopicsSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const direction = await prisma.direction.findFirst({
      where: { id: parsed.data.directionId, projectId: project.id },
      include: {
        mainPain: {
          include: { solutions: { include: { competitor: { select: { name: true } } } } },
        },
        mainNeed: true,
        clusters: {
          include: {
            cluster: {
              include: {
                keywords: { orderBy: [{ frequency: "desc" }, { phrase: "asc" }] },
              },
            },
          },
        },
      },
    });
    if (!direction) return actionFail("Направление не найдено.");
    if (direction.status !== "approved") {
      return actionFail("Собирать темы можно только по утверждённому направлению.");
    }
    if (parsed.data.channelId) {
      const channel = await prisma.channel.findFirst({
        where: { id: parsed.data.channelId, projectId: project.id },
      });
      if (!channel) return actionFail("Канал не найден.");
    }

    const takenTopics = await prisma.topic.findMany({
      where: { projectId: project.id, targetQuery: { not: null }, status: { not: "archived" } },
      select: { targetQuery: true },
    });
    const takenQueries = new Set(
      takenTopics
        .map((topic) => topic.targetQuery)
        .filter((value): value is string => Boolean(value))
        .map(normalizeQuery),
    );

    const existingTopics = await prisma.topic.findMany({
      where: {
        projectId: project.id,
        keywordClusterId: { in: direction.clusters.map((link) => link.clusterId) },
        status: { not: "archived" },
      },
      select: { title: true, keywordClusterId: true },
      take: 200,
    });
    const existingByCluster = new Map<string, string[]>();
    for (const existing of existingTopics) {
      if (!existing.keywordClusterId) continue;
      const list = existingByCluster.get(existing.keywordClusterId) ?? [];
      list.push(existing.title);
      existingByCluster.set(existing.keywordClusterId, list);
    }

    const competitorSolutions = direction.mainPain?.solutions.length
      ? direction.mainPain.solutions
          .map((solution) => `${solution.competitor.name}: ${solution.title}`)
          .join("; ")
      : null;

    const angle =
      direction.mainPain?.possibleMaterial ??
      direction.mainPain?.description ??
      direction.expertise ??
      direction.description ??
      null;

    const segment = direction.targetSegment ?? direction.targetAudience ?? null;

    const candidates: Array<{
      title: string;
      keywordClusterId: string;
      targetQuery: string;
      additionalQueries: string;
      frequency: number | null;
      region: string;
      intent: string | null;
      format: string;
      complexity: number;
      slug: string;
      existingMaterialNote: string;
    }> = [];
    const usedTitles = new Set<string>();
    let skipped = 0;

    for (const link of direction.clusters) {
      if (candidates.length >= parsed.data.limit) break;

      const phrases = cleanQueries(
        link.cluster.keywords
          .filter((keyword) => !["excluded", "junk", "rejected"].includes(keyword.status))
          .map((keyword) => keyword.phrase)
          .filter((phrase) => !takenQueries.has(normalizeQuery(phrase))),
      );
      if (phrases.length === 0) {
        skipped += 1;
        continue;
      }

      const primary = link.cluster.keywords.find(
        (keyword) => normalizeQuery(keyword.phrase) === normalizeQuery(phrases[0]),
      );
      const additional = phrases.slice(1, 7).join("\n");
      const intent =
        primary?.intent ?? link.cluster.intent ?? direction.mainPain?.searchIntent ?? null;
      const format = suggestTopicFormat({
        query: phrases[0],
        intent,
      });
      const baseTitle = phrases[0].charAt(0).toUpperCase() + phrases[0].slice(1);
      let title = baseTitle;
      let suffix = 2;
      while (usedTitles.has(title.toLowerCase())) {
        title = `${baseTitle} (${suffix})`;
        suffix += 1;
      }
      usedTitles.add(title.toLowerCase());

      candidates.push({
        title,
        keywordClusterId: link.clusterId,
        targetQuery: phrases[0],
        additionalQueries: additional,
        frequency: primary?.frequency ?? null,
        region: primary?.region ?? "Россия",
        intent,
        format,
        complexity: suggestComplexity(format),
        slug: await uniqueTopicSlug(project.id, title),
        existingMaterialNote: existingByCluster.get(link.clusterId)?.length
          ? `В кластере уже есть темы: ${existingByCluster.get(link.clusterId)!.join("; ")}`
          : "Существующих тем в кластере не найдено",
      });
      takenQueries.add(normalizeQuery(phrases[0]));
    }

    if (candidates.length === 0) {
      return actionFail(
        "Не удалось собрать темы: в кластерах нет свободных запросов после очистки и проверки каннибализации.",
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      for (const candidate of candidates) {
        const initialScores = initialTopicScoreValues({
          frequency: candidate.frequency,
          hasProduct: Boolean(direction.productId),
          hasPain: Boolean(direction.mainPainId),
          hasNeed: Boolean(direction.mainNeedId),
          hasExpertise: Boolean(direction.expertise),
          hasCompetitorWeakness: Boolean(competitorSolutions),
          hasGap: Boolean(direction.assumptions),
          commercialIntent: ["commercial", "transactional"].includes(candidate.intent ?? ""),
          hasAngle: Boolean(angle),
        });
        await tx.topic.create({
          data: {
            projectId: project.id,
            directionId: direction.id,
            channelId: parsed.data.channelId ?? null,
            keywordClusterId: candidate.keywordClusterId,
            painId: direction.mainPainId,
            needId: direction.mainNeedId,
            productId: direction.productId,
            title: candidate.title,
            slug: candidate.slug,
            angle,
            targetQuery: candidate.targetQuery,
            additionalQueries: candidate.additionalQueries || null,
            frequency: candidate.frequency,
            region: candidate.region,
            segment,
            competitorSolutions,
            gap: direction.assumptions,
            format: candidate.format,
            expertInfo: direction.expertise,
            complexity: candidate.complexity,
            cannibalizationNote: "Проверено при сборке: основной запрос свободен",
            existingMaterialNote: candidate.existingMaterialNote,
            intent: candidate.intent,
            scoreDemand: initialScores.demand,
            scorePain: initialScores.pain,
            scoreNeed: initialScores.need,
            scoreProduct: initialScores.product,
            scoreExpertise: initialScores.expertise,
            scoreCompetitorWeakness: initialScores.competitorWeakness,
            scoreGap: initialScores.gap,
            scoreCommercial: initialScores.commercial,
            scoreUniqueness: initialScores.uniqueness,
            priority: direction.priority,
            status: "idea",
            testRunId: project.activeTestRunId ?? null,
          },
        });
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "direction.topics.generate",
        entityType: "direction",
        entityId: direction.id,
        summary: `Собрано тем из кластеров «${direction.name}»: ${candidates.length}, пропущено кластеров: ${skipped}`,
      });
      return candidates.length;
    });

    revalidateDirections();
    return actionOk(
      `Собрано тем: ${created}. Пропущено кластеров: ${skipped}. Проверьте формат и угол перед брифом.`,
    );
  });
}
