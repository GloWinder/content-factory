export type PreferenceStructuredFeatures = {
  articleType: string | null;
  length: number;
  numberOfSections: number;
  averageParagraphLength: number;
  numberOfLists: number;
  numberOfTables: number;
  numberOfExamples: number;
  numberOfExpertStatements: number;
  numberOfSources: number;
  numberOfPracticalSteps: number;
  numberOfLimitations: number;
  numberOfCTAs: number;
  titlePattern: string;
  introPattern: string;
  conclusionPattern: string;
  tone: string;
  readingComplexity: string;
  keywordUsage: number;
  originalitySignals: string[];
  criticScores: Record<string, number>;
  criticFindings: number;
  humanScores: Record<string, number>;
  topic: string | null;
  audience: string | null;
  pain: string | null;
  need: string | null;
  intent: string | null;
  funnelStage: string | null;
  lengthBucket: string;
  evidenceCount: number;
  hasSpecificPain: boolean;
  hasEvidenceIds: boolean;
  hasCompetitiveGap: boolean;
  hasExplicitMissingData: boolean;
  format: string | null;
};

function countMatches(text: string, regex: RegExp): number {
  return [...text.matchAll(regex)].length;
}

function titlePattern(title: string): string {
  const value = title.trim().toLowerCase();
  if (/^как\s/.test(value)) return "HOW_TO";
  if (/^\d+\s/.test(value)) return "NUMBER_FIRST";
  if (value.includes(":")) return "COLON_EXPLAINER";
  if (value.endsWith("?")) return "QUESTION";
  if (value.includes("—") || value.includes("-")) return "CONTRAST";
  return "NOUN_PHRASE";
}

function readingComplexity(markdown: string): string {
  const plain = markdown.replace(/[#>*_`\-[\]()]/g, " ");
  const words = plain.split(/\s+/).filter(Boolean).length;
  const sentences = Math.max(1, countMatches(plain, /[.!?]+/g));
  const average = words / sentences;
  if (average < 12) return "EASY";
  if (average < 20) return "MEDIUM";
  return "COMPLEX";
}

function lengthBucket(length: number): string {
  if (length < 3_000) return "SHORT";
  if (length < 8_000) return "MEDIUM";
  if (length < 15_000) return "LONG";
  return "VERY_LONG";
}

export function extractArticleFeatures(input: {
  title: string;
  markdown: string;
  articleType?: string | null;
  topic?: string | null;
  audience?: string | null;
  pain?: string | null;
  need?: string | null;
  intent?: string | null;
  funnelStage?: string | null;
  targetQuery?: string | null;
  sourceCount?: number;
  criticScores?: Record<string, number>;
  criticFindings?: number;
  humanScores?: Record<string, number>;
  originalitySignals?: string[];
  format?: string | null;
  evidenceIds?: string[];
  hasCompetitiveGap?: boolean;
  hasExplicitMissingData?: boolean;
}): PreferenceStructuredFeatures {
  const markdown = input.markdown ?? "";
  const paragraphs = markdown
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !part.startsWith("#"));
  const words = markdown.split(/\s+/).filter(Boolean);
  const keyword = input.targetQuery?.trim().toLowerCase() ?? "";
  const keywordUsage = keyword
    ? countMatches(markdown.toLowerCase(), new RegExp(keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))
    : 0;
  return {
    articleType: input.articleType ?? null,
    length: words.length,
    numberOfSections: countMatches(markdown, /^##\s+/gm),
    averageParagraphLength: paragraphs.length
      ? Math.round(
          paragraphs.reduce((sum, part) => sum + part.split(/\s+/).length, 0) /
            paragraphs.length,
        )
      : 0,
    numberOfLists: countMatches(markdown, /^\s*[-*]\s+/gm),
    numberOfTables: countMatches(markdown, /^\|.+\|$/gm) > 0
      ? Math.max(1, Math.floor(countMatches(markdown, /^\|.+\|$/gm) / 2))
      : 0,
    numberOfExamples: countMatches(markdown.toLowerCase(), /например|пример|кейс/g),
    numberOfExpertStatements: countMatches(markdown.toLowerCase(), /эксперт|исследован|данные|источник/g),
    numberOfSources: input.sourceCount ?? input.evidenceIds?.length ?? 0,
    numberOfPracticalSteps: countMatches(markdown, /^\s*\d+\.\s+/gm),
    numberOfLimitations: countMatches(markdown.toLowerCase(), /ограничен|не подходит|риск/g),
    numberOfCTAs: countMatches(markdown.toLowerCase(), /оставьте заявку|свяжитесь|запишитесь|попробуйте|скачайте/g),
    titlePattern: titlePattern(input.title),
    introPattern: /^\s*>/.test(markdown)
      ? "QUOTE"
      : /^\s*\d/.test(markdown)
        ? "STAT"
        : /^\s*#/.test(markdown)
          ? "HEADING"
          : "PLAIN",
    conclusionPattern: /чек-лист|проверьте|итог|вывод/i.test(markdown.slice(-1_500))
      ? "CHECKLIST_OR_SUMMARY"
      : "PLAIN",
    tone: /ты\s/i.test(markdown) ? "INFORMAL" : "FORMAL",
    readingComplexity: readingComplexity(markdown),
    keywordUsage,
    originalitySignals: input.originalitySignals ?? [],
    criticScores: input.criticScores ?? {},
    criticFindings: input.criticFindings ?? 0,
    humanScores: input.humanScores ?? {},
    topic: input.topic ?? null,
    audience: input.audience ?? null,
    pain: input.pain ?? null,
    need: input.need ?? null,
    intent: input.intent ?? null,
    funnelStage: input.funnelStage ?? null,
    lengthBucket: lengthBucket(words.length),
    evidenceCount: input.evidenceIds?.length ?? input.sourceCount ?? 0,
    hasSpecificPain: Boolean(input.pain && input.pain.trim().length >= 12),
    hasEvidenceIds: Boolean(input.evidenceIds && input.evidenceIds.length > 0),
    hasCompetitiveGap: Boolean(input.hasCompetitiveGap),
    hasExplicitMissingData: Boolean(input.hasExplicitMissingData),
    format: input.format ?? null,
  };
}

export function featureValue(
  features: Record<string, unknown> | null | undefined,
  feature: string,
): string | null {
  if (!features) return null;
  const value = features[feature];
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.join(",");
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
