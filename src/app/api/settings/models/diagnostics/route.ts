import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { diagnosticsRequestSchema } from "@/lib/model-routing-schemas";
import { runAssignedModelDiagnostics } from "@/lib/model-routing-diagnostics-service";
import { ModelRoutingError } from "@/lib/model-routing-admin";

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
  const parsed = diagnosticsRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Неверное тело запроса.", issues: parsed.error.issues },
      { status: 422 },
    );
  }
  try {
    const project = await getDefaultProject();
    const result = await runAssignedModelDiagnostics({
      projectId: project.id,
      environment: parsed.data.environment,
      role: parsed.data.role,
      modelConfigurationIds: parsed.data.modelConfigurationIds,
      timeoutSeconds: parsed.data.timeoutSeconds,
      actor: "api",
    });
    return NextResponse.json({ ok: true, ...result, routingChanged: false });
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
