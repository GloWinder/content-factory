"use server";

import { getDefaultProject } from "@/lib/project";
import { actionOk, actionFail, parseWith, runAction, type ActionState } from "@/lib/action-result";
import {
  PLAN_HORIZONS,
  SLOT_STATUSES,
} from "@/lib/content-plan";
import {
  DEFAULT_PLANNING_TIMEZONE,
  generateContentPlanService,
  approveContentPlanService,
  saveContentStrategyService,
  moveSlotService,
  transitionSlotService,
  deleteSlotService,
  updateSlotService,
  createChannelVariantService,
} from "@/lib/planning-service";
import { localExecutionContext } from "@/lib/execution-context";
import { z } from "zod";

const generatePlanSchema = z.object({
  horizon: z.enum(PLAN_HORIZONS),
  customWeeks: z.coerce.number().int().min(1).max(52).optional(),
  periodStart: z.string().min(1, "Укажите дату начала периода."),
  operationKey: z.string().trim().min(3, "Ключ операции обязателен."),
  timezone: z.string().trim().optional(),
});

/**
 * Генерация контент-плана через производственный сервис-слой:
 * кампании применяются при создании слотов, акционные слоты создаются отдельно,
 * всё в одной транзакции, идемпотентно по ключу операции.
 */
export async function generateContentPlanAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("contentPlan.generate", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(generatePlanSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const result = await generateContentPlanService({
      projectId: project.id,
      horizon: parsed.data.horizon,
      customWeeks: parsed.data.customWeeks,
      periodStart: parsed.data.periodStart,
      operationKey: parsed.data.operationKey,
      timezone: parsed.data.timezone || DEFAULT_PLANNING_TIMEZONE,
      ctx: localExecutionContext(project.id, parsed.data.timezone || DEFAULT_PLANNING_TIMEZONE),
    });
    if (!result.ok) {
      return actionFail(result.message, result.fieldErrors);
    }
    return actionOk(result.message);
  });
}

const approvePlanSchema = z.object({
  planId: z.string().min(1),
  riskReason: z.string().trim().optional(),
});

/** Утверждение плана; при неподтверждённом исследовании требует причину риска. */
export async function approveContentPlanAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("contentPlan.approve", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(approvePlanSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const result = await approveContentPlanService({
      projectId: project.id,
      planId: parsed.data.planId,
      riskReason: parsed.data.riskReason,
      ctx: localExecutionContext(project.id, DEFAULT_PLANNING_TIMEZONE),
    });
    if (!result.ok) return actionFail(result.message, result.fieldErrors);
    return actionOk(result.message);
  });
}

const slotTransitionSchema = z.object({
  slotId: z.string().min(1),
  status: z.enum(SLOT_STATUSES),
});

export async function transitionSlotAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("contentPlanSlot.transition", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(slotTransitionSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const result = await transitionSlotService({
      projectId: project.id,
      slotId: parsed.data.slotId,
      status: parsed.data.status,
      ctx: localExecutionContext(project.id, DEFAULT_PLANNING_TIMEZONE),
    });
    if (!result.ok) return actionFail(result.message, result.fieldErrors);
    return actionOk(result.message);
  });
}

const moveSlotSchema = z.object({
  slotId: z.string().min(1),
  scheduledAt: z.string().min(1, "Укажите новую дату и время."),
  timezone: z.string().trim().optional(),
});

/** Перенос слота: без вызова модели и без перегенерации текста. */
export async function moveSlotAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("contentPlanSlot.move", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(moveSlotSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const result = await moveSlotService({
      projectId: project.id,
      slotId: parsed.data.slotId,
      scheduledAt: parsed.data.scheduledAt,
      timezone: parsed.data.timezone || DEFAULT_PLANNING_TIMEZONE,
      ctx: localExecutionContext(project.id, parsed.data.timezone || DEFAULT_PLANNING_TIMEZONE),
    });
    if (!result.ok) return actionFail(result.message, result.fieldErrors);
    return actionOk(result.message);
  });
}

const deleteSlotSchema = z.object({
  slotId: z.string().min(1),
});

export async function deleteSlotAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("contentPlanSlot.delete", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(deleteSlotSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const result = await deleteSlotService({
      projectId: project.id,
      slotId: parsed.data.slotId,
      ctx: localExecutionContext(project.id, DEFAULT_PLANNING_TIMEZONE),
    });
    if (!result.ok) return actionFail(result.message);
    return actionOk(result.message);
  });
}

