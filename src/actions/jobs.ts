"use server";

import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import { actionFail, actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { DANGEROUS_JOB_TYPES, inferDedupeKey } from "@/lib/jobs/keys";
import { claimJob } from "@/lib/jobs/queue";
import {
  appendJobLog,
  cancelJob,
  completeJob,
  failJob,
  pauseJob,
  resumeJob,
  updateJobProgress,
  waitJob,
} from "@/lib/jobs/queue";
import { jobTypeLabel } from "@/lib/job-types";
import { logger } from "@/lib/logger";
import { getDefaultProject } from "@/lib/project";
import {
  jobDangerousResumeSchema,
  jobLogSchema,
  jobProblemSchema,
  jobProgressSchema,
  jobResultSchema,
  jobSchema,
  jobWaitSchema,
} from "@/lib/validation";

function revalidateJobs() {
  revalidatePath("/jobs");
  revalidatePath("/");
}

async function loadJob(projectId: string, jobId: string) {
  return prisma.job.findFirst({ where: { id: jobId, projectId } });
}

export async function createJobAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("job.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(jobSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const dedupeKey = parsed.data.dedupeKey ?? inferDedupeKey(parsed.data.type, parsed.data.payload ?? null);
    if (dedupeKey) {
      const existing = await prisma.job.findFirst({
        where: { projectId: project.id, dedupeKey },
      });
      if (existing) {
        return actionOk(
          `Задание с таким ключом идемпотентности уже существует: ${existing.id} (${existing.status}).`,
        );
      }
    }

    const job = await prisma.$transaction(async (tx) => {
      const created = await tx.job.create({
        data: {
          projectId: project.id,
          type: parsed.data.type,
          title: parsed.data.title,
          payload: parsed.data.payload ?? null,
          status: "queued",
          dedupeKey,
          relatedType: parsed.data.relatedType ?? null,
          relatedId: parsed.data.relatedId ?? null,
          maxAttempts: parsed.data.maxAttempts,
          testRunId: project.activeTestRunId ?? null,
        },
      });
      await tx.jobLog.create({
        data: { jobId: created.id, level: "info", message: "Задание поставлено в очередь" },
      });
      await tx.statusHistory.create({
        data: {
          projectId: project.id,
          entityType: "job",
          entityId: created.id,
          toStatus: "queued",
          note: "Задание поставлено в очередь",
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "job.create",
        entityType: "job",
        entityId: created.id,
        summary: `Создано задание «${created.title}» (${created.type})`,
        details: { dedupeKey },
      });
      return created;
    });

    revalidateJobs();
    return actionOk(
      `Задание «${job.title}» (${jobTypeLabel(job.type)}) поставлено в очередь${dedupeKey ? `; ключ: ${dedupeKey}` : ""}.`,
    );
  });
}

export async function startJobAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("job.start", async () => {
    const project = await getDefaultProject();
    const jobId = String(formData.get("jobId") ?? "");
    const expectedStatus = String(formData.get("expectedStatus") ?? "");
    const job = await loadJob(project.id, jobId);
    if (!job) return actionFail("Задание не найдено.");
    if (expectedStatus && job.status !== expectedStatus) {
      return actionFail(
        `Статус задания изменился: ожидался «${expectedStatus}», сейчас «${job.status}». Обновите страницу.`,
      );
    }
    if (!["queued", "waiting-user"].includes(job.status)) {
      return actionFail("Взять в работу можно только задание в очереди или ожидании.");
    }
    if (DANGEROUS_JOB_TYPES.has(job.type) && job.status === "waiting-user") {
      return actionFail(
        "Опасное задание нельзя запустить из ожидания. Сначала проверьте результат в CMS по slug/внешнему ID и подтвердите проверку отдельной фразой.",
      );
    }
    const claimed = await claimJob(project.id, job.id, "local-user", expectedStatus || undefined);
    if (!claimed) return actionFail("Задание уже изменилось. Обновите страницу.");
    revalidateJobs();
    return actionOk(`Задание «${claimed.title}» взято в работу.`);
  });
}

export async function pauseJobAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("job.pause", async () => {
    const project = await getDefaultProject();
    const jobId = String(formData.get("jobId") ?? "");
    const expectedStatus = String(formData.get("expectedStatus") ?? "");
    const job = await loadJob(project.id, jobId);
    if (!job) return actionFail("Задание не найдено.");
    if (expectedStatus && job.status !== expectedStatus) {
      return actionFail(
        `Статус задания изменился: ожидался «${expectedStatus}», сейчас «${job.status}». Обновите страницу.`,
      );
    }
    const updated = await pauseJob(job.id, expectedStatus || undefined);
    if (!updated) return actionFail("Это задание нельзя поставить на паузу.");
    revalidateJobs();
    return actionOk("Задание поставлено на паузу.");
  });
}

