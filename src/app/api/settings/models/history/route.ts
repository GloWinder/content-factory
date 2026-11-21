import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { listHistory } from "@/lib/model-routing-admin";
import { historyQuerySchema } from "@/lib/model-routing-schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }
  const url = new URL(request.url);
  const parsed = historyQuerySchema.safeParse({
    environment: url.searchParams.get("environment") ?? "TEST",
    role: url.searchParams.get("role") ?? undefined,
    limit: url.searchParams.get("limit") ?? 50,
  });
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Неверные параметры.", issues: parsed.error.issues },
      { status: 422 },
    );
  }
  const project = await getDefaultProject();
  const history = await listHistory({
    projectId: project.id,
    environment: parsed.data.environment,
    role: parsed.data.role,
    limit: parsed.data.limit,
  });
  return NextResponse.json({ ok: true, environment: parsed.data.environment, history });
}
