import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { getModelCallTrace } from "@/lib/token-efficiency-service";
import { tokenErrorResponse } from "@/lib/token-efficiency-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  try {
    const project = await getDefaultProject();
    const { id } = await params;
    return NextResponse.json({ ok: true, ...(await getModelCallTrace(project.id, id)) });
  } catch (error) {
    return tokenErrorResponse(error);
  }
}
