"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { getDefaultProject } from "@/lib/project";
import { prisma } from "@/lib/db";
import {
  analyzeStyleReference,
  confirmStyleReference,
  createStyleReference,
  deleteStyleReference,
  getStyleReference,
  listStyleObservationsByReference,
  listStyleReferences,
  updateStyleObservation,
} from "@/lib/style-references";

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  polarity: z.enum(["POSITIVE", "NEGATIVE"]),
  sourceText: z.string().trim().min(40).max(20000),
  ownershipStatus: z.string().trim().min(1).max(40).default("USER_OWNED"),
  allowedUse: z.string().trim().min(1).max(40).default("STYLE_ANALYSIS_ONLY"),
  notes: z.string().trim().max(2000).optional(),
  articleVersionId: z.string().trim().optional(),
});

const updateObservationSchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1000).optional(),
  selected: z.coerce.boolean().default(false),
});

function revalidate() {
  revalidatePath("/style-references");
  revalidatePath("/writer-profile");
}

export async function createStyleReferenceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("style_reference.create", async () => {
    const project = await getDefaultProject();
    const profile = await prisma.writerProfile.findFirst({ where: { projectId: project.id, isDefault: true } });
    if (!profile) return { ok: false, message: "WriterProfile не найден." };
    const raw = formToObject(formData);
    const parsed = parseWith(createSchema, raw);
    if (!parsed.success) return parsed.state;
    if (parsed.data.articleVersionId) {
      const version = await prisma.articleVersion.findUnique({ where: { id: parsed.data.articleVersionId }, include: { article: true } });
      if (!version || version.article.projectId !== project.id) return { ok: false, message: "ArticleVersion не найдена в проекте." };
    }
    const reference = await createStyleReference({
      projectId: project.id,
      profileId: profile.id,
      name: parsed.data.name,
      polarity: parsed.data.polarity,
      sourceText: parsed.data.sourceText,
      articleVersionId: parsed.data.articleVersionId || null,
      ownershipStatus: parsed.data.ownershipStatus,
      allowedUse: parsed.data.allowedUse,
      notes: parsed.data.notes,
    });
    await analyzeStyleReference(reference.id);
    revalidate();
    return actionOk(`Style Reference создан и проанализирован: ${reference.name}.`);
  });
}

export async function deleteStyleReferenceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("style_reference.delete", async () => {
    const raw = formToObject(formData);
    if (!raw.referenceId) return { ok: false, message: "Не указан Reference." };
    await deleteStyleReference(raw.referenceId);
    revalidate();
    return actionOk("Style Reference удалён.");
  });
}

export async function updateStyleObservationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("style_observation.update", async () => {
    const raw = formToObject(formData);
    const parsed = parseWith(updateObservationSchema, raw);
    if (!parsed.success) return parsed.state;
    await updateStyleObservation({
      id: parsed.data.id,
      label: parsed.data.label,
      description: parsed.data.description,
      selected: parsed.data.selected,
    });
    revalidate();
    return actionOk("Наблюдение обновлено.");
  });
}

export async function confirmStyleReferenceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("style_reference.confirm", async () => {
    const raw = formToObject(formData);
    if (!raw.referenceId || !raw.profileId) return { ok: false, message: "Не указаны Reference или Profile." };
    const selected = Object.keys(raw).filter((key) => key.startsWith("selected_") && raw[key] === "on").map((key) => key.replace("selected_", ""));
    const count = await confirmStyleReference({ referenceId: raw.referenceId, profileId: raw.profileId, observationIds: selected, allowedUse: raw.allowedUse || "STYLE_ANALYSIS_ONLY" });
    revalidate();
    return actionOk(`Подтверждено наблюдений: ${count}. Создано правил: ${count}.`);
  });
}

export async function listStyleReferencesForProfile(profileId: string) {
  const references = await listStyleReferences(profileId);
  const withObservations = await Promise.all(references.map(async (reference) => ({
    reference,
    observations: await listStyleObservationsByReference(reference.id),
  })));
  return withObservations;
}