import type { Prisma, WordstatQuery } from "@prisma/client";
import { prisma } from "@/lib/db";
import { normalizePhrase, buildRefinedExpression, FREQUENCY_TYPE_OPERATORS } from "@/lib/wordstat-phrases";
import type { WordstatCompleteInput } from "@/lib/validation";

export const WORDSTAT_STALE_MS = 10 * 60 * 1000;

export async function directionSeedPhrases(
  projectId: string,
  directionId: string | null | undefined,
): Promise<string[]> {
  if (!directionId) return [];
  const topics = await prisma.topic.findMany({
    where: { projectId, directionId, targetQuery: { not: null } },
    select: { targetQuery: true },
    orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
  });
  const seen = new Set<string>();
  const result: string[] = [];
  for (const topic of topics) {
    const phrase = (topic.targetQuery ?? "").trim();
    if (!phrase) continue;
    const key = normalizePhrase(phrase);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(phrase);
  }
  return result;
}

export async function logWordstat(
  tx: Prisma.TransactionClient,
  runId: string,
  level: "info" | "warn" | "error",
  message: string,
  details?: unknown,
) {
  return tx.wordstatLog.create({
    data: {
      runId,
      level,
      message,
      details: details === undefined ? null : JSON.stringify(details),
    },
  });
}

export async function recalcRun(tx: Prisma.TransactionClient, runId: string) {
  const [processed, failed, found, remaining] = await Promise.all([
    tx.wordstatQuery.count({
      where: { runId, status: { in: ["done", "failed", "skipped"] } },
    }),
    tx.wordstatQuery.count({ where: { runId, status: "failed" } }),
    tx.wordstatResult.findMany({
      where: {
        runId,
        isJunk: false,
        resultType: { in: ["popular", "similar", "other"] },
      },
      select: { normalized: true, frequencyType: true, operator: true },
      distinct: ["normalized", "frequencyType", "operator"],
    }),
    tx.wordstatQuery.count({ where: { runId, status: { in: ["pending", "running"] } } }),
  ]);

  const run = await tx.wordstatRun.findUnique({ where: { id: runId }, select: { status: true } });
  const shouldComplete =
    remaining === 0 &&
    processed > 0 &&
    failed < processed &&
    run &&
    ["running", "paused", "stopped"].includes(run.status);
  const shouldFail =
    remaining === 0 &&
    processed > 0 &&
    failed === processed &&
    run &&
    ["running", "paused", "stopped"].includes(run.status);

  return tx.wordstatRun.update({
    where: { id: runId },
    data: {
      processedCount: processed,
      foundCount: found.length,
      errorCount: failed,
      ...(shouldFail
        ? { status: "failed", finishedAt: new Date(), currentQueryId: null, currentPhrase: null }
        : shouldComplete
          ? { status: "completed", finishedAt: new Date(), currentQueryId: null, currentPhrase: null }
          : {}),
    },
  });
}

export async function stopWordstatRun(runId: string, projectId: string) {
  return prisma.$transaction(async (tx) => {
    const run = await tx.wordstatRun.findFirst({ where: { id: runId, projectId } });
    if (!run) throw new Error("Запуск Wordstat не найден.");
    if (["completed"].includes(run.status)) return run;

    await tx.wordstatQuery.updateMany({
      where: { runId, status: "running" },
      data: { status: "pending", startedAt: null },
    });
    await tx.wordstatRun.update({
      where: { id: runId },
      data: {
        status: "stopped",
        stopRequested: true,
        currentQueryId: null,
        currentPhrase: null,
        manualReason: null,
        manualInstruction: null,
        manualRequestedAt: null,
      },
    });
    await logWordstat(tx, runId, "warn", "Запуск остановлен оператором");
    return tx.wordstatRun.findUniqueOrThrow({ where: { id: runId } });
  });
}

