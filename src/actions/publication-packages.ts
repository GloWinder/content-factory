"use server";

import { getDefaultProject } from "@/lib/project";
import { actionOk, actionFail, parseWith, runAction, type ActionState } from "@/lib/action-result";
import {
  preparePublicationPackageService,
  approvePublicationPackageService,
  rejectPublicationPackageService,
  updatePublicationPackageService,
} from "@/lib/planning-service";
import { DEFAULT_PLANNING_TIMEZONE } from "@/lib/planning-service";
import { localExecutionContext } from "@/lib/execution-context";
import { z } from "zod";

const prepareSchema = z.object({
  articleId: z.string().min(1, "Укажите материал."),
  channelId: z.string().min(1, "Укажите канал."),
  slotId: z.string().optional(),
  operationId: z.string().trim().min(3, "Идентификатор операции обязателен."),
});

/**
 * Публикационный комплект через производственный сервис:
 * body из версии для площадки, channelId по id+projectId, идемпотентность
 * по operationId (unique на уровне БД), транзакция, статус PENDING.
 * Отправка на площадку НЕ выполняется — будет подключена на отдельном этапе.
 */
export async function preparePublicationPackageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("publicationPackage.prepare", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(prepareSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const result = await preparePublicationPackageService({
      projectId: project.id,
      articleId: parsed.data.articleId,
      channelId: parsed.data.channelId,
      slotId: parsed.data.slotId || null,
      operationId: parsed.data.operationId,
      ctx: localExecutionContext(project.id, DEFAULT_PLANNING_TIMEZONE),
    });
    if (!result.ok) return actionFail(result.message, result.fieldErrors);
    return actionOk(result.message);
  });
}

const approveSchema = z.object({
  packageId: z.string().min(1, "Укажите комплект."),
});

/**
 * Утверждение комплекта ≠ публикация. Кнопки «Опубликовать» нет:
 * отправка на площадку будет подключена на отдельном этапе.
 */
export async function approvePublicationPackageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("publicationPackage.approve", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(approveSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const result = await approvePublicationPackageService({
      projectId: project.id,
      packageId: parsed.data.packageId,
      ctx: localExecutionContext(project.id, DEFAULT_PLANNING_TIMEZONE),
    });
    if (!result.ok) return actionFail(result.message, result.fieldErrors);
    return actionOk(result.message);
  });
}

const rejectSchema = z.object({
  packageId: z.string().min(1, "Укажите комплект."),
  reason: z.string().trim().min(5, "Укажите причину возврата на доработку."),
});

/** Возврат комплекта на доработку с обязательной причиной. */
export async function rejectPublicationPackageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("publicationPackage.reject", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(rejectSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const result = await rejectPublicationPackageService({
      projectId: project.id,
      packageId: parsed.data.packageId,
      reason: parsed.data.reason,
      ctx: localExecutionContext(project.id, DEFAULT_PLANNING_TIMEZONE),
    });
    if (!result.ok) return actionFail(result.message, result.fieldErrors);
    return actionOk(result.message);
  });
}

const updateSchema = z.object({
  packageId: z.string().min(1, "Укажите комплект."),
  title: z.string().trim().max(300).optional(),
  ctaText: z.string().trim().max(200).optional(),
  scheduledAt: z.string().optional(),
});

/** Изменение комплекта вручную: версия инкрементируется, изменение фиксируется в аудите. */
export async function updatePublicationPackageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("publicationPackage.update", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(updateSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const result = await updatePublicationPackageService({
      projectId: project.id,
      packageId: parsed.data.packageId,
      title: formData.has("title") ? String(formData.get("title") ?? "") : undefined,
      ctaText: formData.has("ctaText") ? String(formData.get("ctaText") ?? "") : undefined,
      scheduledAt: parsed.data.scheduledAt || undefined,
      ctx: localExecutionContext(project.id, DEFAULT_PLANNING_TIMEZONE),
    });
    if (!result.ok) return actionFail(result.message, result.fieldErrors);
    return actionOk(result.message);
  });
}