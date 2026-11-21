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
  const research = await prisma.comprehensiveResearch.findUnique({
    where: { id },
    include: {
      blocks: { orderBy: { position: "asc" } },
      findings: { orderBy: { createdAt: "asc" } },
      logs: { orderBy: { createdAt: "desc" }, take: 30 },
    },
  });
  if (!research) {
    return NextResponse.json({ ok: false, message: "Исследование не найдено." }, { status: 404 });
  }

  return NextResponse.json({
    ok: true,
    research: {
      id: research.id,
      productService: research.productService,
      targetAudience: research.targetAudience,
      region: research.region,
      seedQueries: research.seedQueries,
      competitors: research.competitors,
      depth: research.depth,
      maxResults: research.maxResults,
      researchCompleteness: research.researchCompleteness,
      status: research.status,
      manualReason: research.manualReason,
      manualInstruction: research.manualInstruction,
      startedAt: research.startedAt,
      completedAt: research.completedAt,
      createdAt: research.createdAt,
      totalUsed: research.findings.length,
      totalRemaining: Math.max(0, research.maxResults - research.findings.length),
    },
    progress: {
      total: research.blocks.length,
      completed: research.blocks.filter((block) => block.status === "completed").length,
      truncated: research.blocks.filter((block) => block.status === "truncated").length,
      settled: research.blocks.filter((block) =>
        ["completed", "truncated"].includes(block.status),
      ).length,
    },
    blocks: research.blocks.map((block) => {
      const used = research.findings.filter((finding) => finding.blockKey === block.key).length;
      return {
        key: block.key,
        title: block.title,
        position: block.position,
        status: block.status,
        maxFindings: block.maxFindings,
        findingsUsed: used,
        findingsRemaining: Math.max(0, block.maxFindings - used),
        limitReached: block.limitReached,
        partial: block.partial,
        continuedCount: block.continuedCount,
        summary: block.summary,
        error: block.error,
        startedAt: block.startedAt,
        completedAt: block.completedAt,
        findings: used,
      };
    }),
    logs: research.logs,
  });
}
