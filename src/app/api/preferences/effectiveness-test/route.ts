import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { createPreferenceEffectivenessTest } from "@/lib/preference-analysis";
import { preferenceEffectivenessSchema } from "@/lib/preference-schemas";
import { preferenceErrorResponse, validationError } from "@/lib/preference-http";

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
  const parsed = preferenceEffectivenessSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error);
  try {
    const project = await getDefaultProject();
    const test = await createPreferenceEffectivenessTest({
      projectId: project.id,
      actorId: "api",
      ...parsed.data,
    });
    return NextResponse.json({ ok: true, test });
  } catch (error) {
    return preferenceErrorResponse(error);
  }
}
