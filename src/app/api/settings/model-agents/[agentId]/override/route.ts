import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { ModelRoutingError, deleteAgentOverride } from "@/lib/model-routing-admin";
import { modelAgentDeleteSchema } from "@/lib/model-routing-schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ agentId: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }
  const { agentId } = await params;
  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    const url = new URL(request.url);
    body = { environment: url.searchParams.get("environment") ?? "TEST" };
  }
  const parsed = modelAgentDeleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Неверное тело запроса.", issues: parsed.error.issues },
      { status: 422 },
    );
  }
  try {
    const project = await getDefaultProject();
    const result = await deleteAgentOverride({
      projectId: project.id,
      agentId,
      actor: "api",
      data: parsed.data,
    });
    return NextResponse.json({ ok: true, ...result });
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
