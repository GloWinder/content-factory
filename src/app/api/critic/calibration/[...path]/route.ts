import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import {
  analyzeCalibration,
  completeCalibration,
  generateCalibrationRun,
  saveHumanArticleEvaluation,
  saveHumanFindingEvaluation,
  updateCalibrationTopic,
} from "@/lib/calibration-service";
import { startCriticReview } from "@/lib/content-critic-service";
import {
  calibrationArticleEvaluationSchema,
  calibrationFindingEvaluationSchema,
} from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function fail(message: string, status = 409) {
  return NextResponse.json({ ok: false, message }, { status });
}

function blindSafeArticle<T extends { evaluations: unknown[] }>(article: T) {
  if (article.evaluations.length > 0) return { ...article, blind: false };
  const {
    variantType: _variantType,
    expectedProfile: _expectedProfile,
    expectedWeaknesses: _expectedWeaknesses,
    expectedStrengths: _expectedStrengths,
    criticReportId: _criticReportId,
    ...rest
  } = article as T & {
    variantType?: unknown;
    expectedProfile?: unknown;
    expectedWeaknesses?: unknown;
    expectedStrengths?: unknown;
    criticReportId?: unknown;
  };
  return { ...rest, blind: true };
}

function blindSafeRun<T extends { topics: Array<{ articles: Array<{ evaluations: unknown[] }>; criticModes?: string | null }>; configuration?: string | null }>(
  run: T,
) {
  return {
    ...run,
    configuration: run.configuration ? JSON.parse(run.configuration) : null,
    topics: run.topics.map((topic) => ({
      ...topic,
      criticModes: topic.criticModes ? JSON.parse(topic.criticModes) : [],
      articles: topic.articles.map(blindSafeArticle),
    })),
  };
}

async function loadRun(id: string) {
  const project = await getDefaultProject();
  const run = await prisma.calibrationRun.findFirst({
    where: { id, projectId: project.id },
    include: {
      topics: {
        include: {
          articles: {
            include: {
              evaluations: true,
              article: { select: { id: true, title: true, markdown: true, status: true } },
            },
          },
        },
      },
      recommendations: true,
    },
  });
  return { project, run };
}

