"use server";

import { revalidatePath } from "next/cache";
import { recordAudit, recordStatusChange } from "@/lib/audit";
import { actionFail, actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { canTransitionResearch, RESEARCH_STATUS_META, isArticleStatus } from "@/lib/statuses";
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
