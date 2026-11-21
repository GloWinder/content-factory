import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }

  const { id } = await params;
  const run = await prisma.wordstatRun.findUnique({
    where: { id },
    include: {
      direction: { select: { id: true, name: true } },
      _count: { select: { queries: true, results: true } },
    },
  });
  if (!run) {
    return NextResponse.json({ ok: false, message: "Запуск Wordstat не найден." }, { status: 404 });
  }

  const [current, logs, group] = await Promise.all([
    run.currentQueryId
      ? prisma.wordstatQuery.findUnique({ where: { id: run.currentQueryId } })
      : null,
    prisma.wordstatLog.findMany({
      where: { runId: run.id },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.wordstatQuery.groupBy({
      by: ["status"],
      where: { runId: run.id },
      _count: { _all: true },
    }),
  ]);

  const counts = Object.fromEntries(group.map((row) => [row.status, row._count._all]));

  return NextResponse.json({
    ok: true,
    run: {
      id: run.id,
      name: run.name,
      status: run.status,
      region: run.region,
      device: run.device,
      includeDynamics: run.includeDynamics,
      includeRegions: run.includeRegions,
      collectPhrase: run.collectPhrase,
      collectWordForms: run.collectWordForms,
      collectExact: run.collectExact,
      refineTop: run.refineTop,
      delayMs: run.delayMs,
      maxPhrases: run.maxPhrases,
      mode: run.mode,
      direction: run.direction,
      manualReason: run.manualReason,
      manualInstruction: run.manualInstruction,
      stopRequested: run.stopRequested,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      lastHeartbeatAt: run.lastHeartbeatAt,
      createdAt: run.createdAt,
    },
    current: current
      ? {
          id: current.id,
          seedPhrase: current.seedPhrase,
          status: current.status,
          attempts: current.attempts,
          startedAt: current.startedAt,
        }
      : null,
    progress: {
      total: run.totalCount,
      processed: run.processedCount,
      remaining: Math.max(0, run.totalCount - run.processedCount),
      found: run.foundCount,
      errors: run.errorCount,
      pending: counts.pending ?? 0,
      running: counts.running ?? 0,
      done: counts.done ?? 0,
      failed: counts.failed ?? 0,
      skipped: counts.skipped ?? 0,
    },
    logs,
  });
}
