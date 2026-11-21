import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { markManualAction } from "@/lib/wordstat-runs";
import { wordstatManualSchema } from "@/lib/validation";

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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Ожидается JSON." }, { status: 400 });
  }

  const parsed = wordstatManualSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Некорректное ручное действие." },
      { status: 422 },
    );
  }

  try {
    const run = await markManualAction(id, parsed.data.reason, parsed.data.instruction ?? null);
    return NextResponse.json({
      ok: true,
      state: run.status,
      manualReason: run.manualReason,
      manualInstruction: run.manualInstruction,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не удалось отметить действие.";
    return NextResponse.json({ ok: false, message }, { status: 404 });
  }
}