const updateSlotSchema = z.object({
  slotId: z.string().min(1),
  channelId: z.string().optional(),
  topicId: z.string().optional(),
  rubric: z.string().trim().max(120).optional(),
});

/** Изменение канала/темы/рубрики слота с проверкой изоляции проекта. */
export async function updateSlotAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("contentPlanSlot.update", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(updateSlotSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const result = await updateSlotService({
      projectId: project.id,
      slotId: parsed.data.slotId,
      channelId: formData.get("channelId") ? String(formData.get("channelId")) : undefined,
      topicId: formData.get("topicId") ? String(formData.get("topicId")) : undefined,
      rubric: formData.has("rubric") ? String(formData.get("rubric") ?? "") : undefined,
      ctx: localExecutionContext(project.id, DEFAULT_PLANNING_TIMEZONE),
    });
    if (!result.ok) return actionFail(result.message, result.fieldErrors);
    return actionOk(result.message);
  });
}

const channelVariantSchema = z.object({
  articleId: z.string().min(1),
  channelId: z.string().min(1),
  targetLength: z.string().optional(),
});

/**
 * Версия для площадки с фактическим body: детерминированная адаптация без
 * model calls. Исходный материал не мутируется. Если адаптация небезопасна —
 * честный статус «Требуется ручная адаптация».
 */
export async function createChannelVariantAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("channelVariant.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(channelVariantSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const result = await createChannelVariantService({
      projectId: project.id,
      articleId: parsed.data.articleId,
      channelId: parsed.data.channelId,
      targetLength: parsed.data.targetLength,
      ctx: localExecutionContext(project.id, DEFAULT_PLANNING_TIMEZONE),
    });
    if (!result.ok) return actionFail(result.message);
    return actionOk(result.message);
  });
}

const saveStrategySchema = z.object({
  goal: z.string().trim().max(300).optional().or(z.literal("")),
  planningHorizon: z.enum(PLAN_HORIZONS),
  planningHorizonWeeks: z.coerce.number().int().min(1).max(52).optional(),
  evergreenRatio: z.coerce.number().int().min(0).max(100).optional(),
  promotionalMaxShare: z.coerce.number().int().min(0).max(100).optional(),
  automationLevel: z.enum(["RECOMMENDATIONS_ONLY", "DRAFT_PREPARATION", "AUTO_PRODUCTION"]),
  expectedVersion: z.coerce.number().int().min(1).optional(),
});

/**
 * Сохранение стратегии: транзакция, версия, идемпотентность повторного
 * submit, optimistic/version check, пометка будущих слотов NEEDS_UPDATE.
 */
export async function saveStrategyAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("contentStrategy.save", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(saveStrategySchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const rubrics = formData
      .getAll("rubrics")
      .map(String)
      .map((s) => s.trim())
      .filter(Boolean);
    const preferredDays = formData.getAll("preferredDays").map(String).filter(Boolean);
    const channelFrequency: Record<string, number> = {};
    for (const [key, value] of formData.entries()) {
      if (key.startsWith("freq_")) {
        const channelId = key.slice("freq_".length);
        const num = Number(value);
        if (channelId && Number.isFinite(num) && num >= 0 && num <= 14) {
          channelFrequency[channelId] = Math.floor(num);
        }
      }
    }

    const result = await saveContentStrategyService({
      projectId: project.id,
      expectedVersion: parsed.data.expectedVersion,
      ctx: localExecutionContext(project.id, DEFAULT_PLANNING_TIMEZONE),
      data: {
        goal: parsed.data.goal || null,
        planningHorizon: parsed.data.planningHorizon,
        planningHorizonWeeks: parsed.data.planningHorizonWeeks ?? 4,
        rubrics,
        channelFrequency,
        evergreenRatio: parsed.data.evergreenRatio ?? 50,
        promotionalMaxShare: parsed.data.promotionalMaxShare ?? 20,
        preferredDays,
        automationLevel: parsed.data.automationLevel,
      },
    });
    if (!result.ok) {
      return actionFail(result.message, result.fieldErrors);
    }
    return actionOk(result.message);
  });
}
