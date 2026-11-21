import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { routingPreviewSchema } from "@/lib/model-routing-schemas";
import { resolveEffectiveRouting } from "@/lib/model-routing-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Ожидался JSON." }, { status: 400 });
  }
  const parsed = routingPreviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Неверное тело запроса.", issues: parsed.error.issues },
      { status: 422 },
    );
  }
  const project = await getDefaultProject();
  const routing = await resolveEffectiveRouting({
    projectId: project.id,
    environment: parsed.data.environment,
    agentId: parsed.data.agentId ?? null,
    taskType: parsed.data.taskType ?? null,
    mode: parsed.data.mode,
    markPrimaryUnavailable: parsed.data.markPrimaryUnavailable,
  });
  return NextResponse.json({ ok: true, routing, modelCallExecuted: false });
}
