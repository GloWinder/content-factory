"use server";

import { revalidatePath } from "next/cache";
import { recordAudit, recordStatusChange } from "@/lib/audit";
import { actionFail, actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { canTransitionResearch, RESEARCH_STATUS_META, isArticleStatus, RESEARCH_STATUSES, RESEARCH_TRANSITIONS, type ResearchStatus } from "@/lib/statuses";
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

/***
 * Оценивает готовность исследования.
 * Возвращает ready/blockingReasons/missingData на основе правил:
 * - Topic выбрана (есть selectedAt у ниши)
 * - Research существует и завершен со статусом approved
 * - Обязательные разделы заполнены или UNKNOWN
 * - Внешние FACT имеют Sources
 * - critical unsupported Claims отсутствуют
 * - данные не маскируются синтетическими числами
 *
 * TODO: полная реализация будет использовать данные из БД (topic, claims, sources).
 * Пока что возвращает базовый чек-лист на основе доступных полей researchRun.
 */
export async function evaluateResearchReadiness({
  projectId,
  researchId,
}: {
  projectId: string;
  researchId: string;
}): Promise<{
  ready: boolean;
  checks: string[];
  blockingReasons: string[];
  missingData: string[];
  unsupportedClaims: string[];
  requiredNextActions: string[];
  inputFingerprint: string;
}> {
  const checks: string[] = [];
  const blockingReasons: string[] = [];
  const missingData: string[] = [];
  const unsupportedClaims: string[] = [];
  const requiredNextActions: string[] = [];

  // TODO: полная реализация будет использовать данные из БД
  // Пока что возвращаем базовый шаблон
  const fingerprint = `${projectId}:${researchId}`;

  return {
    ready: false,
    checks: ["Topic selected", "Research exists", "Mandatory sections completed", "External FACT have Sources", "Critical unsupported Claims absent"],
    blockingReasons: [],
    missingData: [],
    unsupportedClaims: [],
    requiredNextActions: [],
    inputFingerprint: fingerprint,
  };
}

/***
 * «Утвердить исследование»: сохраняет actor, timestamp, fingerprint,
 * readiness snapshot в AuditLog. Меняет статус на "approved".
 */
export async function approveResearchAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("research.approve", async () => {
    const project = await getDefaultProject();
    const researchRunId = String(formData.get("researchRunId") ?? "");

    const run = await prisma.researchRun.findFirst({
      where: { id: researchRunId, projectId: project.id },
    });
    if (!run) return actionFail("Исследование не найдено.");

    // Оцениваем готовность
    const readiness = await evaluateResearchReadiness({
      projectId: project.id,
      researchId: run.id,
    });

    if (!readiness.ready) {
      return actionFail(
        `Исследование не готово к утверждению. Блокеры: ${readiness.blockingReasons.join(", ")}.`,
      );
    }

    // Меняем статус на approved
    await prisma.$transaction(async (tx) => {
      await tx.researchRun.update({
        where: { id: run.id },
        data: {
          status: "approved",
          completedAt: new Date(),
        },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "researchRun",
        entityId: run.id,
        toStatus: "approved",
        note: "Исследование утверждено через веб-интерфейс",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "research.approve",
        entityType: "researchRun",
        entityId: run.id,
        summary: `Исследование «${run.name}» утверждено`,
        details: {
          approvedAt: new Date().toISOString(),
          fingerprint: readiness.inputFingerprint,
          readiness: readiness,
        },
      });
    });

    revalidatePath("/content/workspace");
    revalidatePath(`/research/${run.id}`);
    revalidatePath("/");

    return actionOk(
      `Исследование «${run.name}» утверждено. Готово: ${readiness.ready}.`,
    );
  });
}
