import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { runPreferenceAnalysis } from "@/lib/preference-analysis";
import { preferenceAnalyzeSchema } from "@/lib/preference-schemas";
import { preferenceErrorResponse, validationError } from "@/lib/preference-http";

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
  const parsed = preferenceAnalyzeSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error);
  try {
    const project = await getDefaultProject();
    const result = await runPreferenceAnalysis({
      projectId: project.id,
      environment: parsed.data.environment,
      actorId: "api",
      force: parsed.data.force,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return preferenceErrorResponse(error);
  }
}