export async function resumeJobAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("job.resume", async () => {
    const project = await getDefaultProject();
    const jobId = String(formData.get("jobId") ?? "");
    const expectedStatus = String(formData.get("expectedStatus") ?? "");
    const job = await loadJob(project.id, jobId);
    if (!job) return actionFail("Задание не найдено.");
    if (expectedStatus && job.status !== expectedStatus) {
      return actionFail(
        `Статус задания изменился: ожидался «${expectedStatus}», сейчас «${job.status}». Обновите страницу.`,
      );
    }
    const updated = await resumeJob(job.id, expectedStatus || undefined);
    if (!updated) return actionFail("Продолжить можно только задание на паузе.");
    revalidateJobs();
    return actionOk("Задание возвращено в очередь.");
  });
}

export async function cancelJobAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("job.cancel", async () => {
    const project = await getDefaultProject();
    const jobId = String(formData.get("jobId") ?? "");
    const expectedStatus = String(formData.get("expectedStatus") ?? "");
    const job = await loadJob(project.id, jobId);
    if (!job) return actionFail("Задание не найдено.");
    if (expectedStatus && job.status !== expectedStatus) {
      return actionFail(
        `Статус задания изменился: ожидался «${expectedStatus}», сейчас «${job.status}». Обновите страницу.`,
      );
    }
    const updated = await cancelJob(job.id, expectedStatus || undefined);
    if (!updated) return actionFail("Завершённое задание нельзя отменить.");
    revalidateJobs();
    return actionOk("Задание отменено.");
  });
}

export async function retryJobAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("job.retry", async () => {
    const project = await getDefaultProject();
    const jobId = String(formData.get("jobId") ?? "");
    const expectedStatus = String(formData.get("expectedStatus") ?? "");
    const job = await loadJob(project.id, jobId);
    if (!job) return actionFail("Задание не найдено.");
    if (expectedStatus && job.status !== expectedStatus) {
      return actionFail(
        `Статус задания изменился: ожидался «${expectedStatus}», сейчас «${job.status}». Обновите страницу.`,
      );
    }
    if (!["failed", "waiting-user"].includes(job.status)) {
      return actionFail("Повторить можно только неудачное или ожидающее задание.");
    }
    if (DANGEROUS_JOB_TYPES.has(job.type) && job.status === "waiting-user") {
      return actionFail(
        "Опасное действие остановлено: сначала проверьте CMS по slug/внешнему ID и убедитесь, что результат не был создан.",
      );
    }
    await prisma.$transaction(async (tx) => {
      await tx.job.update({
        where: { id: job.id },
        data: {
          status: "queued",
          error: null,
          result: null,
          waitingFor: null,
          currentStage: "Повтор после ошибки",
          finishedAt: null,
          lockedBy: null,
          lockedAt: null,
          heartbeatAt: null,
        },
      });
      await tx.jobLog.create({
        data: { jobId: job.id, level: "warn", message: "Задание возвращено в очередь на повтор" },
      });
      await tx.statusHistory.create({
        data: {
          projectId: project.id,
          entityType: "job",
          entityId: job.id,
          fromStatus: job.status,
          toStatus: "queued",
          note: "Повтор после ошибки",
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "job.retry",
        entityType: "job",
        entityId: job.id,
        summary: `Задание «${job.title}» возвращено в очередь`,
      });
    });
    revalidateJobs();
    return actionOk("Задание возвращено в очередь.");
  });
}

export async function updateJobProgressAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("job.progress", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(jobProgressSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const job = await loadJob(project.id, parsed.data.jobId);
    if (!job) return actionFail("Задание не найдено.");
    if (parsed.data.expectedStatus && job.status !== parsed.data.expectedStatus) {
      return actionFail(
        `Статус задания изменился: ожидался «${parsed.data.expectedStatus}», сейчас «${job.status}». Обновите страницу.`,
      );
    }
    if (!["running", "waiting-user"].includes(job.status)) {
      return actionFail("Прогресс можно обновлять только для активного задания.");
    }
    await updateJobProgress({
      jobId: job.id,
      progress: parsed.data.progress,
      currentStage: parsed.data.currentStage ?? null,
      message: parsed.data.message,
    });
    revalidateJobs();
    return actionOk("Прогресс задания обновлён.");
  });
}

