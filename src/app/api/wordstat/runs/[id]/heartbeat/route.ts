import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { heartbeat } from "@/lib/wordstat-runs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }

  const { id } = await params;
  try {
    const run = await heartbeat(id);
    return NextResponse.json({ ok: true, status: run.status, at: run.lastHeartbeatAt });
  } catch {
    return NextResponse.json({ ok: false, message: "Запуск не найден." }, { status: 404 });
  }
}
