"use server";

import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import { actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { TOPIC_SCORE_SETTING_KEY, TOPIC_SCORE_DEFAULT_WEIGHTS } from "@/lib/topic-score";
import {
  cmsSettingsSchema,
  imageProviderSettingsSchema,
  settingSchema,
  topicScoreWeightsSchema,
} from "@/lib/validation";

export async function updateSettingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("setting.update", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(settingSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    if (parsed.data.isSecret) {
      return {
        ok: false,
        message:
          "Секреты нельзя хранить в базе Content Factory. Используйте переменные окружения на сервере.",
      };
    }

    await prisma.$transaction(async (tx) => {
      await tx.setting.upsert({
        where: { projectId_key: { projectId: project.id, key: parsed.data.key } },
        create: {
          projectId: project.id,
          key: parsed.data.key,
          value: parsed.data.value,
          isSecret: false,
        },
        update: { value: parsed.data.value, isSecret: false },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "setting.update",
        entityType: "setting",
        entityId: parsed.data.key,
        summary: `Обновлена настройка «${parsed.data.key}»`,
        details: { value: parsed.data.value },
      });
    });

    revalidatePath("/settings");
    revalidatePath("/");
    return actionOk("Настройка сохранена.");
  });
}

export async function updateTopicScoreWeightsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("setting.topic_score_weights.update", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(topicScoreWeightsSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const value = JSON.stringify({ ...TOPIC_SCORE_DEFAULT_WEIGHTS, ...parsed.data });

    await prisma.$transaction(async (tx) => {
      await tx.setting.upsert({
        where: {
          projectId_key: { projectId: project.id, key: TOPIC_SCORE_SETTING_KEY },
        },
        create: {
          projectId: project.id,
          key: TOPIC_SCORE_SETTING_KEY,
          value,
          isSecret: false,
        },
        update: { value, isSecret: false },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "setting.topic_score_weights.update",
        entityType: "setting",
        entityId: TOPIC_SCORE_SETTING_KEY,
        summary: "Обновлены веса внутренней оценки тем",
        details: parsed.data,
      });
    });

    revalidatePath("/settings");
    revalidatePath("/topics");
    revalidatePath("/");
    return actionOk("Веса оценки сохранены. Оценка пересчитается на странице тем.");
  });
}

export async function updateImageProviderSettingsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("setting.image_provider.update", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(imageProviderSettingsSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const entries: Array<[string, string]> = [
      ["images.provider", parsed.data.provider],
      ["images.model", parsed.data.model],
      ["images.base_url", parsed.data.baseUrl],
      ["images.api_key_env", parsed.data.apiKeyEnv],
      ["images.max_file_mb", String(parsed.data.maxFileMb)],
      ["images.generation_enabled", parsed.data.generationEnabled ? "true" : "false"],
    ];

    await prisma.$transaction(async (tx) => {
      for (const [key, value] of entries) {
        await tx.setting.upsert({
          where: { projectId_key: { projectId: project.id, key } },
          create: { projectId: project.id, key, value, isSecret: false },
          update: { value, isSecret: false },
        });
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "setting.image_provider.update",
        entityType: "setting",
        entityId: "images.provider",
        summary: "Обновлены настройки провайдера изображений",
        details: { ...parsed.data, apiKeyEnv: parsed.data.apiKeyEnv },
      });
    });

    revalidatePath("/settings");
    revalidatePath("/images");
    return actionOk("Настройки провайдера изображений сохранены. Ключ читается только из .env.");
  });
}

export async function updateCmsSettingsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("setting.cms.update", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(cmsSettingsSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const entries: Array<[string, string]> = [
      ["cms.provider", parsed.data.provider],
      ["cms.wordpress.base_url", parsed.data.baseUrl.replace(/\/$/, "")],
      ["cms.wordpress.username", parsed.data.username ?? ""],
      ["cms.wordpress.app_password_env", parsed.data.appPasswordEnv],
      ["cms.timeout_ms", String(parsed.data.timeoutMs)],
      ["cms.publish_confirmation_required", parsed.data.publishConfirmationRequired ? "true" : "false"],
    ];

    await prisma.$transaction(async (tx) => {
      for (const [key, value] of entries) {
        await tx.setting.upsert({
          where: { projectId_key: { projectId: project.id, key } },
          create: { projectId: project.id, key, value, isSecret: false },
          update: { value, isSecret: false },
        });
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "setting.cms.update",
        entityType: "setting",
        entityId: "cms.provider",
        summary: "Обновлены настройки CMS",
        details: { provider: parsed.data.provider, baseUrl: parsed.data.baseUrl },
      });
    });

    revalidatePath("/settings");
    revalidatePath("/publications");
    return actionOk("Настройки CMS сохранены. Пароль приложения читается только из .env.");
  });
}
