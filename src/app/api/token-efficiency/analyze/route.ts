import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { runTokenEfficiencyAnalysis } from "@/lib/token-efficiency-analysis";
import { tokenAnalyzeSchema } from "@/lib/token-efficiency-schemas";
import { tokenErrorResponse, tokenValidationError } from "@/lib/token-efficiency-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const parsed = tokenAnalyzeSchema.safeParse(body);
  if (!parsed.success) return tokenValidationError(parsed.error);
  try {
    const project = await getDefaultProject();
    const result = await runTokenEfficiencyAnalysis({
      projectId: project.id,
      environment: parsed.data.environment,
      periodDays: parsed.data.periodDays,
      actorId: "api",
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return tokenErrorResponse(error);
  }
}
