import {
  ARTICLE_TYPES,
  ARTICLE_TYPE_LABELS,
  type ArticleType,
} from "@/lib/article-taxonomy";

export const CALIBRATION_RUN_STATUSES = [
  "draft",
  "topic-selection",
  "generating",
  "critic-running",
  "waiting-user",
  "analyzing",
  "completed",
  "failed",
  "cancelled",
] as const;
export type CalibrationRunStatus = (typeof CALIBRATION_RUN_STATUSES)[number];

export const CALIBRATION_STATUS_LABELS: Record<CalibrationRunStatus, string> = {
  draft: "Черновик",
  "topic-selection": "Выбор тем",
  generating: "Генерация",
  "critic-running": "Content Critic",
  "waiting-user": "Ждёт человека",
  analyzing: "Анализ",
  completed: "Завершено",
  failed: "Ошибка",
  cancelled: "Отменено",
};

export const CALIBRATION_TOPIC_STATUSES = ["proposed", "selected", "rejected"] as const;
export type CalibrationTopicStatus = (typeof CALIBRATION_TOPIC_STATUSES)[number];

export const CALIBRATION_TOPIC_STATUS_LABELS: Record<CalibrationTopicStatus, string> = {
  proposed: "Предложена",
  selected: "Выбрана",
  rejected: "Отклонена",
};

/** Совместимый alias общего справочника. Не дублировать список в калибровке. */
export const CALIBRATION_ARTICLE_TYPES = ARTICLE_TYPES;
export type CalibrationArticleType = ArticleType;
export const CALIBRATION_ARTICLE_TYPE_LABELS = ARTICLE_TYPE_LABELS;

export const CALIBRATION_VARIANT_TYPES = [
  "HUMAN_LIKE_EXPERT",
  "GENERIC_AI_STYLE",
  "DERIVATIVE_COMPETITOR",
  "PRACTICAL_BUT_IMPERFECT",
  "SEO_OVEROPTIMIZED",
  "WELL_WRITTEN_BUT_EMPTY",
  "SHORT_EXCELLENT",
  "STRUCTURED_HOW_TO",
] as const;
export type CalibrationVariantType = (typeof CALIBRATION_VARIANT_TYPES)[number];

export const CALIBRATION_VARIANT_LABELS: Record<CalibrationVariantType, string> = {
  HUMAN_LIKE_EXPERT: "Экспертный человеческий",
  GENERIC_AI_STYLE: "Шаблонный сгенерированный",
  DERIVATIVE_COMPETITOR: "Производный от конкурента",
  PRACTICAL_BUT_IMPERFECT: "Практичный, но неидеальный",
  SEO_OVEROPTIMIZED: "SEO-переоптимизированный",
  WELL_WRITTEN_BUT_EMPTY: "Хорошо написан, но пустой",
  SHORT_EXCELLENT: "Короткий и сильный",
  STRUCTURED_HOW_TO: "Структурированная инструкция",
};

export const CALIBRATION_VARIANT_DESCRIPTIONS: Record<CalibrationVariantType, string> = {
  HUMAN_LIKE_EXPERT: "Конкретика, авторская позиция, ограничения, практические шаги.",
  GENERIC_AI_STYLE: "Правдоподобный, но шаблонный текст с общими формулировками.",
  DERIVATIVE_COMPETITOR: "Структура и аргументы близки к синтетическому конкуренту.",
  PRACTICAL_BUT_IMPERFECT: "Полезное ядро с несколькими реальными недостатками.",
  SEO_OVEROPTIMIZED: "Полезное ядро, механические повторы и SEO-вода.",
  WELL_WRITTEN_BUT_EMPTY: "Гладкий стиль без самостоятельного вывода.",
  SHORT_EXCELLENT: "Короткий, конкретный и практичный вариант.",
  STRUCTURED_HOW_TO: "Стандартная структура инструкции с высокой пользой.",
};

