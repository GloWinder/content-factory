import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const project = await getDefaultProject();
    const article = await prisma.article.findFirst({
      where: { id, projectId: project.id },
      select: { title: true, slug: true, markdown: true },
    });
    if (!article) {
      return NextResponse.json({ ok: false, message: "Статья не найдена." }, { status: 404 });
    }

    const filename = `${article.slug}.md`;
    return new NextResponse(article.markdown, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        message: error instanceof Error ? error.message : "Не удалось экспортировать статью.",
      },
      { status: 500 },
    );
  }
}
