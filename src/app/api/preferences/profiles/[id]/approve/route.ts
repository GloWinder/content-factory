import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { approvePreferenceProfile } from "@/lib/preference-analysis";
import { preferenceProfileApproveSchema } from "@/lib/preference-schemas";
import { preferenceErrorResponse, validationError } from "@/lib/preference-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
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
  const parsed = preferenceProfileApproveSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error);
  try {
    const project = await getDefaultProject();
    const profile = await approvePreferenceProfile({
      projectId: project.id,
      profileId: id,
      actorId: "api",
      ...parsed.data,
    });
    return NextResponse.json({ ok: true, profile });
  } catch (error) {
    return preferenceErrorResponse(error);
  }
}
