import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { buildPreferenceContext } from "@/lib/preference-context";
import { preferenceContextQuerySchema } from "@/lib/preference-schemas";
import { preferenceErrorResponse, validationError } from "@/lib/preference-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  const url = new URL(request.url);
  const parsed = preferenceContextQuerySchema.safeParse({
    environment: url.searchParams.get("environment") ?? "TEST",
    agentId: url.searchParams.get("agentId") ?? undefined,
    taskType: url.searchParams.get("taskType") ?? undefined,
    articleType: url.searchParams.get("articleType") ?? undefined,
    audience: url.searchParams.get("audience") ?? undefined,
    intent: url.searchParams.get("intent") ?? undefined,
    maxChars: url.searchParams.get("maxChars") ?? undefined,
  });
  if (!parsed.success) return validationError(parsed.error);
  try {
    const project = await getDefaultProject();
    const context = await buildPreferenceContext({
      projectId: project.id,
      ...parsed.data,
    });
    return NextResponse.json({ ok: true, context });
  } catch (error) {
    return preferenceErrorResponse(error);
  }
}
