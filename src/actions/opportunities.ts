"use server";

import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import { actionFail, actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { uniqueDirectionSlug, uniqueTopicSlug } from "@/lib/slugs";
import { findTopicConflict } from "@/lib/topics";
import { initialTopicScoreValues } from "@/lib/topic-score";
import {
  opportunityCardSchema,
  opportunityCommentSchema,
  opportunityDirectionSchema,
  opportunityExcludeSchema,
  opportunityResearchSchema,
  opportunitySplitSchema,
  opportunityTopicSchema,
} from "@/lib/validation";

function revalidateMatrix() {
  revalidatePath("/opportunities");
  revalidatePath("/research");
  revalidatePath("/market");
  revalidatePath("/topics");
  revalidatePath("/directions");
}

export async function createDirectionFromPainAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("opportunity.direction.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(opportunityDirectionSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const pain = await prisma.painPoint.findFirst({
      where: { id: parsed.data.painId, projectId: project.id },
    });
    if (!pain) return actionFail("Боль не найдена.");

    const slug = await uniqueDirectionSlug(project.id, parsed.data.name);
    const direction = await prisma.$transaction(async (tx) => {
      const created = await tx.direction.create({
        data: {
          projectId: project.id,
          name: parsed.data.name,
          slug,
          description: parsed.data.description ?? pain.context ?? pain.description ?? null,
          goal: parsed.data.goal ?? null,
          priority: parsed.data.priority,
          status: "draft",
          productId: pain.productId,
          mainPainId: pain.id,
          mainNeedId: pain.needId,
          targetSegment: pain.segment,
          targetAudience: pain.segment,
          expertise: pain.expertise,
          evidence: pain.evidenceLevel === "FOUND" ? pain.description : null,
          assumptions: pain.evidenceLevel === "INFERRED" ? pain.description : null,
          testRunId: project.activeTestRunId ?? null,
        },
      });
      await tx.painPoint.update({
        where: { id: pain.id },
        data: { directionId: created.id },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "opportunity.direction.create",
        entityType: "direction",
        entityId: created.id,
        summary: `Создано направление-кандидат «${created.name}» из боли «${pain.title}»`,
      });
      return created;
    });

    revalidateMatrix();
    return actionOk(`Направление «${direction.name}» создано.`);
  });
}

export async function createTopicFromPainAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("opportunity.topic.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(opportunityTopicSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const pain = await prisma.painPoint.findFirst({
      where: { id: parsed.data.painId, projectId: project.id },
      include: {
        keywords: { include: { keyword: { select: { phrase: true } } } },
      },
    });
    if (!pain) return actionFail("Боль не найдена.");

    if (parsed.data.directionId) {
      const direction = await prisma.direction.findFirst({
        where: { id: parsed.data.directionId, projectId: project.id },
      });
      if (!direction) return actionFail("Направление не найдено.");
      if (direction.status !== "approved") {
        return actionFail("Создавать темы можно только по утверждённому направлению.");
      }
    }
    if (parsed.data.channelId) {
      const channel = await prisma.channel.findFirst({
        where: { id: parsed.data.channelId, projectId: project.id },
      });
      if (!channel) return actionFail("Канал не найден.");
    }

    const slug = await uniqueTopicSlug(project.id, parsed.data.title);
    const targetQuery = pain.keywords[0]?.keyword.phrase ?? null;
    if (targetQuery) {
      const conflict = await findTopicConflict(project.id, targetQuery);
      if (conflict) {
        return actionFail(
          `Каннибализация: запрос «${targetQuery}» уже занят темой «${conflict.title}».`,
        );
      }
    }

    const initialScores = initialTopicScoreValues({
      frequency: pain.frequency,
      hasProduct: Boolean(pain.productId),
      hasPain: true,
      hasNeed: Boolean(pain.needId),
      hasExpertise: Boolean(pain.expertise),
      hasCompetitorWeakness: Boolean(pain.solutionWeaknesses),
      hasGap: Boolean(pain.openQuestions),
      commercialIntent: pain.searchIntent === "commercial",
      hasAngle: Boolean(pain.possibleMaterial ?? pain.description),
    });

    const topic = await prisma.$transaction(async (tx) => {
      const created = await tx.topic.create({
        data: {
          projectId: project.id,
          directionId: parsed.data.directionId ?? pain.directionId ?? null,
          channelId: parsed.data.channelId ?? null,
          title: parsed.data.title,
          slug,
          angle: pain.possibleMaterial ?? pain.description ?? pain.context ?? null,
          targetQuery,
          frequency: pain.frequency,
          segment: pain.segment,
          painId: pain.id,
          needId: pain.needId,
          productId: pain.productId,
          expertInfo: pain.expertise,
          format: "article",
          complexity: 3,
          intent: pain.searchIntent ?? null,
          scoreDemand: initialScores.demand,
          scorePain: initialScores.pain,
          scoreNeed: initialScores.need,
          scoreProduct: initialScores.product,
          scoreExpertise: initialScores.expertise,
          scoreCompetitorWeakness: initialScores.competitorWeakness,
          scoreGap: initialScores.gap,
          scoreCommercial: initialScores.commercial,
          scoreUniqueness: initialScores.uniqueness,
          priority: parsed.data.priority,
          status: "idea",
          testRunId: project.activeTestRunId ?? null,
        },
      });
      await tx.painPoint.update({
        where: { id: pain.id },
        data: {
          topicId: created.id,
          possibleMaterial: pain.possibleMaterial ?? created.title,
          directionId: created.directionId,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "opportunity.topic.create",
        entityType: "topic",
        entityId: created.id,
        summary: `Создана тема «${created.title}» из боли «${pain.title}»`,
      });
      return created;
    });

    revalidateMatrix();
    return actionOk(`Тема «${topic.title}» создана.`);
  });
}

