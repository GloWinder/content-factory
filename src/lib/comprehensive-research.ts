import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { ComprehensiveFindingInput } from "@/lib/validation";
import { findingFingerprint, planFindingImport } from "@/lib/comprehensive-config";

export {
  COMPREHENSIVE_BLOCKS,
  COMPREHENSIVE_BLOCK_BY_KEY,
  COMPREHENSIVE_BLOCK_STATUS_LABELS,
  COMPREHENSIVE_COMPLETENESS_LABELS,
  COMPREHENSIVE_DEPTHS,
  COMPREHENSIVE_DEPTH_LABELS,
  COMPREHENSIVE_STATUS_LABELS,
  BLOCK_CONTINUE_STEP,
  DEFAULT_BLOCK_LIMITS,
  DEFAULT_TOTAL_LIMITS,
  getDefaultBlockLimits,
  getDefaultTotalLimit,
  sumBlockLimits,
  type ComprehensiveBlockDef,
} from "@/lib/comprehensive-config";

export const EVIDENCE_LEVEL_LABELS: Record<string, string> = {
  FOUND: "FOUND — найдено в источнике",
  INFERRED: "INFERRED — аналитический вывод",
  EXPERT: "EXPERT — опыт владельца",
  UNKNOWN: "UNKNOWN — данных недостаточно",
};

export const EVIDENCE_LEVEL_SHORT: Record<string, string> = {
  FOUND: "FOUND",
  INFERRED: "INFERRED",
  EXPERT: "EXPERT",
  UNKNOWN: "UNKNOWN",
};

export const CONFIDENCE_LABELS: Record<string, string> = {
  high: "высокая",
  medium: "средняя",
  low: "низкая",
};

export function parseLines(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[\n;]+/)
    .map((line) => line.replace(/^[-*•\d.\s]+/, "").trim())
    .filter(Boolean);
}

export async function logComprehensive(
  tx: Prisma.TransactionClient,
  researchId: string,
  level: "info" | "warn" | "error",
  message: string,
  details?: unknown,
) {
  return tx.comprehensiveLog.create({
    data: {
      researchId,
      level,
      message,
      details: details === undefined ? null : JSON.stringify(details),
    },
  });
}

export async function recalcComprehensive(
  tx: Prisma.TransactionClient,
  researchId: string,
) {
  const [total, settled, truncated, current] = await Promise.all([
    tx.comprehensiveBlock.count({ where: { researchId } }),
    tx.comprehensiveBlock.count({
      where: { researchId, status: { in: ["completed", "truncated"] } },
    }),
    tx.comprehensiveBlock.count({
      where: {
        researchId,
        OR: [{ status: "truncated" }, { partial: true }],
      },
    }),
    tx.comprehensiveResearch.findUnique({
      where: { id: researchId },
      select: { status: true },
    }),
  ]);

  const allSettled = total > 0 && settled === total;
  const currentStatus = current?.status;

  return tx.comprehensiveResearch.update({
    where: { id: researchId },
    data: {
      ...(allSettled && currentStatus !== "completed"
        ? { status: "completed", completedAt: new Date(), workerState: "COMPLETED", currentBlockKey: null }
        : !allSettled && currentStatus === "completed"
          ? { status: "queued", completedAt: null, workerState: "NOT_STARTED" }
          : {}),
      researchCompleteness: truncated > 0 ? "PARTIAL" : "COMPLETE",
    },
  });
}

