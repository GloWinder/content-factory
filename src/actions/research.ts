"use server";

import { revalidatePath } from "next/cache";
import { recordAudit, recordStatusChange } from "@/lib/audit";
import { actionFail, actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { canTransitionResearch, RESEARCH_STATUS_META, isArticleStatus } from "@/lib/statuses";
import { evaluateResearchReadiness } from "@/lib/research-readiness";
import { researchRunSchema, seedQuerySchema } from "@/lib/validation";

export async function createResearchRunAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("research.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(researchRunSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const run = await prisma.$transaction(async (tx) => {
      const created = await tx.researchRun.create({
        data: {
          projectId: project.id,
          name: parsed.data.name,
          goal: parsed.data.goal ?? null,
          region: parsed.data.region,
          status: parsed.data.status,
          notes: parsed.data.notes ?? null,
          startedAt: parsed.data.status === "running" ? new Date() : null,
          testRunId: project.activeTestRunId ?? null,
        },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "researchRun",
        entityId: created.id,
        toStatus: created.status,
        note: "Создано исследование",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "research.create",
        entityType: "researchRun",
        entityId: created.id,
        summary: `Создано исследование «${created.name}»`,
      });
      return created;
    });

    revalidatePath("/research");
    revalidatePath("/");
    return actionOk(`Исследование «${run.name}» создано.`);
  });
}

export async function addSeedQueryAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("research.seedQuery.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(seedQuerySchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const run = await prisma.researchRun.findFirst({
      where: { id: parsed.data.researchRunId, projectId: project.id },
    });
    if (!run) return actionFail("Исследование не найдено.");

    await prisma.$transaction(async (tx) => {
      await tx.seedQuery.create({
        data: {
          researchRunId: run.id,
          query: parsed.data.query,
          region: parsed.data.region,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "research.seedQuery.create",
        entityType: "researchRun",
        entityId: run.id,
        summary: `Добавлен seed-запрос «${parsed.data.query}»`,
      });
    });

    revalidatePath("/research");
    revalidatePath(`/research/${run.id}`);
    return actionOk("Seed-запрос добавлен.");
  });
}

export async function transitionResearchAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("research.transition", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const toStatus = String(formData.get("toStatus") ?? "");
    const note = String(formData.get("note") ?? "").trim() || null;

    const run = await prisma.researchRun.findFirst({ where: { id: runId, projectId: project.id } });
    if (!run) return actionFail("Исследование не найдено.");
    if (!canTransitionResearch(run.status, toStatus)) {
      return actionFail("Этот переход статуса не разрешён.");
    }

    await prisma.$transaction(async (tx) => {
      await tx.researchRun.update({
        where: { id: run.id },
        data: {
          status: toStatus,
          startedAt: toStatus === "running" && !run.startedAt ? new Date() : run.startedAt,
          completedAt: toStatus === "completed" ? new Date() : run.completedAt,
        },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "researchRun",
        entityId: run.id,
        fromStatus: run.status,
        toStatus,
        note,
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "research.transition",
        entityType: "researchRun",
        entityId: run.id,
        summary: `Исследование «${run.name}»: ${run.status} → ${toStatus}`,
      });
    });

    revalidatePath("/research");
    revalidatePath(`/research/${run.id}`);
    revalidatePath("/");
    const label = isArticleStatus(toStatus) ? toStatus : RESEARCH_STATUS_META[toStatus as keyof typeof RESEARCH_STATUS_META]?.label ?? toStatus;
    return actionOk(`Статус исследования изменён на «${label}».`);
  });
}

export async function evaluateResearchReadinessAction({
  projectId,
  researchId,
}: {
  projectId: string;
  researchId: string;
}) {
  return evaluateResearchReadiness({ projectId, researchId });
}

/***
 * «Утвердить исследование»: проверяет готовность, сохраняет actor, timestamp,
 * fingerprint и снимок готовности в nullable-поля ResearchRun и AuditLog.
 * Статус исследования не меняется: RESEARCH_STATUSES не содержит approved.
 */
export async function approveResearchAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("research.approve", async () => {
    const project = await getDefaultProject();
    const researchRunId = String(formData.get("researchRunId") ?? "");
    const note = String(formData.get("note") ?? "").trim() || null;

    if (!researchRunId) return actionFail("Не указано исследование.");

    const run = await prisma.researchRun.findFirst({
      where: { id: researchRunId, projectId: project.id },
      select: { id: true, name: true, status: true },
    });
    if (!run) return actionFail("Исследование не найдено.");
    if (run.status === "archived") return actionFail("Архивное исследование нельзя утвердить.");

    const readiness = await evaluateResearchReadiness({
      projectId: project.id,
      researchId: run.id,
    });

    if (!readiness.ready) {
      const reasons = [...readiness.blockingReasons];
      if (reasons.length === 0) {
        reasons.push(...readiness.checks.filter((check) => !check.ok).map((check) => check.label));
      }
      // Предупреждение вместо запрета: обычная неготовность не блокирует утверждение.
      // Действие доступно через «Утвердить с замечаниями» с обязательной причиной.
      return actionFail(
        `Исследование не готово к утверждению. Замечания: ${reasons.join("; ")}. Можно утвердить с замечаниями, указав причину.`,
      );
    }

    const approvedAt = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.researchRun.update({
        where: { id: run.id },
        data: {
          approvedAt,
          approvedBy: "local-user",
          approvalFingerprint: readiness.inputFingerprint,
          readinessSnapshotJson: JSON.stringify(readiness),
        },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "researchRun",
        entityId: run.id,
        fromStatus: run.status,
        toStatus: run.status,
        note: note ?? "Исследование утверждено человеком",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "research.approve",
        entityType: "researchRun",
        entityId: run.id,
        summary: `Исследование «${run.name}» утверждено`,
        details: {
          approvedAt: approvedAt.toISOString(),
          approvedBy: "local-user",
          fingerprint: readiness.inputFingerprint,
          note,
          readiness: {
            ready: readiness.ready,
            checks: readiness.checks,
            missingData: readiness.missingData,
            unsupportedClaims: readiness.unsupportedClaims,
          },
        },
      });
    });

    revalidatePath("/content/workspace");
    revalidatePath("/research");
    revalidatePath(`/research/${run.id}`);
    revalidatePath("/");

    return actionOk(`Исследование «${run.name}» утверждено.`);
  });
}

