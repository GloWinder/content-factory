export const TITLE_VARIANT_STATUSES = [
  "PROPOSED",
  "SELECTED",
  "REJECTED",
  "ARCHIVED",
] as const;

export type TitleVariantStatus = (typeof TITLE_VARIANT_STATUSES)[number];

export const TITLE_VARIANT_STATUS_LABELS: Record<string, string> = {
  PROPOSED: "Предложен",
  SELECTED: "Выбран",
  REJECTED: "Отклонён",
  ARCHIVED: "В архиве",
};

export const TITLE_VARIANT_STATUS_TONES: Record<string, string> = {
  PROPOSED: "border-violet/25 bg-violet/10 text-violet",
  SELECTED: "border-lime/25 bg-lime/10 text-lime",
  REJECTED: "border-rose/25 bg-rose/10 text-rose",
  ARCHIVED: "border-line bg-white/5 text-fog",
};

export const TITLE_VARIANT_SOURCES = [
  "MODEL_HYPOTHESIS",
  "SERP",
  "USER_CREATED",
] as const;

export type TitleVariantSource = (typeof TITLE_VARIANT_SOURCES)[number];

export const TITLE_VARIANT_SOURCE_LABELS: Record<string, string> = {
  MODEL_HYPOTHESIS: "Гипотеза модели",
  SERP: "Поисковая выдача",
  USER_CREATED: "Создано вручную",
};
