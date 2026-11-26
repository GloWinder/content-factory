"use server";

import { revalidatePath } from "next/cache";
import { recordAudit, recordStatusChange } from "@/lib/audit";
import { actionFail, actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { evaluateBriefReadiness } from "@/lib/brief-readiness";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { factoryVariantStatusAfterBriefApproval } from "@/lib/smart-content-factory";
import { BRIEF_STATUSES, BRIEF_STATUS_META } from "@/lib/statuses";
import { createHash } from "node:crypto";
import {
  briefRefreshSchema,
  briefRevokeApprovalSchema,
  briefUpdateSchema,
  expertAnswerSchema,
} from "@/lib/validation";

function briefFingerprint(input: {
  topicId: string;
  topicTitle: string;
  topicAngle: string | null;
  topicStatus: string;
  selectedTitle: string | null;
  briefUpdatedAt: Date;
  expertAnswers: string;
  researchStatus: string | null;
}): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex").slice(0, 32);
}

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

/***
 * «Утвердить ТЗ» (Stage C). Гейты (детерминированные, без LLM):
 * - Тема утверждена, направление утверждено.
 * - Исследование (если привязано через тему) не в статусе failed.
 * - Выбран заголовок (TitleVariant SELECTED) или совпадает с темой.
 * - Готовность ТЗ по evaluateBriefReadiness: направление, тема, боль, потребность,
 *   конкуренты, угол, обязательные ответы эксперта.
 * Сохраняет approvedAt/approvedBy/fingerprint + снимок гейтов в AuditLog.
 * Fingerprint инвалидирует утверждение при изменении темы/заголовка/ТЗ.
 */
