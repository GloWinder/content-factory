import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { createPreferenceEvent, listPreferenceEvents } from "@/lib/preference-service";
import { preferenceEventCreateSchema } from "@/lib/preference-schemas";
import { preferenceErrorResponse, validationError } from "@/lib/preference-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  const url = new URL(request.url);
  const project = await getDefaultProject();
  const events = await listPreferenceEvents({
    projectId: project.id,
    environment: url.searchParams.get("environment") ?? undefined,
    eventType: url.searchParams.get("eventType") ?? undefined,
    source: url.searchParams.get("source") ?? undefined,
    taskType: url.searchParams.get("taskType") ?? undefined,
    agentId: url.searchParams.get("agentId") ?? undefined,
    comparisonGroupId: url.searchParams.get("comparisonGroupId") ?? undefined,
    includeExcluded: url.searchParams.get("includeExcluded") === "true",
    limit: Number(url.searchParams.get("limit")) || 100,
  });
  return NextResponse.json({ ok: true, events });
}

export async function POST(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Ожидался JSON." }, { status: 400 });
  }
  const parsed = preferenceEventCreateSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error);
  try {
    const project = await getDefaultProject();
    const event = await createPreferenceEvent({
      projectId: project.id,
      ...parsed.data,
      reason: parsed.data.reason ?? parsed.data.reasonText ?? null,
      source: parsed.data.source,
    });
    return NextResponse.json({ ok: true, event });
  } catch (error) {
    return preferenceErrorResponse(error);
  }
}
