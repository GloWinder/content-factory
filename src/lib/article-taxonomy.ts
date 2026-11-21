import { z } from "zod";
import { TOPIC_FORMATS, type TopicFormat } from "@/lib/topic-formats";

/**
 * Единый source of truth для типов статей.
 *
 * Хранение остаётся строковым: Prisma-схема уже использует String для
 * articleType/format/searchIntent/funnelStage. Zod-схемы ниже дают строгую
 * валидацию на границах API и не требуют миграции SQLite.
 */
export const ARTICLE_TYPES = [
  "HOW_TO",
  "COMPARISON",
  "EXPERT_ARTICLE",
  "CHECKLIST",
  "CASE",
  "FAQ",
  "REVIEW",
  "PROBLEM_SOLUTION",
  "DECISION_GUIDE",
  "ANALYTICAL",
] as const;

export type ArticleType = (typeof ARTICLE_TYPES)[number];

export const ARTICLE_TYPE_LABELS: Record<ArticleType, string> = {
  HOW_TO: "Пошаговая инструкция",
  COMPARISON: "Сравнение",
  EXPERT_ARTICLE: "Экспертная статья",
  CHECKLIST: "Чек-лист",
  CASE: "Кейс / разбор",
  FAQ: "FAQ",
  REVIEW: "Обзор",
  PROBLEM_SOLUTION: "Боль → решение",
  DECISION_GUIDE: "Руководство по выбору",
  ANALYTICAL: "Аналитика",
};

/** Формат материала — та же таксономия, что и у темы. */
export const ARTICLE_FORMATS = TOPIC_FORMATS;
export type ArticleFormat = TopicFormat;

export const SEARCH_INTENTS = [
  "informational",
  "commercial",
  "transactional",
  "navigational",
] as const;

export type SearchIntent = (typeof SEARCH_INTENTS)[number];

export const SEARCH_INTENT_LABELS: Record<SearchIntent, string> = {
  informational: "Информационный",
  commercial: "Коммерческий",
  transactional: "Транзакционный",
  navigational: "Навигационный",
};

export const FUNNEL_STAGES = [
  "awareness",
  "consideration",
  "decision",
  "retention",
] as const;

export type FunnelStage = (typeof FUNNEL_STAGES)[number];

export const FUNNEL_STAGE_LABELS: Record<FunnelStage, string> = {
  awareness: "Осознание",
  consideration: "Рассмотрение",
  decision: "Решение",
  retention: "Удержание",
};

export const CONTENT_PURPOSES = [
  "EDUCATE",
  "COMPARE",
  "SOLVE_PROBLEM",
  "PROVE_EXPERTISE",
  "CONVERT",
  "RETAIN",
] as const;

export type ContentPurpose = (typeof CONTENT_PURPOSES)[number];

export const CONTENT_PURPOSE_LABELS: Record<ContentPurpose, string> = {
  EDUCATE: "Обучить",
  COMPARE: "Сравнить варианты",
  SOLVE_PROBLEM: "Решить прикладную задачу",
  PROVE_EXPERTISE: "Подтвердить экспертизу",
  CONVERT: "Привести к целевому действию",
  RETAIN: "Удержать существующую аудиторию",
};

export type ArticleTaxonomy = {
  articleType: ArticleType;
  format: ArticleFormat;
  searchIntent: SearchIntent;
  funnelStage: FunnelStage;
  contentPurpose: ContentPurpose;
};

type ArticleTypePolicy = {
  defaultFormat: ArticleFormat;
  allowedFormats: readonly ArticleFormat[];
  searchIntents: readonly SearchIntent[];
  funnelStages: readonly FunnelStage[];
  contentPurposes: readonly ContentPurpose[];
};

