export const ENVIRONMENTS = ["TEST", "STAGING", "PRODUCTION"] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

export const ENVIRONMENT_META: Record<Environment, { label: string; description: string }> = {
  TEST: {
    label: "TEST",
    description: "Локальные и E2E-проверки. Можно использовать mock CMS и тестовые данные.",
  },
  STAGING: {
    label: "STAGING",
    description: "Предпродакшен-стенд. Реальный CMS, но публикация требует подтверждения.",
  },
  PRODUCTION: {
    label: "PRODUCTION",
    description: "Боевой контур. Разрешены только REAL экспертные данные и productionReady-материалы.",
  },
};

export const EXPERT_DATA_KINDS = ["REAL", "TEST", "SYNTHETIC", "NONE"] as const;
export type ExpertDataKind = (typeof EXPERT_DATA_KINDS)[number];

export const EXPERT_DATA_KIND_META: Record<
  ExpertDataKind,
  { label: string; description: string }
> = {
  REAL: {
    label: "REAL",
    description: "Реальные ответы эксперта с подтверждённым авторством.",
  },
  TEST: {
    label: "TEST",
    description: "Тестовые ответы для проверки маршрута. Нельзя использовать в production.",
  },
  SYNTHETIC: {
    label: "SYNTHETIC",
    description: "Сгенерированные или собранные без эксперта данные. Нельзя выдавать за опыт.",
  },
  NONE: {
    label: "NONE",
    description: "Экспертных данных нет. Материал может быть только черновиком.",
  },
};

export const IMAGE_SOURCE_TYPES = [
  "GENERATED",
  "UPLOADED",
  "STOCK",
  "SCREENSHOT",
  "TEST_PLACEHOLDER",
] as const;
export type ImageSourceType = (typeof IMAGE_SOURCE_TYPES)[number];

export const IMAGE_SOURCE_TYPE_META: Record<
  ImageSourceType,
  { label: string; description: string }
> = {
  GENERATED: { label: "GENERATED", description: "Сгенерировано провайдером изображений." },
  UPLOADED: { label: "UPLOADED", description: "Загружено человеком вручную." },
  STOCK: { label: "STOCK", description: "Стоковое изображение с лицензией." },
  SCREENSHOT: { label: "SCREENSHOT", description: "Реальный скриншот продукта или интерфейса." },
  TEST_PLACEHOLDER: {
    label: "TEST_PLACEHOLDER",
    description: "Тестовая заглушка. Не допускается в production.",
  },
};

export function isProductionEnvironment(value: string): boolean {
  return value === "PRODUCTION";
}

export function normalizeEnvironment(value: string | null | undefined): Environment {
  return (ENVIRONMENTS as readonly string[]).includes(value ?? "")
    ? (value as Environment)
    : "TEST";
}

export function normalizeExpertDataKind(value: string | null | undefined): ExpertDataKind {
  return (EXPERT_DATA_KINDS as readonly string[]).includes(value ?? "")
    ? (value as ExpertDataKind)
    : "NONE";
}

export function normalizeImageSourceType(value: string | null | undefined): ImageSourceType {
  return (IMAGE_SOURCE_TYPES as readonly string[]).includes(value ?? "")
    ? (value as ImageSourceType)
    : "GENERATED";
}
