import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { sanitizeModelConfiguration } from "@/lib/model-routing-admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }
  const project = await getDefaultProject();
  const models = await prisma.modelConfiguration.findMany({
    where: { projectId: project.id },
    orderBy: [{ role: "asc" }, { name: "asc" }],
  });
  return NextResponse.json({
    ok: true,
    projectId: project.id,
    models: models.map(sanitizeModelConfiguration),
  });
}
