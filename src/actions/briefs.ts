"use server";

import { revalidatePath } from "next/cache";
import { recordAudit, recordStatusChange } from "@/lib/audit";
import { actionFail, actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { evaluateBriefReadiness } from "@/lib/brief-readiness";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { BRIEF_STATUS_META } from "@/lib/statuses";
import {
  briefRefreshSchema,
  briefUpdateSchema,
  expertAnswerSchema,
} from "@/lib/validation";

function revalidateBrief(briefId: string, topicId: string) {
  revalidatePath("/topics");
  revalidatePath(`/topics/${topicId}`);
  revalidatePath(`/briefs/${briefId}`);
  revalidatePath("/articles");
}

export async function updateBriefAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("brief.update", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(briefUpdateSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const brief = await prisma.brief.findFirst({
      where: { id: parsed.data.briefId, projectId: project.id },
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
    });
    if (!brief) return actionFail("ТЗ не найдено.");

    const readiness = await prisma.$transaction(async (tx) => {
      await tx.brief.update({
        where: { id: brief.id },
        data: {
          title: parsed.data.title ?? null,
          segment: parsed.data.segment ?? null,
          readerSituation: parsed.data.readerSituation ?? null,
          pain: parsed.data.pain ?? null,
          need: parsed.data.need ?? null,
          searchIntent: parsed.data.searchIntent ?? null,
          expectedResult: parsed.data.expectedResult ?? null,
          mainQuery: parsed.data.mainQuery ?? null,
          additionalQueries: parsed.data.additionalQueries ?? null,
          competitorSolutions: parsed.data.competitorSolutions ?? null,
          competitorWeaknesses: parsed.data.competitorWeaknesses ?? null,
          informationGap: parsed.data.informationGap ?? null,
          uniqueAngle: parsed.data.uniqueAngle ?? null,
          metaTitle: parsed.data.metaTitle ?? null,
          metaDescription: parsed.data.metaDescription ?? null,
          h1: parsed.data.h1 ?? null,
          outline: parsed.data.outline ?? null,
          faq: parsed.data.faq ?? null,
          requiredSources: parsed.data.requiredSources ?? null,
          expertQuestions: parsed.data.expertQuestions ?? null,
          expertDataKind: parsed.data.expertDataKind,
          practicalMaterials: parsed.data.practicalMaterials ?? null,
          internalLinks: parsed.data.internalLinks ?? null,
          cta: parsed.data.cta ?? null,
          imagePlan: parsed.data.imagePlan ?? null,
          readinessCriteria: parsed.data.readinessCriteria ?? null,
          forbiddenClaims: parsed.data.forbiddenClaims ?? null,
        },
      });

      const questions = (parsed.data.expertQuestions ?? "")
        .split("\n")
        .map((question) => question.trim())
        .filter(Boolean);
      const existingQuestions = new Set(
        brief.expertAnswers.map((answer) => answer.question.trim()),
      );
      for (const question of questions) {
        if (!existingQuestions.has(question)) {
          await tx.expertAnswer.create({
            data: { briefId: brief.id, question, required: true, status: "pending" },
          });
        }
      }

      const answers = await tx.expertAnswer.findMany({
        where: { briefId: brief.id },
        orderBy: { createdAt: "asc" },
      });
      const next = evaluateBriefReadiness({
        direction: brief.topic.direction,
        topic: brief.topic,
        pain: brief.topic.pain,
        need: brief.topic.need,
        brief: { expertQuestions: parsed.data.expertQuestions ?? null, expertAnswers: answers },
      });

      await tx.brief.update({
        where: { id: brief.id },
        data: {
          status: next.status,
          readinessJson: JSON.stringify(next.checks),
          readyAt: next.ok ? brief.readyAt ?? new Date() : null,
        },
      });
      if (brief.status !== next.status) {
        await recordStatusChange(tx, {
          projectId: project.id,
          entityType: "brief",
          entityId: brief.id,
          fromStatus: brief.status,
          toStatus: next.status,
          note: "Пересчитана готовность ТЗ",
        });
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "brief.update",
        entityType: "brief",
        entityId: brief.id,
        summary: `Обновлено ТЗ темы «${brief.topic.title}»: ${next.status}`,
        details: { missing: next.missing },
      });
      return next;
    });

    revalidateBrief(brief.id, brief.topic.id);
    if (!readiness.ok) {
      return actionOk(
        `ТЗ сохранено. Статус: «${BRIEF_STATUS_META[readiness.status].label}». Не хватает: ${readiness.missing.join("; ")}.`,
      );
    }
    return actionOk("ТЗ сохранено и готово к написанию статьи.");
  });
}

