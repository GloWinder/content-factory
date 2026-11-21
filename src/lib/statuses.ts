export const ARTICLE_STATUSES = [
  "idea",
  "approved-topic",
  "brief",
  "waiting-expert",
  "draft",
  "fact-check",
  "seo-review",
  "content-critic",
  "human-review",
  "images",
  "approved",
  "cms-draft",
  "scheduled",
  "published",
  "needs-update",
  "archived",
] as const;

export type ArticleStatus = (typeof ARTICLE_STATUSES)[number];

type StatusMeta = {
  label: string;
  description: string;
  group: "discovery" | "production" | "review" | "release" | "archive";
};

export const ARTICLE_STATUS_META: Record<ArticleStatus, StatusMeta> = {
  idea: {
    label: "Идея",
    description: "Тема зафиксирована, но ещё не утверждена.",
    group: "discovery",
  },
  "approved-topic": {
    label: "Тема утверждена",
    description: "Тема прошла отбор и готова к брифу.",
    group: "discovery",
  },
  brief: {
    label: "Бриф",
    description: "Готовится редакционное задание и вопросы эксперту.",
    group: "discovery",
  },
  "waiting-expert": {
    label: "Ждём эксперта",
    description: "Бриф отправлен эксперту, ответы ещё не получены.",
    group: "discovery",
  },
  draft: {
    label: "Черновик",
    description: "Автор пишет статью в Markdown.",
    group: "production",
  },
  "fact-check": {
    label: "Факт-чек",
    description: "Проверяются утверждения и источники.",
    group: "review",
  },
  "seo-review": {
    label: "SEO-ревью",
    description: "Проверяются запросы, структура и метаданные.",
    group: "review",
  },
  "content-critic": {
    label: "Content Critic",
    description: "Проверяются оригинальность, шаблонность, добавленная ценность и преимущество над конкурентами.",
    group: "review",
  },
  "human-review": {
    label: "Ревью человека",
    description: "Финальная редакторская проверка перед изображениями.",
    group: "review",
  },
  images: {
    label: "Изображения",
    description: "Готовятся обложка и иллюстрации.",
    group: "production",
  },
  approved: {
    label: "Утверждена",
    description: "Статья готова к передаче в CMS.",
    group: "release",
  },
  "cms-draft": {
    label: "Черновик в CMS",
    description: "Материал выгружен в CMS только как draft.",
    group: "release",
  },
  scheduled: {
    label: "Запланирована",
    description: "Публикация запланирована, но ещё не вышла.",
    group: "release",
  },
  published: {
    label: "Опубликована",
    description: "Материал опубликован.",
    group: "release",
  },
  "needs-update": {
    label: "Нужно обновить",
    description: "Материал устарел и требует переработки.",
    group: "release",
  },
  archived: {
    label: "В архиве",
    description: "Материал снят с производства или публикации.",
    group: "archive",
  },
};

export const ARTICLE_TRANSITIONS: Record<ArticleStatus, readonly ArticleStatus[]> = {
  idea: ["approved-topic", "archived"],
  "approved-topic": ["brief", "idea", "archived"],
  brief: ["waiting-expert", "draft", "archived"],
  "waiting-expert": ["draft", "brief", "archived"],
  draft: ["fact-check", "waiting-expert", "archived"],
  "fact-check": ["seo-review", "draft", "archived"],
  "seo-review": ["content-critic", "fact-check", "archived"],
  "content-critic": ["human-review", "seo-review", "archived"],
  "human-review": ["images", "seo-review", "content-critic", "draft", "archived"],
  images: ["approved", "human-review", "archived"],
  approved: ["cms-draft", "images", "archived"],
  "cms-draft": ["scheduled", "published", "approved", "archived"],
  scheduled: ["published", "cms-draft", "archived"],
  published: ["needs-update", "archived"],
  "needs-update": ["draft", "archived"],
  archived: ["idea", "draft"],
};

export function isArticleStatus(value: string): value is ArticleStatus {
  return (ARTICLE_STATUSES as readonly string[]).includes(value);
}