export async function resumeWordstatRun(runId: string, projectId: string) {
  return prisma.$transaction(async (tx) => {
    const run = await tx.wordstatRun.findFirst({ where: { id: runId, projectId } });
    if (!run) throw new Error("Запуск Wordstat не найден.");
    if (run.status === "completed") throw new Error("Запуск уже завершён.");

    await tx.wordstatQuery.updateMany({
      where: { runId, status: "running" },
      data: { status: "pending", startedAt: null },
    });
    await tx.wordstatRun.update({
      where: { id: runId },
      data: {
        status: "running",
        stopRequested: false,
        manualReason: null,
        manualInstruction: null,
        manualRequestedAt: null,
        finishedAt: null,
        startedAt: run.startedAt ?? new Date(),
      },
    });
    await logWordstat(
      tx,
      runId,
      "info",
      run.status === "waiting_manual" ? "Ручное действие подтверждено, запуск продолжен" : "Запуск продолжен",
    );
    return tx.wordstatRun.findUniqueOrThrow({ where: { id: runId } });
  });
}

export async function markManualAction(
  runId: string,
  reason: "auth" | "captcha" | "other",
  instruction: string | null,
) {
  return prisma.$transaction(async (tx) => {
    const run = await tx.wordstatRun.findUnique({ where: { id: runId } });
    if (!run) throw new Error("Запуск Wordstat не найден.");
    const defaultInstruction =
      reason === "captcha"
        ? "Откройте браузер, пройдите CAPTCHA вручную и нажмите «Продолжить» на странице Wordstat."
        : reason === "auth"
          ? "Войдите в Яндекс ID в браузере, убедитесь, что Wordstat открывается, и нажмите «Продолжить»."
          : "Выполните действие в браузере и нажмите «Продолжить».";

    await tx.wordstatRun.update({
      where: { id: runId },
      data: {
        status: "waiting_manual",
        manualReason: reason,
        manualInstruction: instruction?.trim() || defaultInstruction,
        manualRequestedAt: new Date(),
      },
    });
    await logWordstat(
      tx,
      runId,
      "warn",
      `Требуется ручное действие: ${reason === "captcha" ? "CAPTCHA" : reason === "auth" ? "авторизация" : "другое"}`,
      { instruction: instruction ?? defaultInstruction },
    );
    return tx.wordstatRun.findUniqueOrThrow({ where: { id: runId } });
  });
}

export async function expandRefinedQueries(
  tx: Prisma.TransactionClient,
  runId: string,
): Promise<number> {
  const run = await tx.wordstatRun.findUnique({ where: { id: runId } });
  if (!run || run.refineTop <= 0) return 0;

  const modes: string[] = [];
  if (run.collectPhrase) modes.push("phrase");
  if (run.collectWordForms) modes.push("word_forms");
  if (run.collectExact) modes.push("exact");
  if (modes.length === 0) return 0;

  const refinedCount = await tx.wordstatQuery.count({ where: { runId, kind: "refined" } });
  if (refinedCount > 0) return 0;

  const openBroad = await tx.wordstatQuery.count({
    where: { runId, status: { in: ["pending", "running"] } },
  });
  if (openBroad > 0) return 0;

  const broad = await tx.wordstatQuery.findMany({
    where: { runId, kind: "broad", status: "done", frequency: { not: null } },
    orderBy: { frequency: "desc" },
    take: run.refineTop,
    select: { seedPhrase: true },
  });
  if (broad.length === 0) return 0;

  const existing = new Set(
    (
      await tx.wordstatQuery.findMany({
        where: { runId },
        select: { sourceExpression: true },
      })
    ).map((row) => row.sourceExpression),
  );

  const max = await tx.wordstatQuery.aggregate({
    where: { runId },
    _max: { position: true },
  });
  let position = max._max.position ?? 0;

  const data = [];
  for (const base of broad) {
    for (const mode of modes) {
      const sourceExpression = buildRefinedExpression(base.seedPhrase, mode);
      if (existing.has(sourceExpression)) continue;
      existing.add(sourceExpression);
      position += 1;
      data.push({
        runId,
        position,
        seedPhrase: base.seedPhrase,
        sourceExpression,
        kind: "refined",
        frequencyType: mode,
        operator: FREQUENCY_TYPE_OPERATORS[mode] ?? "",
        status: "pending",
      });
    }
  }

  if (data.length === 0) return 0;

  await tx.wordstatQuery.createMany({ data });
  await tx.wordstatRun.update({
    where: { id: runId },
    data: { totalCount: { increment: data.length } },
  });
  await logWordstat(
    tx,
    runId,
    "info",
    `Добавлены уточнения для топ-${broad.length}: ${data.length}`,
    { modes, refineTop: run.refineTop },
  );
  return data.length;
}

