import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { authorizeApiRequest } from "@/lib/api-auth";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { getDefaultProject } from "@/lib/project";
import { researchImportSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Ожидается JSON." }, { status: 400 });
  }

  const parsed = researchImportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        message: "Некорректные данные импорта.",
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
    const run = await prisma.researchRun.findFirst({
      where: { id: parsed.data.researchRunId, projectId: project.id },
    });
    if (!run) {
      return NextResponse.json({ ok: false, message: "Исследование не найдено." }, { status: 404 });
    }

    const result = await prisma.$transaction(async (tx) => {
      let created = 0;
      let updated = 0;
      const clusterCache = new Map<string, string>();

      for (const query of parsed.data.queries) {
        let clusterId: string | null = null;
        if (query.cluster) {
          const cached = clusterCache.get(query.cluster);
          if (cached) {
            clusterId = cached;
          } else {
            const cluster = await tx.keywordCluster.upsert({
              where: {
                researchRunId_name: {
                  researchRunId: run.id,
                  name: query.cluster,
                },
              },
              create: {
                projectId: project.id,
                researchRunId: run.id,
                name: query.cluster,
                intent: query.intent ?? null,
              },
              update: { intent: query.intent ?? undefined },
            });
            clusterCache.set(query.cluster, cluster.id);
            clusterId = cluster.id;
          }
        }

        const existing = await tx.keyword.findUnique({
          where: {
            researchRunId_phrase_region: {
              researchRunId: run.id,
              phrase: query.phrase,
              region: parsed.data.region,
            },
          },
        });

        await tx.keyword.upsert({
          where: {
            researchRunId_phrase_region: {
              researchRunId: run.id,
              phrase: query.phrase,
              region: parsed.data.region,
            },
          },
          create: {
            projectId: project.id,
            researchRunId: run.id,
            clusterId,
            phrase: query.phrase,
            normalized: query.phrase.toLowerCase().trim(),
            frequency: query.frequency ?? null,
            broadFrequency: query.broadFrequency ?? null,
            region: parsed.data.region,
            intent: query.intent ?? null,
            status: "imported",
          },
          update: {
            clusterId: clusterId ?? undefined,
            frequency: query.frequency ?? undefined,
            broadFrequency: query.broadFrequency ?? undefined,
            intent: query.intent ?? undefined,
            status: "imported",
          },
        });

        await tx.seedQuery.upsert({
          where: { researchRunId_query: { researchRunId: run.id, query: query.phrase } },
          create: {
            researchRunId: run.id,
            query: query.phrase,
            region: parsed.data.region,
            status: "imported",
            resultCount: query.frequency ?? null,
            importedAt: new Date(),
          },
          update: {
            status: "imported",
            resultCount: query.frequency ?? null,
            importedAt: new Date(),
          },
        });

        if (existing) updated += 1;
        else created += 1;
      }

      await recordAudit(tx, {
        projectId: project.id,
        action: "research.import",
        entityType: "researchRun",
        entityId: run.id,
        summary: `Импортировано ключевых фраз: ${created + updated}`,
        details: { created, updated, region: parsed.data.region },
      });

      return { created, updated };
    });

    await logger.info("research.import.completed", {
      runId: run.id,
      ...result,
    });

    return NextResponse.json({
      ok: true,
      researchRunId: run.id,
      region: parsed.data.region,
      created: result.created,
      updated: result.updated,
    });
  } catch (error) {
    await logger.error("research.import.failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      { ok: false, message: "Не удалось импортировать данные." },
      { status: 500 },
    );
  }
}