export async function mergePainsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("opportunity.pains.merge", async () => {
    const project = await getDefaultProject();
    const primaryId = String(formData.get("primaryId") ?? "");
    const secondaryIds = formData
      .getAll("secondaryIds")
      .map(String)
      .filter((id) => id && id !== primaryId);
    if (!primaryId) return actionFail("Выберите основную боль.");
    if (secondaryIds.length === 0) return actionFail("Выберите боли для объединения.");

    const primary = await prisma.painPoint.findFirst({
      where: { id: primaryId, projectId: project.id },
    });
    if (!primary) return actionFail("Основная боль не найдена.");

    const secondaries = await prisma.painPoint.findMany({
      where: { id: { in: secondaryIds }, projectId: project.id },
      include: { keywords: true },
    });
    if (secondaries.length === 0) return actionFail("Боли для объединения не найдены.");

    await prisma.$transaction(async (tx) => {
      for (const pain of secondaries) {
        await tx.painPoint.update({
          where: { id: pain.id },
          data: { excluded: true, mergedIntoId: primary.id, exclusionReason: "Объединено" },
        });
        for (const link of pain.keywords) {
          await tx.painKeyword.upsert({
            where: { painId_keywordId: { painId: primary.id, keywordId: link.keywordId } },
            create: { painId: primary.id, keywordId: link.keywordId },
            update: {},
          });
        }
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "opportunity.pains.merge",
        entityType: "painPoint",
        entityId: primary.id,
        summary: `Объединено болей: ${secondaries.length} в «${primary.title}»`,
        details: { secondaryIds },
      });
    });

    revalidateMatrix();
    return actionOk(`Объединено болей: ${secondaries.length}. Основная: «${primary.title}».`);
  });
}

export async function splitPainAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("opportunity.pains.split", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(opportunitySplitSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const pain = await prisma.painPoint.findFirst({
      where: { id: parsed.data.painId, projectId: project.id },
      include: { keywords: true },
    });
    if (!pain) return actionFail("Боль не найдена.");

    const created = await prisma.$transaction(async (tx) => {
      const child = await tx.painPoint.create({
        data: {
          projectId: project.id,
          audienceId: pain.audienceId,
          researchRunId: pain.researchRunId,
          needId: pain.needId,
          productId: pain.productId,
          directionId: pain.directionId,
          segment: pain.segment,
          context: parsed.data.context ?? pain.context,
          cause: pain.cause,
          consequences: parsed.data.consequences ?? pain.consequences,
          searchIntent: pain.searchIntent,
          title: parsed.data.title,
          description: pain.description,
          possibleMaterial: parsed.data.possibleMaterial ?? pain.possibleMaterial,
          possibleOffer: pain.possibleOffer,
          severity: pain.severity,
          priority: pain.priority,
          evidenceLevel: "INFERRED",
          status: "draft",
          splitFromId: pain.id,
        },
      });
      if (pain.keywords.length > 0) {
        await tx.painKeyword.createMany({
          data: pain.keywords.map((link) => ({ painId: child.id, keywordId: link.keywordId })),
        });
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "opportunity.pains.split",
        entityType: "painPoint",
        entityId: child.id,
        summary: `Боль «${pain.title}» разделена: «${child.title}»`,
      });
      return child;
    });

    revalidateMatrix();
    return actionOk(`Создана новая боль «${created.title}» (INFERRED).`);
  });
}

