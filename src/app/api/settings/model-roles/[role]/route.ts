import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { isModelRole } from "@/lib/model-routing-service";
import { ModelRoutingError, saveRoleConfiguration } from "@/lib/model-routing-admin";
import { modelRoleUpdateSchema } from "@/lib/model-routing-schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ role: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }
  const { role } = await params;
  if (!isModelRole(role)) {
    return NextResponse.json({ ok: false, message: "Неизвестная роль." }, { status: 404 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Ожидался JSON." }, { status: 400 });
  }
  const parsed = modelRoleUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Неверное тело запроса.", issues: parsed.error.issues },
      { status: 422 },
    );
  }
  try {
    const project = await getDefaultProject();
    const result = await saveRoleConfiguration({
      projectId: project.id,
      role,
      actor: "api",
      data: parsed.data,
    });
    return NextResponse.json({
      ok: true,
      role,
      environment: parsed.data.environment,
      status: result.status,
      version: result.config.version,
    });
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
