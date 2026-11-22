export const NICHE_STATUSES = [
  "DISCOVERED",
  "RESEARCHING",
  "READY",
  "STALE",
  "INSUFFICIENT_DATA",
  "REJECTED",
  "ARCHIVED",
] as const;

export type NicheStatus = (typeof NICHE_STATUSES)[number];

export const NICHE_STATUS_LABELS: Record<string, string> = {
  DISCOVERED: "Обнаружена",
  RESEARCHING: "Исследуется",
  READY: "Готова",
  STALE: "Устарела",
  INSUFFICIENT_DATA: "Мало данных",
  REJECTED: "Отклонена",
  ARCHIVED: "В архиве",
};

export const NICHE_STATUS_TONES: Record<string, string> = {
  DISCOVERED: "border-violet/25 bg-violet/10 text-violet",
  RESEARCHING: "border-cyan/25 bg-cyan/10 text-cyan",
  READY: "border-lime/25 bg-lime/10 text-lime",
  STALE: "border-amber/25 bg-amber/10 text-amber",
  INSUFFICIENT_DATA: "border-rose/25 bg-rose/10 text-rose",
  REJECTED: "border-rose/25 bg-rose/10 text-rose",
  ARCHIVED: "border-line bg-white/5 text-fog",
};

export const NICHE_TRANSITIONS: Record<NicheStatus, readonly NicheStatus[]> = {
  DISCOVERED: ["RESEARCHING", "READY", "REJECTED", "ARCHIVED"],
  RESEARCHING: ["READY", "INSUFFICIENT_DATA", "DISCOVERED", "ARCHIVED"],
  READY: ["STALE", "REJECTED", "ARCHIVED", "RESEARCHING"],
  STALE: ["RESEARCHING", "READY", "ARCHIVED"],
  INSUFFICIENT_DATA: ["RESEARCHING", "REJECTED", "ARCHIVED"],
  REJECTED: ["DISCOVERED", "ARCHIVED"],
  ARCHIVED: ["DISCOVERED"],
};

export function canTransitionNiche(from: string, to: string): boolean {
  if (!(NICHE_STATUSES as readonly string[]).includes(from)) return false;
  if (!(NICHE_STATUSES as readonly string[]).includes(to)) return false;
  return NICHE_TRANSITIONS[from as NicheStatus].includes(to as NicheStatus);
}

export const NICHE_SOURCES = [
  "WORDSTAT",
  "SERP",
  "COMPETITOR",
  "AUDIENCE",
  "PRODUCT",
  "BRAND_PROFILE",
  "SEASONALITY",
  "HISTORICAL_PERFORMANCE",
  "USER_CREATED",
  "MODEL_HYPOTHESIS",
] as const;

export type NicheSource = (typeof NICHE_SOURCES)[number];

export const NICHE_SOURCE_LABELS: Record<string, string> = {
  WORDSTAT: "Wordstat",
  SERP: "Поисковая выдача",
  COMPETITOR: "Конкуренты",
  AUDIENCE: "Аудитория",
  PRODUCT: "Продукт",
  BRAND_PROFILE: "Профиль бренда",
  SEASONALITY: "Сезонность",
  HISTORICAL_PERFORMANCE: "Историческая эффективность",
  USER_CREATED: "Создано вручную",
  MODEL_HYPOTHESIS: "Гипотеза модели",
};

export function isNicheStatus(value: string): value is NicheStatus {
  return (NICHE_STATUSES as readonly string[]).includes(value);
}

export function isNicheSource(value: string): value is NicheSource {
  return (NICHE_SOURCES as readonly string[]).includes(value);
}
