import { prisma } from "@/lib/db";
import { completeComprehensiveBlock } from "@/lib/comprehensive-research";
import { fixtureFindingsForBlock, marketCompletenessFor, type FixtureContext } from "@/lib/research-fixture-worker";

const DEFAULT_DELAY_MS = 120;

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runFixtureResearchWorker(
  researchId: string,
  projectId: string,
  options: { delayMs?: number } = {},
) {
  const research = await prisma.comprehensiveResearch.findFirst({
    where: { id: researchId, projectId },
    include: { blocks: { orderBy: { position: "asc" } } },
  });
  if (!research) throw new Error("Исследование не найдено.");
  if (research.status === "paused") {
    return { state: "paused", processed: 0 };
  }
  if (research.status === "completed") {
    return { state: "completed", processed: 0 };
  }

  const now = new Date();
  await prisma.comprehensiveResearch.update({
    where: { id: researchId },
    data: {
      status: "running",
      workerState: "RUNNING",
      workerStartedAt: research.workerStartedAt ?? now,
      dataOrigin: "FIXTURE",
      marketCompleteness: marketCompletenessFor("FIXTURE"),
      lastHeartbeatAt: now,
      lastOperation: "Fixture worker взял исследование в обработку",
      workerError: null,
      startedAt: research.startedAt ?? now,
      completedAt: null,
    },
  });
  await prisma.comprehensiveLog.create({
    data: {
      researchId,
      level: "info",
      message: "Fixture worker запущен (без сети и моделей)",
    },
  });

  let processed = 0;
  try {
    for (const block of research.blocks) {
      const fresh = await prisma.comprehensiveResearch.findUnique({ where: { id: researchId } });
      if (!fresh || fresh.status === "paused") {
        await prisma.comprehensiveResearch.update({
          where: { id: researchId },
          data: { workerState: "PAUSED", status: "paused", lastOperation: "Остановлено по паузе пользователя" },
        });
        await prisma.comprehensiveLog.create({
          data: { researchId, level: "warn", message: "Fixture worker остановлен паузой" },
        });
        return { state: "paused", processed };
      }
      const currentBlock = await prisma.comprehensiveBlock.findUnique({ where: { id: block.id } });
      if (!currentBlock || ["completed", "truncated"].includes(currentBlock.status)) continue;

      const heartbeat = new Date();
      await prisma.comprehensiveBlock.update({
        where: { id: block.id },
        data: { status: "running", attempts: { increment: 1 }, startedAt: heartbeat, error: null },
      });
      await prisma.comprehensiveResearch.update({
        where: { id: researchId },
        data: {
          currentBlockKey: block.key,
          lastHeartbeatAt: heartbeat,
          lastOperation: `Взят блок ${block.position}: ${block.title}`,
        },
      });
      await prisma.comprehensiveLog.create({
        data: {
          researchId,
          level: "info",
          message: `Fixture worker взял блок ${block.position}: ${block.title}`,
          details: JSON.stringify({ blockKey: block.key }),
        },
      });
      await delay(options.delayMs ?? DEFAULT_DELAY_MS);

      const used = await prisma.comprehensiveFinding.count({ where: { researchId } });
      const context: FixtureContext = {
        productService: research.productService,
        targetAudience: research.targetAudience,
        region: research.region,
        channel: research.channel,
        contentGoal: research.contentGoal,
        seedQueries: research.seedQueries,
        competitors: research.competitors,
      };
      const findings = fixtureFindingsForBlock(
        block.key,
        currentBlock.maxFindings,
        Math.max(0, research.maxResults - used),
        context,
      );
      await completeComprehensiveBlock(researchId, block.key, {
        summary: `Fixture-блок «${block.title}» обработан детерминированно; внешние источники не вызывались.`,
        payload: { source: "FIXTURE", worker: "fixture", blockKey: block.key },
        findings,
      });
      processed += 1;

      await prisma.comprehensiveResearch.update({
        where: { id: researchId },
        data: {
          lastHeartbeatAt: new Date(),
          lastOperation: `Завершён блок ${block.position}: ${block.title}`,
          currentBlockKey: null,
        },
      });
    }

    const [total, settled] = await Promise.all([
      prisma.comprehensiveBlock.count({ where: { researchId } }),
      prisma.comprehensiveBlock.count({
        where: { researchId, status: { in: ["completed", "truncated"] } },
      }),
    ]);
    const finalState = total > 0 && settled === total ? "completed" : "waiting_for_agent";
    await prisma.comprehensiveResearch.update({
      where: { id: researchId },
      data: {
        status: finalState,
        workerState: finalState === "completed" ? "COMPLETED" : "NOT_STARTED",
        currentBlockKey: null,
        lastOperation: finalState === "completed" ? "Все обязательные блоки завершены" : "Ожидает исполнителя",
        lastHeartbeatAt: new Date(),
        completedAt: finalState === "completed" ? new Date() : null,
      },
    });
    return { state: finalState, processed };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await prisma.comprehensiveResearch.update({
      where: { id: researchId },
      data: { status: "failed", workerState: "FAILED", workerError: message, lastOperation: `Ошибка: ${message}` },
    });
    await prisma.comprehensiveLog.create({
      data: { researchId, level: "error", message: `Fixture worker завершился ошибкой: ${message}` },
    });
    throw error;
  }
}