export async function approveBriefAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("brief.approve", async () => {
    const project = await getDefaultProject();
    const briefId = String(formData.get("briefId") ?? "");
    const note = String(formData.get("note") ?? "").trim() || null;
    if (!briefId) return actionFail("Не указано ТЗ.");

    const brief = await prisma.brief.findFirst({
      where: { id: briefId, projectId: project.id },
      include: {
        expertAnswers: true,
        topic: {
          include: {
            direction: true,
            pain: { include: { solutions: { select: { id: true } } } },
            need: true,
            keywordCluster: { select: { researchRunId: true } },
            titleVariants: { where: { status: "SELECTED" }, take: 1 },
          },
        },
      },
    });
    if (!brief) return actionFail("ТЗ не найдено.");
    if (brief.status === "archived") return actionFail("Архивное ТЗ нельзя утвердить.");

    const topic = brief.topic;
    const gates: Array<{ key: string; label: string; ok: boolean; detail: string }> = [];
    const blocking: string[] = [];

    const directionOk = !topic.direction || topic.direction.status === "approved";
    gates.push({
      key: "direction",
      label: "Направление утверждено",
      ok: directionOk,
      detail: topic.direction
        ? directionOk
          ? `Направление «${topic.direction.name}» утверждено.`
          : `Направление «${topic.direction.name}» в статусе ${topic.direction.status}.`
        : "Тема без направления — допустимо, но рекомендуем привязать.",
    });
    if (!directionOk) blocking.push("Направление темы не утверждено.");

    const topicOk = ["approved", "briefed", "in_progress", "published"].includes(topic.status);
    gates.push({
      key: "topic",
      label: "Тема утверждена",
      ok: topicOk,
      detail: topicOk ? "Тема прошла утверждение." : `Тема в статусе ${topic.status}.`,
    });
    if (!topicOk) blocking.push("Тема не утверждена.");

    const researchStatus = topic.keywordCluster?.researchRunId
      ? (
          await prisma.researchRun.findFirst({
            where: { id: topic.keywordCluster.researchRunId },
            select: { status: true },
          })
        )?.status ?? null
      : null;
    const researchOk = researchStatus !== "failed" && researchStatus !== "archived";
    gates.push({
      key: "research",
      label: "Исследование корректно",
      ok: researchOk,
      detail: researchStatus
        ? `Исследование в статусе ${researchStatus}.`
        : "Тема не привязана к исследованию — допустимо для ручных тем.",
    });
    if (!researchOk) blocking.push("Связанное исследование в ошибке или архиве.");

    const selectedTitle = topic.titleVariants[0]?.title ?? null;
    const titleOk = selectedTitle !== null || Boolean(topic.title?.trim());
    gates.push({
      key: "title",
      label: "Рабочий заголовок определён",
      ok: titleOk,
      detail: selectedTitle
        ? `Выбран вариант «${selectedTitle}».`
        : "Используется рабочее название темы (вариант не выбирался).",
    });
    if (!titleOk) blocking.push("Не определён рабочий заголовок.");

    const factoryVariant = await prisma.factoryVariant.findFirst({
      where: { topicId: topic.id, projectId: project.id },
      select: { id: true },
    });
    const readiness = evaluateBriefReadiness({
      allowMissingDirection: Boolean(factoryVariant),
      direction: topic.direction,
      topic,
      pain: topic.pain,
      need: topic.need,
      brief,
    });
    gates.push({
      key: "readiness",
      label: "ТЗ готово (данные, эксперты, угол)",
      ok: readiness.ok,
      detail: readiness.ok
        ? "Все критические данные ТЗ заполнены."
        : `Не хватает: ${readiness.missing.join("; ")}.`,
    });
    if (!readiness.ok) blocking.push(...readiness.missing.map((item) => `ТЗ: ${item}`));

    const audienceOk = Boolean(brief.segment?.trim() || brief.targetAudience?.trim() || topic.segment?.trim());
    gates.push({
      key: "audience",
      label: "Аудитория определена",
      ok: audienceOk,
      detail: audienceOk ? "Сегмент аудитории указан." : "Не указан сегмент аудитории ни в ТЗ, ни в теме.",
    });
    if (!audienceOk) blocking.push("Не определена аудитория.");

    const intentOk = Boolean(brief.searchIntent?.trim() || topic.intent?.trim());
    gates.push({
      key: "intent",
      label: "Поисковый интент определён",
      ok: intentOk,
      detail: intentOk ? "Интент указан." : "Интент не указан (допустимо, но снижает качество брифа).",
    });

    const structureOk = Boolean(brief.outline?.trim());
    gates.push({
      key: "structure",
      label: "Структура (H2–H3) задана",
      ok: structureOk,
      detail: structureOk ? "Структура статьи заполнена." : "Структура (outline) не заполнена.",
    });

    if (blocking.length > 0) {
      return actionFail(
        `ТЗ не готово к утверждению. Блокеры: ${blocking.join("; ")}.`,
      );
    }

    const fingerprint = briefFingerprint({
      topicId: topic.id,
      topicTitle: topic.title,
      topicAngle: topic.angle,
      topicStatus: topic.status,
      selectedTitle,
      briefUpdatedAt: brief.updatedAt,
      expertAnswers: brief.expertAnswers
        .map((answer) => `${answer.question}:${answer.status}`)
        .sort()
        .join("|"),
      researchStatus,
    });

    const approvedAt = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.brief.update({
        where: { id: brief.id },
        data: {
          status: "approved",
          approvedAt,
          approvedBy: "local-user",
          approvalFingerprint: fingerprint,
          approvalSnapshotJson: JSON.stringify({ gates, readiness: readiness.checks }),
        },
      });
      await tx.factoryVariant.updateMany({
        where: { briefId: brief.id },
        data: { status: factoryVariantStatusAfterBriefApproval() },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "brief",
        entityId: brief.id,
        fromStatus: brief.status,
        toStatus: "approved",
        note: note ?? "ТЗ утверждено человеком",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "brief.approve",
        entityType: "brief",
        entityId: brief.id,
        summary: `ТЗ темы «${topic.title}» утверждено`,
        details: {
          approvedAt: approvedAt.toISOString(),
          approvedBy: "local-user",
          fingerprint,
          note,
          gates,
        },
      });
    });

    revalidateBrief(brief.id, topic.id);
    revalidatePath("/content/workspace");
    return actionOk(`ТЗ темы «${topic.title}» утверждено.`);
  });
}

/***
 * Снимает утверждение ТЗ (refusal). Поля обнуляются, статус возвращается в ready,
 * если готовность сохраняется.
 */
export async function revokeBriefApprovalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("brief.approve.revoke", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(briefRevokeApprovalSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const brief = await prisma.brief.findFirst({
      where: { id: parsed.data.briefId, projectId: project.id },
      select: { id: true, status: true, approvedAt: true, topicId: true, topic: { select: { title: true } } },
    });
    if (!brief) return actionFail("ТЗ не найдено.");
    if (!brief.approvedAt) return actionFail("ТЗ ещё не утверждено.");

    const nextStatus = BRIEF_STATUSES.includes("ready" as never) && brief.status === "approved" ? "ready" : brief.status;
    await prisma.$transaction(async (tx) => {
      await tx.brief.update({
        where: { id: brief.id },
        data: {
          status: nextStatus,
          approvedAt: null,
          approvedBy: null,
          approvalFingerprint: null,
          approvalSnapshotJson: null,
        },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "brief",
        entityId: brief.id,
        fromStatus: brief.status,
        toStatus: nextStatus,
        note: parsed.data.reason ?? "Утверждение ТЗ снято",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "brief.approve.revoke",
        entityType: "brief",
        entityId: brief.id,
        summary: `Утверждение ТЗ темы «${brief.topic.title}» снято`,
        details: { reason: parsed.data.reason ?? null },
      });
    });

    revalidateBrief(brief.id, brief.topicId);
    revalidatePath("/content/workspace");
    return actionOk(`Утверждение ТЗ темы «${brief.topic.title}» снято.`);
  });
}
