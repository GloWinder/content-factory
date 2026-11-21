import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { prisma } from "@/lib/db";
import {
  evaluateTokenExperimentById,
  updateRecommendationStatus,
} from "@/lib/token-efficiency-service";
import { tokenErrorResponse } from "@/lib/token-efficiency-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  const { id } = await params;
  let body: { environment?: string; confirmation?: string; expectedStatus?: string } = {};
  try {
    body = (await request.json()) as { environment?: string; confirmation?: string; expectedStatus?: string };
  } catch {
    body = {};
  }
  try {
    const project = await getDefaultProject();
    const experiment = await prisma.tokenOptimizationExperiment.findFirst({
      where: { id, projectId: project.id },
    });
    if (!experiment) {
      return NextResponse.json({ ok: false, message: "Experiment не найден." }, { status: 404 });
    }
    const result = await evaluateTokenExperimentById({
      projectId: project.id,
      experimentId: experiment.id,
      actorId: "api",
    });
    if (result.evaluation.verdict !== "PASSED") {
      return NextResponse.json(
        { ok: false, message: "Experiment не прошёл quality gates.", evaluation: result.evaluation },
        { status: 409 },
      );
    }
    const environment = body.environment ?? experiment.environment;
    const status = `APPROVED_${environment}`;
    const recommendation = await updateRecommendationStatus({
      projectId: project.id,
      recommendationId: experiment.recommendationId,
      environment,
      status,
      confirmation: body.confirmation,
      actorId: "api",
    });
    const approved = await prisma.tokenOptimizationExperiment.update({
      where: { id: experiment.id },
      data: {
        status,
        verdict: "PASSED",
        approvedBy: "api",
        approvedAt: new Date(),
      },
    });
    return NextResponse.json({ ok: true, experiment: approved, recommendation, evaluation: result.evaluation });
  } catch (error) {
    return tokenErrorResponse(error);
  }
}