export async function completeComprehensiveBlock(
  researchId: string,
  blockKey: string,
  input: {
    summary?: string | null;
    payload?: Record<string, unknown>;
    findings: Array<ComprehensiveFindingInput & { dataOrigin?: string; usefulFor?: string | null }>;
    truncated?: boolean;
  },
) {
  return prisma.$transaction(
    async (tx) => {
      const research = await tx.comprehensiveResearch.findUnique({
        where: { id: researchId },
        include: { blocks: { orderBy: { position: "asc" } } },
      });
      if (!research) throw new Error("Комплексное исследование не найдено.");
      if (research.status === "completed") throw new Error("Исследование уже завершено.");
      if (research.status === "waiting_manual") {
        throw new Error("Исследование ждёт ручного действия. Сначала продолжите запуск.");
      }

      const block = research.blocks.find((item) => item.key === blockKey);
      if (!block) throw new Error("Блок исследования не найден.");
      const firstOpen = research.blocks.find(
        (item) => item.status !== "completed" && item.status !== "truncated",
      );
      if (firstOpen && firstOpen.key !== blockKey) {
        throw new Error(
          `Сначала завершите обязательный блок ${firstOpen.position}: ${firstOpen.title}.`,
        );
      }

      const existingBlockFindings = await tx.comprehensiveFinding.findMany({
        where: { researchId, blockKey },
        select: {
          category: true,
          title: true,
          summary: true,
          payload: true,
          sourceUrl: true,
        },
      });
      const existingTotal = await tx.comprehensiveFinding.count({ where: { researchId } });

      const existingFingerprints = new Set(
        existingBlockFindings.map((finding) => findingFingerprint(finding)),
      );
      const fingerprints = input.findings.map((finding) => findingFingerprint(finding));
      const plan = planFindingImport({
        fingerprints,
        existingFingerprints,
        blockRemaining: Math.max(0, block.maxFindings - existingBlockFindings.length),
        totalRemaining: Math.max(0, research.maxResults - existingTotal),
      });

      const selected = plan.acceptedIndexes.map((index) => input.findings[index]);
      if (selected.length > 0) {
        await tx.comprehensiveFinding.createMany({
          data: selected.map((finding) => ({
            researchId,
            blockKey,
            category: finding.category || "general",
            title: finding.title,
            summary: finding.summary ?? null,
            payload: JSON.stringify(finding.payload ?? {}),
            evidenceLevel: finding.evidenceLevel,
            dataOrigin: finding.dataOrigin ?? "UNKNOWN",
            usefulFor: finding.usefulFor ?? null,
            sourceUrl: finding.sourceUrl ?? null,
            confidence: finding.confidence ?? null,
          })),
        });
      }

      const truncated = plan.limitReached || input.truncated === true;
      const blockUsed = existingBlockFindings.length + selected.length;
      const totalUsed = existingTotal + selected.length;

      await tx.comprehensiveBlock.update({
        where: { id: block.id },
        data: {
          status: truncated ? "truncated" : "completed",
          limitReached: plan.limitReached,
          partial: truncated,
          maxFindings: block.maxFindings,
          summary: input.summary ?? block.summary ?? null,
          payload: input.payload ? JSON.stringify(input.payload) : block.payload,
          error: null,
          completedAt: new Date(),
        },
      });

      const updated = await recalcComprehensive(tx, researchId);

      if (truncated) {
        await logComprehensive(
          tx,
          researchId,
          "warn",
          plan.limitReached
            ? `Блок ${block.position} «${block.title}» остановлен по лимиту: сохранено ${selected.length} из ${input.findings.length} новых находок (${blockUsed}/${block.maxFindings} в блоке, ${totalUsed}/${research.maxResults} всего). Находки не объединялись.`
            : `Блок ${block.position} «${block.title}» помечен truncated: получены не все результаты (сохранено ${selected.length} находок).`,
          {
            blockLimit: block.maxFindings,
            blockUsed,
            totalLimit: research.maxResults,
            totalUsed,
            received: input.findings.length,
            saved: selected.length,
            duplicatesSkipped: plan.duplicates,
            dropped: plan.dropped,
            researchCompleteness: updated.researchCompleteness,
          },
        );
      } else {
        await logComprehensive(
          tx,
          researchId,
          "info",
          `Блок ${block.position} «${block.title}» завершён: ${selected.length} новых находок (${blockUsed}/${block.maxFindings}, всего ${totalUsed}/${research.maxResults})`,
          {
            evidence: summarizeEvidence(selected),
            duplicatesSkipped: plan.duplicates,
          },
        );
      }

      return {
        research: updated,
        block,
        findings: selected.length,
        received: input.findings.length,
        duplicatesSkipped: plan.duplicates,
        dropped: plan.dropped,
        truncated,
        blockStatus: truncated ? "truncated" : "completed",
        blockLimit: block.maxFindings,
        blockUsed,
        totalLimit: research.maxResults,
        totalUsed,
        researchCompleteness: updated.researchCompleteness,
      };
    },
    { timeout: 30_000 },
  );
}

/**
 * Продолжает усечённый блок: возвращает его в работу и увеличивает лимит.
 * Уже сохранённые находки не удаляются и не создаются повторно.
 */
