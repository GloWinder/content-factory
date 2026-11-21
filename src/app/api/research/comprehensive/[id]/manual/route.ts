import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { markComprehensiveManual } from "@/lib/comprehensive-research";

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

  const reason = typeof body === "object" && body ? (body as { reason?: string }).reason : null;
  if (!reason || !["auth", "captcha", "other"].includes(reason)) {
    return NextResponse.json(
      { ok: false, message: "reason должен быть auth, captcha или other." },
      { status: 422 },
    );
  }
  const instruction =
    typeof body === "object" && body
      ? (body as { instruction?: string }).instruction ?? null
      : null;

  try {
    const research = await markComprehensiveManual(
      id,
      reason as "auth" | "captcha" | "other",
      instruction,
    );
    return NextResponse.json({
      ok: true,
      state: research.status,
      manualReason: research.manualReason,
      manualInstruction: research.manualInstruction,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не удалось отметить действие.";
    return NextResponse.json({ ok: false, message }, { status: 404 });
  }
}
