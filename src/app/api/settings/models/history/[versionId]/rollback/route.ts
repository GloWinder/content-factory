import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { ModelRoutingError, rollbackHistoryVersion } from "@/lib/model-routing-admin";
import { historyRollbackSchema } from "@/lib/model-routing-schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ versionId: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }
  const { versionId } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Ожидался JSON." }, { status: 400 });
  }
  const parsed = historyRollbackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Неверное тело запроса.", issues: parsed.error.issues },
      { status: 422 },
    );
  }
  try {
    const project = await getDefaultProject();
    const result = await rollbackHistoryVersion({
      projectId: project.id,
      historyId: versionId,
      environment: parsed.data.environment,
      confirmation: parsed.data.confirmation,
      reason: parsed.data.reason,
      actor: "api",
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
