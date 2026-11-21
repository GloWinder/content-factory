import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const [projects, articles, jobs] = await Promise.all([
      prisma.project.count(),
      prisma.article.count(),
      prisma.job.count({ where: { status: "queued" } }),
    ]);
    return NextResponse.json({
      ok: true,
      service: "content-factory",
      version: "0.1.0",
      database: "ok",
      counts: { projects, articles, queuedJobs: jobs },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        service: "content-factory",
        database: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 503 },
    );
  }
}