export const ARTICLE_TAXONOMY: Record<ArticleType, ArticleTypePolicy> = {
  HOW_TO: {
    defaultFormat: "instruction",
    allowedFormats: ["instruction", "checklist", "article", "template"],
    searchIntents: ["informational"],
    funnelStages: ["consideration", "decision"],
    contentPurposes: ["EDUCATE", "SOLVE_PROBLEM"],
  },
  COMPARISON: {
    defaultFormat: "comparison",
    allowedFormats: ["comparison", "article", "review"],
    searchIntents: ["commercial", "informational"],
    funnelStages: ["consideration", "decision"],
    contentPurposes: ["COMPARE", "EDUCATE"],
  },
  EXPERT_ARTICLE: {
    defaultFormat: "article",
    allowedFormats: ["article", "research"],
    searchIntents: ["informational"],
    funnelStages: ["awareness", "consideration"],
    contentPurposes: ["PROVE_EXPERTISE", "EDUCATE"],
  },
  CHECKLIST: {
    defaultFormat: "checklist",
    allowedFormats: ["checklist", "template", "instruction"],
    searchIntents: ["informational"],
    funnelStages: ["consideration", "decision"],
    contentPurposes: ["SOLVE_PROBLEM"],
  },
  CASE: {
    defaultFormat: "case",
    allowedFormats: ["case", "article"],
    searchIntents: ["commercial", "informational"],
    funnelStages: ["consideration", "decision"],
    contentPurposes: ["PROVE_EXPERTISE", "CONVERT"],
  },
  FAQ: {
    defaultFormat: "faq",
    allowedFormats: ["faq", "article"],
    searchIntents: ["informational"],
    funnelStages: ["awareness", "consideration"],
    contentPurposes: ["EDUCATE"],
  },
  REVIEW: {
    defaultFormat: "review",
    allowedFormats: ["review", "comparison"],
    searchIntents: ["commercial"],
    funnelStages: ["consideration", "decision"],
    contentPurposes: ["COMPARE"],
  },
  PROBLEM_SOLUTION: {
    defaultFormat: "article",
    allowedFormats: ["article", "instruction", "case"],
    searchIntents: ["informational", "commercial"],
    funnelStages: ["consideration", "decision"],
    contentPurposes: ["SOLVE_PROBLEM", "CONVERT"],
  },
  DECISION_GUIDE: {
    defaultFormat: "comparison",
    allowedFormats: ["comparison", "article", "checklist"],
    searchIntents: ["commercial"],
    funnelStages: ["decision"],
    contentPurposes: ["COMPARE", "CONVERT"],
  },
  ANALYTICAL: {
    defaultFormat: "research",
    allowedFormats: ["research", "article"],
    searchIntents: ["informational"],
    funnelStages: ["awareness", "consideration"],
    contentPurposes: ["EDUCATE", "PROVE_EXPERTISE"],
  },
};

export const articleTypeSchema = z.enum(ARTICLE_TYPES);
export const articleFormatSchema = z.enum(ARTICLE_FORMATS);
export const searchIntentSchema = z.enum(SEARCH_INTENTS);
export const funnelStageSchema = z.enum(FUNNEL_STAGES);
export const contentPurposeSchema = z.enum(CONTENT_PURPOSES);

export const articleTaxonomySchema = z.object({
  articleType: articleTypeSchema,
  format: articleFormatSchema,
  searchIntent: searchIntentSchema,
  funnelStage: funnelStageSchema,
  contentPurpose: contentPurposeSchema,
});

export function isArticleType(value: string | null | undefined): value is ArticleType {
  return ARTICLE_TYPES.includes(value as ArticleType);
}

export function isArticleFormat(value: string | null | undefined): value is ArticleFormat {
  return ARTICLE_FORMATS.includes(value as ArticleFormat);
}

export function isSearchIntent(value: string | null | undefined): value is SearchIntent {
  return SEARCH_INTENTS.includes(value as SearchIntent);
}

export function isFunnelStage(value: string | null | undefined): value is FunnelStage {
  return FUNNEL_STAGES.includes(value as FunnelStage);
}

export function isContentPurpose(value: string | null | undefined): value is ContentPurpose {
  return CONTENT_PURPOSES.includes(value as ContentPurpose);
}

/** Безопасный default для калибровки и Topic Discovery. */
export function defaultArticleTaxonomy(articleType: ArticleType): ArticleTaxonomy {
  const policy = ARTICLE_TAXONOMY[articleType];
  return {
    articleType,
    format: policy.defaultFormat,
    searchIntent: policy.searchIntents[0] ?? "informational",
    funnelStage: policy.funnelStages[0] ?? "consideration",
    contentPurpose: policy.contentPurposes[0] ?? "EDUCATE",
  };
}