export async function confirmDangerousResumeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("job.dangerous.resume", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(jobDangerousResumeSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const job = await loadJob(project.id, parsed.data.jobId);
    if (!job) return actionFail("Задание не найдено.");
    if (parsed.data.expectedStatus && job.status !== parsed.data.expectedStatus) {
      return actionFail(
        `Статус задания изменился: ожидался «${parsed.data.expectedStatus}», сейчас «${job.status}». Обновите страницу.`,
      );
    }
    if (!DANGEROUS_JOB_TYPES.has(job.type) || job.status !== "waiting-user") {
      return actionFail("Это задание не требует подтверждения проверки.");
    }
    const expected = `ПРОВЕРЕНО: ${job.dedupeKey ?? job.id}`;
    if (parsed.data.confirmation !== expected) {
      return actionFail(`Проверка не подтверждена. Введите точную фразу: ${expected}`);
    }

    await prisma.$transaction(async (tx) => {
      const updated = await tx.job.updateMany({
        where: { id: job.id, status: "waiting-user" },
        data: {
          status: "queued",
          error: null,
          result: null,
          waitingFor: null,
          currentStage: "Повтор после проверки результата",
          finishedAt: null,
          lockedBy: null,
          lockedAt: null,
          heartbeatAt: null,
        },
      });
      if (updated.count === 0) {
        throw new Error("Статус задания уже изменился. Обновите страницу.");
      }
      await tx.jobLog.create({
        data: {
          jobId: job.id,
          level: "warn",
          message: `Пользователь подтвердил проверку результата. Задание возвращено в очередь: ${expected}`,
        },
      });
      await tx.statusHistory.create({
        data: {
          projectId: project.id,
          entityType: "job",
          entityId: job.id,
          fromStatus: job.status,
          toStatus: "queued",
          note: "Проверка результата подтверждена",
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "job.dangerous.resume",
        entityType: "job",
        entityId: job.id,
        summary: `Опасное задание «${job.title}» возвращено в очередь после проверки`,
      });
    });

    revalidateJobs();
    return actionOk("Проверка подтверждена. Задание возвращено в очередь.");
  });
}

export async function waitJobAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("job.wait", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(jobWaitSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const job = await loadJob(project.id, parsed.data.jobId);
    if (!job) return actionFail("Задание не найдено.");
    if (!["queued", "running", "waiting-user", "paused"].includes(job.status)) {
      return actionFail("Задание уже завершено.");
    }
    const updated = await waitJob(job.id, parsed.data.reason, parsed.data.expectedStatus || undefined);
    if (!updated) return actionFail("Не удалось перевести задание в ожидание.");
    revalidateJobs();
    return actionOk("Задание ждёт пользователя.");
  });
}

export async function completeJobAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("job.complete", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(jobResultSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const job = await loadJob(project.id, parsed.data.jobId);
    if (!job) return actionFail("Задание не найдено.");
    if (job.status === "completed") return actionOk("Задание уже завершено.");
    if (["cancelled"].includes(job.status)) return actionFail("Отменённое задание нельзя завершить.");
    const updated = await completeJob(job.id, parsed.data.result ?? null, parsed.data.expectedStatus || undefined);
    if (!updated) return actionFail("Не удалось завершить задание.");
    revalidateJobs();
    return actionOk("Задание завершено.");
  });
}

export async function failJobAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("job.fail", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(jobProblemSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const job = await loadJob(project.id, parsed.data.jobId);
    if (!job) return actionFail("Задание не найдено.");
    if (["completed", "cancelled"].includes(job.status)) {
      return actionFail("Завершённое или отменённое задание нельзя пометить ошибкой.");
    }
    const updated = await failJob(job.id, parsed.data.error, parsed.data.expectedStatus || undefined);
    if (!updated) return actionFail("Не удалось обновить задание.");
    revalidateJobs();
    return actionOk("Задание помечено как failed.");
  });
}

export async function addJobLogAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("job.log", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(jobLogSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const job = await loadJob(project.id, parsed.data.jobId);
    if (!job) return actionFail("Задание не найдено.");
    await appendJobLog(job.id, parsed.data.message, {
      level: parsed.data.level,
      data: parsed.data.data,
    });
    await logger.info("job.log.added", { jobId: job.id, level: parsed.data.level });
    revalidateJobs();
    return actionOk("Запись добавлена в журнал задания.");
  });
}
