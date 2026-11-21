import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { prisma } from "@/lib/db";
import { evaluateTokenExperimentById } from "@/lib/token-efficiency-service";
import { tokenExperimentEvaluateSchema } from "@/lib/token-efficiency-schemas";
import { tokenErrorResponse, tokenValidationError } from "@/lib/token-efficiency-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  const project = await getDefaultProject();
  const { id } = await params;
  const experiment = await prisma.tokenOptimizationExperiment.findFirst({
    where: { id, projectId: project.id },
  });
  if (!experiment) {
    return NextResponse.json({ ok: false, message: "Experiment не найден." }, { status: 404 });
  }
  return NextResponse.json({ ok: true, experiment });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  const { id } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Ожидался JSON." }, { status: 400 });
  }
  const parsed = tokenExperimentEvaluateSchema.safeParse(body);
  if (!parsed.success) return tokenValidationError(parsed.error);
  try {
    const project = await getDefaultProject();
    const result = await evaluateTokenExperimentById({
      projectId: project.id,
      experimentId: id,
      metrics: parsed.data.metrics as never,
      actorId: "api",
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return tokenErrorResponse(error);
  }
}
