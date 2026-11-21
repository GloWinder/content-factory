import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { listTokenRecommendations } from "@/lib/token-efficiency-service";
import { normalizeModelEnvironment } from "@/lib/model-routing-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  const url = new URL(request.url);
  const project = await getDefaultProject();
  return NextResponse.json({
    ok: true,
    recommendations: await listTokenRecommendations({
      projectId: project.id,
      environment: normalizeModelEnvironment(url.searchParams.get("environment")),
      status: url.searchParams.get("status") ?? undefined,
      limit: Number(url.searchParams.get("limit")) || 100,
    }),
  });
}
