import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { markdownForVariant } from "@/lib/smart-content-factory";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const project = await getDefaultProject();
    const variant = await prisma.factoryVariant.findFirst({
      where: { id, projectId: project.id },
      select: {
        titleSnapshot: true,
        articles: { select: { title: true, slug: true, markdown: true }, take: 1 },
      },
    });
    const article = variant?.articles[0];
    if (!variant || !article) {
      return NextResponse.json({ ok: false, message: "Вариант или статья не найдены." }, { status: 404 });
    }
    const title = (JSON.parse(variant.titleSnapshot ?? "{}") as { text?: string }).text ?? article.title;
    const markdown = markdownForVariant({
      title,
      markdown: article.markdown,
      internalNote: null,
    });
    const filename = `${article.slug}.md`;
    return new NextResponse(markdown, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("factory markdown export failed", error);
    return NextResponse.json({ ok: false, message: "Не удалось подготовить Markdown." }, { status: 500 });
  }
}
