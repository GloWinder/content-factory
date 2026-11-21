import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeApiRequest } from "@/lib/api-auth";
import { prisma } from "@/lib/db";
import {
  appendJobLog,
  cancelJob,
  claimJob,
  completeJob,
  failJob,
  heartbeatJob,
  pauseJob,
  resumeJob,
  updateJobProgress,
  waitJob,
} from "@/lib/jobs/queue";
import { logger } from "@/lib/logger";
import { getDefaultProject } from "@/lib/project";
import { StaleStatusError } from "@/lib/status-guard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  action: z.enum([
    "claim",
    "heartbeat",
    "progress",
    "log",
    "wait",
    "complete",
    "fail",
    "pause",
    "resume",
    "cancel",
  ]),
  workerId: z.string().trim().max(200).optional(),
  expectedStatus: z.string().trim().max(40).optional(),
  progress: z.coerce.number().int().min(0).max(100).optional(),
  currentStage: z.string().trim().max(200).optional(),
  message: z.string().trim().max(5000).optional(),
  level: z.enum(["debug", "info", "warn", "error"]).optional(),
  data: z.string().max(10_000).optional(),
  reason: z.string().trim().max(2000).optional(),
  result: z.string().max(20_000).optional(),
  error: z.string().trim().max(5000).optional(),
});

async function loadJob(projectId: string, id: string) {
  return prisma.job.findFirst({
    where: { id, projectId },
    include: { logs: { orderBy: { createdAt: "desc" }, take: 50 } },
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }
  const { id } = await context.params;
  const project = await getDefaultProject();
  const job = await loadJob(project.id, id);
  if (!job) {
    return NextResponse.json({ ok: false, message: "Задание не найдено." }, { status: 404 });
  }
  return NextResponse.json({ ok: true, job });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Ожидается JSON." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: "Некорректное тело запроса." }, { status: 422 });
  }

  try {
    const project = await getDefaultProject();
    const job = await prisma.job.findFirst({ where: { id, projectId: project.id } });
    if (!job) {
      return NextResponse.json({ ok: false, message: "Задание не найдено." }, { status: 404 });
    }
    const workerId = parsed.data.workerId ?? "opencode";
    const action = parsed.data.action;

    if (action === "claim") {
      const claimed = await claimJob(
        project.id,
        job.id,
        workerId,
        parsed.data.expectedStatus,
      );
      if (!claimed) {
        return NextResponse.json(
          { ok: false, message: `Задание в статусе ${job.status} нельзя взять в работу.` },
          { status: 409 },
        );
      }
      const updated = await loadJob(project.id, job.id);
      return NextResponse.json({ ok: true, job: updated });
    }

    if (action === "heartbeat") {
      await heartbeatJob(job.id, workerId);
      return NextResponse.json({ ok: true, job: await loadJob(project.id, job.id) });
    }

    if (action === "progress") {
      if (parsed.data.progress === undefined) {
        return NextResponse.json({ ok: false, message: "Нужен progress." }, { status: 422 });
      }
      await updateJobProgress({
        jobId: job.id,
        progress: parsed.data.progress,
        currentStage: parsed.data.currentStage ?? null,
        message: parsed.data.message,
      });
      return NextResponse.json({ ok: true, job: await loadJob(project.id, job.id) });
    }

    if (action === "log") {
      if (!parsed.data.message) {
        return NextResponse.json({ ok: false, message: "Нужно message." }, { status: 422 });
      }
      await appendJobLog(job.id, parsed.data.message, {
        level: parsed.data.level ?? "info",
        data: parsed.data.data,
      });
      return NextResponse.json({ ok: true, job: await loadJob(project.id, job.id) });
    }

    if (action === "wait") {
      if (!parsed.data.reason) {
        return NextResponse.json({ ok: false, message: "Нужна причина ожидания." }, { status: 422 });
      }
      await waitJob(job.id, parsed.data.reason, parsed.data.expectedStatus);
      return NextResponse.json({ ok: true, job: await loadJob(project.id, job.id) });
    }

    if (action === "complete") {
      await completeJob(job.id, parsed.data.result ?? null, parsed.data.expectedStatus);
      return NextResponse.json({ ok: true, job: await loadJob(project.id, job.id) });
    }

    if (action === "fail") {
      await failJob(job.id, parsed.data.error ?? "AGENT_FAILED", parsed.data.expectedStatus);
      return NextResponse.json({ ok: true, job: await loadJob(project.id, job.id) });
    }

    if (action === "pause") {
      await pauseJob(job.id, parsed.data.expectedStatus);
      return NextResponse.json({ ok: true, job: await loadJob(project.id, job.id) });
    }
    if (action === "resume") {
      await resumeJob(job.id, parsed.data.expectedStatus);
      return NextResponse.json({ ok: true, job: await loadJob(project.id, job.id) });
    }
    if (action === "cancel") {
      await cancelJob(job.id, parsed.data.expectedStatus);
      return NextResponse.json({ ok: true, job: await loadJob(project.id, job.id) });
    }

    return NextResponse.json({ ok: false, message: "Неизвестное действие." }, { status: 400 });
  } catch (error) {
    if (error instanceof StaleStatusError) {
      return NextResponse.json({ ok: false, message: error.message }, { status: 409 });
    }
    await logger.error("job.api.failed", {
      jobId: id,
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      { ok: false, message: "Не удалось обновить задание." },
      { status: 500 },
    );
  }
}