export async function excludePainAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("opportunity.pains.exclude", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(opportunityExcludeSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const pain = await prisma.painPoint.findFirst({
      where: { id: parsed.data.painId, projectId: project.id },
    });
    if (!pain) return actionFail("Боль не найдена.");

    await prisma.$transaction(async (tx) => {
      await tx.painPoint.update({
        where: { id: pain.id },
        data: {
          excluded: parsed.data.excluded,
          exclusionReason: parsed.data.excluded
            ? parsed.data.reason ?? "Исключено вручную"
            : null,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "opportunity.pains.exclude",
        entityType: "painPoint",
        entityId: pain.id,
        summary: parsed.data.excluded
          ? `Боль исключена: «${pain.title}»`
          : `Боль возвращена: «${pain.title}»`,
        details: { reason: parsed.data.reason ?? null },
      });
    });

    revalidateMatrix();
    return actionOk(parsed.data.excluded ? "Боль исключена." : "Боль возвращена.");
  });
}

export async function requestPainResearchAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("opportunity.research.request", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(opportunityResearchSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const pain = await prisma.painPoint.findFirst({
      where: { id: parsed.data.painId, projectId: project.id },
    });
    if (!pain) return actionFail("Боль не найдена.");

    const job = await prisma.$transaction(async (tx) => {
      const created = await tx.job.create({
        data: {
          projectId: project.id,
          type: "research.request",
          status: "queued",
          title: `Дополнительное исследование: ${pain.title}`,
          testRunId: project.activeTestRunId ?? null,
          payload: JSON.stringify({
            painId: pain.id,
            title: pain.title,
            segment: pain.segment,
            context: pain.context,
            note: parsed.data.note ?? null,
          }),
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "opportunity.research.request",
        entityType: "job",
        entityId: created.id,
        summary: `Запрошено дополнительное исследование по боли «${pain.title}»`,
      });
      return created;
    });

    revalidateMatrix();
    revalidatePath("/jobs");
    return actionOk(`Задание создано: ${job.title}.`);
  });
}

export async function addPainCommentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("opportunity.pains.comment", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(opportunityCommentSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const pain = await prisma.painPoint.findFirst({
      where: { id: parsed.data.painId, projectId: project.id },
    });
    if (!pain) return actionFail("Боль не найдена.");

    await prisma.$transaction(async (tx) => {
      await tx.painPoint.update({
        where: { id: pain.id },
        data: { expertComment: parsed.data.comment, evidenceLevel: "EXPERT" },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "opportunity.pains.comment",
        entityType: "painPoint",
        entityId: pain.id,
        summary: `Добавлен экспертный комментарий к боли «${pain.title}»`,
      });
    });

    revalidateMatrix();
    return actionOk("Экспертный комментарий сохранён. Уровень подтверждения — EXPERT.");
  });
}

export async function updatePainCardAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("opportunity.pains.card", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(opportunityCardSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const pain = await prisma.painPoint.findFirst({
      where: { id: parsed.data.painId, projectId: project.id },
    });
    if (!pain) return actionFail("Боль не найдена.");

    await prisma.$transaction(async (tx) => {
      await tx.painPoint.update({
        where: { id: pain.id },
        data: {
          expertise: parsed.data.expertise ?? null,
          possibleMaterial: parsed.data.possibleMaterial ?? null,
          possibleOffer: parsed.data.possibleOffer ?? null,
          openQuestions: parsed.data.openQuestions ?? null,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "opportunity.pains.card",
        entityType: "painPoint",
        entityId: pain.id,
        summary: `Обновлена карточка боли «${pain.title}»`,
      });
    });

    revalidateMatrix();
    return actionOk("Карточка боли обновлена.");
  });
}
