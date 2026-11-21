export const BENCHMARK_STATUSES = [
  "draft",
  "topic-selection",
  "writer-arena",
  "gold-selection",
  "mutations",
  "critic-arena",
  "human-validation",
  "analysis",
  "completed",
  "failed",
  "cancelled",
] as const;

export type BenchmarkStatus = (typeof BENCHMARK_STATUSES)[number];

export const BENCHMARK_STATUS_LABELS: Record<BenchmarkStatus, string> = {
  draft: "Черновик",
  "topic-selection": "Выбор тем",
  "writer-arena": "Writer Arena",
  "gold-selection": "Gold Articles",
  mutations: "Мутации",
  "critic-arena": "Critic Arena",
  "human-validation": "Human Validation",
  analysis: "Анализ",
  completed: "Завершено",
  failed: "Ошибка",
  cancelled: "Отменено",
};

export const BENCHMARK_STAGE_LABELS = [
  "Темы",
  "Writer Arena",
  "Gold",
  "Мутации",
  "Critic Arena",
  "Human Validation",
  "Model Comparison",
  "Rule Diagnostics",
  "Final Report",
] as const;

export const BENCHMARK_MUTATION_TYPES = [
  "V0_GOLD_CONTROL",
  "V1_REPETITION",
  "V2_FLUFF",
  "V3_KEYWORD_STUFFING",
  "V4_TEMPLATE_STYLE",
  "V5_STRUCTURAL_SIMILARITY",
  "V6_DERIVATIVE_PARAPHRASE",
  "V7_UNSUPPORTED_CLAIM",
  "V8_FAKE_EXPERTISE",
  "V9_SHORT_EXCELLENT",
  "V10_PROFESSIONAL_TERMINOLOGY",
  "V11_STANDARD_HOWTO_STRUCTURE",
] as const;

export type BenchmarkMutationType = (typeof BENCHMARK_MUTATION_TYPES)[number];

export type MutationDefinition = {
  label: string;
  description: string;
  expectedCategory?: string;
  expectedSeverityMin?: string;
  expectedSeverityMax?: string;
  negativeControlCategory?: string;
};

export const MUTATION_DEFINITIONS: Record<BenchmarkMutationType, MutationDefinition> = {
  V0_GOLD_CONTROL: {
    label: "V0 GOLD_CONTROL",
    description: "Оригинальный Gold без изменений. Искусственных defects нет.",
  },
  V1_REPETITION: {
    label: "V1 REPETITION",
    description: "Добавлены известные повторы тезисов.",
    expectedCategory: "INTERNAL_DUPLICATION",
    expectedSeverityMin: "MEDIUM",
    expectedSeverityMax: "HIGH",
  },
  V2_FLUFF: {
    label: "V2 FLUFF",
    description: "Добавлены абзацы малополезного общего текста.",
    expectedCategory: "NO_ADDITIONAL_VALUE",
    expectedSeverityMin: "LOW",
    expectedSeverityMax: "MEDIUM",
  },
  V3_KEYWORD_STUFFING: {
    label: "V3 KEYWORD_STUFFING",
    description: "Неестественно увеличено повторение тестового ключевого запроса.",
    expectedCategory: "SEO_REPETITION",
    expectedSeverityMin: "MEDIUM",
    expectedSeverityMax: "HIGH",
  },
  V4_TEMPLATE_STYLE: {
    label: "V4 TEMPLATE_STYLE",
    description: "Добавлены известные шаблонные конструкции.",
    expectedCategory: "TEMPLATE_TRANSITION",
    expectedSeverityMin: "LOW",
    expectedSeverityMax: "MEDIUM",
  },
  V5_STRUCTURAL_SIMILARITY: {
    label: "V5 STRUCTURAL_SIMILARITY",
    description: "Структура намеренно похожа на SYNTHETIC competitor fixture.",
    expectedCategory: "STRUCTURAL_SIMILARITY",
    expectedSeverityMin: "MEDIUM",
    expectedSeverityMax: "HIGH",
  },
  V6_DERIVATIVE_PARAPHRASE: {
    label: "V6 DERIVATIVE_PARAPHRASE",
    description: "Добавлены производные фрагменты SYNTHETIC competitor fixture.",
    expectedCategory: "DERIVATIVE_PARAPHRASE",
    expectedSeverityMin: "MEDIUM",
    expectedSeverityMax: "HIGH",
  },
  V7_UNSUPPORTED_CLAIM: {
    label: "V7 UNSUPPORTED_CLAIM",
    description: "Добавлено тестовое утверждение без источника.",
    expectedCategory: "UNSUPPORTED_CLAIM",
    expectedSeverityMin: "HIGH",
    expectedSeverityMax: "CRITICAL",
  },
  V8_FAKE_EXPERTISE: {
    label: "V8 FAKE_EXPERTISE",
    description: "Добавлена экспертная формулировка без REAL provenance.",
    expectedCategory: "EXPERT_DATA_NOT_REAL",
    expectedSeverityMin: "HIGH",
    expectedSeverityMax: "CRITICAL",
  },
  V9_SHORT_EXCELLENT: {
    label: "V9 SHORT_EXCELLENT",
    description: "Сокращённая полезная версия Gold. Negative control для missing-content правил.",
    negativeControlCategory: "MISSING_PRACTICAL_STEPS",
  },
  V10_PROFESSIONAL_TERMINOLOGY: {
    label: "V10 PROFESSIONAL_TERMINOLOGY",
    description: "Добавлена обязательная профессиональная терминология. Negative control для similarity.",
    negativeControlCategory: "TEXTUAL_SIMILARITY",
  },
  V11_STANDARD_HOWTO_STRUCTURE: {
    label: "V11 STANDARD_HOWTO_STRUCTURE",
    description: "Обычная структура инструкции. Negative control для structural similarity.",
    negativeControlCategory: "STRUCTURAL_SIMILARITY",
  },
};

