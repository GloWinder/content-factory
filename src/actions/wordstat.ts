"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { recordAudit } from "@/lib/audit";
import { actionFail, actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import {
  WORDSTAT_STATUS_LABELS,
  directionSeedPhrases,
  logWordstat,
  recalcRun,
  resumeWordstatRun,
  setResultJunk,
  stopWordstatRun,
} from "@/lib/wordstat-runs";
import { normalizePhrase, parsePhraseList, hasWordstatOperators } from "@/lib/wordstat-phrases";
import { wordstatRunCreateSchema } from "@/lib/validation";

export async function createWordstatRunAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let createdId: string | null = null;

  const result = await runAction("wordstat.run.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(wordstatRunCreateSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const direction = parsed.data.directionId
      ? await prisma.direction.findFirst({
          where: { id: parsed.data.directionId, projectId: project.id },
          select: { id: true, name: true },
        })
      : null;
    if (parsed.data.directionId && !direction) {
      return actionFail("Направление не найдено.");
    }

    const fromDirection = await directionSeedPhrases(project.id, direction?.id);
    const manual = parsePhraseList(parsed.data.phrases);
    const seen = new Set<string>();
    const phrases: string[] = [];
    for (const phrase of [...fromDirection, ...manual]) {
      const key = normalizePhrase(phrase);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      phrases.push(phrase);
      if (phrases.length >= parsed.data.maxPhrases) break;
    }

    if (phrases.length === 0) {
      return actionFail(
        "Нет исходных фраз. Укажите фразы вручную или выберите направление, у тем которого заполнен целевой запрос.",
      );
    }

    const withOperators = phrases.find(hasWordstatOperators);
    if (withOperators) {
      return actionFail(
        `Фраза «${withOperators}» содержит оператор Wordstat. Для широкой семантики укажите фразу без операторов: уточнения система добавит сама.`,
      );
    }

    const name = direction
      ? `Wordstat: ${direction.name} — ${new Date().toISOString().slice(0, 10)}`
      : `Wordstat: ${parsed.data.region} — ${new Date().toISOString().slice(0, 10)}`;

    const run = await prisma.$transaction(async (tx) => {
      const created = await tx.wordstatRun.create({
        data: {
          projectId: project.id,
          directionId: direction?.id ?? null,
          name,
          region: parsed.data.region,
          device: parsed.data.device,
          includeDynamics: parsed.data.includeDynamics,
          includeRegions: parsed.data.includeRegions,
          collectPhrase: parsed.data.collectPhrase,
          collectWordForms: parsed.data.collectWordForms,
          collectExact: parsed.data.collectExact,
          refineTop: parsed.data.refineTop,
          maxPhrases: parsed.data.maxPhrases,
          delayMs: parsed.data.delaySeconds * 1000,
          mode: "visible",
          status: "running",
          testRunId: project.activeTestRunId ?? null,
          totalCount: phrases.length,
          startedAt: new Date(),
        },
      });
      await tx.wordstatQuery.createMany({
        data: phrases.map((phrase, index) => ({
          runId: created.id,
          position: index + 1,
          seedPhrase: phrase,
          sourceExpression: phrase,
          kind: "broad",
          frequencyType: "broad",
          operator: "",
          status: "pending",
        })),
      });
      await logWordstat(tx, created.id, "info", "Запуск создан", {
        phrases: phrases.length,
        region: parsed.data.region,
        device: parsed.data.device,
        delayMs: parsed.data.delaySeconds * 1000,
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "wordstat.run.create",
        entityType: "wordstatRun",
        entityId: created.id,
        summary: `Создан запуск Wordstat на ${phrases.length} фраз`,
        details: { region: parsed.data.region, device: parsed.data.device },
      });
      return created;
    });

    createdId = run.id;
    revalidatePath("/wordstat");
    revalidatePath("/research");
    return actionOk("Запуск Wordstat создан. Передайте его агенту wordstat-researcher.");
  });

  if (result?.ok && createdId) {
    redirect(`/wordstat?run=${createdId}`);
  }
  return result;
}

export async function stopWordstatRunAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("wordstat.run.stop", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const run = await stopWordstatRun(runId, project.id);
    revalidatePath("/wordstat");
    return actionOk(`Запуск остановлен: ${WORDSTAT_STATUS_LABELS[run.status] ?? run.status}.`);
  });
}

export async function resumeWordstatRunAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("wordstat.run.resume", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const run = await resumeWordstatRun(runId, project.id);
    revalidatePath("/wordstat");
    return actionOk(`Запуск продолжен: ${WORDSTAT_STATUS_LABELS[run.status] ?? run.status}.`);
  });
}

export async function toggleWordstatJunkAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("wordstat.result.junk", async () => {
    const project = await getDefaultProject();
    const resultId = String(formData.get("resultId") ?? "");
    const isJunk = String(formData.get("isJunk") ?? "1") === "1";
    const reason = String(formData.get("reason") ?? "").trim();
    await setResultJunk(resultId, project.id, isJunk, reason || null);
    revalidatePath("/wordstat");
    return actionOk(isJunk ? "Фраза исключена из результатов." : "Фраза возвращена в результаты.");
  });
}

export async function toggleWordstatPhraseAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("wordstat.result.junk.normalized", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const normalized = String(formData.get("normalized") ?? "");
    const isJunk = String(formData.get("isJunk") ?? "1") === "1";
    const reason = String(formData.get("reason") ?? "").trim();

    const rows = await prisma.wordstatResult.findMany({
      where: { runId, normalized, run: { projectId: project.id } },
      select: { id: true },
    });
    if (rows.length === 0) return actionFail("Фраза не найдена.");

    await prisma.$transaction(async (tx) => {
      await tx.wordstatResult.updateMany({
        where: { id: { in: rows.map((row) => row.id) } },
        data: { isJunk, junkReason: isJunk ? reason || "Исключено по нормализованной форме" : null },
      });
      await logWordstat(
        tx,
        runId,
        "info",
        isJunk ? `Нормализованная фраза исключена: ${normalized}` : `Нормализованная фраза возвращена: ${normalized}`,
        { reason: reason || null, rows: rows.length },
      );
      await recalcRun(tx, runId);
    });
    revalidatePath("/wordstat");
    return actionOk(
      isJunk
        ? `Исключены все вхождения фразы (${rows.length}).`
        : `Возвращены все вхождения фразы (${rows.length}).`,
    );
  });
}
