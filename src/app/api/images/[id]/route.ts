import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { authorizeApiRequest } from "@/lib/api-auth";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { getDefaultProject } from "@/lib/project";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  sourceUrl: z.string().trim().url().optional(),
  imageUrl: z.string().trim().url().optional(),
  license: z.string().trim().max(300).optional(),
  alt: z.string().trim().max(500).optional(),
  caption: z.string().trim().max(1000).optional(),
  width: z.coerce.number().int().positive().optional(),
  height: z.coerce.number().int().positive().optional(),
});

const MIME_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }
  const { id } = await context.params;
  const project = await getDefaultProject();
  const image = await prisma.imageAsset.findFirst({
    where: { id, projectId: project.id },
    include: {
      article: { select: { id: true, title: true } },
      variants: { select: { id: true, title: true, status: true } },
    },
  });
  if (!image) {
    return NextResponse.json({ ok: false, message: "Изображение не найдено." }, { status: 404 });
  }
  return NextResponse.json({ ok: true, image });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }
  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Ожидается JSON." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Некорректные данные изображения." },
      { status: 422 },
    );
  }
  if (!parsed.data.imageUrl && !parsed.data.sourceUrl) {
    return NextResponse.json(
      { ok: false, message: "Нужен imageUrl или sourceUrl." },
      { status: 422 },
    );
  }

  try {
    const project = await getDefaultProject();
    const image = await prisma.imageAsset.findFirst({
      where: { id, projectId: project.id },
      select: { id: true, title: true, articleId: true },
    });
    if (!image) {
      return NextResponse.json({ ok: false, message: "Изображение не найдено." }, { status: 404 });
    }

    const downloadUrl = parsed.data.imageUrl ?? parsed.data.sourceUrl!;
    let filePath: string | null = null;
    let previewUrl: string | null = null;
    try {
      const response = await fetch(downloadUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const extension = MIME_EXTENSIONS[response.headers.get("content-type") ?? ""];
      if (!extension) throw new Error("Неподдерживаемый тип файла.");
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length > 15 * 1024 * 1024) throw new Error("Файл больше 15 МБ.");
      const directory = path.join(process.cwd(), "public", "uploads", project.id);
      await mkdir(directory, { recursive: true });
      const fileName = `${randomUUID()}.${extension}`;
      await writeFile(path.join(directory, fileName), buffer);
      filePath = `uploads/${project.id}/${fileName}`;
      previewUrl = `/${filePath}`;
    } catch (error) {
      return NextResponse.json(
        {
          ok: false,
          message: `Не удалось скачать изображение: ${
            error instanceof Error ? error.message : String(error)
          }`,
        },
        { status: 422 },
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.imageAsset.update({
        where: { id: image.id },
        data: {
          sourceUrl: parsed.data.sourceUrl ?? downloadUrl,
          license: parsed.data.license ?? null,
          alt: parsed.data.alt ?? null,
          caption: parsed.data.caption ?? null,
          width: parsed.data.width ?? null,
          height: parsed.data.height ?? null,
          filePath,
          webFile: filePath,
          previewUrl,
          provider: "web-search",
          status: "ready",
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "image.find.import",
        entityType: "imageAsset",
        entityId: image.id,
        summary: `Импортировано найденное изображение «${image.title}»`,
        details: { sourceUrl: parsed.data.sourceUrl, license: parsed.data.license },
      });
      return next;
    });

    await logger.info("image.find.imported", { imageId: image.id });
    return NextResponse.json({ ok: true, image: updated });
  } catch (error) {
    await logger.error("image.find.failed", {
      imageId: id,
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      { ok: false, message: "Не удалось обновить изображение." },
      { status: 500 },
    );
  }
}
