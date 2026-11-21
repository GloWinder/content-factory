import type { Job, Prisma } from "@prisma/client";
import { recordStatusChange } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { DANGEROUS_JOB_TYPES } from "@/lib/jobs/keys";
import { StaleStatusError } from "@/lib/status-guard";

export { DANGEROUS_JOB_TYPES };

async function guardedJobUpdate(
  tx: Prisma.TransactionClient,
  jobId: string,
  expectedStatus: string | null | undefined,
  data: Prisma.JobUpdateManyMutationInput,
) {
  const updated = await tx.job.updateMany({
    where: { id: jobId, ...(expectedStatus ? { status: expectedStatus } : {}) },
    data,
  });
  if (updated.count === 0) {
    throw new StaleStatusError("задания", expectedStatus ?? "активный");
  }
  return tx.job.findUniqueOrThrow({ where: { id: jobId } });
}

export async function appendJobLog(
  jobId: string,
  message: string,
  options: { level?: string; data?: unknown } = {},
) {
  return prisma.jobLog.create({
    data: {
      jobId,
      level: options.level ?? "info",
      message,
      data: options.data === undefined ? null : JSON.stringify(options.data).slice(0, 10_000),
    },
  });
}

export async function claimJob(
  projectId: string,
  jobId: string,
  workerId: string,
  expectedStatus?: string | null,
) {
  const job = await prisma.$transaction(async (tx) => {
    const current = await tx.job.findFirst({ where: { id: jobId, projectId } });
    if (!current) return null;
    if (current.status === "running" && current.lockedBy === workerId) return current;
    if (current.status !== "queued" && current.status !== "waiting-user") return null;
    if (expectedStatus && current.status !== expectedStatus) {
      throw new StaleStatusError("задания", expectedStatus, current.status);
    }

    const updated = await guardedJobUpdate(tx, current.id, current.status, {
      status: "running",
      attempts: { increment: 1 },
      startedAt: current.startedAt ?? new Date(),
      finishedAt: null,
      lockedBy: workerId,
      lockedAt: new Date(),
      heartbeatAt: new Date(),
      currentStage: current.currentStage ?? "Запуск",
      waitingFor: null,
      error: null,
    });
    await tx.jobLog.create({
      data: {
        jobId: updated.id,
        level: "info",
        message: `Задание взято в работу: ${workerId}`,
      },
    });
    await recordStatusChange(tx, {
      projectId,
      entityType: "job",
      entityId: updated.id,
      fromStatus: current.status,
      toStatus: "running",
      note: `Взято в работу: ${workerId}`,
    });
    return updated;
  });
  return job;
}

export async function claimNextJob(
  projectId: string,
  workerId: string,
  types: readonly string[],
): Promise<Job | null> {
  const candidate = await prisma.job.findFirst({
    where: {
      projectId,
      status: "queued",
      ...(types.length > 0 ? { type: { in: [...types] } } : {}),
    },
    orderBy: { createdAt: "asc" },
  });
  if (!candidate) return null;
  return claimJob(projectId, candidate.id, workerId);
}

export async function heartbeatJob(jobId: string, workerId: string) {
  await prisma.job.updateMany({
    where: { id: jobId, status: "running", lockedBy: workerId },
    data: { heartbeatAt: new Date() },
  });
}

export async function updateJobProgress(input: {
  jobId: string;
  progress: number;
  currentStage?: string | null;
  message?: string;
}) {
  const progress = Math.max(0, Math.min(100, Math.round(input.progress)));
  const job = await prisma.$transaction(async (tx) => {
    const updated = await tx.job.update({
      where: { id: input.jobId },
      data: {
        progress,
        currentStage: input.currentStage ?? undefined,
        heartbeatAt: new Date(),
      },
    });
    if (input.message) {
      await tx.jobLog.create({
        data: { jobId: input.jobId, level: "info", message: input.message },
      });
    }
    return updated;
  });
  return job;
}

export async function completeJob(
  jobId: string,
  result: string | null,
  expectedStatus?: string | null,
) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.job.findUnique({ where: { id: jobId } });
    if (!current) return null;
    if (current.status === "completed") return current;
    if (expectedStatus && current.status !== expectedStatus) {
      throw new StaleStatusError("задания", expectedStatus, current.status);
    }

    const updated = await guardedJobUpdate(tx, jobId, current.status, {
      status: "completed",
      progress: 100,
      result,
      error: null,
      finishedAt: new Date(),
      lockedBy: null,
      lockedAt: null,
      heartbeatAt: null,
      waitingFor: null,
    });
    await tx.jobLog.create({
      data: { jobId, level: "info", message: "Задание завершено" },
    });
    await recordStatusChange(tx, {
      projectId: current.projectId,
      entityType: "job",
      entityId: jobId,
      fromStatus: current.status,
      toStatus: "completed",
      note: "Задание завершено",
    });
    return updated;
  });
}

export async function failJob(jobId: string, error: string, expectedStatus?: string | null) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.job.findUnique({ where: { id: jobId } });
    if (!current) return null;
    if (current.status === "cancelled" || current.status === "completed") return current;
    if (expectedStatus && current.status !== expectedStatus) {
      throw new StaleStatusError("задания", expectedStatus, current.status);
    }

    const updated = await guardedJobUpdate(tx, jobId, current.status, {
      status: "failed",
      error,
      finishedAt: new Date(),
      lockedBy: null,
      lockedAt: null,
      heartbeatAt: null,
    });
    await tx.jobLog.create({
      data: { jobId, level: "error", message: error.slice(0, 2000) },
    });
    await recordStatusChange(tx, {
      projectId: current.projectId,
      entityType: "job",
      entityId: jobId,
      fromStatus: current.status,
      toStatus: "failed",
      note: error.slice(0, 1000),
    });
    return updated;
  });
}

