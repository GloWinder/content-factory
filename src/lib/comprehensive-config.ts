export const COMPREHENSIVE_DEPTHS = ["quick", "standard", "deep"] as const;

export type ComprehensiveDepth = (typeof COMPREHENSIVE_DEPTHS)[number];

export const COMPREHENSIVE_DEPTH_LABELS: Record<string, string> = {
  quick: "Быстро: 1–2 конкурента, до 70 результатов",
  standard: "Стандарт: 3–5 конкурентов, до 120 результатов",
  deep: "Глубоко: 5–10 конкурентов, до 220 результатов",
};

export type ComprehensiveBlockDef = {
  key: string;
  position: number;
  title: string;
  purpose: string;
  fields: { key: string; label: string }[];
};

export const COMPREHENSIVE_BLOCKS: readonly ComprehensiveBlockDef[] = [
  {
    key: "wordstat",
    position: 1,
    title: "Wordstat",
    purpose: "Спрос, формулировки проблем и желаемых результатов, коммерческие и сравнительные запросы.",
    fields: [
      { key: "popular", label: "Популярные запросы" },
      { key: "similar", label: "Похожие запросы" },
      { key: "frequency", label: "Частотность" },
      { key: "dynamics", label: "Динамика" },
      { key: "regions", label: "Региональные особенности" },
      { key: "problemPhrases", label: "Формулировки проблем" },
      { key: "desiredPhrases", label: "Желаемые результаты" },
      { key: "comparisonQueries", label: "Сравнительные запросы" },
      { key: "commercialQueries", label: "Коммерческие запросы" },
    ],
  },
  {
    key: "serp",
    position: 2,
    title: "Поисковая выдача",
    purpose: "Интент, типы страниц, заголовки, сниппеты, вопросы и форматы по приоритетным запросам.",
    fields: [
      { key: "intent", label: "Тип интента" },
      { key: "pageTypes", label: "Типы страниц" },
      { key: "titles", label: "Заголовки" },
      { key: "snippets", label: "Сниппеты" },
      { key: "recurringQuestions", label: "Повторяющиеся вопросы" },
      { key: "formats", label: "Форматы" },
      { key: "hasVideo", label: "Видео" },
      { key: "hasInstructions", label: "Инструкции" },
      { key: "hasComparisons", label: "Сравнения" },
      { key: "hasCalculators", label: "Калькуляторы" },
      { key: "hasTemplates", label: "Шаблоны" },
      { key: "hasFaq", label: "FAQ" },
    ],
  },
  {
    key: "competitors",
    position: 3,
    title: "Конкуренты",
    purpose: "Предложение, аудитория, боль, потребность, решение, этапы, доказательства, преимущества, возражения и CTA.",
    fields: [
      { key: "offer", label: "Предложение" },
      { key: "audience", label: "Аудитория" },
      { key: "pain", label: "Боль" },
      { key: "need", label: "Потребность" },
      { key: "solution", label: "Решение" },
      { key: "stages", label: "Этапы решения" },
      { key: "evidence", label: "Доказательства" },
      { key: "advantages", label: "Преимущества" },
      { key: "objections", label: "Возражения" },
      { key: "cta", label: "CTA" },
    ],
  },
  {
    key: "pains",
    position: 4,
    title: "Боли",
    purpose: "Боль, сегмент, контекст, причина, последствия, срочность, эмоции, поисковые формулировки и источники.",
    fields: [
      { key: "segment", label: "Сегмент" },
      { key: "context", label: "Контекст" },
      { key: "cause", label: "Причина" },
      { key: "consequences", label: "Последствия" },
      { key: "urgency", label: "Срочность" },
      { key: "emotionalPhrase", label: "Эмоциональная формулировка" },
      { key: "searchPhrases", label: "Поисковые формулировки" },
      { key: "sources", label: "Источники" },
    ],
  },
  {
    key: "needs",
    position: 5,
    title: "Потребности",
    purpose: "Желаемый результат, функциональная, информационная и эмоциональная потребности, критерии, барьеры и этап решения.",
    fields: [
      { key: "desiredResult", label: "Желаемый результат" },
      { key: "functional", label: "Функциональная потребность" },
      { key: "informational", label: "Информационная потребность" },
      { key: "emotional", label: "Эмоциональная потребность" },
      { key: "successCriteria", label: "Критерии успеха" },
      { key: "barriers", label: "Барьеры" },
      { key: "objections", label: "Возражения" },
      { key: "decisionStage", label: "Этап принятия решения" },
      { key: "sources", label: "Источники" },
    ],
  },
  {
    key: "solutions",
    position: 6,
    title: "Как конкуренты решают боль",
    purpose: "Пары «боль — конкурент»: решение, формат, этапы, обещание, доказательства, цена, ограничения, сильные и слабые стороны.",
    fields: [
      { key: "pain", label: "Боль" },
      { key: "competitor", label: "Конкурент" },
      { key: "solution", label: "Решение" },
      { key: "format", label: "Формат" },
      { key: "stages", label: "Этапы" },
      { key: "promisedResult", label: "Обещаемый результат" },
      { key: "evidence", label: "Доказательства" },
      { key: "price", label: "Стоимость" },
      { key: "limitations", label: "Ограничения" },
      { key: "strengths", label: "Сильные стороны" },
      { key: "weaknesses", label: "Слабые стороны" },
      { key: "openQuestions", label: "Незакрытые вопросы" },
    ],
  },
  {
    key: "gaps",
    position: 7,
    title: "Информационные и продуктовые пробелы",
    purpose: "Где конкуренты отвечают поверхностно, чего не хватает и где проект может добавить реальный опыт.",
    fields: [
      { key: "superficialPains", label: "Поверхностно освещённые боли" },
      { key: "unmetNeeds", label: "Незакрытые потребности" },
      { key: "repeatedQuestions", label: "Повторяющиеся вопросы" },
      { key: "genericAnswers", label: "Одинаковые общие ответы" },
      { key: "missingInstructions", label: "Нет практических инструкций" },
      { key: "missingExamples", label: "Нет реальных примеров" },
      { key: "missingCriteria", label: "Нет критериев выбора" },
      { key: "missingTemplates", label: "Нет шаблонов" },
      { key: "missingRisks", label: "Нет ограничений и рисков" },
      { key: "companyExperience", label: "Реальный опыт компании" },
    ],
  },
] as const;