export async function continueComprehensiveBlock(
  researchId: string,
  projectId: string,
  blockKey: string,
  step: number,
) {
  return prisma.$transaction(async (tx) => {
    const research = await tx.comprehensiveResearch.findFirst({
      where: { id: researchId, projectId },
      include: { blocks: { orderBy: { position: "asc" } } },
    });
    if (!research) throw new Error("Исследование не найдено.");

    const block = research.blocks.find((item) => item.key === blockKey);
    if (!block) throw new Error("Блок исследования не найден.");
    if (block.status !== "truncated") {
      throw new Error("Продолжить можно только блок со статусом truncated.");
    }

    const totalUsed = await tx.comprehensiveFinding.count({ where: { researchId } });
    const growTotal = totalUsed >= research.maxResults;
    const newBlockLimit = block.maxFindings + step;
    const newTotalLimit = growTotal ? research.maxResults + step : research.maxResults;

    await tx.comprehensiveBlock.update({
      where: { id: block.id },
      data: {
        status: "running",
        maxFindings: newBlockLimit,
        limitReached: false,
        completedAt: null,
        continuedCount: { increment: 1 },
      },
    });

    await tx.comprehensiveResearch.update({
      where: { id: researchId },
      data: {
        status: "running",
        completedAt: null,
        maxResults: newTotalLimit,
      },
    });

    await logComprehensive(
      tx,
      researchId,
      "info",
      `Продолжение блока ${block.position} «${block.title}»: лимит блока ${block.maxFindings} → ${newBlockLimit}${
        growTotal ? `, общий safety-limit ${research.maxResults} → ${newTotalLimit}` : ""
      }. Сохранённые находки не будут созданы повторно.`,
      { blockKey, previousBlockLimit: block.maxFindings, newBlockLimit, newTotalLimit },
    );

    return tx.comprehensiveResearch.findUniqueOrThrow({ where: { id: researchId } });
  });
}

function summarizeEvidence(findings: ComprehensiveFindingInput[]) {
  return findings.reduce<Record<string, number>>((acc, finding) => {
    acc[finding.evidenceLevel] = (acc[finding.evidenceLevel] ?? 0) + 1;
    return acc;
  }, {});
}

export async function markComprehensiveManual(
  researchId: string,
  reason: "auth" | "captcha" | "other",
  instruction: string | null,
) {
  return prisma.$transaction(async (tx) => {
    const research = await tx.comprehensiveResearch.findUnique({
      where: { id: researchId },
    });
    if (!research) throw new Error("Исследование не найдено.");
    if (research.status === "completed") {
      throw new Error("Исследование уже завершено.");
    }
    const defaultInstruction =
      reason === "captcha"
        ? "Пройдите CAPTCHA в браузере и нажмите «Продолжить»."
        : reason === "auth"
          ? "Войдите в нужный сервис в браузере и нажмите «Продолжить»."
          : "Выполните действие в браузере и нажмите «Продолжить».";

    await tx.comprehensiveResearch.update({
      where: { id: researchId },
      data: {
        status: "waiting_manual",
        manualReason: reason,
        manualInstruction: instruction?.trim() || defaultInstruction,
        manualRequestedAt: new Date(),
      },
    });
    await logComprehensive(tx, researchId, "warn", `Требуется ручное действие: ${reason}`);
    return tx.comprehensiveResearch.findUniqueOrThrow({ where: { id: researchId } });
  });
}

export async function resumeComprehensive(
  researchId: string,
  projectId: string,
  expectedStatus?: string | null,
) {
  return prisma.$transaction(async (tx) => {
    const research = await tx.comprehensiveResearch.findFirst({
      where: { id: researchId, projectId },
    });
    if (!research) throw new Error("Исследование не найдено.");
    if (research.status === "completed") throw new Error("Исследование уже завершено.");
    if (expectedStatus && research.status !== expectedStatus) {
      throw new Error(
        `Статус исследования изменился: ожидался «${expectedStatus}», сейчас «${research.status}». Обновите страницу.`,
      );
    }

    const updated = await tx.comprehensiveResearch.updateMany({
      where: { id: researchId, projectId, status: expectedStatus || research.status },
      data: {
        status: "queued",
        workerState: "NOT_STARTED",
        manualReason: null,
        manualInstruction: null,
        manualRequestedAt: null,
      },
    });
    if (updated.count === 0) {
      throw new Error("Статус исследования уже изменился. Обновите страницу.");
    }
    await logComprehensive(tx, researchId, "info", "Исследование продолжено");
    return tx.comprehensiveResearch.findUniqueOrThrow({ where: { id: researchId } });
  });
}

export async function pauseComprehensive(
  researchId: string,
  projectId: string,
  expectedStatus?: string | null,
) {
  return prisma.$transaction(async (tx) => {
    const research = await tx.comprehensiveResearch.findFirst({
      where: { id: researchId, projectId },
    });
    if (!research) throw new Error("Исследование не найдено.");
    if (research.status === "completed") return research;
    if (expectedStatus && research.status !== expectedStatus) {
      throw new Error(
        `Статус исследования изменился: ожидался «${expectedStatus}», сейчас «${research.status}». Обновите страницу.`,
      );
    }

    const updated = await tx.comprehensiveResearch.updateMany({
      where: { id: researchId, projectId, status: expectedStatus || research.status },
      data: { status: "paused", workerState: "PAUSED", currentBlockKey: null },
    });
    if (updated.count === 0) {
      throw new Error("Статус исследования уже изменился. Обновите страницу.");
    }
    await logComprehensive(tx, researchId, "warn", "Исследование поставлено на паузу");
    return tx.comprehensiveResearch.findUniqueOrThrow({ where: { id: researchId } });
  });
}