export async function waitJob(jobId: string, reason: string, expectedStatus?: string | null) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.job.findUnique({ where: { id: jobId } });
    if (!current) return null;
    if (expectedStatus && current.status !== expectedStatus) {
      throw new StaleStatusError("задания", expectedStatus, current.status);
    }
    const updated = await guardedJobUpdate(tx, jobId, current.status, {
      status: "waiting-user",
      waitingFor: reason,
      currentStage: "Ожидание пользователя",
      lockedBy: null,
      lockedAt: null,
      heartbeatAt: null,
    });
    await tx.jobLog.create({
      data: { jobId, level: "warn", message: reason },
    });
    await recordStatusChange(tx, {
      projectId: current.projectId,
      entityType: "job",
      entityId: jobId,
      fromStatus: current.status,
      toStatus: "waiting-user",
      note: reason.slice(0, 1000),
    });
    return updated;
  });
}

export async function pauseJob(jobId: string, expectedStatus?: string | null) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.job.findUnique({ where: { id: jobId } });
    if (!current) return null;
    if (current.status === "paused") return current;
    if (!["queued", "running", "waiting-user"].includes(current.status)) return null;
    if (expectedStatus && current.status !== expectedStatus) {
      throw new StaleStatusError("задания", expectedStatus, current.status);
    }

    const updated = await guardedJobUpdate(tx, jobId, current.status, {
      status: "paused",
      lockedBy: null,
      lockedAt: null,
      heartbeatAt: null,
    });
    await tx.jobLog.create({ data: { jobId, level: "info", message: "Задание поставлено на паузу" } });
    await recordStatusChange(tx, {
      projectId: current.projectId,
      entityType: "job",
      entityId: jobId,
      fromStatus: current.status,
      toStatus: "paused",
      note: "Пауза",
    });
    return updated;
  });
}

export async function resumeJob(jobId: string, expectedStatus?: string | null) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.job.findUnique({ where: { id: jobId } });
    if (!current) return null;
    if (current.status !== "paused") return null;
    if (expectedStatus && current.status !== expectedStatus) {
      throw new StaleStatusError("задания", expectedStatus, current.status);
    }

    const updated = await guardedJobUpdate(tx, jobId, current.status, {
      status: "queued",
      waitingFor: null,
      finishedAt: null,
    });
    await tx.jobLog.create({ data: { jobId, level: "info", message: "Задание возвращено в очередь" } });
    await recordStatusChange(tx, {
      projectId: current.projectId,
      entityType: "job",
      entityId: jobId,
      fromStatus: current.status,
      toStatus: "queued",
      note: "Продолжение после паузы",
    });
    return updated;
  });
}

export async function cancelJob(jobId: string, expectedStatus?: string | null) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.job.findUnique({ where: { id: jobId } });
    if (!current) return null;
    if (current.status === "cancelled") return current;
    if (["completed"].includes(current.status)) return null;
    if (expectedStatus && current.status !== expectedStatus) {
      throw new StaleStatusError("задания", expectedStatus, current.status);
    }

    const updated = await guardedJobUpdate(tx, jobId, current.status, {
      status: "cancelled",
      finishedAt: new Date(),
      lockedBy: null,
      lockedAt: null,
      heartbeatAt: null,
    });
    await tx.jobLog.create({ data: { jobId, level: "warn", message: "Задание отменено" } });
    await recordStatusChange(tx, {
      projectId: current.projectId,
      entityType: "job",
      entityId: jobId,
      fromStatus: current.status,
      toStatus: "cancelled",
      note: "Отменено",
    });
    return updated;
  });
}

export async function recoverInterruptedJobs(projectId: string, staleAfterMs = 120_000) {
  const cutoff = new Date(Date.now() - staleAfterMs);
  const jobs = await prisma.job.findMany({
    where: {
      projectId,
      status: "running",
      OR: [{ heartbeatAt: { lt: cutoff } }, { heartbeatAt: null }],
    },
  });

  for (const job of jobs) {
    const dangerous = DANGEROUS_JOB_TYPES.has(job.type);
    await prisma.$transaction(async (tx) => {
      await tx.job.update({
        where: { id: job.id },
        data: {
          status: dangerous ? "waiting-user" : "queued",
          lockedBy: null,
          lockedAt: null,
          heartbeatAt: null,
          currentStage: dangerous ? "Проверка после перезапуска" : "Восстановлено после перезапуска",
          waitingFor: dangerous
            ? "Предыдущий результат неизвестен. Проверьте CMS по slug/внешнему ID перед повторным запуском."
            : null,
        },
      });
      await tx.jobLog.create({
        data: {
          jobId: job.id,
          level: "warn",
          message: dangerous
            ? "Приложение перезапущено. Опасное действие не перезапускается автоматически: проверьте результат по slug/ID."
            : "Приложение перезапущено. Задание возвращено в очередь.",
        },
      });
      await recordStatusChange(tx, {
        projectId,
        entityType: "job",
        entityId: job.id,
        fromStatus: "running",
        toStatus: dangerous ? "waiting-user" : "queued",
        note: "Восстановление после перезапуска",
      });
    });
  }
  return jobs.length;
}