export type ClaimResult =
  | { kind: "query"; query: WordstatQuery; run: Awaited<ReturnType<typeof loadRun>>; waitMs: 0 }
  | { kind: "wait"; waitMs: number; run: Awaited<ReturnType<typeof loadRun>> }
  | { kind: "manual"; run: Awaited<ReturnType<typeof loadRun>> }
  | { kind: "stopped"; run: Awaited<ReturnType<typeof loadRun>> }
  | { kind: "empty"; run: Awaited<ReturnType<typeof loadRun>> };

async function loadRun(tx: Prisma.TransactionClient | typeof prisma, runId: string) {
  return tx.wordstatRun.findUniqueOrThrow({ where: { id: runId } });
}

export async function claimNextQuery(runId: string): Promise<ClaimResult> {
  return prisma.$transaction(
    async (tx) => {
      const run = await loadRun(tx, runId);

      if (run.status === "waiting_manual") {
        return { kind: "manual", run };
      }
      if (run.status !== "running" || run.stopRequested) {
        return { kind: "stopped", run };
      }

      if (run.lastFinishedAt) {
        const elapsed = Date.now() - run.lastFinishedAt.getTime();
        if (elapsed < run.delayMs) {
          return { kind: "wait", waitMs: run.delayMs - elapsed, run };
        }
      }

      if (run.currentQueryId) {
        const current = await tx.wordstatQuery.findUnique({
          where: { id: run.currentQueryId },
        });
        if (current && current.status === "running") {
          const started = current.startedAt?.getTime() ?? 0;
          if (Date.now() - started < WORDSTAT_STALE_MS) {
            return { kind: "query", query: current, run, waitMs: 0 };
          }
          await tx.wordstatQuery.update({
            where: { id: current.id },
            data: { status: "pending", startedAt: null },
          });
          await logWordstat(tx, runId, "warn", "Зависший запрос возвращён в очередь", {
            queryId: current.id,
          });
        }
        await tx.wordstatRun.update({
          where: { id: runId },
          data: { currentQueryId: null, currentPhrase: null },
        });
      }

      let next = await tx.wordstatQuery.findFirst({
        where: { runId, status: "pending" },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      });

      if (!next) {
        const added = await expandRefinedQueries(tx, runId);
        if (added > 0) {
          next = await tx.wordstatQuery.findFirst({
            where: { runId, status: "pending" },
            orderBy: [{ position: "asc" }, { createdAt: "asc" }],
          });
        }
      }

      if (!next) {
        const updated = await recalcRun(tx, runId);
        return { kind: "empty", run: updated };
      }

      const claimed = await tx.wordstatQuery.update({
        where: { id: next.id },
        data: {
          status: "running",
          attempts: { increment: 1 },
          startedAt: new Date(),
          error: null,
        },
      });
      await tx.wordstatRun.update({
        where: { id: runId },
        data: {
          currentQueryId: claimed.id,
          currentPhrase: claimed.seedPhrase,
          lastClaimedAt: new Date(),
          startedAt: run.startedAt ?? new Date(),
        },
      });
      await logWordstat(tx, runId, "info", `Взят запрос: ${claimed.seedPhrase}`, {
        queryId: claimed.id,
        attempt: claimed.attempts,
      });

      return { kind: "query", query: claimed, run: await loadRun(tx, runId), waitMs: 0 };
    },
    { timeout: 20_000 },
  );
}

