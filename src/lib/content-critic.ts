import { createHash } from "node:crypto";

export const CRITIC_MODES = [
  "originality",
  "ai-style",
  "added-value",
  "competitor-challenge",
  "research-fit",
  "full-review",
] as const;
export type CriticMode = (typeof CRITIC_MODES)[number];

export const CRITIC_SECTION_TYPES = [
  "originality",
  "ai-style",
  "added-value",
  "competitor-challenge",
  "research-fit",
] as const;
export type CriticSectionType = (typeof CRITIC_SECTION_TYPES)[number];

export const CRITIC_REPORT_STATUSES = [
  "queued",
  "running",
  "waiting-user",
  "completed",
  "failed",
  "superseded",
] as const;
export type CriticReportStatus = (typeof CRITIC_REPORT_STATUSES)[number];

export const CRITIC_SEVERITIES = ["INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type CriticSeverity = (typeof CRITIC_SEVERITIES)[number];

export const CRITIC_FINDING_STATUSES = [
  "OPEN",
  "ACCEPTED",
  "FIXED",
  "FALSE_POSITIVE",
  "WONT_FIX",
] as const;
export type CriticFindingStatus = (typeof CRITIC_FINDING_STATUSES)[number];

export const CRITIC_VERDICTS = [
  "PUBLISH",
  "REVISE",
  "RESEARCH_MORE",
  "DO_NOT_PUBLISH",
] as const;
export type CriticVerdict = (typeof CRITIC_VERDICTS)[number];

export const CRITIC_COMPLETENESS = ["COMPLETE", "PARTIAL", "INSUFFICIENT_DATA"] as const;
export type CriticCompleteness = (typeof CRITIC_COMPLETENESS)[number];

export const CRITIC_RISK_LEVELS = ["GREEN", "YELLOW", "RED", "GRAY"] as const;
export type CriticRiskLevel = (typeof CRITIC_RISK_LEVELS)[number];

export const CRITIC_MODE_LABELS: Record<CriticMode, string> = {
  originality: "Оригинальность",
  "ai-style": "Шаблонность",
  "added-value": "Добавленная ценность",
  "competitor-challenge": "Сравнение с конкурентами",
  "research-fit": "Соответствие исследованию",
  "full-review": "Полная проверка",
};

export const CRITIC_SECTION_LABELS: Record<CriticSectionType, string> = {
  originality: "Оригинальность",
  "ai-style": "Шаблонность",
  "added-value": "Добавленная ценность",
  "competitor-challenge": "Сравнение с конкурентами",
  "research-fit": "Соответствие исследованию",
};

export const CRITIC_SEVERITY_LABELS: Record<CriticSeverity, string> = {
  INFO: "Info",
  LOW: "Низкая",
  MEDIUM: "Средняя",
  HIGH: "Высокая",
  CRITICAL: "Критическая",
};

export const CRITIC_VERDICT_LABELS: Record<CriticVerdict, string> = {
  PUBLISH: "Можно продолжать",
  REVISE: "Нужна переработка",
  RESEARCH_MORE: "Нужно дополнительное исследование",
  DO_NOT_PUBLISH: "Не публиковать",
};

export const CRITIC_COMPLETENESS_LABELS: Record<CriticCompleteness, string> = {
  COMPLETE: "Полные данные",
  PARTIAL: "Частичные данные",
  INSUFFICIENT_DATA: "Недостаточно данных",
};

export const CRITIC_REPORT_STATUS_LABELS: Record<CriticReportStatus, string> = {
  queued: "В очереди",
  running: "Выполняется",
  "waiting-user": "Ждёт оператора",
  completed: "Завершён",
  failed: "Ошибка",
  superseded: "Устарел",
};

export const CRITIC_FINDING_STATUS_LABELS: Record<CriticFindingStatus, string> = {
  OPEN: "Открыто",
  ACCEPTED: "Риск принят",
  FIXED: "Исправлено",
  FALSE_POSITIVE: "Ложное срабатывание",
  WONT_FIX: "Не исправлять",
};

export const CRITIC_CATEGORY_LABELS: Record<string, string> = {
  TEXTUAL_SIMILARITY: "Текстовое сходство",
  STRUCTURAL_SIMILARITY: "Структурное сходство",
  ARGUMENT_SIMILARITY: "Сходство аргументов",
  DERIVATIVE_PARAPHRASE: "Пересказ без добавленной ценности",
  INTERNAL_DUPLICATION: "Повторение собственного материала",
  CANNIBALIZATION_RISK: "Риск каннибализации",
  SOURCE_DERIVATION: "Слишком близкий пересказ источника",
  LONG_QUOTE: "Слишком длинная цитата",
  MISSING_ATTRIBUTION: "Нет атрибуции источника",
  UNSUPPORTED_CLAIM: "Утверждение без достаточного основания",
  TEMPLATE_INTRO: "Шаблонное вступление",
  TEMPLATE_TRANSITION: "Шаблонный переход",
  TEMPLATE_CONCLUSION: "Формальный вывод",
  VAGUE_SOURCE: "Неопределённая ссылка",
  UNIFORM_RHYTHM: "Однотипный ритм",
  SYMMETRIC_LIST: "Симметричный список",
  OVERCONFIDENT: "Избыточная уверенность",
  SEO_REPETITION: "Механическое повторение запроса",
  NO_LIMITATIONS: "Нет ограничений",
  NO_AUTHOR_POSITION: "Нет авторской позиции",
  ABSTRACT_EXAMPLE: "Абстрактный пример",
  MISSING_DIRECT_ANSWER: "Нет прямого ответа",
  MISSING_PRACTICAL_STEPS: "Нет практических шагов",
  MISSING_CRITERIA: "Нет критериев выбора",
  MISSING_EXAMPLE: "Нет конкретного примера",
  EXPERT_DATA_NOT_REAL: "Экспертные данные не REAL",
  EXPERT_CONTRIBUTION_WEAK: "Слабый экспертный вклад",
  COMPETITOR_STRONGER: "Конкурент отвечает сильнее",
  MISSING_COMPETITOR_COVERAGE: "Не покрыт конкурентный блок",
  UNANSWERED_QUESTION: "Вопрос остался без ответа",
  NO_ADDITIONAL_VALUE: "Нет дополнительной ценности",
  RESEARCH_PAIN_COVERAGE_LOW: "Подтверждённые боли раскрыты слабо",
  RESEARCH_NEED_COVERAGE_LOW: "Подтверждённые потребности покрыты слабо",
  RESEARCH_GAP_UNADDRESSED: "Пробелы исследования не закрыты",
  RESEARCH_DATA_STALE: "Данные исследования могли устареть",
  RESEARCH_LIMITATIONS_PRESENT: "Ограничения исследования",
  CRITIC_MISSING_RESEARCH_CONTEXT: "Нет исследования для сверки",
};

export type CriticMetricDefinition = {
  key: string;
  label: string;
  direction: "HIGHER_BETTER" | "HIGHER_WORSE";
  description: string;
};

export const CRITIC_METRICS: readonly CriticMetricDefinition[] = [
  {
    key: "original-value",
    label: "Original Value",
    direction: "HIGHER_BETTER",
    description: "Содержательная самостоятельность: собственный анализ, данные, методика и выводы.",
  },
  {
    key: "competitor-similarity-risk",
    label: "Competitor Similarity Risk",
    direction: "HIGHER_WORSE",
    description: "Риск текстового, структурного или аргументного сходства с конкурентами.",
  },
  {
    key: "internal-similarity-risk",
    label: "Internal Similarity Risk",
    direction: "HIGHER_WORSE",
    description: "Риск дублирования тезисов и каннибализации внутри проекта.",
  },
  {
    key: "source-derivation-risk",
    label: "Source Derivation Risk",
    direction: "HIGHER_WORSE",
    description: "Риск компиляции источников без самостоятельного анализа.",
  },
  {
    key: "template-style-risk",
    label: "Template Style Risk",
    direction: "HIGHER_WORSE",
    description: "Наличие шаблонных стилистических признаков. Не является определением авторства.",
  },
  {
    key: "expert-contribution",
    label: "Expert Contribution",
    direction: "HIGHER_BETTER",
    description: "Вклад реального экспертного опыта. Ограничивается expertDataKind.",
  },
  {
    key: "practical-value",
    label: "Practical Value",
    direction: "HIGHER_BETTER",
    description: "Применимость рекомендаций, шагов, критериев и ограничений.",
  },
  {
    key: "competitor-advantage",
    label: "Competitor Advantage",
    direction: "HIGHER_BETTER",
    description: "Насколько статья сильнее материалов выдачи по содержательным основаниям.",
  },
  {
    key: "source-coverage",
    label: "Source Coverage",
    direction: "HIGHER_BETTER",
    description: "Полнота доступных источников и конкурентных материалов для проверки.",
  },
  {
    key: "critic-completeness",
    label: "Critic Completeness",
    direction: "HIGHER_BETTER",
    description: "Полнота входных данных и завершённость разделов отчёта.",
  },
  {
    key: "research-audience-fit",
    label: "Research Audience Fit",
    direction: "HIGHER_BETTER",
    description:
      "Соответствие материала аудитории и её подтверждённым болям и потребностям из исследования. Оценка вероятностная.",
  },
  {
    key: "research-topical-fit",
    label: "Research Topical Fit",
    direction: "HIGHER_BETTER",
    description:
      "Соответствие темы материала подтверждённым запросам, пробелам и рекомендациям исследования.",
  },
] as const;

export const CRITIC_METRIC_BY_KEY = new Map(CRITIC_METRICS.map((metric) => [metric.key, metric]));

export type CriticFingerprintInput = {
  articleId: string;
  articleVersionId: string;
  markdown: string;
  brief: Record<string, unknown> | null;
  expertAnswers: Array<Record<string, unknown>>;
  sources: Array<Record<string, unknown>>;
  competitorMaterials: Array<Record<string, unknown>>;
  mode: CriticMode;
  rulesVersion: string;
  researchContextHash?: string | null;
};

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function computeCriticFingerprint(input: CriticFingerprintInput): string {
  const payload = {
    articleId: input.articleId,
    articleVersionId: input.articleVersionId,
    articleHash: sha256(input.markdown.replace(/\r\n/g, "\n")),
    brief: input.brief,
    expertAnswers: input.expertAnswers,
    sources: input.sources,
    competitorMaterials: input.competitorMaterials,
    mode: input.mode,
    rulesVersion: input.rulesVersion,
    researchContextHash: input.researchContextHash ?? null,
  };
  return sha256(stableStringify(payload));
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  return `{${entries
    .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
    .join(",")}}`;
}

export function criticModeLabel(mode: string): string {
  return CRITIC_MODE_LABELS[mode as CriticMode] ?? mode;
}

export function criticSectionLabel(section: string): string {
  return CRITIC_SECTION_LABELS[section as CriticSectionType] ?? section;
}

export function normalizeCriticText(value: string): string {
  return value
    .replace(/\r\n/g, "\n")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_`~|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function tokenize(value: string): string[] {
  return normalizeCriticText(value)
    .split(/[^a-zа-яё0-9-]+/i)
    .map((token) => token.trim())
    .filter((token) => token.length >= 4);
}

export function tokenSet(value: string): Set<string> {
  return new Set(tokenize(value));
}

export function jaccard(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) return 0;
  let intersection = 0;
  for (const item of left) if (right.has(item)) intersection += 1;
  return intersection / (left.size + right.size - intersection);
}

export function shingles(value: string, size = 3): Set<string> {
  const words = tokenize(value);
  const result = new Set<string>();
  for (let index = 0; index + size <= words.length; index += 1) {
    result.add(words.slice(index, index + size).join(" "));
  }
  return result;
}

export function textSimilarity(left: string, right: string): number {
  return Math.max(jaccard(tokenSet(left), tokenSet(right)), jaccard(shingles(left), shingles(right)));
}

export function splitParagraphs(markdown: string): string[] {
  return markdown
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0 && !/^#{1,6}\s/.test(block) && !/^```/.test(block));
}