export const CALIBRATION_FINDING_EVALUATIONS = [
  "TRUE_POSITIVE",
  "PARTIALLY_CORRECT",
  "FALSE_POSITIVE",
  "NOT_SURE",
] as const;
export type CalibrationFindingEvaluation = (typeof CALIBRATION_FINDING_EVALUATIONS)[number];

export const CALIBRATION_FINDING_EVALUATION_LABELS: Record<CalibrationFindingEvaluation, string> = {
  TRUE_POSITIVE: "Полезно",
  PARTIALLY_CORRECT: "Частично полезно",
  FALSE_POSITIVE: "Ложное срабатывание",
  NOT_SURE: "Не уверен",
};

export const CALIBRATION_USEFULNESS = [
  "USEFUL",
  "PARTIALLY_USEFUL",
  "NOISY",
  "NOT_USEFUL",
] as const;
export type CalibrationUsefulness = (typeof CALIBRATION_USEFULNESS)[number];

export const CALIBRATION_USEFULNESS_LABELS: Record<CalibrationUsefulness, string> = {
  USEFUL: "Полезно",
  PARTIALLY_USEFUL: "Частично полезно",
  NOISY: "Шум",
  NOT_USEFUL: "Бесполезно",
};

export const CALIBRATION_SEVERITY_ASSESSMENTS = [
  "CORRECT",
  "TOO_LOW",
  "TOO_HIGH",
  "SHOULD_NOT_EXIST",
] as const;
export type CalibrationSeverityAssessment = (typeof CALIBRATION_SEVERITY_ASSESSMENTS)[number];

export const CALIBRATION_SEVERITY_LABELS: Record<CalibrationSeverityAssessment, string> = {
  CORRECT: "Верная",
  TOO_LOW: "Занижена",
  TOO_HIGH: "Завышена",
  SHOULD_NOT_EXIST: "Не должно существовать",
};

export const CALIBRATION_DECISIONS = [
  "PUBLISH",
  "REVISE",
  "RESEARCH_MORE",
  "DO_NOT_PUBLISH",
] as const;

export const CALIBRATION_DECISION_LABELS: Record<string, string> = {
  PUBLISH: "Публиковать",
  REVISE: "Доработать",
  RESEARCH_MORE: "Исследовать дополнительно",
  DO_NOT_PUBLISH: "Не публиковать",
};

export const CALIBRATION_SIMPLIFIED = ["GOOD", "MEDIUM", "WEAK", "UNSURE"] as const;
export type CalibrationSimplified = (typeof CALIBRATION_SIMPLIFIED)[number];

export const CALIBRATION_SIMPLIFIED_LABELS: Record<CalibrationSimplified, string> = {
  GOOD: "Хороший вариант",
  MEDIUM: "Средний вариант",
  WEAK: "Слабый вариант",
  UNSURE: "Не уверен",
};

export const CALIBRATION_RECOMMENDATION_STATUSES = [
  "PROPOSED",
  "ACCEPTED",
  "REJECTED",
  "APPLIED_TO_TEST",
  "APPLIED_TO_STAGING",
  "APPLIED_TO_PRODUCTION",
] as const;

export const CALIBRATION_RECOMMENDATION_TYPES = [
  "ADJUST_THRESHOLD",
  "ADJUST_WEIGHT",
  "LOWER_SEVERITY",
  "RAISE_SEVERITY",
  "ADD_EXCEPTION",
  "ARTICLE_TYPE_ONLY",
  "DISABLE_RULE",
  "REQUIRE_MORE_EVIDENCE",
  "CHANGE_WORDING",
  "NO_CHANGE",
] as const;

export const CALIBRATION_STAGE_LABELS = [
  "Настройка",
  "Темы",
  "Статьи",
  "Critic",
  "Оценка человеком",
  "Анализ",
  "Рекомендации",
  "Завершено",
] as const;

export function calibrationStageIndex(status: string): number {
  switch (status) {
    case "draft":
      return 0;
    case "topic-selection":
      return 1;
    case "generating":
      return 2;
    case "critic-running":
      return 3;
    case "waiting-user":
      return 4;
    case "analyzing":
      return 5;
    case "completed":
      return 7;
    default:
      return 0;
  }
}
