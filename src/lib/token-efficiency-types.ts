export const CONTEXT_ITEM_TYPES = [
  "SYSTEM_INSTRUCTION",
  "AGENT_INSTRUCTION",
  "SKILL_INSTRUCTION",
  "PROJECT_CONTEXT",
  "PREFERENCE_CONTEXT",
  "TOPIC_CONTEXT",
  "BRIEF",
  "ARTICLE",
  "ARTICLE_VERSION",
  "SOURCE",
  "COMPETITOR",
  "SERP",
  "WORDSTAT",
  "EXPERT_DATA",
  "CRITIC_FINDING",
  "EDITORIAL_POLICY",
  "TOOL_SCHEMA",
  "OUTPUT_SCHEMA",
  "EXAMPLE",
  "COUNTEREXAMPLE",
  "CONVERSATION_HISTORY",
  "OTHER",
] as const;

export type ContextItemType = (typeof CONTEXT_ITEM_TYPES)[number];

export const TOKEN_RECOMMENDATION_TYPES = [
  "USE_CACHE",
  "STABILIZE_PREFIX",
  "REMOVE_EXACT_DUPLICATE",
  "SELECT_PASSAGES",
  "SUMMARIZE_OPTIONAL_CONTEXT",
  "REDUCE_OUTPUT_SCHEMA",
  "LOWER_REASONING",
  "CHANGE_MODEL",
  "BATCH_CALLS",
  "EARLY_EXIT",
  "LIMIT_HISTORY",
  "NO_CHANGE",
] as const;

export type TokenRecommendationType = (typeof TOKEN_RECOMMENDATION_TYPES)[number];

export const TOKEN_RECOMMENDATION_LABELS: Record<TokenRecommendationType, string> = {
  USE_CACHE: "Использовать response cache",
  STABILIZE_PREFIX: "Стабилизировать prompt prefix",
  REMOVE_EXACT_DUPLICATE: "Удалить точный дубликат",
  SELECT_PASSAGES: "Передавать passages вместо полного документа",
  SUMMARIZE_OPTIONAL_CONTEXT: "Сжать optional context",
  REDUCE_OUTPUT_SCHEMA: "Сократить output schema",
  LOWER_REASONING: "Снизить reasoning effort",
  CHANGE_MODEL: "Сменить модель",
  BATCH_CALLS: "Объединить совместимые вызовы",
  EARLY_EXIT: "Ранний выход до model call",
  LIMIT_HISTORY: "Ограничить conversation history",
  NO_CHANGE: "Изменения не нужны",
};

export const TOKEN_RECOMMENDATION_STATUSES = [
  "PROPOSED",
  "ACCEPTED_FOR_TEST",
  "REJECTED",
  "TESTING",
  "TEST_PASSED",
  "TEST_FAILED",
  "APPROVED_TEST",
  "APPROVED_STAGING",
  "APPROVED_PRODUCTION",
  "ROLLED_BACK",
] as const;

export type TokenRecommendationStatus =
  (typeof TOKEN_RECOMMENDATION_STATUSES)[number];

export const TOKEN_EXPERIMENT_STATUSES = [
  "DRAFT",
  "READY",
  "RUNNING",
  "PASSED",
  "FAILED",
  "INSUFFICIENT_DATA",
  "APPROVED_TEST",
  "APPROVED_STAGING",
  "APPROVED_PRODUCTION",
  "ROLLED_BACK",
] as const;

export const BUDGET_SCOPE_TYPES = [
  "GLOBAL",
  "PROJECT",
  "ENVIRONMENT",
  "ROLE",
  "AGENT",
  "TASK_TYPE",
  "MODEL",
  "JOB",
] as const;

export const BUDGET_PERIOD_TYPES = ["DAY", "WEEK", "MONTH"] as const;

export const BUDGET_LIMIT_TYPES = [
  "CALL_COUNT",
  "INPUT_TOKENS",
  "OUTPUT_TOKENS",
  "TOTAL_TOKENS",
  "LIST_COST",
  "PROVIDER_COST",
] as const;

export const BUDGET_ACTIONS = ["WARN", "REQUIRE_APPROVAL", "PAUSE", "BLOCK"] as const;

export type BudgetAction = (typeof BUDGET_ACTIONS)[number];

export const TOKEN_INBOX_WAITING = {
  BUDGET_WARNING: "TOKEN_BUDGET_WARNING",
  BUDGET_EXCEEDED: "TOKEN_BUDGET_EXCEEDED",
  OPTIMIZATION_REVIEW: "TOKEN_OPTIMIZATION_REVIEW",
  EXPERIMENT_REVIEW: "TOKEN_EXPERIMENT_REVIEW",
  QUALITY_REGRESSION: "TOKEN_QUALITY_REGRESSION",
  CACHE_MISS_SPIKE: "TOKEN_CACHE_MISS_SPIKE",
  ROUTING_RECOMMENDATION: "TOKEN_ROUTING_RECOMMENDATION",
  INITIAL_REVIEW: "TOKEN_EFFICIENCY_INITIAL_REVIEW",
} as const;

export const TOKEN_ANALYSIS_DEFAULTS = {
  minimumCallsForAnalysis: 5,
  minimumTokensForAnalysis: 1_000,
  qualityTolerance: 0.05,
  optionalContextShareThreshold: 0.35,
  duplicateCacheMinCalls: 2,
  cacheMissSpikeThreshold: 0.5,
  historyMaxTurns: 12,
};

export const TOKEN_ANALYSIS_SETTINGS_KEYS = {
  minimumCalls: "token.minimum_calls_for_analysis",
  minimumTokens: "token.minimum_tokens_for_analysis",
  qualityTolerance: "token.quality_tolerance",
  optionalShare: "token.optional_context_share_threshold",
} as const;

export const CACHE_EXCLUDED_TASK_TYPES = new Set([
  "WORDSTAT_RESEARCH",
  "SERP_RESEARCH",
  "IMAGE_SEARCH",
  "LICENSE_REVIEW",
  "PUBLICATION",
  "PUBLISH",
  "ANALYTICS",
]);

export const FORBIDDEN_REMOVABLE_ITEM_TYPES = new Set([
  "SYSTEM_INSTRUCTION",
  "AGENT_INSTRUCTION",
  "TOOL_SCHEMA",
  "OUTPUT_SCHEMA",
  "EDITORIAL_POLICY",
  "PREFERENCE_CONTEXT",
  "SOURCE",
  "EXPERT_DATA",
  "CRITIC_FINDING",
]);

export function unknownOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function cacheHitPercent(inputTokens: number | null, cachedInputTokens: number | null) {
  if (inputTokens === null || cachedInputTokens === null) return null;
  if (inputTokens <= 0) return null;
  return Number(((cachedInputTokens / inputTokens) * 100).toFixed(2));
}

export function estimateTokensFromText(text: string) {
  if (!text.trim()) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function periodStart(period: "DAY" | "WEEK" | "MONTH", now = new Date()) {
  const date = new Date(now);
  if (period === "DAY") {
    date.setHours(0, 0, 0, 0);
    return date;
  }
  if (period === "WEEK") {
    const day = date.getDay();
    const diff = (day + 6) % 7;
    date.setDate(date.getDate() - diff);
    date.setHours(0, 0, 0, 0);
    return date;
  }
  date.setDate(1);
  date.setHours(0, 0, 0, 0);
  return date;
}
