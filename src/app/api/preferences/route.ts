import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { getPreferenceOverview } from "@/lib/preference-service";
import { normalizeModelEnvironment } from "@/lib/model-routing-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  const url = new URL(request.url);
  const environment = normalizeModelEnvironment(url.searchParams.get("environment"));
  const project = await getDefaultProject();
  return NextResponse.json({
    ok: true,
    projectId: project.id,
    ...(await getPreferenceOverview(project.id, environment)),
  });
}
