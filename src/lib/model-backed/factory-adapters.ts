import {
  buildFactoryBrief,
  channelProfileFor,
  type ArticleConcept,
  type ContentGoal,
  type FactoryChannel,
  type FactoryTitle,
  type FactoryTitleType,
} from "@/lib/smart-content-factory";

const TITLE_TYPES: FactoryTitleType[] = [
  "DIRECT_USEFUL", "INTRIGUING", "PROBLEM", "CONTRAST", "QUESTION",
  "SPECIFIC_RESULT", "SURPRISING_OBSERVATION", "SEO_ORIENTED", "DZEN_ORIENTED", "AUTHOR",
];
const CONCEPT_FORMATS = ["Пошаговое руководство", "Разбор ошибок", "Чек-лист", "Сравнение решений", "Диагностическая статья"];

function asArray(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? value as Array<Record<string, unknown>> : [];
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];
}

export function toFactoryTitles(data: unknown, input: { targetAudience: string }): FactoryTitle[] {
  const items = asArray((data as { titles?: unknown } | null)?.titles).slice(0, 10);
  return items.map((item, index) => {
    const requestedType = str(item.titleType).toUpperCase();
    const titleType = TITLE_TYPES.find((type) => type === requestedType) ?? TITLE_TYPES[index % TITLE_TYPES.length];
    return {
      id: `title-${index + 1}`,
      text: str(item.text),
      titleType,
      readerPromise: str(item.readerPromise),
      targetAudience: input.targetAudience,
      channelFit: "BOTH" as const,
      evidenceSupport: "UNVERIFIED" as const,
      appeal: str(item.appeal),
      honesty: "CAUTION" as const,
      clickbaitRisk: "MEDIUM" as const,
      unsupportedPromiseRisk: "MEDIUM" as const,
      explanation: `${str(item.explanation)} Источник: MODEL_BACKED; обещание требует проверки по тексту.`,
    };
  });
}

export function toArticleConcepts(data: unknown, input: {
  topic: string;
  audience: string;
  channel: FactoryChannel;
  primaryGoal?: ContentGoal;
}): ArticleConcept[] {
  const items = asArray((data as { concepts?: unknown } | null)?.concepts).slice(0, 5);
  const targetCharacters = channelProfileFor(input.channel).targetCharacters;
  return items.map((item, index) => {
    const requestedFormat = str(item.format);
    const format = CONCEPT_FORMATS.find((value) => requestedFormat.toLocaleLowerCase("ru-RU").includes(value.toLocaleLowerCase("ru-RU")))
      ?? CONCEPT_FORMATS[index % CONCEPT_FORMATS.length];
    return {
      id: `concept-${index + 1}`,
      title: str(item.title),
      angle: str(item.angle),
      format,
      opening: str(item.opening),
      structure: strings(item.structure),
      retentionStrategy: str(item.retentionStrategy),
      readerPromise: str(item.readerPromise),
      competitorDifference: str(item.competitorDifference),
      contentGapCovered: str(item.contentGapCovered),
      targetCharacters,
      cta: str(item.cta),
      provenance: "MODEL_BACKED" as const,
      selected: false,
    };
  });
}

export function toFactoryBriefSnapshot(
  data: unknown,
  base: ReturnType<typeof buildFactoryBrief>,
) {
  const item = (data ?? {}) as Record<string, unknown>;
  const outline = strings(item.outline);
  return {
    ...base,
    title: str(item.title, base.title),
    outline: outline.length ? outline.join("\n") : base.outline,
    expectedResult: str(item.expectedResult, base.expectedResult),
    uniqueAngle: str(item.uniqueAngle, base.uniqueAngle),
    cta: str(item.cta, base.cta),
    requiredClaims: strings(item.requiredClaims).length ? strings(item.requiredClaims) : base.requiredClaims,
    forbiddenClaims: strings(item.forbiddenClaims).length ? strings(item.forbiddenClaims) : base.forbiddenClaims,
    risks: ["MODEL_BACKED: модель не является источником фактов; сверить обещания и источники перед утверждением"],
  };
}

export function toArticleDraft(data: unknown, title: string) {
  const sections = asArray((data as { sections?: unknown } | null)?.sections);
  const parts: string[] = [`# ${title}`, ""];
  for (const section of sections) {
    const heading = str(section.heading).trim();
    if (heading) parts.push(`## ${heading}`, "");
    for (const paragraph of strings(section.paragraphs)) parts.push(paragraph, "");
  }
  return {
    markdown: parts.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n",
    workflow: [
      { key: "model_backed_draft", label: "Черновик модели", ok: true, detail: "Черновик создан моделью в режиме MODEL_BACKED; факты не подтверждены моделью." },
      { key: "human_checks", label: "Ручные проверки", ok: false, detail: "Требуется ручной fact-check, редактура и Critic перед утверждением." },
    ],
    warnings: ["MODEL_BACKED: текст требует проверки фактов и обещаний заголовка."],
    seoWarnings: [],
    sourceFiles: [],
  };
}
