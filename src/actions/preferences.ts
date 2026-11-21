"use server";

import { revalidatePath } from "next/cache";
import { actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { getDefaultProject } from "@/lib/project";
import {
  approvePreferenceProfile,
  createPreferenceEffectivenessTest,
  detectPreferenceDrift,
  rejectPreferenceProfile,
  rollbackPreferenceProfile,
  runPreferenceAnalysis,
} from "@/lib/preference-analysis";
import {
  preferenceEffectivenessSchema,
  preferenceEventUpdateSchema,
  preferenceHypothesisUpdateSchema,
  preferenceProfileApproveSchema,
  preferenceProfileRejectSchema,
} from "@/lib/preference-schemas";
import {
  PreferenceError,
  updatePreferenceEvent,
} from "@/lib/preference-service";
import { prisma } from "@/lib/db";

function revalidatePreferences() {
  revalidatePath("/preferences");
  revalidatePath("/inbox");
  revalidatePath("/settings/models");
}

export async function updatePreferenceEventAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("preference.event.update", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const eventId = raw.eventId;
    if (!eventId) return { ok: false, message: "Не указан eventId." };
    const parsed = parseWith(preferenceEventUpdateSchema, raw);
    if (!parsed.success) return parsed.state;
    await updatePreferenceEvent({
      projectId: project.id,
      eventId,
      ...parsed.data,
      reason: parsed.data.reason ?? parsed.data.reasonText ?? undefined,
      actorId: "local-user",
    });
    revalidatePreferences();
    return actionOk("Preference event обновлён. Изменение записано в AuditLog.");
  });
}

export async function analyzePreferencesAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("preference.analyze", async () => {
    const project = await getDefaultProject();
    const environment = (formToObject(formData).environment || project.environment) as
      | "TEST"
      | "STAGING"
      | "PRODUCTION";
    const result = await runPreferenceAnalysis({
      projectId: project.id,
      environment,
      actorId: "local-user",
    });
    revalidatePreferences();
    return actionOk(
      result.profile
        ? `Анализ: events=${result.analysis.eventCount}, hypotheses=${result.hypotheses.length}, profile v${result.profile.version} PROPOSED.`
        : `Анализ: ${result.status}. Профиль не создан; проверьте гипотезы.`,
    );
  });
}

export async function updatePreferenceHypothesisAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("preference.hypothesis.update", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const hypothesisId = raw.hypothesisId;
    if (!hypothesisId) return { ok: false, message: "Не указана гипотеза." };
    const parsed = parseWith(preferenceHypothesisUpdateSchema, raw);
    if (!parsed.success) return parsed.state;
    const existing = await prisma.preferenceHypothesis.findFirst({
      where: { id: hypothesisId, projectId: project.id },
    });
    if (!existing) return { ok: false, message: "Гипотеза не найдена." };
    if (parsed.data.expectedVersion !== undefined && existing.version !== parsed.data.expectedVersion) {
      throw new PreferenceError(
        `Stale state: ожидалась версия ${parsed.data.expectedVersion}, текущая ${existing.version}.`,
        409,
        "STALE_VERSION",
      );
    }
    if (parsed.data.status === "DEPRECATED" && !parsed.data.note) {
      throw new PreferenceError(
        "Для DEPRECATED нужна причина: почему рекомендация отклонена или правило устарело.",
        422,
        "REVIEW_NOTE_REQUIRED",
      );
    }
    await prisma.$transaction(async (tx) => {
      const updated = await tx.preferenceHypothesis.update({
        where: { id: existing.id },
        data: {
          ...(parsed.data.status ? { status: parsed.data.status } : {}),
          ...(parsed.data.status
            ? { reviewedBy: parsed.data.reviewedBy ?? "local-user", reviewedAt: new Date() }
            : {}),
          version: { increment: 1 },
        },
      });
      await tx.auditLog.create({
        data: {
          projectId: project.id,
          action: "preference.hypothesis.update",
          entityType: "preferenceHypothesis",
          entityId: updated.id,
          summary: `Гипотеза ${updated.id}: ${updated.status}.`,
          details: JSON.stringify({
            before: existing.status,
            after: updated.status,
            note: parsed.data.note ?? null,
          }),
          actor: "local-user",
        },
      });
    });
    revalidatePreferences();
    return actionOk("Гипотеза обновлена.");
  });
}

export async function approvePreferenceProfileAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("preference.profile.approve", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const profileId = raw.profileId;
    if (!profileId) return { ok: false, message: "Не указан профиль." };
    const parsed = parseWith(preferenceProfileApproveSchema, raw);
    if (!parsed.success) return parsed.state;
    const profile = await approvePreferenceProfile({
      projectId: project.id,
      profileId,
      actorId: "local-user",
      ...parsed.data,
    });
    revalidatePreferences();
    return actionOk(`PreferenceProfile v${profile.version} утверждён: ${profile.status}.`);
  });
}

export async function rejectPreferenceProfileAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("preference.profile.reject", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const profileId = raw.profileId;
    if (!profileId) return { ok: false, message: "Не указан профиль." };
    const parsed = parseWith(preferenceProfileRejectSchema, raw);
    if (!parsed.success) return parsed.state;
    const profile = await rejectPreferenceProfile({
      projectId: project.id,
      profileId,
      actorId: "local-user",
      ...parsed.data,
    });
    revalidatePreferences();
    return actionOk(`PreferenceProfile v${profile.version} отклонён.`);
  });
}

export async function rollbackPreferenceProfileAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("preference.profile.rollback", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const profileId = raw.profileId;
    if (!profileId) return { ok: false, message: "Не указан профиль." };
    const parsed = parseWith(preferenceProfileApproveSchema, raw);
    if (!parsed.success) return parsed.state;
    const profile = await rollbackPreferenceProfile({
      projectId: project.id,
      profileId,
      environment: parsed.data.environment,
      confirmation: parsed.data.confirmation,
      reason: "Rollback из UI.",
      actorId: "local-user",
    });
    revalidatePreferences();
    return actionOk(`Rollback создал новую версию v${profile.version}.`);
  });
}

export async function createEffectivenessTestAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("preference.effectiveness.create", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    let blindEvaluationJson: unknown = undefined;
    if (raw.blindEvaluationJson?.trim()) {
      try {
        blindEvaluationJson = JSON.parse(raw.blindEvaluationJson);
      } catch {
        return { ok: false, message: "blindEvaluationJson должен быть валидным JSON." };
      }
    }
    const parsed = parseWith(preferenceEffectivenessSchema, {
      ...raw,
      ...(blindEvaluationJson ? { blindEvaluationJson } : {}),
    });
    if (!parsed.success) return parsed.state;
    const test = await createPreferenceEffectivenessTest({
      projectId: project.id,
      actorId: "local-user",
      ...parsed.data,
    });
    revalidatePreferences();
    return actionOk(`Effectiveness test сохранён: ${test.status}.`);
  });
}

export async function detectPreferenceDriftAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("preference.drift.check", async () => {
    const project = await getDefaultProject();
    const environment = (formToObject(formData).environment || project.environment) as
      | "TEST"
      | "STAGING"
      | "PRODUCTION";
    const result = await detectPreferenceDrift({
      projectId: project.id,
      environment,
      actorId: "local-user",
    });
    revalidatePreferences();
    return actionOk(
      `Drift check: ${result.status}; конфликтов: ${result.conflicts}. Профиль автоматически не изменён.`,
    );
  });
}
