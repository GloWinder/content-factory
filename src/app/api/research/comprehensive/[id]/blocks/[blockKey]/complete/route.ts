import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { completeComprehensiveBlock } from "@/lib/comprehensive-research";
import { comprehensiveBlockCompleteSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; blockKey: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }

  const { id, blockKey } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Ожидается JSON." }, { status: 400 });
  }

  const parsed = comprehensiveBlockCompleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        message: "Некорректные данные блока.",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 422 },
    );
  }

  try {
    const result = await completeComprehensiveBlock(id, blockKey, parsed.data);
    return NextResponse.json({
      ok: true,
      block: blockKey,
      blockStatus: result.blockStatus,
      saved: result.findings,
      received: result.received,
      duplicatesSkipped: result.duplicatesSkipped,
      dropped: result.dropped,
      truncated: result.truncated,
      blockLimit: result.blockLimit,
      blockUsed: result.blockUsed,
      totalLimit: result.totalLimit,
      totalUsed: result.totalUsed,
      researchCompleteness: result.researchCompleteness,
      status: result.research.status,
      completedAt: result.research.completedAt,
      message: result.truncated
        ? `Блок сохранён частично: ${result.findings} из ${result.received} новых находок. Блок помечен truncated, исследование — ${result.researchCompleteness}.`
        : `Блок завершён: сохранено ${result.findings} новых находок.`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не удалось завершить блок.";
    return NextResponse.json({ ok: false, message }, { status: 409 });
  }
}