export async function answerExpertQuestionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("brief.expert_answer", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(expertAnswerSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const answer = await prisma.expertAnswer.findFirst({
      where: {
        id: parsed.data.answerId,
        brief: { projectId: project.id },
      },
      include: {
        brief: {
          include: {
            topic: {
              include: {
                direction: true,
                pain: { include: { solutions: { select: { id: true } } } },
                need: true,
              },
            },
          },
        },
      },
    });
    if (!answer) return actionFail("Вопрос эксперта не найден.");

    const result = await prisma.$transaction(async (tx) => {
      await tx.expertAnswer.update({
        where: { id: answer.id },
        data: {
          answer: parsed.data.answer,
          expertName: parsed.data.expertName ?? null,
          status: "answered",
          answeredAt: new Date(),
        },
      });
      const answers = await tx.expertAnswer.findMany({
        where: { briefId: answer.briefId },
        orderBy: { createdAt: "asc" },
      });
      const readiness = evaluateBriefReadiness({
        direction: answer.brief.topic.direction,
        topic: answer.brief.topic,
        pain: answer.brief.topic.pain,
        need: answer.brief.topic.need,
        brief: {
          expertQuestions: answer.brief.expertQuestions,
          expertAnswers: answers,
        },
      });
      await tx.brief.update({
        where: { id: answer.briefId },
        data: {
          status: readiness.status,
          readinessJson: JSON.stringify(readiness.checks),
          readyAt: readiness.ok ? answer.brief.readyAt ?? new Date() : null,
        },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "brief",
        entityId: answer.briefId,
        fromStatus: answer.brief.status,
        toStatus: readiness.status,
        note: "Получен ответ эксперта",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "brief.expert_answer",
        entityType: "expertAnswer",
        entityId: answer.id,
        summary: `Ответ эксперта по теме «${answer.brief.topic.title}»`,
      });
      return { readiness, topicId: answer.brief.topic.id, briefId: answer.briefId };
    });

    revalidateBrief(result.briefId, result.topicId);
    if (!result.readiness.ok) {
      return actionOk(
        `Ответ сохранён. ТЗ ещё не готово. Не хватает: ${result.readiness.missing.join("; ")}.`,
      );
    }
    return actionOk("Ответ сохранён. Все обязательные ответы получены — ТЗ готово.");
  });
}

export async function refreshBriefReadinessAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("brief.readiness.refresh", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(briefRefreshSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const brief = await prisma.brief.findFirst({
      where: { id: parsed.data.briefId, projectId: project.id },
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
    });
    if (!brief) return actionFail("ТЗ не найдено.");

    const readiness = evaluateBriefReadiness({
      direction: brief.topic.direction,
      topic: brief.topic,
      pain: brief.topic.pain,
      need: brief.topic.need,
      brief,
    });

    await prisma.$transaction(async (tx) => {
      await tx.brief.update({
        where: { id: brief.id },
        data: {
          status: readiness.status,
          readinessJson: JSON.stringify(readiness.checks),
          readyAt: readiness.ok ? brief.readyAt ?? new Date() : null,
        },
      });
      if (brief.status !== readiness.status) {
        await recordStatusChange(tx, {
          projectId: project.id,
          entityType: "brief",
          entityId: brief.id,
          fromStatus: brief.status,
          toStatus: readiness.status,
          note: "Перепроверка готовности ТЗ",
        });
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "brief.readiness.refresh",
        entityType: "brief",
        entityId: brief.id,
        summary: `Перепроверено ТЗ темы «${brief.topic.title}»: ${readiness.status}`,
        details: { missing: readiness.missing },
      });
    });

    revalidateBrief(brief.id, brief.topic.id);
    if (!readiness.ok) {
      return actionOk(
        `Готовность перепроверена. Статус: «${BRIEF_STATUS_META[readiness.status].label}». Не хватает: ${readiness.missing.join("; ")}.`,
      );
    }
    return actionOk("Готовность перепроверена: ТЗ готово к написанию статьи.");
  });
}