export function canTransitionArticle(from: string, to: string): boolean {
  if (!isArticleStatus(from) || !isArticleStatus(to)) return false;
  return ARTICLE_TRANSITIONS[from].includes(to);
}

export function nextArticleStatuses(from: string): readonly ArticleStatus[] {
  return isArticleStatus(from) ? ARTICLE_TRANSITIONS[from] : [];
}

export const TOPIC_STATUSES = [
  "idea",
  "approved",
  "briefed",
  "in_progress",
  "published",
  "archived",
] as const;

export type TopicStatus = (typeof TOPIC_STATUSES)[number];

export const TOPIC_STATUS_META: Record<TopicStatus, { label: string }> = {
  idea: { label: "Идея" },
  approved: { label: "Утверждена" },
  briefed: { label: "Бриф готов" },
  in_progress: { label: "В работе" },
  published: { label: "Опубликована" },
  archived: { label: "В архиве" },
};

export const TOPIC_TRANSITIONS: Record<TopicStatus, readonly TopicStatus[]> = {
  idea: ["approved", "archived"],
  approved: ["briefed", "idea", "archived"],
  briefed: ["in_progress", "approved", "archived"],
  in_progress: ["published", "briefed", "archived"],
  published: ["archived"],
  archived: ["idea"],
};

export function canTransitionTopic(from: string, to: string): boolean {
  if (!(TOPIC_STATUSES as readonly string[]).includes(from)) return false;
  if (!(TOPIC_STATUSES as readonly string[]).includes(to)) return false;
  return TOPIC_TRANSITIONS[from as TopicStatus].includes(to as TopicStatus);
}

export const BRIEF_STATUSES = [
  "draft",
  "waiting-expert",
  "ready",
  "approved",
  "archived",
] as const;

export type BriefStatus = (typeof BRIEF_STATUSES)[number];

export const BRIEF_STATUS_META: Record<BriefStatus, { label: string }> = {
  draft: { label: "Черновик ТЗ" },
  "waiting-expert": { label: "Ждёт эксперта" },
  ready: { label: "ТЗ готово" },
  approved: { label: "ТЗ утверждено" },
  archived: { label: "В архиве" },
};

export const RESEARCH_STATUSES = ["draft", "running", "completed", "failed", "archived"] as const;
export type ResearchStatus = (typeof RESEARCH_STATUSES)[number];

export const RESEARCH_STATUS_META: Record<ResearchStatus, { label: string }> = {
  draft: { label: "Черновик" },
  running: { label: "Идёт" },
  completed: { label: "Завершено" },
  failed: { label: "Ошибка" },
  archived: { label: "В архиве" },
};

export const RESEARCH_TRANSITIONS: Record<ResearchStatus, readonly ResearchStatus[]> = {
  draft: ["running", "completed", "archived"],
  running: ["completed", "failed", "archived"],
  completed: ["archived"],
  failed: ["running", "archived"],
  archived: ["draft"],
};

export function canTransitionResearch(from: string, to: string): boolean {
  if (!(RESEARCH_STATUSES as readonly string[]).includes(from)) return false;
  if (!(RESEARCH_STATUSES as readonly string[]).includes(to)) return false;
  return RESEARCH_TRANSITIONS[from as ResearchStatus].includes(to as ResearchStatus);
}

export const PUBLICATION_STATUSES = [
  "draft",
  "pending_confirmation",
  "ready_to_publish",
  "scheduled",
  "published",
  "failed",
  "cancelled",
] as const;

export type PublicationStatus = (typeof PUBLICATION_STATUSES)[number];

export const PUBLICATION_STATUS_META: Record<PublicationStatus, { label: string }> = {
  draft: { label: "Draft" },
  pending_confirmation: { label: "Ждёт подтверждения" },
  ready_to_publish: { label: "Готова к публикации" },
  scheduled: { label: "Запланирована" },
  published: { label: "Опубликована" },
  failed: { label: "Ошибка" },
  cancelled: { label: "Отменена" },
};

