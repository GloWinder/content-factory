import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { ModelRoutingError, saveAgentOverride } from "@/lib/model-routing-admin";
import { modelAgentUpdateSchema } from "@/lib/model-routing-schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ agentId: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }
  const { agentId } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Ожидался JSON." }, { status: 400 });
  }
  const parsed = modelAgentUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Неверное тело запроса.", issues: parsed.error.issues },
      { status: 422 },
    );
  }
  try {
    const project = await getDefaultProject();
    const saved = await saveAgentOverride({
      projectId: project.id,
      agentId,
      actor: "api",
      data: parsed.data,
    });
    return NextResponse.json({ ok: true, agentId, version: saved.version });
  } catch (error) {
    if (error instanceof ModelRoutingError) {
      return NextResponse.json(
        { ok: false, code: error.code, message: error.message },
        { status: error.statusCode },
      );
    }
    return NextResponse.json(
      { ok: false, message: error instanceof Error ? error.message : "Ошибка." },
      { status: 500 },
    );
  }
}