export const COMPREHENSIVE_BLOCK_BY_KEY = new Map(
  COMPREHENSIVE_BLOCKS.map((block) => [block.key, block]),
);

/** Лимит находок по умолчанию для каждого блока в зависимости от глубины. */
export const DEFAULT_BLOCK_LIMITS: Record<ComprehensiveDepth, Record<string, number>> = {
  quick: {
    wordstat: 12,
    serp: 10,
    competitors: 8,
    pains: 8,
    needs: 8,
    solutions: 8,
    gaps: 8,
  },
  standard: {
    wordstat: 20,
    serp: 15,
    competitors: 15,
    pains: 12,
    needs: 12,
    solutions: 15,
    gaps: 12,
  },
  deep: {
    wordstat: 40,
    serp: 30,
    competitors: 25,
    pains: 20,
    needs: 20,
    solutions: 25,
    gaps: 20,
  },
};

/** Общий safety-limit исследования по умолчанию. */
export const DEFAULT_TOTAL_LIMITS: Record<ComprehensiveDepth, number> = {
  quick: 70,
  standard: 120,
  deep: 220,
};

/** На сколько увеличивается лимит блока при продолжении исследования. */
export const BLOCK_CONTINUE_STEP = 10;

export function getDefaultBlockLimits(depth: string): Record<string, number> {
  const key = (COMPREHENSIVE_DEPTHS as readonly string[]).includes(depth)
    ? (depth as ComprehensiveDepth)
    : "standard";
  return { ...DEFAULT_BLOCK_LIMITS[key] };
}

export function getDefaultTotalLimit(depth: string): number {
  const key = (COMPREHENSIVE_DEPTHS as readonly string[]).includes(depth)
    ? (depth as ComprehensiveDepth)
    : "standard";
  return DEFAULT_TOTAL_LIMITS[key];
}

export function sumBlockLimits(limits: Record<string, number>): number {
  return Object.values(limits).reduce((total, value) => total + value, 0);
}

export const COMPREHENSIVE_STATUS_LABELS: Record<string, string> = {
  draft: "Черновик",
  running: "Выполняется",
  waiting_manual: "Ждёт человека",
  paused: "Пауза",
  completed: "Завершено",
  failed: "Ошибка",
};

export const COMPREHENSIVE_BLOCK_STATUS_LABELS: Record<string, string> = {
  pending: "В очереди",
  running: "В работе",
  completed: "Готово",
  truncated: "Лимит достигнут",
  failed: "Ошибка",
};

export const COMPREHENSIVE_COMPLETENESS_LABELS: Record<string, string> = {
  COMPLETE: "Полное",
  PARTIAL: "Частичное (PARTIAL)",
};

/**
 * Стабильный отпечаток находки для защиты от повторного создания
 * при продолжении блока. Разные находки не объединяются.
 */
export function findingFingerprint(finding: {
  category?: string | null;
  title: string;
  summary?: string | null;
  sourceUrl?: string | null;
  payload?: Record<string, unknown> | string | null;
}): string {
  const normalizeText = (value: string | null | undefined) =>
    (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");

  let payload: unknown = finding.payload ?? {};
  if (typeof payload === "string") {
    try {
      payload = JSON.parse(payload);
    } catch {
      payload = payload;
    }
  }

  return JSON.stringify([
    normalizeText(finding.category ?? "general"),
    normalizeText(finding.title),
    normalizeText(finding.summary),
    normalizeText(finding.sourceUrl),
    stableStringify(payload),
  ]);
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  return `{${entries
    .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
    .join(",")}}`;
}

export type FindingImportPlan = {
  acceptedIndexes: number[];
  duplicates: number;
  dropped: number;
  limitReached: boolean;
};

/**
 * Решает, какие новые находки можно сохранить.
 *
 * Правила:
 * - уже сохранённые находки и дубли внутри пачки пропускаются;
 * - блок никогда не превышает свой лимит и общий safety-limit;
 * - лишние находки не объединяются и не перезаписываются, а помечаются dropped;
 * - если что-то не поместилось, блок получает truncated.
 */
export function planFindingImport(args: {
  fingerprints: string[];
  existingFingerprints: Set<string>;
  blockRemaining: number;
  totalRemaining: number;
}): FindingImportPlan {
  const seen = new Set(args.existingFingerprints);
  const acceptedIndexes: number[] = [];
  let duplicates = 0;
  let dropped = 0;
  let capacity = Math.max(0, Math.min(args.blockRemaining, args.totalRemaining));

  args.fingerprints.forEach((fingerprint, index) => {
    if (seen.has(fingerprint)) {
      duplicates += 1;
      return;
    }
    seen.add(fingerprint);
    if (capacity > 0) {
      acceptedIndexes.push(index);
      capacity -= 1;
    } else {
      dropped += 1;
    }
  });

  return {
    acceptedIndexes,
    duplicates,
    dropped,
    limitReached: dropped > 0,
  };
}
