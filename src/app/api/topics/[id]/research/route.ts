import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { authorizeApiRequest } from "@/lib/api-auth";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { getDefaultProject } from "@/lib/project";
import { topicResearchImportSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  try {
    const project = await getDefaultProject();
    const topic = await prisma.topic.findFirst({
      where: { id, projectId: project.id },
      include: {
        direction: { select: { id: true, name: true, status: true } },
        pain: { select: { id: true, title: true } },
        need: { select: { id: true, title: true } },
        keywordCluster: { select: { id: true, name: true } },
      },
    });
    if (!topic) {
      return NextResponse.json({ ok: false, message: "Тема не найдена." }, { status: 404 });
    }

    const jobs = await prisma.job.findMany({
      where: {
        projectId: project.id,
        type: "research.topic",
        payload: { contains: topic.id },
      },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        status: true,
        title: true,
        result: true,
        error: true,
        createdAt: true,
        finishedAt: true,
      },
    });

    return NextResponse.json({ ok: true, topic, jobs });
  } catch (error) {
    await logger.error("topic.research.state.failed", {
      topicId: id,
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      { ok: false, message: "Не удалось прочитать тему." },
      { status: 500 },
    );
  }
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

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, message: "Ожидается объект." }, { status: 422 });
  }
  const clean = Object.fromEntries(
    Object.entries(body as Record<string, unknown>).filter(([, value]) => value !== null),
  );
  const parsed = topicResearchImportSchema.safeParse(clean);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        message: "Некорректные данные исследования темы.",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 422 },
    );
  }

  try {
    const project = await getDefaultProject();
    const topic = await prisma.topic.findFirst({
      where: { id, projectId: project.id },
      include: { direction: { select: { status: true, name: true } } },
    });
    if (!topic) {
      return NextResponse.json({ ok: false, message: "Тема не найдена." }, { status: 404 });
    }
    if (topic.direction && topic.direction.status !== "approved") {
      return NextResponse.json(
        { ok: false, message: "Тема относится к неутверждённому направлению." },
        { status: 409 },
      );
    }

    if (parsed.data.painId) {
      const pain = await prisma.painPoint.findFirst({
        where: { id: parsed.data.painId, projectId: project.id },
      });
      if (!pain) {
        return NextResponse.json({ ok: false, message: "Боль не найдена." }, { status: 404 });
      }
    }
    if (parsed.data.needId) {
      const need = await prisma.audienceNeed.findFirst({
        where: { id: parsed.data.needId, projectId: project.id },
      });
      if (!need) {
        return NextResponse.json(
          { ok: false, message: "Потребность не найдена." },
          { status: 404 },
        );
      }
    }

    const data = parsed.data;
    const changed = Object.entries(data)
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key);
    if (changed.length === 0) {
      return NextResponse.json(
        { ok: false, message: "Нет полей для обновления." },
        { status: 422 },
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.topic.update({
        where: { id: topic.id },
        data: {
          targetQuery: data.targetQuery ?? undefined,
          additionalQueries: data.additionalQueries ?? undefined,
          frequency: data.frequency ?? undefined,
          dynamics: data.dynamics ?? undefined,
          region: data.region ?? undefined,
          intent: data.intent ?? undefined,
          segment: data.segment ?? undefined,
          competitorSolutions: data.competitorSolutions ?? undefined,
          gap: data.gap ?? undefined,
          angle: data.angle ?? undefined,
          format: data.format ?? undefined,
          expertInfo: data.expertInfo ?? undefined,
          complexity: data.complexity ?? undefined,
          cannibalizationNote: data.cannibalizationNote ?? undefined,
          existingMaterialNote: data.existingMaterialNote ?? undefined,
          serpSummary: data.serpSummary ?? undefined,
          scoreDemand: data.scoreDemand ?? undefined,
          scorePain: data.scorePain ?? undefined,
          scoreNeed: data.scoreNeed ?? undefined,
          scoreProduct: data.scoreProduct ?? undefined,
          scoreExpertise: data.scoreExpertise ?? undefined,
          scoreCompetitorWeakness: data.scoreCompetitorWeakness ?? undefined,
          scoreGap: data.scoreGap ?? undefined,
          scoreCommercial: data.scoreCommercial ?? undefined,
          scoreUniqueness: data.scoreUniqueness ?? undefined,
          painId: data.painId ?? undefined,
          needId: data.needId ?? undefined,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "topic.research.import",
        entityType: "topic",
        entityId: topic.id,
        summary: `Исследование темы «${topic.title}»: обновлено полей ${changed.length}`,
        details: { changed },
      });
      return next;
    });

    await logger.info("topic.research.imported", {
      topicId: topic.id,
      changed,
    });

    return NextResponse.json({
      ok: true,
      topicId: updated.id,
      changed,
      targetQuery: updated.targetQuery,
      format: updated.format,
    });
  } catch (error) {
    await logger.error("topic.research.failed", {
      topicId: id,
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      { ok: false, message: "Не удалось обновить тему." },
      { status: 500 },
    );
  }
}
