export const PREFERENCE_EVENT_TYPES = [
  "TOPIC_SELECTED",
  "TOPIC_REJECTED",
  "TOPIC_EDITED",
  "DIRECTION_SELECTED",
  "DIRECTION_REJECTED",
  "ARTICLE_PREFERRED",
  "ARTICLE_SECOND_PLACE",
  "ARTICLE_REJECTED",
  "ARTICLE_APPROVED",
  "ARTICLE_RETURNED",
  "ARTICLE_PUBLISHED",
  "ARTICLE_UNPUBLISHED",
  "ARTICLE_SECTION_APPROVED",
  "ARTICLE_SECTION_REWRITTEN",
  "ARTICLE_SECTION_REMOVED",
  "TITLE_SELECTED",
  "TITLE_REJECTED",
  "CTA_SELECTED",
  "CTA_REJECTED",
  "CRITIC_FINDING_USEFUL",
  "CRITIC_FINDING_PARTIAL",
  "CRITIC_FINDING_FALSE_POSITIVE",
  "CRITIC_FINDING_NOISY",
  "EDIT_ACCEPTED",
  "EDIT_REJECTED",
  "IMAGE_SELECTED",
  "IMAGE_REJECTED",
  "MODEL_VARIANT_SELECTED",
  "MODEL_VARIANT_REJECTED",
  "ROUTING_ACCEPTED",
  "ROUTING_REJECTED",
  "CHANNEL_VARIANT_SELECTED",
  "CHANNEL_VARIANT_REJECTED",
  "CHANNEL_VARIANT_EDITED",
  "CHANNEL_VARIANT_APPROVED",
  "CHANNEL_FORMAT_SELECTED",
  "CHANNEL_TITLE_SELECTED",
  "CHANNEL_CTA_SELECTED",
  "CHANNEL_IMAGE_SELECTED",
] as const;

export type PreferenceEventType = (typeof PREFERENCE_EVENT_TYPES)[number];

export const PREFERENCE_EVENT_LABELS: Record<PreferenceEventType, string> = {
  TOPIC_SELECTED: "Тема выбрана",
  TOPIC_REJECTED: "Тема отклонена",
  TOPIC_EDITED: "Тема изменена",
  DIRECTION_SELECTED: "Направление выбрано",
  DIRECTION_REJECTED: "Направление отклонено",
  ARTICLE_PREFERRED: "Статья выбрана",
  ARTICLE_SECOND_PLACE: "Статья на втором месте",
  ARTICLE_REJECTED: "Статья отклонена",
  ARTICLE_APPROVED: "Статья утверждена",
  ARTICLE_RETURNED: "Статья возвращена",
  ARTICLE_PUBLISHED: "Статья опубликована",
  ARTICLE_UNPUBLISHED: "Публикация снята",
  ARTICLE_SECTION_APPROVED: "Секция утверждена",
  ARTICLE_SECTION_REWRITTEN: "Секция переписана",
  ARTICLE_SECTION_REMOVED: "Секция удалена",
  TITLE_SELECTED: "Заголовок выбран",
  TITLE_REJECTED: "Заголовок отклонён",
  CTA_SELECTED: "CTA выбран",
  CTA_REJECTED: "CTA отклонён",
  CRITIC_FINDING_USEFUL: "Finding полезен",
  CRITIC_FINDING_PARTIAL: "Finding частично полезен",
  CRITIC_FINDING_FALSE_POSITIVE: "Finding false positive",
  CRITIC_FINDING_NOISY: "Finding шумный",
  EDIT_ACCEPTED: "Правка принята",
  EDIT_REJECTED: "Правка отклонена",
  IMAGE_SELECTED: "Изображение выбрано",
  IMAGE_REJECTED: "Изображение отклонено",
  MODEL_VARIANT_SELECTED: "Вариант модели выбран",
  MODEL_VARIANT_REJECTED: "Вариант модели отклонён",
  ROUTING_ACCEPTED: "Routing принят",
  ROUTING_REJECTED: "Routing отклонён",
  CHANNEL_VARIANT_SELECTED: "Вариант канала выбран",
  CHANNEL_VARIANT_REJECTED: "Вариант канала отклонён",
  CHANNEL_VARIANT_EDITED: "Вариант канала изменён",
  CHANNEL_VARIANT_APPROVED: "Вариант канала утверждён",
  CHANNEL_FORMAT_SELECTED: "Формат канала выбран",
  CHANNEL_TITLE_SELECTED: "Заголовок канала выбран",
  CHANNEL_CTA_SELECTED: "CTA канала выбран",
  CHANNEL_IMAGE_SELECTED: "Изображение канала выбрано",
};

