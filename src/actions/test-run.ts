"use server";

import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import {
  actionFail,
  actionOk,
  formToObject,
  parseWith,
  runAction,
  type ActionState,
} from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { cleanupTestRunData } from "@/lib/test-run-service";
import { testRunCleanupSchema, testRunStartSchema } from "@/lib/validation";

function revalidateTestRunPages() {
  revalidatePath("/settings");
  revalidatePath("/inbox");
  revalidatePath("/");
}

export async function startTestRunAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("test_run.start", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(testRunStartSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    if (project.environment !== "TEST") {
      return actionFail(
        `Тестовый прогон можно начать только в TEST. Сейчас environment=${project.environment}.`,
      );
    }
    if (project.activeTestRunId) {
      return actionFail(
        `Уже активен testRunId=${project.activeTestRunId}. Завершите его или очистите перед новым запуском.`,
      );
    }

    const testRun = await prisma.$transaction(async (tx) => {
      const created = await tx.testRun.create({
        data: {
          projectId: project.id,
          label: parsed.data.label ?? `E2E ${new Date().toISOString()}`,
          status: "active",
        },
      });
      await tx.project.update({
        where: { id: project.id },
        data: { activeTestRunId: created.id },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "test_run.start",
        entityType: "testRun",
        entityId: created.id,
        summary: `Начат тестовый прогон ${created.id}`,
      });
      return created;
    });

    revalidateTestRunPages();
    return actionOk(
      `Тестовый прогон начат: ${testRun.id}. Все новые сущности будут помечены этим testRunId.`,
    );
  });
}

export async function finishTestRunAction(
  _prev: ActionState,
  _formData: FormData,
): Promise<ActionState> {
  return runAction("test_run.finish", async () => {
    const project = await getDefaultProject();
    if (!project.activeTestRunId) return actionFail("Активного тестового прогона нет.");

    await prisma.$transaction(async (tx) => {
      await tx.testRun.updateMany({
        where: { id: project.activeTestRunId!, projectId: project.id },
        data: { status: "finished", finishedAt: new Date() },
      });
      await tx.project.update({
        where: { id: project.id },
        data: { activeTestRunId: null },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "test_run.finish",
        entityType: "testRun",
        entityId: project.activeTestRunId,
        summary: "Тестовый прогон завершён. Данные сохранены до очистки.",
      });
    });

    revalidateTestRunPages();
    return actionOk("Тестовый прогон завершён. Тестовые данные можно очистить.");
  });
}

export async function cleanupTestRunAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("test_run.cleanup", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(testRunCleanupSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    if (project.environment === "PRODUCTION") {
      return actionFail("Очистка E2E-run запрещена в PRODUCTION. Сначала переключите проект в TEST.");
    }

    const testRun = await prisma.testRun.findFirst({
      where: { id: parsed.data.testRunId, projectId: project.id },
    });
    if (!testRun) return actionFail("Тестовый прогон не найден.");
    const expectedPhrase = `CLEANUP ${testRun.id}`;
    if (parsed.data.confirmation !== expectedPhrase) {
      return actionFail(`Введите точную фразу: ${expectedPhrase}`);
    }

    const counts = await cleanupTestRunData(project.id, testRun.id);

    revalidateTestRunPages();
    return actionOk(
      `Тестовый прогон очищен: Critic ${counts.criticReports}, калибровки ${counts.calibrationRuns}, публикации ${counts.publications}, изображения ${counts.images}, статьи ${counts.articles}, ТЗ ${counts.briefs}, темы ${counts.topics}, задания ${counts.jobs}, направления ${counts.directions}.`,
    );
  });
}
