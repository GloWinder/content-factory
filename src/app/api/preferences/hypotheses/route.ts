import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { listPreferenceHypotheses } from "@/lib/preference-analysis";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  const url = new URL(request.url);
  const project = await getDefaultProject();
  const hypotheses = await listPreferenceHypotheses({
    projectId: project.id,
    environment: url.searchParams.get("environment") ?? undefined,
    status: url.searchParams.get("status") ?? undefined,
    taskType: url.searchParams.get("taskType") ?? undefined,
    limit: Number(url.searchParams.get("limit")) || 100,
  });
  return NextResponse.json({ ok: true, hypotheses });
}
