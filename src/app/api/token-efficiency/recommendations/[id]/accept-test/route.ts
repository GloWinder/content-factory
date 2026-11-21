import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import {
  createTokenExperiment,
  updateRecommendationStatus,
} from "@/lib/token-efficiency-service";
import { tokenErrorResponse } from "@/lib/token-efficiency-http";
import { TOKEN_INBOX_WAITING } from "@/lib/token-efficiency-types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  const { id } = await params;
  let body: { environment?: string } = {};
  try {
    body = (await request.json()) as { environment?: string };
  } catch {
    body = {};
  }
  try {
    const project = await getDefaultProject();
    const environment = body.environment ?? project.environment;
    const recommendation = await updateRecommendationStatus({
      projectId: project.id,
      recommendationId: id,
      environment,
      status: "ACCEPTED_FOR_TEST",
      actorId: "api",
    });
    const experiment = await createTokenExperiment({
      projectId: project.id,
      environment,
      recommendationId: recommendation.id,
      factorChanged: recommendation.recommendationType,
      notes: "Создан из accept-test; baseline и optimized заполняются отдельно.",
      actorId: "api",
    });
    await prismaJob(project.id, recommendation.id, experiment.id, environment);
    return NextResponse.json({ ok: true, recommendation, experiment });
  } catch (error) {
    return tokenErrorResponse(error);
  }
}

async function prismaJob(projectId: string, recommendationId: string, experimentId: string, environment: string) {
  const { prisma } = await import("@/lib/db");
  return prisma.job.create({
    data: {
      projectId,
      type: "token-efficiency-analysis",
      status: "waiting-user",
      title: "Token A/B experiment ожидает review",
      waitingFor: TOKEN_INBOX_WAITING.EXPERIMENT_REVIEW,
      relatedType: "tokenOptimizationExperiment",
      relatedId: experimentId,
      payload: JSON.stringify({ recommendationId, experimentId, environment }),
      currentStage: "Token experiment review",
    },
  });
}