export const PREFERENCE_SOURCES = [
  "EXPLICIT_USER",
  "WORKFLOW",
  "PUBLICATION",
  "ANALYTICS",
  "BENCHMARK",
  "IMPORT",
] as const;

export type PreferenceSource = (typeof PREFERENCE_SOURCES)[number];

export const PREFERENCE_SOURCE_WEIGHTS: Record<PreferenceSource, number> = {
  EXPLICIT_USER: 1,
  WORKFLOW: 0.7,
  PUBLICATION: 0.5,
  ANALYTICS: 0.4,
  BENCHMARK: 0.8,
  IMPORT: 0.6,
};

export const PREFERENCE_REASONS = [
  "BETTER_TASK_FIT",
  "MORE_SPECIFIC",
  "MORE_USEFUL",
  "LESS_FLUFF",
  "MORE_NATURAL",
  "BETTER_SOURCE_USE",
  "BETTER_PAIN",
  "BETTER_NEED",
  "STRONGER_UNIQUE_ANGLE",
  "FEWER_UNSUPPORTED_CLAIMS",
  "BETTER_STRUCTURE",
  "BETTER_TITLE",
  "BETTER_COMMERCIAL_POTENTIAL",
  "MATCHES_TONE_OF_VOICE",
  "OTHER",
] as const;

export type PreferenceReason = (typeof PREFERENCE_REASONS)[number];

export const PREFERENCE_REASON_LABELS: Record<PreferenceReason, string> = {
  BETTER_TASK_FIT: "Лучше соответствует задаче",
  MORE_SPECIFIC: "Конкретнее",
  MORE_USEFUL: "Полезнее",
  LESS_FLUFF: "Меньше воды",
  MORE_NATURAL: "Естественнее написано",
  BETTER_SOURCE_USE: "Лучше использует источники",
  BETTER_PAIN: "Лучше раскрывает боль",
  BETTER_NEED: "Лучше раскрывает потребность",
  STRONGER_UNIQUE_ANGLE: "Сильнее уникальный угол",
  FEWER_UNSUPPORTED_CLAIMS: "Меньше неподтверждённых утверждений",
  BETTER_STRUCTURE: "Лучше структура",
  BETTER_TITLE: "Лучше заголовок",
  BETTER_COMMERCIAL_POTENTIAL: "Лучше коммерческий потенциал",
  MATCHES_TONE_OF_VOICE: "Соответствует tone of voice",
  OTHER: "Другое",
};

export const PREFERENCE_HYPOTHESIS_STATUSES = [
  "OBSERVED_ONCE",
  "EMERGING",
  "CONSISTENT",
  "CONFLICTING",
  "DEPRECATED",
] as const;

export type PreferenceHypothesisStatus =
  (typeof PREFERENCE_HYPOTHESIS_STATUSES)[number];

export const PREFERENCE_PROFILE_STATUSES = [
  "DRAFT",
  "PROPOSED",
  "APPROVED_TEST",
  "APPROVED_STAGING",
  "APPROVED_PRODUCTION",
  "SUPERSEDED",
  "REJECTED",
] as const;

export type PreferenceProfileStatus =
  (typeof PREFERENCE_PROFILE_STATUSES)[number];

export const PREFERENCE_SCOPES = [
  "PROJECT",
  "TASK_TYPE",
  "ARTICLE_TYPE",
  "AUDIENCE",
  "INTENT",
  "AGENT",
  "MODEL_ROLE",
] as const;

export type PreferenceScope = (typeof PREFERENCE_SCOPES)[number];

export const PREFERENCE_DRIFT_STATUSES = [
  "STABLE",
  "DRIFT_DETECTED",
  "CONFLICTING",
  "NEEDS_REVIEW",
  "DEPRECATED",
] as const;

export type PreferenceDriftStatus = (typeof PREFERENCE_DRIFT_STATUSES)[number];