export const PUBLICATION_TRANSITIONS: Record<PublicationStatus, readonly PublicationStatus[]> = {
  draft: ["pending_confirmation", "cancelled"],
  pending_confirmation: ["ready_to_publish", "draft", "cancelled"],
  ready_to_publish: ["scheduled", "failed", "cancelled"],
  scheduled: ["published", "failed", "cancelled"],
  published: [],
  failed: ["cancelled"],
  cancelled: [],
};

export function canTransitionPublication(from: string, to: string): boolean {
  if (!(PUBLICATION_STATUSES as readonly string[]).includes(from)) return false;
  if (!(PUBLICATION_STATUSES as readonly string[]).includes(to)) return false;
  return PUBLICATION_TRANSITIONS[from as PublicationStatus].includes(to as PublicationStatus);
}

export const JOB_STATUSES = [
  "queued",
  "running",
  "waiting-user",
  "paused",
  "completed",
  "failed",
  "cancelled",
] as const;

export type JobStatus = (typeof JOB_STATUSES)[number];

export const JOB_STATUS_META: Record<JobStatus, { label: string }> = {
  queued: { label: "В очереди" },
  running: { label: "Выполняется" },
  "waiting-user": { label: "Ждёт оператора" },
  paused: { label: "Пауза" },
  completed: { label: "Завершено" },
  failed: { label: "Ошибка" },
  cancelled: { label: "Отменено" },
};

export const JOB_TRANSITIONS: Record<JobStatus, readonly JobStatus[]> = {
  queued: ["running", "paused", "cancelled"],
  running: ["waiting-user", "paused", "completed", "failed", "cancelled"],
  "waiting-user": ["queued", "running", "paused", "completed", "failed", "cancelled"],
  paused: ["queued", "running", "cancelled"],
  completed: [],
  failed: ["queued", "cancelled"],
  cancelled: [],
};

export function canTransitionJob(from: string, to: string): boolean {
  if (!(JOB_STATUSES as readonly string[]).includes(from)) return false;
  if (!(JOB_STATUSES as readonly string[]).includes(to)) return false;
  return JOB_TRANSITIONS[from as JobStatus].includes(to as JobStatus);
}

export const IMAGE_STATUSES = [
  "planned",
  "prompt_ready",
  "search_requested",
  "generated",
  "ready",
  "approved",
  "rejected",
] as const;
export type ImageStatus = (typeof IMAGE_STATUSES)[number];

export const IMAGE_STATUS_META: Record<ImageStatus, { label: string }> = {
  planned: { label: "Запланировано" },
  prompt_ready: { label: "Промпт готов" },
  search_requested: { label: "Поиск в интернете" },
  generated: { label: "Сгенерировано" },
  ready: { label: "Готово" },
  approved: { label: "Утверждено" },
  rejected: { label: "Отклонено" },
};

export const STATUS_GROUP_LABELS: Record<StatusMeta["group"], string> = {
  discovery: "Отбор",
  production: "Производство",
  review: "Проверка",
  release: "Релиз",
  archive: "Архив",
};

// --- Мультиканальная публикация: варианты контента канала (VK POST) ---

export const CHANNEL_VARIANT_STATUSES = [
  "DRAFT",
  "AWAITING_REVIEW",
  "APPROVED",
  "EXPORTED",
  "PUBLISHING",
  "PUBLISHED",
  "FAILED",
  "OUTDATED",
] as const;

export type ChannelVariantStatus = (typeof CHANNEL_VARIANT_STATUSES)[number];

export const CHANNEL_VARIANT_STATUS_META: Record<
  ChannelVariantStatus,
  { label: string; description: string }