export async function GET(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return fail(auth.message, auth.status);
  const { path } = await context.params;
  const [id, action] = path;
  if (!id) return fail("Не указан calibration run id.", 400);
  const { run } = await loadRun(id);
  if (!run) return fail("Калибровочный прогон не найден.", 404);
  if (action === "report") {
    return NextResponse.json({
      ok: true,
      run: {
        id: run.id,
        name: run.name,
        status: run.status,
        testRunId: run.testRunId,
        summary: run.summary ? JSON.parse(run.summary) : null,
        recommendations: run.recommendations,
      },
    });
  }
  return NextResponse.json({ ok: true, run: blindSafeRun(run) });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return fail(auth.message, auth.status);
  const { path } = await context.params;
  const [id, action, extra] = path;
  if (!id) return fail("Не указан calibration run id.", 400);
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return fail("Ожидается JSON.", 400);
  }
  const { project, run: currentRun } = await loadRun(id);
  if (!currentRun) return fail("Калибровочный прогон не найден.", 404);
  if (body.expectedStatus && currentRun.status !== String(body.expectedStatus)) {
    return fail(
      `Статус прогона изменился: ожидался ${String(body.expectedStatus)}, сейчас ${currentRun.status}.`,
      409,
    );
  }
  try {
    if (action === "topics") {
      const { run } = await loadRun(id);
      if (!run) return fail("Калибровочный прогон не найден.", 404);
      return NextResponse.json({ ok: true, topics: blindSafeRun(run).topics });
    }
    if (action === "select-topics") {
      const topics = Array.isArray(body.topics) ? body.topics : [];
      if (!topics.length) return fail("Нужен список topics.", 422);
      for (const item of topics as Array<Record<string, unknown>>) {
        await updateCalibrationTopic({
          runId: id,
          projectId: project.id,
          topicId: String(item.topicId ?? ""),
          title: item.title ? String(item.title) : undefined,
          articleType: item.articleType ? String(item.articleType) : undefined,
          selectionStatus: item.selectionStatus as "proposed" | "selected" | "rejected" | undefined,
          selectionReason: item.selectionReason ? String(item.selectionReason) : null,
          expectedStatus: body.expectedStatus ? String(body.expectedStatus) : undefined,
        });
      }
      return NextResponse.json({ ok: true });
    }
    if (action === "generate") {
      const result = await generateCalibrationRun({
        runId: id,
        projectId: project.id,
        expectedStatus: body.expectedStatus ? String(body.expectedStatus) : undefined,
      });
      return NextResponse.json({ ok: true, createdArticles: result.createdArticles, errors: result.errors });
    }
    if (action === "run-critic") {
      const articles = await prisma.calibrationArticle.findMany({
        where: { calibrationRunId: id, criticReportId: null },
      });
      for (const article of articles) {
        const review = await startCriticReview({
          articleId: article.articleId,
          projectId: project.id,
          mode: "full-review",
          force: true,
          createdBy: "opencode",
        });
        await prisma.calibrationArticle.update({
          where: { id: article.id },
          data: { criticReportId: review.reportId },
        });
      }
      await prisma.calibrationRun.update({
        where: { id },
        data: { status: "waiting-user" },
      });
      return NextResponse.json({ ok: true, processed: articles.length });
    }
    if (action === "article-evaluation") {
      const parsed = calibrationArticleEvaluationSchema.safeParse({ ...body, runId: id });
      if (!parsed.success) return fail("Некорректная оценка статьи.", 422);
      const result = await saveHumanArticleEvaluation({
        ...parsed.data,
        projectId: project.id,
        reviewer: parsed.data.reviewer ?? "opencode",
        simplifiedVerdict: parsed.data.simplifiedVerdict ?? null,
        usefulSections: parsed.data.usefulSections ?? null,
        weakSections: parsed.data.weakSections ?? null,
        comments: parsed.data.comments ?? null,
      });
      return NextResponse.json({ ok: true, evaluation: result.evaluation, revealed: true });
    }
    if (action === "finding-evaluation") {
      const parsed = calibrationFindingEvaluationSchema.safeParse({ ...body, runId: id });
      if (!parsed.success) return fail("Некорректная оценка finding.", 422);
      const evaluation = await saveHumanFindingEvaluation({
        ...parsed.data,
        projectId: project.id,
        reviewer: parsed.data.reviewer ?? "opencode",
        reason: parsed.data.reason ?? null,
        suggestedSeverity: parsed.data.suggestedSeverity ?? null,
      });
      return NextResponse.json({ ok: true, evaluation });
    }
    if (action === "analyze") {
      const result = await analyzeCalibration(id, project.id);
      return NextResponse.json({ ok: true, ...result });
    }
    if (action === "recommendations" && extra) {
      const decision = String(body.decision ?? "");
      if (!["ACCEPTED", "REJECTED", "APPLIED_TO_TEST", "APPLIED_TO_STAGING"].includes(decision)) {
        return fail("Решение должно быть ACCEPTED, REJECTED, APPLIED_TO_TEST или APPLIED_TO_STAGING.", 422);
      }
      const recommendation = await prisma.calibrationRecommendation.findFirst({
        where: { id: extra, calibrationRunId: id },
      });
      if (!recommendation) return fail("Рекомендация не найдена.", 404);
      if (!["PROPOSED", "ACCEPTED", "REJECTED"].includes(recommendation.status)) {
        return fail("Решение по этой рекомендации уже зафиксировано.", 409);
      }
      const updated = await prisma.calibrationRecommendation.update({
        where: { id: recommendation.id },
        data: { status: decision },
      });
      return NextResponse.json({ ok: true, recommendation: updated });
    }
    if (action === "complete") {
      const run = await completeCalibration(id, project.id);
      return NextResponse.json({ ok: true, run });
    }
    if (action === "cleanup") {
      const { run } = await loadRun(id);
      if (!run) return fail("Калибровочный прогон не найден.", 404);
      return NextResponse.json({
        ok: true,
        testRunId: run.testRunId,
        confirmation: `CLEANUP ${run.testRunId}`,
        message: "Используйте существующую очистку TestRun в /settings.",
      });
    }
    return fail("Неизвестное действие.", 404);
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Ошибка калибровки.");
  }
}
