import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { upsertTokenBudget } from "@/lib/token-efficiency-service";
import { tokenBudgetSchema } from "@/lib/token-efficiency-schemas";
import { tokenErrorResponse, tokenValidationError } from "@/lib/token-efficiency-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  const { id } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Ожидался JSON." }, { status: 400 });
  }
  const parsed = tokenBudgetSchema.safeParse(body);
  if (!parsed.success) return tokenValidationError(parsed.error);
  try {
    const project = await getDefaultProject();
    const budget = await upsertTokenBudget({
      projectId: project.id,
      budgetId: id === "new" ? null : id,
      ...parsed.data,
      actorId: "api",
    });
    return NextResponse.json({ ok: true, budget });
  } catch (error) {
    return tokenErrorResponse(error);
  }
}
