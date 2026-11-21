import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { prisma } from "@/lib/db";
import { claimJob, recoverInterruptedJobs } from "@/lib/jobs/queue";
import { getDefaultProject } from "@/lib/project";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }

  try {
    const project = await getDefaultProject();
    await recoverInterruptedJobs(project.id);
    const url = new URL(request.url);
    const type = url.searchParams.get("type");
    const claim = url.searchParams.get("claim") === "1";
    const workerId = url.searchParams.get("worker") ?? "opencode";
    const job = await prisma.job.findFirst({
      where: {
        projectId: project.id,
        status: "queued",
        ...(type ? { type } : {}),
      },
      orderBy: { createdAt: "asc" },
      include: { logs: { orderBy: { createdAt: "desc" }, take: 20 } },
    });

    if (!job) {
      return NextResponse.json({ ok: true, job: null });
    }

    if (claim) {
      const claimed = await claimJob(project.id, job.id, workerId);
      if (!claimed) {
        return NextResponse.json({ ok: true, job: null, reason: "claim_race" });
      }
      const updated = await prisma.job.findUnique({
        where: { id: job.id },
        include: { logs: { orderBy: { createdAt: "desc" }, take: 20 } },
      });
      return NextResponse.json({ ok: true, job: updated });
    }

    return NextResponse.json({ ok: true, job });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        message: error instanceof Error ? error.message : "Не удалось получить задание.",
      },
      { status: 500 },
    );
  }
}