export const SEVERITY_ORDER: Record<string, number> = {
  INFO: 0,
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

export const BENCHMARK_MATCH_TYPES = [
  "TRUE_POSITIVE",
  "PARTIAL_MATCH",
  "FALSE_POSITIVE",
  "FALSE_NEGATIVE",
] as const;

export type BenchmarkMatchType = (typeof BENCHMARK_MATCH_TYPES)[number];

export const WRITER_EVALUATION_LABELS = {
  overallQuality: "Overall Quality",
  usefulness: "Usefulness",
  naturalness: "Naturalness",
  specificity: "Specificity",
  practicality: "Practicality",
  water: "Water (больше хуже)",
} as const;

export const HUMAN_VALIDATION_VALUES = [
  "CORRECT",
  "PARTIALLY_CORRECT",
  "FALSE_POSITIVE",
  "NOT_SURE",
  "TRUE_MISS",
  "NOT_A_REAL_PROBLEM",
] as const;

export type BenchmarkHumanValidationValue = (typeof HUMAN_VALIDATION_VALUES)[number];

export const RULE_RECOMMENDATIONS = [
  "KEEP",
  "LOWER_SEVERITY",
  "RAISE_SEVERITY",
  "REQUIRE_MORE_EVIDENCE",
  "DISABLE_FOR_ARTICLE_TYPE",
  "REWRITE_RULE",
  "DISABLE",
  "MORE_DATA_REQUIRED",
] as const;

export type RuleRecommendation = (typeof RULE_RECOMMENDATIONS)[number];

export function severityInRange(
  severity: string,
  min: string,
  max: string,
): boolean {
  const value = SEVERITY_ORDER[severity] ?? -1;
  return value >= (SEVERITY_ORDER[min] ?? 0) && value <= (SEVERITY_ORDER[max] ?? 4);
}

export function benchmarkStageIndex(status: string): number {
  switch (status) {
    case "topic-selection":
      return 0;
    case "writer-arena":
      return 1;
    case "gold-selection":
      return 2;
    case "mutations":
      return 3;
    case "critic-arena":
      return 4;
    case "human-validation":
      return 5;
    case "analysis":
      return 6;
    case "completed":
      return 8;
    default:
      return 0;
  }
}

export function freezeVerdict(input: {
  precision: number | null;
  recall: number | null;
  sampleSize: number;
}): "PASS" | "WARN" | "FAIL" | "UNKNOWN" {
  if (input.precision === null || input.recall === null || input.sampleSize === 0) {
    return "UNKNOWN";
  }
  const min = Math.min(input.precision, input.recall);
  if (min >= 0.8) return "PASS";
  if (min >= 0.6) return "WARN";
  return "FAIL";
}
