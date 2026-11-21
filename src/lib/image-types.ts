export const IMAGE_PURPOSES = [
  "cover",
  "explanation",
  "scheme",
  "comparison",
  "sequence",
  "decorative",
] as const;

export type ImagePurpose = (typeof IMAGE_PURPOSES)[number];

export const IMAGE_PURPOSE_LABELS: Record<ImagePurpose, string> = {
  cover: "Обложка",
  explanation: "Поясняющая иллюстрация",
  scheme: "Схема",
  comparison: "Сравнение",
  sequence: "Последовательность этапов",
  decorative: "Декоративный визуал",
};

export const IMAGE_FORMATS = ["webp", "png", "jpeg"] as const;
export type ImageFormat = (typeof IMAGE_FORMATS)[number];

export const IMAGE_ASPECT_RATIOS = ["16:9", "4:3", "3:2", "1:1", "9:16"] as const;
export type ImageAspectRatio = (typeof IMAGE_ASPECT_RATIOS)[number];

export const IMAGE_PROHIBITIONS = [
  "Не создавать вымышленные фактические графики.",
  "Не создавать поддельные скриншоты продуктов.",
  "Не выдавать несуществующие интерфейсы за реальные.",
  "Не добавлять логотипы компаний без необходимости.",
  "Не добавлять текст внутрь изображения без явного требования.",
];

export function isImagePurpose(value: string): value is ImagePurpose {
  return (IMAGE_PURPOSES as readonly string[]).includes(value);
}

export function imagePurposeLabel(value: string): string {
  return isImagePurpose(value) ? IMAGE_PURPOSE_LABELS[value] : value;
}
