import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { prisma } from "@/lib/db";
import {
  COMPREHENSIVE_BLOCKS,
  COMPREHENSIVE_BLOCK_BY_KEY,
  logComprehensive,
  recalcComprehensive,
} from "@/lib/comprehensive-research";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }

  const { id } = await params;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const research = await tx.comprehensiveResearch.findUnique({
        where: { id },
        include: { blocks: { orderBy: { position: "asc" } } },
      });
      if (!research) throw new Error("Исследование не найдено.");

      if (research.status === "waiting_manual") {
        return { state: "waiting_manual", research };
      }
      if (research.status !== "running") {
        return { state: research.status, research };
      }

      // Если блок уже в работе (после «Продолжить исследование» или сбоя),
      // возвращаем именно его, а не перескакиваем к следующему.
      const runningBlock = research.blocks.find((block) => block.status === "running");
      const next = runningBlock ?? research.blocks.find((block) => block.status === "pending");

      if (!next) {
        const updated = await recalcComprehensive(tx, id);
        if (updated.status === "completed") {
          return { state: "completed", research: updated };
        }
        return { state: "no_pending", research: updated };
      }

      if (!runningBlock) {
        await tx.comprehensiveBlock.update({
          where: { id: next.id },
          data: {
            status: "running",
            attempts: { increment: 1 },
            startedAt: new Date(),
            error: null,
          },
        });
      }
      await logComprehensive(tx, id, "info", `Взят блок ${next.position}: ${next.title}`, {
        blockKey: next.key,
        continued: Boolean(runningBlock),
      });

      const blockUsed = await tx.comprehensiveFinding.count({
        where: { researchId: id, blockKey: next.key },
      });
      const totalUsed = await tx.comprehensiveFinding.count({ where: { researchId: id } });

      return {
        state: "block",
        research,
        block: next,
        blockAttempts: runningBlock ? next.attempts : next.attempts + 1,
        blockUsed,
        totalUsed,
      };
    });

    if ("block" in result && result.block) {
      const definition = COMPREHENSIVE_BLOCK_BY_KEY.get(result.block.key);
      return NextResponse.json({
        ok: true,
        state: "block",
        block: {
          key: result.block.key,
          title: result.block.title,
          position: result.block.position,
          status: "running",
          attempts: result.blockAttempts,
          maxFindings: result.block.maxFindings,
          findingsUsed: result.blockUsed,
          findingsRemaining: Math.max(0, result.block.maxFindings - result.blockUsed),
          limitReached: result.block.limitReached,
          partial: result.block.partial,
          continuedCount: result.block.continuedCount,
          fields: definition?.fields ?? [],
          limitNote:
            "Сохраняйте findings по одному смыслу. Не объединяйте разные находки ради лимита: лишние будут отброшены, блок получит truncated, а исследование — PARTIAL.",
        },
        research: {
          id: result.research.id,
          productService: result.research.productService,
          targetAudience: result.research.targetAudience,
          region: result.research.region,
          seedQueries: result.research.seedQueries,
          competitors: result.research.competitors,
          depth: result.research.depth,
          maxResults: result.research.maxResults,
          researchCompleteness: result.research.researchCompleteness,
          totalUsed: result.totalUsed,
          totalRemaining: Math.max(0, result.research.maxResults - result.totalUsed),
        },
        progress: {
          total: COMPREHENSIVE_BLOCKS.length,
          completed: result.research.blocks.filter((block) => block.status === "completed").length,
          truncated: result.research.blocks.filter((block) => block.status === "truncated").length,
          settled: result.research.blocks.filter((block) =>
            ["completed", "truncated"].includes(block.status),
          ).length,
        },
      });
    }

    if (result.state === "waiting_manual") {
      return NextResponse.json({
        ok: true,
        state: "waiting_manual",
        manualReason: result.research.manualReason,
        manualInstruction: result.research.manualInstruction,
      });
    }

    if (result.state === "no_pending") {
      return NextResponse.json({
        ok: false,
        state: "no_pending",
        status: result.research.status,
        message:
          "Нет блоков в очереди, но исследование не завершено. Проверьте блоки со статусом failed.",
      });
    }

    return NextResponse.json({
      ok: true,
      state: result.state,
      status: result.research.status,
      researchCompleteness: result.research.researchCompleteness,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не удалось выдать блок.";
    return NextResponse.json({ ok: false, message }, { status: 404 });
  }
}
