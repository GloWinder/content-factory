import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { updateRecommendationStatus } from "@/lib/token-efficiency-service";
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
  let body: { environment?: string; reason?: string; expectedVersion?: number } = {};
  try {
    body = (await request.json()) as { environment?: string; reason?: string; expectedVersion?: number };
  } catch {
    body = {};
  }
  try {
    const project = await getDefaultProject();
    const recommendation = await updateRecommendationStatus({
      projectId: project.id,
      recommendationId: id,
      environment: body.environment ?? project.environment,
      status: "REJECTED",
      expectedVersion: body.expectedVersion,
      actorId: "api",
    });
    return NextResponse.json({ ok: true, recommendation });
  } catch (error) {
    return tokenErrorResponse(error);
  }
}