export function splitSentences(value: string): string[] {
  return normalizeCriticText(value)
    .split(/(?<=[.!?…])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= 20);
}

export function extractHeadings(markdown: string): string[] {
  return [...markdown.matchAll(/^#{1,6}\s+(.+)$/gm)]
    .map((match) => match[1].trim().toLowerCase())
    .filter(Boolean);
}

export function findExcerpt(markdown: string, needle: string): {
  excerpt: string | null;
  start: number | null;
  end: number | null;
  approximate: boolean;
} {
  if (!needle.trim()) return { excerpt: null, start: null, end: null, approximate: true };
  const exact = markdown.toLowerCase().indexOf(needle.toLowerCase());
  if (exact >= 0) {
    return {
      excerpt: markdown.slice(exact, exact + needle.length),
      start: exact,
      end: exact + needle.length,
      approximate: false,
    };
  }
  const normalizedNeedle = needle.toLowerCase().split(/\s+/).slice(0, 4).join(" ");
  const approximateIndex = markdown.toLowerCase().indexOf(normalizedNeedle);
  if (approximateIndex >= 0) {
    return {
      excerpt: markdown.slice(approximateIndex, approximateIndex + Math.max(80, needle.length)),
      start: approximateIndex,
      end: approximateIndex + Math.max(80, needle.length),
      approximate: true,
    };
  }
  return { excerpt: null, start: null, end: null, approximate: true };
}

export function percent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function severityAtLeast(severity: string, minimum: CriticSeverity): boolean {
  return CRITIC_SEVERITIES.indexOf(severity as CriticSeverity) >= CRITIC_SEVERITIES.indexOf(minimum);
}
