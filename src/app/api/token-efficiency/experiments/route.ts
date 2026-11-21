import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { createTokenExperiment } from "@/lib/token-efficiency-service";
import { tokenExperimentCreateSchema } from "@/lib/token-efficiency-schemas";
import { tokenErrorResponse, tokenValidationError } from "@/lib/token-efficiency-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Ожидался JSON." }, { status: 400 });
  }
  const parsed = tokenExperimentCreateSchema.safeParse(body);
  if (!parsed.success) return tokenValidationError(parsed.error);
  try {
    const project = await getDefaultProject();
    const experiment = await createTokenExperiment({
      projectId: project.id,
      ...parsed.data,
      actorId: "api",
    });
    return NextResponse.json({ ok: true, experiment });
  } catch (error) {
    return tokenErrorResponse(error);
  }
}