export const PREFERENCE_EXAMPLE_STATUSES = [
  "PENDING_REVIEW",
  "POSITIVE_EXAMPLE",
  "ACCEPTABLE_EXAMPLE",
  "NEGATIVE_EXAMPLE",
  "EXCLUDE",
] as const;

export type PreferenceExampleStatus =
  (typeof PREFERENCE_EXAMPLE_STATUSES)[number];

export const PREFERENCE_EXAMPLE_LABELS: Record<PreferenceExampleStatus, string> = {
  PENDING_REVIEW: "Ожидает решения",
  POSITIVE_EXAMPLE: "Положительный пример",
  ACCEPTABLE_EXAMPLE: "Приемлемый пример",
  NEGATIVE_EXAMPLE: "Отрицательный пример",
  EXCLUDE: "Исключено из обучения",
};

export const PREFERENCE_INBOX_WAITING = {
  EVENTS_READY: "PREFERENCE_EVENTS_READY",
  HYPOTHESIS_REVIEW: "PREFERENCE_HYPOTHESIS_REVIEW",
  PROFILE_APPROVAL: "PREFERENCE_PROFILE_APPROVAL",
  CONFLICT_REVIEW: "PREFERENCE_CONFLICT_REVIEW",
  DRIFT_REVIEW: "PREFERENCE_DRIFT_REVIEW",
  EXAMPLE_REVIEW: "PREFERENCE_EXAMPLE_REVIEW",
  EFFECTIVENESS_REVIEW: "PREFERENCE_EFFECTIVENESS_REVIEW",
} as const;

export const PREFERENCE_CONTEXT_LIMIT_KEY = "preferences.context_max_chars";
export const PREFERENCE_ANALYSIS_THRESHOLD_KEY = "preferences.analysis_event_threshold";
export const PREFERENCE_EMERGING_MIN_KEY = "preferences.emerging_min_support";
export const PREFERENCE_CONSISTENT_MIN_KEY = "preferences.consistent_min_support";
export const PREFERENCE_CONFLICT_MIN_KEY = "preferences.conflict_min_contradictions";

export const PREFERENCE_DEFAULT_SETTINGS = {
  contextMaxChars: 2400,
  analysisEventThreshold: 8,
  emergingMinSupport: 2,
  consistentMinSupport: 3,
  conflictMinContradictions: 2,
};

export const PREFERENCE_AGENT_ROLE: Record<string, string> = {
  "audience-researcher": "RESEARCH_MODEL",
  "competitor-researcher": "RESEARCH_MODEL",
  "performance-analyst": "RESEARCH_MODEL",
  "competitor-analyst": "STRATEGY_MODEL",
  "serp-researcher": "RESEARCH_MODEL",
  "wordstat-researcher": "RESEARCH_MODEL",
  "pain-need-analyst": "STRATEGY_MODEL",
  "content-strategist": "STRATEGY_MODEL",
  "content-director": "STRATEGY_MODEL",
  "semantic-clusterer": "STRATEGY_MODEL",
  "brief-writer": "WRITER_MODEL",
  "expert-interviewer": "WRITER_MODEL",
  "article-writer": "WRITER_MODEL",
  "content-critic": "CRITIC_MODEL",
  "fact-checker": "EDITOR_MODEL",
  "seo-reviewer": "EDITOR_MODEL",
  "human-editor": "EDITOR_MODEL",
  "visual-director": "VISUAL_MODEL",
  "image-generator": "VISUAL_MODEL",
  "preference-learning-analyst": "PREFERENCE_MODEL",
  "token-efficiency-analyst": "TOKEN_OPTIMIZER_MODEL",
  "publisher": "SYSTEM_SERVICE",
};

export const PREFERENCE_CONTEXT_CONSTRAINTS = [
  "Preference context не меняет факты.",
  "Preference context не отменяет fact-check.",
  "Preference context не понижает severity findings.",
  "Preference context не разрешает скрывать ограничения.",
  "Preference context не подменяет compliance и safety.",
  "Critic не должен считать выбранную статью идеальной.",
] as const;

export function isPreferenceEventType(value: string): value is PreferenceEventType {
  return PREFERENCE_EVENT_TYPES.includes(value as PreferenceEventType);
}

export function isPreferenceProfileStatus(
  value: string,
): value is PreferenceProfileStatus {
  return PREFERENCE_PROFILE_STATUSES.includes(value as PreferenceProfileStatus);
}
