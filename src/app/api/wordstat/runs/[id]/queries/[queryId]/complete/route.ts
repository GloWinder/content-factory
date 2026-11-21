import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { completeQuery } from "@/lib/wordstat-runs";
import { wordstatCompleteSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; queryId: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }

  const { id, queryId } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Ожидается JSON." }, { status: 400 });
  }

  const parsed = wordstatCompleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        message: "Некорректный результат запроса.",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 422 },
    );
  }

  try {
    const result = await completeQuery(id, queryId, parsed.data);
    return NextResponse.json({
      ok: true,
      saved: result.saved,
      progress: {
        total: result.run.totalCount,
        processed: result.run.processedCount,
        remaining: Math.max(0, result.run.totalCount - result.run.processedCount),
        found: result.run.foundCount,
        errors: result.run.errorCount,
        status: result.run.status,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не удалось сохранить результат.";
    return NextResponse.json({ ok: false, message }, { status: 404 });
  }
}