export async function completeQuery(runId: string, queryId: string, input: WordstatCompleteInput) {
  return prisma.$transaction(
    async (tx) => {
      const run = await tx.wordstatRun.findUnique({ where: { id: runId } });
      if (!run) throw new Error("Запуск Wordstat не найден.");
      const query = await tx.wordstatQuery.findFirst({
        where: { id: queryId, runId },
      });
      if (!query) throw new Error("Запрос Wordstat не найден.");

      // Идемпотентность: повторная отправка результата заменяет строки запроса.
      await tx.wordstatResult.deleteMany({ where: { queryId } });

      const rows = input.results.map((result) => ({
        runId,
        queryId,
        seedPhrase: query.seedPhrase,
        phrase: result.phrase.trim(),
        normalized: normalizePhrase(result.phrase),
        frequencyType: query.frequencyType,
        operator: query.operator,
        sourceExpression: query.sourceExpression,
        frequency: result.frequency ?? null,
        resultType: result.resultType,
        region: result.region?.trim() || run.region,
        device: result.device ?? run.device,
        period: result.period ?? input.period ?? null,
        source: result.source ?? input.source,
        evidencePath: result.evidencePath ?? input.evidencePath ?? null,
        metadata: result.metadata ?? null,
      }));
      if (rows.length > 0) {
        await tx.wordstatResult.createMany({ data: rows });
      }

      await tx.wordstatQuery.update({
        where: { id: queryId },
        data: {
          status: input.status,
          frequency: input.frequency ?? null,
          period: input.period ?? null,
          source: input.source,
          evidencePath: input.evidencePath ?? null,
          screenshotPath: input.screenshotPath ?? null,
          error: input.error ?? null,
          finishedAt: new Date(),
        },
      });

      await tx.wordstatRun.update({
        where: { id: runId },
        data: {
          currentQueryId: null,
          currentPhrase: null,
          lastFinishedAt: new Date(),
          lastHeartbeatAt: new Date(),
        },
      });

      await expandRefinedQueries(tx, runId);
      const updated = await recalcRun(tx, runId);
      await logWordstat(
        tx,
        runId,
        input.status === "failed" ? "error" : input.status === "skipped" ? "warn" : "info",
        `Запрос «${query.seedPhrase}»: ${input.status}, строк: ${rows.length}`,
        { queryId, error: input.error ?? null, source: input.source },
      );

      return { run: updated, queryId, saved: rows.length };
    },
    { timeout: 30_000 },
  );
}

export async function heartbeat(runId: string) {
  return prisma.wordstatRun.update({
    where: { id: runId },
    data: { lastHeartbeatAt: new Date() },
  });
}

export async function setResultJunk(
  resultId: string,
  projectId: string,
  isJunk: boolean,
  reason: string | null,
) {
  return prisma.$transaction(async (tx) => {
    const result = await tx.wordstatResult.findFirst({
      where: { id: resultId, run: { projectId } },
      select: { id: true, runId: true, phrase: true },
    });
    if (!result) throw new Error("Фраза не найдена.");

    await tx.wordstatResult.update({
      where: { id: result.id },
      data: {
        isJunk,
        junkReason: isJunk ? reason?.trim() || "Исключено вручную" : null,
      },
    });
    const run = await recalcRun(tx, result.runId);
    await logWordstat(
      tx,
      result.runId,
      "info",
      isJunk ? `Фраза исключена: ${result.phrase}` : `Фраза возвращена: ${result.phrase}`,
      { resultId: result.id, reason: reason ?? null },
    );
    return run;
  });
}

export const WORDSTAT_STATUS_LABELS: Record<string, string> = {
  draft: "Черновик",
  running: "Выполняется",
  paused: "Пауза",
  waiting_manual: "Ждёт человека",
  stopped: "Остановлен",
  completed: "Завершён",
  failed: "Ошибка",
};

export const WORDSTAT_QUERY_STATUS_LABELS: Record<string, string> = {
  pending: "В очереди",
  running: "В работе",
  done: "Готово",
  failed: "Ошибка",
  skipped: "Пропущено",
};

export const WORDSTAT_RESULT_TYPE_LABELS: Record<string, string> = {
  popular: "Популярные",
  similar: "Похожие",
  dynamic: "Динамика",
  region: "Регионы",
  other: "Другое",
};

export const WORDSTAT_DEVICE_LABELS: Record<string, string> = {
  all: "Все устройства",
  desktop: "Десктопы",
  smartphone: "Смартфоны",
  tablet: "Планшеты",
};
