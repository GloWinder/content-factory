"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { getDefaultProject } from "@/lib/project";
import { prisma } from "@/lib/db";
import {
  applyPreset,
  createPromptModifier,
  createWriterProfile,
  deletePromptModifier,
  ensureDefaultWriterProfile,
  getPromptModifier,
  isProtectedModifier,
  listWriterProfiles,
  restoreDefaultModifiers,
  updatePromptModifier,
  updateWriterProfile,
  compileProfile,
} from "@/lib/writer-prompt-modifiers";

const modifierSchema = z.object({
  category: z.string().min(1),
  instruction: z.string().trim().min(3).max(2000),
  strength: z.string().min(1),
  priority: z.coerce.number().int().min(1).max(10000),
  enabled: z.coerce.boolean().default(true),
  scope: z.string().min(1),
  source: z.string().min(1).optional(),
});

const profileSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional(),
  language: z.string().trim().min(2).max(20).default("ru-RU"),
  active: z.coerce.boolean().default(true),
});

function revalidate() {
  revalidatePath("/writer-profile");
  revalidatePath("/articles");
}

export async function ensureWriterProfileAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  return runAction("writer_profile.ensure", async () => {
    const project = await getDefaultProject();
    const profile = await ensureDefaultWriterProfile(project.id);
    revalidate();
    return actionOk(`Writer Profile готов: ${profile.name}, version ${profile.version}.`);
  });
}

export async function createWriterProfileAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("writer_profile.create", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const parsed = parseWith(profileSchema, raw);
    if (!parsed.success) return parsed.state;
    const profile = await createWriterProfile({
      projectId: project.id,
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      language: parsed.data.language,
      isDefault: raw.isDefault === "true",
    });
    revalidate();
    return actionOk(`Writer Profile создан: ${profile.name}.`);
  });
}

export async function updateWriterProfileAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("writer_profile.update", async () => {
    const raw = formToObject(formData);
    if (!raw.profileId) return { ok: false, message: "Не указан WriterProfile." };
    const parsed = parseWith(profileSchema, raw);
    if (!parsed.success) return parsed.state;
    const profile = await updateWriterProfile(raw.profileId, {
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      language: parsed.data.language,
      active: parsed.data.active,
    });
    revalidate();
    return actionOk(`Writer Profile обновлён: ${profile.name}, version ${profile.version}.`);
  });
}

export async function createPromptModifierAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("writer_modifier.create", async () => {
    const raw = formToObject(formData);
    if (!raw.profileId) return { ok: false, message: "Не указан WriterProfile." };
    const parsed = parseWith(modifierSchema, raw);
    if (!parsed.success) return parsed.state;
    const modifier = await createPromptModifier({
      profileId: raw.profileId,
      category: parsed.data.category,
      instruction: parsed.data.instruction,
      strength: parsed.data.strength,
      priority: parsed.data.priority,
      enabled: parsed.data.enabled,
      scope: parsed.data.scope,
      source: parsed.data.source ?? "USER_CREATED",
    });
    revalidate();
    return actionOk(`Правило добавлено: ${modifier.category}, priority ${modifier.priority}.`);
  });
}

export async function updatePromptModifierAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("writer_modifier.update", async () => {
    const raw = formToObject(formData);
    if (!raw.modifierId) return { ok: false, message: "Не указан Modifier." };
    const parsed = parseWith(modifierSchema, raw);
    if (!parsed.success) return parsed.state;
    const existing = await getPromptModifier(raw.modifierId);
    if (existing && isProtectedModifier(existing) && parsed.data.enabled === false && raw.confirm !== "DISABLE_PROTECTED_RULE") {
      return { ok: false, message: "Системное правило безопасности нельзя отключить без явного подтверждения." };
    }
    const modifier = await updatePromptModifier({ id: raw.modifierId,
      category: parsed.data.category,
      instruction: parsed.data.instruction,
      strength: parsed.data.strength,
      priority: parsed.data.priority,
      enabled: parsed.data.enabled,
      scope: parsed.data.scope,
    });
    revalidate();
    return actionOk(`Правило обновлено: ${modifier.category}.`);
  });
}

export async function deletePromptModifierAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("writer_modifier.delete", async () => {
    const raw = formToObject(formData);
    if (!raw.modifierId) return { ok: false, message: "Не указан Modifier." };
    const modifier = await (await import("@/lib/writer-prompt-modifiers")).getPromptModifier(raw.modifierId);
    if (modifier && isProtectedModifier(modifier)) {
      return { ok: false, message: "Системное правило безопасности нельзя удалить." };
    }
    await deletePromptModifier(raw.modifierId);
    revalidate();
    return actionOk("Правило удалено.");
  });
}

export async function restoreDefaultModifiersAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("writer_modifier.restore_defaults", async () => {
    const raw = formToObject(formData);
    if (!raw.profileId) return { ok: false, message: "Не указан WriterProfile." };
    const restored = await restoreDefaultModifiers(raw.profileId);
    revalidate();
    return actionOk(`Базовые правила восстановлены: добавлено ${restored}.`);
  });
}

export async function applyWriterPresetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("writer_preset.apply", async () => {
    const raw = formToObject(formData);
    if (!raw.profileId || !raw.presetKey) return { ok: false, message: "Не указан профиль или preset." };
    const created = await applyPreset(raw.profileId, raw.presetKey);
    revalidate();
    return actionOk(`Preset применён: создано новых правил ${created}.`);
  });
}

export async function assignWriterProfileToArticleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("writer_profile.assign_article", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    if (!raw.articleId || !raw.profileId) return { ok: false, message: "Не указаны статья или профиль." };
    const article = await prisma.article.findFirst({ where: { id: raw.articleId, projectId: project.id } });
    if (!article) return { ok: false, message: "Статья не найдена." };
    await prisma.article.update({ where: { id: article.id }, data: { writerProfileId: raw.profileId } });
    revalidate();
    return actionOk("Writer Profile применён к статье.");
  });
}

export async function compileWriterProfilePreviewAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("writer_profile.compile_preview", async () => {
    const raw = formToObject(formData);
    if (!raw.profileId) return { ok: false, message: "Не указан WriterProfile." };
    const project = await getDefaultProject();
    const actualProfile = (await listWriterProfiles(project.id)).find((item) => item.id === raw.profileId);
    if (!actualProfile) return { ok: false, message: "WriterProfile не найден." };
    const compiled = await compileProfile(raw.profileId, {
      channel: raw.channel || null,
      goal: raw.goal || null,
      audience: raw.audience || null,
      targetCharacters: raw.targetCharacters ? Number(raw.targetCharacters) : null,
    });
    revalidate();
    return actionOk(`Compiled hash: ${compiled.compiledHash}. Rules: ${compiled.modifierIds.length}.`);
  });
}

