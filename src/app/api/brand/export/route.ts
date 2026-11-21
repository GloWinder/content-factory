import { NextResponse } from "next/server";
import { exportKnowledge } from "@/lib/brand-export";
import { getDefaultProject } from "@/lib/project";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const requestedId = url.searchParams.get("projectId");

  try {
    const projectId = requestedId || (await getDefaultProject()).id;
    const bundle = await exportKnowledge(projectId);
    const filename = `brand-${bundle.project.slug}-knowledge.json`;

    return new NextResponse(JSON.stringify(bundle, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { ok: false, message: "Не удалось экспортировать базу знаний." },
      { status: 404 },
    );
  }
}
