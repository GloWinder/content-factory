import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { listPreferenceHistory } from "@/lib/preference-service";
import { preferenceHistoryQuerySchema } from "@/lib/preference-schemas";
import { validationError } from "@/lib/preference-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  const url = new URL(request.url);
  const parsed = preferenceHistoryQuerySchema.safeParse({
    environment: url.searchParams.get("environment") ?? "TEST",
    limit: url.searchParams.get("limit") ?? 100,
  });
  if (!parsed.success) return validationError(parsed.error);
  const project = await getDefaultProject();
  const history = await listPreferenceHistory({
    projectId: project.id,
    environment: parsed.data.environment,
    limit: parsed.data.limit,
  });
  return NextResponse.json({ ok: true, ...history });
}