/***
 * «Утвердить с замечаниями»: осознанное утверждение неполного исследования.
 * Предупреждение вместо запрета: обычная неготовность не блокирует действие.
 * Требуется обязательная причина принятия риска; provenance сохраняется
 * в readinessSnapshotJson и журнале аудита.
 */
export async function approveResearchWithDeviationsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("research.approve.withDeviations", async () => {
    const project = await getDefaultProject();
    const researchRunId = String(formData.get("researchRunId") ?? "");
    const reason = String(formData.get("reason") ?? "").trim();
    const note = String(formData.get("note") ?? "").trim() || null;

    if (!researchRunId) return actionFail("Не указано исследование.");
    if (!reason) {
      return actionFail(
        "Для утверждения с замечаниями укажите причину: почему продолжаете без полных данных.",
      );
    }

    const run = await prisma.researchRun.findFirst({
      where: { id: researchRunId, projectId: project.id },
      select: { id: true, name: true, status: true },
    });
    if (!run) return actionFail("Исследование не найдено.");
    if (run.status === "archived") return actionFail("Архивное исследование нельзя утвердить.");

    const readiness = await evaluateResearchReadiness({
      projectId: project.id,
      researchId: run.id,
    });

    if (readiness.ready) {
      return actionOk(
        "Исследование уже готово: утвердите обычным путём без принятия риска.",
      );
    }

    const unconfirmed = readiness.checks
      .filter((check) => !check.ok)
      .map((check) => check.label);
    const consequences = [
      "Решения по аудитории, темам и каналам будут менее надёжны: часть данных не подтверждена.",
      "Материалы, созданные по этому исследованию, могут слабее соответствовать интересам аудитории.",
      "Рекомендуется обновить исследование, когда появятся данные.",
    ];

    const approvedAt = new Date();
    const snapshot = {
      ...readiness,
      approvedWithDeviations: true,
      unconfirmed,
      consequences,
      riskAcceptance: {
        acceptedAt: approvedAt.toISOString(),
        acceptedBy: "local-user",
        reason,
      },
    };

    await prisma.$transaction(async (tx) => {
      await tx.researchRun.update({
        where: { id: run.id },
        data: {
          approvedAt,
          approvedBy: "local-user",
          approvalFingerprint: readiness.inputFingerprint,
          readinessSnapshotJson: JSON.stringify(snapshot),
        },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "researchRun",
        entityId: run.id,
        fromStatus: run.status,
        toStatus: run.status,
        note: note ?? "Исследование утверждено с замечаниями (принятие риска)",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "research.approve.withDeviations",
        entityType: "researchRun",
        entityId: run.id,
        summary: `Исследование «${run.name}» утверждено с замечаниями`,
        details: {
          approvedAt: approvedAt.toISOString(),
          approvedBy: "local-user",
          fingerprint: readiness.inputFingerprint,
          reason,
          note,
          unconfirmed,
          consequences,
          readiness: {
            ready: readiness.ready,
            checks: readiness.checks,
            missingData: readiness.missingData,
            unsupportedClaims: readiness.unsupportedClaims,
          },
        },
      });
    });

    revalidatePath("/content/workspace");
    revalidatePath("/research");
    revalidatePath(`/research/${run.id}`);
    revalidatePath("/");

    return actionOk(
      `Исследование «${run.name}» утверждено с замечаниями. Неподтверждено: ${unconfirmed.length}. Решения по этим данным менее надёжны; обновите исследование, когда появятся данные.`,
    );
  });
}

/***
 * Снимает утверждение исследования (refusal). Используется, если данные
 * изменились или человек передумал. Ничего не удаляет, только обнуляет поля.
 */
export async function revokeResearchApprovalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("research.approve.revoke", async () => {
    const project = await getDefaultProject();
    const researchRunId = String(formData.get("researchRunId") ?? "");
    const reason = String(formData.get("reason") ?? "").trim() || null;

    const run = await prisma.researchRun.findFirst({
      where: { id: researchRunId, projectId: project.id },
      select: { id: true, name: true, approvedAt: true },
    });
    if (!run) return actionFail("Исследование не найдено.");
    if (!run.approvedAt) return actionFail("Исследование ещё не утверждено.");

    await prisma.$transaction(async (tx) => {
      await tx.researchRun.update({
        where: { id: run.id },
        data: {
          approvedAt: null,
          approvedBy: null,
          approvalFingerprint: null,
          readinessSnapshotJson: null,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "research.approve.revoke",
        entityType: "researchRun",
        entityId: run.id,
        summary: `Утверждение исследования «${run.name}» снято`,
        details: { reason, previousApprovedAt: run.approvedAt?.toISOString() ?? null },
      });
    });

    revalidatePath("/content/workspace");
    revalidatePath("/research");
    revalidatePath(`/research/${run.id}`);
    revalidatePath("/");
    return actionOk(`Утверждение исследования «${run.name}» снято.`);
  });
}

