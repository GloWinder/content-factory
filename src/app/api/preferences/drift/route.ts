import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { detectPreferenceDrift } from "@/lib/preference-analysis";
import { normalizeModelEnvironment } from "@/lib/model-routing-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  let body: { environment?: string } = {};
  try {
    body = (await request.json()) as { environment?: string };
  } catch {
    body = {};
  }
  const project = await getDefaultProject();
  const environment = normalizeModelEnvironment(body.environment ?? "TEST");
  const result = await detectPreferenceDrift({
    projectId: project.id,
    environment,
    actorId: "api",
  });
  return NextResponse.json({ ok: true, ...result });
}
