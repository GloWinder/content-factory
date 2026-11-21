import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { prisma } from "@/lib/db";
import { createCalibrationRun } from "@/lib/calibration-service";
import { calibrationRunCreateSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = calibrationRunCreateSchema.extend({
  articleTypes: z.array(z.string()).optional(),
});

export async function POST(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Ожидается JSON." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: "Некорректные данные.", issues: parsed.error.issues }, { status: 422 });
  }
  try {
    const project = await getDefaultProject();
    const { run } = await createCalibrationRun({
      projectId: project.id,
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      topicsRequested: parsed.data.topicsRequested,
      topicsSelected: parsed.data.topicsSelected,
      variantsPerTopic: parsed.data.variantsPerTopic,
      articleTypes: parsed.data.articleTypes ?? [...(parsed.data.articleTypes ?? [])],
      includeSyntheticCompetitors: parsed.data.includeSyntheticCompetitors,
      includeExpertVariants: parsed.data.includeExpertVariants,
      includeWeakVariants: parsed.data.includeWeakVariants,
      includeBorderlineVariants: parsed.data.includeBorderlineVariants,
      runFullReview: parsed.data.runFullReview,
      requireAllFindings: parsed.data.requireAllFindings,
      maxFindingsPerArticle: parsed.data.maxFindingsPerArticle,
      randomSeed: parsed.data.randomSeed ?? null,
      configuration: {
        articleLength: parsed.data.articleLength,
        difficulty: parsed.data.difficulty,
        generationConcurrency: parsed.data.generationConcurrency,
        criticConcurrency: parsed.data.criticConcurrency,
        cmsDraft: false,
        images: false,
        publish: false,
      },
      createdBy: "opencode",
    });
    return NextResponse.json({
      ok: true,
      runId: run.id,
      testRunId: run.testRunId,
      status: run.status,
      url: `/critic/calibration/${run.id}`,
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, message: error instanceof Error ? error.message : "Не удалось создать калибровку." },
      { status: 409 },
    );
  }
}

export async function GET(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  const project = await getDefaultProject();
  const runs = await prisma.calibrationRun.findMany({
    where: { projectId: project.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      status: true,
      testRunId: true,
      topicsSelected: true,
      variantsPerTopic: true,
      createdAt: true,
      completedAt: true,
    },
  });
  return NextResponse.json({ ok: true, runs });
}
