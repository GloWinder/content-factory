import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { updatePreferenceEvent } from "@/lib/preference-service";
import { preferenceEventUpdateSchema } from "@/lib/preference-schemas";
import { preferenceErrorResponse, validationError } from "@/lib/preference-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function PATCH(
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
  const parsed = preferenceEventUpdateSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error);
  try {
    const project = await getDefaultProject();
    const event = await updatePreferenceEvent({
      projectId: project.id,
      eventId: id,
      ...parsed.data,
      reason: parsed.data.reason ?? parsed.data.reasonText ?? undefined,
      actorId: "api",
    });
    return NextResponse.json({ ok: true, event });
  } catch (error) {
    return preferenceErrorResponse(error);
  }
}
