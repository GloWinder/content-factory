import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { claimNextQuery } from "@/lib/wordstat-runs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }

  const { id } = await params;

  try {
    const result = await claimNextQuery(id);
    const run = result.run;
    const progress = {
      total: run.totalCount,
      processed: run.processedCount,
      remaining: Math.max(0, run.totalCount - run.processedCount),
      found: run.foundCount,
      errors: run.errorCount,
    };

    if (result.kind === "wait") {
      return NextResponse.json({
        ok: true,
        state: "wait",
        waitMs: result.waitMs,
        delayMs: run.delayMs,
        progress,
      });
    }

    if (result.kind === "manual") {
      return NextResponse.json({
        ok: true,
        state: "waiting_manual",
        manualReason: run.manualReason,
        manualInstruction: run.manualInstruction,
        progress,
      });
    }

    if (result.kind === "stopped") {
      return NextResponse.json({
        ok: true,
        state: run.status === "completed" ? "completed" : "stopped",
        status: run.status,
        stopRequested: run.stopRequested,
        progress,
      });
    }

    if (result.kind === "empty") {
      return NextResponse.json({
        ok: true,
        state: "empty",
        status: run.status,
        progress,
      });
    }

    return NextResponse.json({
      ok: true,
      state: "query",
      query: {
        id: result.query.id,
        seedPhrase: result.query.seedPhrase,
        sourceExpression: result.query.sourceExpression,
        kind: result.query.kind,
        frequencyType: result.query.frequencyType,
        operator: result.query.operator,
        attempts: result.query.attempts,
      },
      config: {
        region: run.region,
        device: run.device,
        includeDynamics: run.includeDynamics,
        includeRegions: run.includeRegions,
        collectPhrase: run.collectPhrase,
        collectWordForms: run.collectWordForms,
        collectExact: run.collectExact,
        refineTop: run.refineTop,
        delayMs: run.delayMs,
        mode: run.mode,
      },
      delayMs: run.delayMs,
      progress,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не удалось выдать запрос.";
    return NextResponse.json({ ok: false, message }, { status: 404 });
  }
}