> = {
  DRAFT: {
    label: "Черновик",
    description: "Вариант адаптации создан, но ещё не отправлен на проверку.",
  },
  AWAITING_REVIEW: {
    label: "На проверке",
    description: "Вариант ожидает человеческого утверждения.",
  },
  APPROVED: {
    label: "Утверждён",
    description: "Вариант утверждён и готов к экспорту или mock-публикации.",
  },
  EXPORTED: {
    label: "Экспортирован",
    description: "Пакет экспорта сформирован. Это НЕ публикация.",
  },
  PUBLISHING: {
    label: "Публикуется",
    description: "Идёт mock-публикация.",
  },
  PUBLISHED: {
    label: "Опубликован (mock)",
    description: "Mock-публикация зафиксирована локально.",
  },
  FAILED: {
    label: "Ошибка",
    description: "Доставка завершилась ошибкой.",
  },
  OUTDATED: {
    label: "Устарел",
    description: "Исходная версия статьи изменилась, вариант требует переадаптации.",
  },
};

export const CHANNEL_VARIANT_TRANSITIONS: Record<
  ChannelVariantStatus,
  readonly ChannelVariantStatus[]
> = {
  DRAFT: ["AWAITING_REVIEW", "OUTDATED"],
  AWAITING_REVIEW: ["APPROVED", "DRAFT", "OUTDATED"],
  APPROVED: ["EXPORTED", "PUBLISHING", "DRAFT", "OUTDATED"],
  EXPORTED: ["PUBLISHING", "APPROVED", "OUTDATED"],
  PUBLISHING: ["PUBLISHED", "FAILED", "OUTDATED"],
  PUBLISHED: ["OUTDATED"],
  FAILED: ["DRAFT", "AWAITING_REVIEW", "PUBLISHING"],
  OUTDATED: ["DRAFT", "AWAITING_REVIEW"],
};

export function isChannelVariantStatus(value: string): value is ChannelVariantStatus {
  return (CHANNEL_VARIANT_STATUSES as readonly string[]).includes(value);
}

export function canTransitionChannelVariant(from: string, to: string): boolean {
  if (!isChannelVariantStatus(from) || !isChannelVariantStatus(to)) return false;
  return CHANNEL_VARIANT_TRANSITIONS[from].includes(to);
}

export const IMAGE_RIGHTS_STATUSES = [
  "ALLOWED",
  "ATTRIBUTION_REQUIRED",
  "REVIEW_REQUIRED",
  "REJECTED",
  "UNKNOWN",
] as const;

export type ImageRightsStatus = (typeof IMAGE_RIGHTS_STATUSES)[number];

export const IMAGE_RIGHTS_STATUS_META: Record<
  ImageRightsStatus,
  { label: string; description: string }
> = {
  ALLOWED: {
    label: "Разрешено",
    description: "Права подтверждены, использование разрешено.",
  },
  ATTRIBUTION_REQUIRED: {
    label: "Нужна атрибуция",
    description: "Использование разрешено при указании автора/источника.",
  },
  REVIEW_REQUIRED: {
    label: "Требует проверки",
    description: "Статус прав неоднозначен, нужна проверка человеком.",
  },
  REJECTED: {
    label: "Отклонено",
    description: "Использование запрещено.",
  },
  UNKNOWN: {
    label: "Неизвестно",
    description: "Права ещё не проверялись.",
  },
};

export function isImageRightsStatus(value: string): value is ImageRightsStatus {
  return (IMAGE_RIGHTS_STATUSES as readonly string[]).includes(value);
}

export const PUBLICATION_MODES = ["DISABLED", "MANUAL", "ASSISTED", "AUTOMATIC"] as const;
export type PublicationMode = (typeof PUBLICATION_MODES)[number];

export const PUBLICATION_MODE_META: Record<
  PublicationMode,
  { label: string; description: string }
> = {
  DISABLED: {
    label: "Выключено",
    description: "Автоматическая публикация запрещена.",
  },
  MANUAL: {
    label: "Вручную",
    description: "Каждая публикация запускается и подтверждается вручную.",
  },
  ASSISTED: {
    label: "С участием",
    description: "Система готовит публикацию, человек подтверждает каждый шаг.",
  },
  AUTOMATIC: {
    label: "Автоматически",
    description: "Публикация по расписанию. В TEST — только mock-имитация.",
  },
};

export function isPublicationMode(value: string): value is PublicationMode {
  return (PUBLICATION_MODES as readonly string[]).includes(value);
}
