import type { ComprehensiveFindingInput } from "@/lib/validation";

export const RESEARCH_HEARTBEAT_TIMEOUT_MS = 5 * 60 * 1000;

export type ResearchDisplayState =
  | "QUEUED"
  | "RUNNING"
  | "WAITING_FOR_AGENT"
  | "WAITING_FOR_MANUAL_ACTION"
  | "PAUSED"
  | "FAILED"
  | "STALLED"
  | "COMPLETED";

const LABELS: Record<ResearchDisplayState, string> = {
  QUEUED: "В очереди — ожидает свободного исполнителя",
  RUNNING: "Выполняется — исполнитель обрабатывает блок",
  WAITING_FOR_AGENT: "Автоматический исполнитель не запущен",
  WAITING_FOR_MANUAL_ACTION: "Требуется действие пользователя",
  PAUSED: "Поставлено на паузу",
  FAILED: "Исполнитель завершился с ошибкой",
  STALLED: "Heartbeat отсутствует — исполнитель не отвечает",
  COMPLETED: "Завершено — все обязательные блоки обработаны",
};

export function isHeartbeatStale(
  lastHeartbeatAt: Date | null,
  now: Date,
  timeoutMs = RESEARCH_HEARTBEAT_TIMEOUT_MS,
) {
  if (!lastHeartbeatAt) return true;
  return now.getTime() - lastHeartbeatAt.getTime() > timeoutMs;
}

export function resolveResearchDisplayStatus(input: {
  status: string;
  workerState: string;
  lastHeartbeatAt: Date | null;
  now?: Date;
  heartbeatTimeoutMs?: number;
}): { state: ResearchDisplayState; label: string; canStartFixtureWorker: boolean } {
  const now = input.now ?? new Date();
  let state: ResearchDisplayState;
  switch (input.status) {
    case "completed": state = "COMPLETED"; break;
    case "waiting_manual": state = "WAITING_FOR_MANUAL_ACTION"; break;
    case "paused": state = "PAUSED"; break;
    case "failed": state = "FAILED"; break;
    case "stalled": state = "STALLED"; break;
    case "queued": state = "QUEUED"; break;
    case "waiting_for_agent": state = "WAITING_FOR_AGENT"; break;
    case "running":
      state = input.workerState !== "RUNNING" || isHeartbeatStale(input.lastHeartbeatAt, now, input.heartbeatTimeoutMs)
        ? "STALLED"
        : "RUNNING";
      break;
    default: state = "WAITING_FOR_AGENT";
  }
  if (input.status === "running" && input.workerState !== "RUNNING" && !input.lastHeartbeatAt) {
    state = "WAITING_FOR_AGENT";
  }
  return {
    state,
    label: LABELS[state],
    canStartFixtureWorker: ["QUEUED", "WAITING_FOR_AGENT", "STALLED", "FAILED"].includes(state),
  };
}

const EVIDENCE_BY_BLOCK: Record<string, Array<"FOUND" | "INFERRED" | "EXPERT" | "UNKNOWN">> = {
  wordstat: ["FOUND", "EXPERT", "INFERRED", "UNKNOWN"],
  serp: ["FOUND", "INFERRED", "INFERRED", "UNKNOWN"],
  competitors: ["FOUND", "INFERRED", "EXPERT", "UNKNOWN"],
  pains: ["EXPERT", "FOUND", "INFERRED", "UNKNOWN"],
  needs: ["EXPERT", "INFERRED", "FOUND", "UNKNOWN"],
  solutions: ["FOUND", "INFERRED", "EXPERT", "UNKNOWN"],
  gaps: ["INFERRED", "UNKNOWN", "FOUND", "EXPERT"],
};

const TITLES: Record<string, string[]> = {
  wordstat: ["Частотный запрос аудитории", "Похожий запрос", "Сезонный запрос", "Данные не собраны"],
  serp: ["Повторяющийся заголовок в выдаче", "Пробел в сниппете", "Возможный интент", "Позиция неизвестна"],
  competitors: ["Заголовок конкурента", "Повторяющийся раздел", "Экспертное наблюдение", "Просмотры неизвестны"],
  pains: ["Узнаваемая боль", "Прямое свидетельство", "Возможная причина", "Доказательств недостаточно"],
  needs: ["Потребность в ясном ответе", "Потребность в примере", "Экспертное наблюдение", "Приоритет не проверен"],
  solutions: ["Решение конкурента", "Слабое место решения", "Экспертная гипотеза", "Результат неизвестен"],
  gaps: ["Не раскрытый практический шаг", "Отсутствующий пример", "Короткий ответ на вопрос", "Пробел требует проверки"],
};

export function fixtureFindingsForBlock(
  blockKey: string,
  blockLimit: number,
  remainingTotal: number,
): ComprehensiveFindingInput[] {
  const levels = EVIDENCE_BY_BLOCK[blockKey];
  const titles = TITLES[blockKey];
  if (!levels || !titles) return [];
  const limit = Math.max(0, Math.min(blockLimit, remainingTotal));
  return titles.slice(0, limit).map((title, index) => ({
    title,
    summary: `Детерминированная fixture-находка блока «${blockKey}». Источник не подключён.`,
    category: blockKey,
    evidenceLevel: levels[index % levels.length],
    sourceUrl: undefined,
    payload: { source: "FIXTURE", blockKey, index },
  }));
}
