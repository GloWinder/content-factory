import { z } from "zod";
import {
  ARTICLE_STATUSES,
  CHANNEL_VARIANT_STATUSES,
  IMAGE_RIGHTS_STATUSES,
  IMAGE_STATUSES,
  PUBLICATION_MODES,
  RESEARCH_STATUSES,
  TOPIC_STATUSES,
} from "@/lib/statuses";
import { TOPIC_FORMATS } from "@/lib/topic-formats";
import { ARTICLE_TYPES, funnelStageSchema } from "@/lib/article-taxonomy";
import { IMAGE_ASPECT_RATIOS, IMAGE_FORMATS, IMAGE_PURPOSES } from "@/lib/image-types";
import { JOB_TYPES } from "@/lib/job-types";
import { EXPERT_DATA_KINDS, ENVIRONMENTS, IMAGE_SOURCE_TYPES } from "@/lib/environments";
import {
  CALIBRATION_DECISIONS,
  CALIBRATION_FINDING_EVALUATIONS,
  CALIBRATION_SEVERITY_ASSESSMENTS,
  CALIBRATION_SIMPLIFIED,
  CALIBRATION_USEFULNESS,
} from "@/lib/calibration-types";

const optionalText = (max = 10_000) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().max(max).optional(),
  );

const requiredText = (label: string, max = 500) =>
  z.string().trim().min(1, `Укажите ${label}.`).max(max, `Слишком длинное значение: ${label}.`);

const optionalId = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().min(1).optional(),
);

const optionalDate = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.coerce.date().optional(),
);

const priority = z.coerce.number().int().min(1, "Приоритет от 1 до 5.").max(5, "Приоритет от 1 до 5.");

const optionalSwitch = z.preprocess(
  (value) => {
    if (value === null || value === undefined || value === "") return undefined;
    if (typeof value === "boolean") return value;
    if (value === "on" || value === "true" || value === "1") return true;
    if (value === "off" || value === "false" || value === "0") return false;
    return value;
  },
  z.boolean().optional(),
);

const optionalPositiveInt = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.coerce.number().int().min(0).max(10080).optional(),
);

export const projectSchema = z.object({
  name: requiredText("название проекта", 120),
  description: optionalText(2000),
  mission: optionalText(2000),
  siteUrl: optionalText(500),
  defaultLocale: requiredText("локаль", 20),
  environment: z.enum(ENVIRONMENTS).default("TEST"),
});

export const researchRunSchema = z.object({
  name: requiredText("название исследования", 160),
  goal: optionalText(2000),
  region: requiredText("регион", 120),
  status: z.enum(RESEARCH_STATUSES).default("draft"),
  notes: optionalText(5000),
});

export const seedQuerySchema = z.object({
  researchRunId: requiredText("исследование", 100),
  query: requiredText("поисковый запрос", 300),
  region: requiredText("регион", 120),
});

export const directionSchema = z.object({
  name: requiredText("название направления", 160),
  slug: optionalText(100),
  description: optionalText(3000),
  targetAudience: optionalText(500),
  targetSegment: optionalText(500),
  productId: optionalId,
  mainPainId: optionalId,
  mainNeedId: optionalId,
  funnelStage: funnelStageSchema.default("consideration"),
  goal: optionalText(2000),
  commercialLink: optionalText(2000),
  expertise: optionalText(3000),
  formats: optionalText(3000),
  recommendedMaterials: z.coerce.number().int().min(1).max(50).default(3),
  evidence: optionalText(5000),
  assumptions: optionalText(5000),
  priority,
});

export const directionDecisionSchema = z.object({
  directionId: requiredText("направление", 100),
  note: optionalText(2000),
});

export const directionRejectSchema = z.object({
  directionId: requiredText("направление", 100),
  reason: requiredText("причина отклонения", 2000),
});

export const directionSplitSchema = z.object({
  directionId: requiredText("направление", 100),
  name: requiredText("название нового направления", 160),
  targetSegment: optionalText(500),
  mainPainId: optionalId,
  mainNeedId: optionalId,
  priority,
});

export const directionTopicsSchema = z.object({
  directionId: requiredText("направление", 100),
  titles: requiredText("темы", 10_000),
  priority,
  channelId: optionalId,
  format: z.enum(TOPIC_FORMATS).default("article"),
});

export const directionGenerateTopicsSchema = z.object({
  directionId: requiredText("направление", 100),
  channelId: optionalId,
  limit: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.coerce.number().int().min(1).max(20).default(5),
  ),
});

export const topicSchema = z.object({
  title: requiredText("название темы", 250),
  directionId: optionalId,
  channelId: optionalId,
  keywordClusterId: optionalId,
  painId: optionalId,
  needId: optionalId,
  productId: optionalId,
  angle: optionalText(2000),
  targetQuery: optionalText(300),
  additionalQueries: optionalText(10_000),
  frequency: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.coerce.number().int().min(0).optional(),
  ),
  dynamics: optionalText(1000),
  region: optionalText(120),
  segment: optionalText(500),
  intent: optionalText(80),
  competitorSolutions: optionalText(5000),
  gap: optionalText(5000),
  format: z.enum(TOPIC_FORMATS).default("article"),
  expertInfo: optionalText(5000),
  complexity: z.coerce.number().int().min(1).max(5).default(3),
  cannibalizationNote: optionalText(2000),
  existingMaterialNote: optionalText(2000),
  serpSummary: optionalText(5000),
  priority,
  status: z.enum(TOPIC_STATUSES).default("idea"),
});

export const topicUpdateSchema = topicSchema.extend({
  topicId: requiredText("тема", 100),
});

export const topicResearchRequestSchema = z.object({
  topicId: requiredText("тема", 100),
});

const topicScoreValue = z.coerce
  .number()
  .int()
  .min(0, "Оценка от 0 до 5.")
  .max(5, "Оценка от 0 до 5.");

const optionalTopicScoreValue = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  topicScoreValue.optional(),
);

export const topicResearchImportSchema = z.object({
  targetQuery: optionalText(300),
  additionalQueries: optionalText(10_000),
  frequency: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.coerce.number().int().min(0).optional(),
  ),
  dynamics: optionalText(1000),
  region: optionalText(120),
  intent: optionalText(80),
  segment: optionalText(500),
  competitorSolutions: optionalText(5000),
  gap: optionalText(5000),
  angle: optionalText(2000),
  format: z.enum(TOPIC_FORMATS).optional(),
  expertInfo: optionalText(5000),
  complexity: z.coerce.number().int().min(1).max(5).optional(),
  cannibalizationNote: optionalText(2000),
  existingMaterialNote: optionalText(2000),
  serpSummary: optionalText(5000),
  scoreDemand: optionalTopicScoreValue,
  scorePain: optionalTopicScoreValue,
  scoreNeed: optionalTopicScoreValue,
  scoreProduct: optionalTopicScoreValue,
  scoreExpertise: optionalTopicScoreValue,
  scoreCompetitorWeakness: optionalTopicScoreValue,
  scoreGap: optionalTopicScoreValue,
  scoreCommercial: optionalTopicScoreValue,
  scoreUniqueness: optionalTopicScoreValue,
  painId: optionalId,
  needId: optionalId,
});

export const topicScoreUpdateSchema = z.object({
  topicId: requiredText("тема", 100),
  scoreDemand: topicScoreValue,
  scorePain: topicScoreValue,
  scoreNeed: topicScoreValue,
  scoreProduct: topicScoreValue,
  scoreExpertise: topicScoreValue,
  scoreCompetitorWeakness: topicScoreValue,
  scoreGap: topicScoreValue,
  scoreCommercial: topicScoreValue,
  scoreUniqueness: topicScoreValue,
});

const scoreWeight = z.coerce
  .number()
  .int()
  .min(0, "Вес от 0 до 100.")
  .max(100, "Вес от 0 до 100.");

export const topicScoreWeightsSchema = z
  .object({
    demand: scoreWeight,
    pain: scoreWeight,
    need: scoreWeight,
    product: scoreWeight,
    expertise: scoreWeight,
    competitorWeakness: scoreWeight,
    gap: scoreWeight,
    commercial: scoreWeight,
    uniqueness: scoreWeight,
  })
  .refine(
    (weights) =>
      Object.values(weights).reduce((sum, weight) => sum + weight, 0) === 100,
    { message: "Сумма весов должна быть ровно 100%." },
  );

export const briefUpdateSchema = z.object({
  briefId: requiredText("ТЗ", 100),
  title: optionalText(300),
  segment: optionalText(500),
  readerSituation: optionalText(5000),
  pain: optionalText(5000),
  need: optionalText(5000),
  searchIntent: optionalText(120),
  expectedResult: optionalText(5000),
  mainQuery: optionalText(300),
  additionalQueries: optionalText(10_000),
  competitorSolutions: optionalText(10_000),
  competitorWeaknesses: optionalText(10_000),
  informationGap: optionalText(5000),
  uniqueAngle: optionalText(5000),
  metaTitle: optionalText(300),
  metaDescription: optionalText(1000),
  h1: optionalText(300),
  outline: optionalText(20_000),
  faq: optionalText(20_000),
  requiredSources: optionalText(10_000),
  expertQuestions: optionalText(10_000),
  expertDataKind: z.enum(EXPERT_DATA_KINDS).default("NONE"),
  practicalMaterials: optionalText(10_000),
  internalLinks: optionalText(10_000),
  cta: optionalText(3000),
  imagePlan: optionalText(10_000),
  readinessCriteria: optionalText(10_000),
  forbiddenClaims: optionalText(10_000),
});

export const expertAnswerSchema = z.object({
  answerId: requiredText("вопрос", 100),
  answer: requiredText("ответ эксперта", 20_000),
  expertName: optionalText(200),
});

export const briefRefreshSchema = z.object({
  briefId: requiredText("ТЗ", 100),
});

export const articleCreateSchema = z.object({
  title: requiredText("название статьи", 250),
  topicId: requiredText("тема", 100),
  briefId: optionalId,
  channelId: optionalId,
  status: z.enum(ARTICLE_STATUSES).default("idea"),
});

export const articleSaveSchema = z.object({
  articleId: requiredText("статья", 100),
  title: requiredText("название статьи", 250),
  markdown: z.string().max(200_000, "Статья слишком большая."),
  excerpt: optionalText(1000),
  seoTitle: optionalText(250),
  seoDescription: optionalText(500),
  author: optionalText(120),
  editor: optionalText(120),
  changeNote: optionalText(500),
});

export const articleTransitionSchema = z.object({
  articleId: requiredText("статья", 100),
  toStatus: z.enum(ARTICLE_STATUSES),
  expectedStatus: z.enum(ARTICLE_STATUSES),
  note: optionalText(1000),
});

export const articleCommentSchema = z.object({
  articleId: requiredText("статья", 100),
  body: requiredText("комментарий", 5000),
  author: optionalText(120),
});

export const articleCommentResolveSchema = z.object({
  commentId: requiredText("комментарий", 100),
});

export const articleApproveSchema = z.object({
  articleId: requiredText("статья", 100),
  expectedStatus: z.enum(ARTICLE_STATUSES),
  note: optionalText(1000),
});

export const articleReturnSchema = z.object({
  articleId: requiredText("статья", 100),
  expectedStatus: z.enum(ARTICLE_STATUSES),
  reason: requiredText("причина возврата", 3000),
});

export const imageSchema = z.object({
  title: requiredText("название изображения", 200),
  articleId: optionalId,
  purpose: z.enum(IMAGE_PURPOSES).default("explanation"),
  format: z.enum(IMAGE_FORMATS).default("webp"),
  placement: optionalText(300),
  aspectRatio: z.enum(IMAGE_ASPECT_RATIOS).default("16:9"),
  generationAllowed: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(true),
  useRealScreenshot: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(false),
  screenshotReason: optionalText(1000),
  prompt: optionalText(5000),
  negativePrompt: optionalText(3000),
  model: optionalText(200),
  alt: optionalText(500),
  caption: optionalText(1000),
  sourceUrl: optionalText(1000),
  license: optionalText(300),
  sourceType: z.enum(IMAGE_SOURCE_TYPES).default("GENERATED"),
  status: z.enum(IMAGE_STATUSES).default("planned"),
});

export const imagePromptSchema = z.object({
  imageId: requiredText("изображение", 100),
  prompt: optionalText(5000),
  negativePrompt: optionalText(3000),
  alt: optionalText(500),
  caption: optionalText(1000),
  placement: optionalText(300),
  aspectRatio: z.enum(IMAGE_ASPECT_RATIOS).default("16:9"),
  purpose: z.enum(IMAGE_PURPOSES).default("explanation"),
});

export const imageIdSchema = z.object({
  imageId: requiredText("изображение", 100),
});

export const imageFindSchema = z.object({
  imageId: requiredText("изображение", 100),
  query: optionalText(500),
});

export const imageScreenshotSchema = z.object({
  imageId: requiredText("изображение", 100),
  sourceUrl: optionalText(1000),
  reason: optionalText(1000),
});

export const imagePlanSchema = z.object({
  articleId: requiredText("статья", 100),
});

export const imageProviderSettingsSchema = z.object({
  provider: requiredText("провайдер", 80),
  model: requiredText("модель", 200),
  baseUrl: z.string().trim().url("Укажите URL API."),
  apiKeyEnv: requiredText("имя переменной окружения", 120),
  maxFileMb: z.coerce.number().int().min(1).max(100),
  generationEnabled: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(false),
});

export const publicationSchema = z.object({
  articleId: requiredText("статья", 100),
  channel: z.string().trim().max(80).default("wordpress"),
  mode: z.enum(["draft", "publish"]).default("draft"),
  scheduledAt: optionalDate,
  note: optionalText(1000),
});

export const publicationConfirmSchema = z.object({
  publicationId: requiredText("публикация", 100),
  confirmation: z.literal("PUBLISH", {
    message: "Введите PUBLISH, чтобы подтвердить действие.",
  }),
  note: optionalText(1000),
});

export const cmsSettingsSchema = z.object({
  provider: requiredText("провайдер CMS", 80),
  baseUrl: z.string().trim().url("Укажите URL WordPress."),
  username: optionalText(200),
  appPasswordEnv: requiredText("имя переменной окружения", 120),
  timeoutMs: z.coerce.number().int().min(1000).max(120_000),
  publishConfirmationRequired: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(true),
});

export const cmsPublishSchema = z.object({
  publicationId: requiredText("публикация", 100),
  expectedStatus: optionalText(40),
  confirmation: optionalText(500),
  note: optionalText(1000),
});

export const cmsUpdateSchema = z.object({
  publicationId: requiredText("публикация", 100),
  expectedStatus: optionalText(40),
  confirmation: optionalText(500),
});

export const cmsScheduleSchema = z.object({
  publicationId: requiredText("публикация", 100),
  expectedStatus: optionalText(40),
  scheduledAt: z.coerce.date(),
  note: optionalText(1000),
});

export const cmsReturnSchema = z.object({
  publicationId: requiredText("публикация", 100),
  expectedStatus: optionalText(40),
  reason: requiredText("причина возврата", 3000),
});

export const cmsUploadImageSchema = z.object({
  publicationId: requiredText("публикация", 100),
  expectedStatus: optionalText(40),
  imageId: requiredText("изображение", 100),
});

export const jobSchema = z.object({
  type: z.enum(JOB_TYPES),
  title: requiredText("название задания", 200),
  payload: optionalText(10_000),
  relatedType: optionalText(80),
  relatedId: optionalText(100),
  dedupeKey: optionalText(200),
  maxAttempts: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.coerce.number().int().min(1).max(10).default(3),
  ),
});

export const jobProgressSchema = z.object({
  jobId: requiredText("задание", 100),
  expectedStatus: optionalText(40),
  progress: z.coerce.number().int().min(0).max(100),
  currentStage: optionalText(200),
  message: optionalText(2000),
});

export const jobResultSchema = z.object({
  jobId: requiredText("задание", 100),
  expectedStatus: optionalText(40),
  result: optionalText(20_000),
});

export const jobProblemSchema = z.object({
  jobId: requiredText("задание", 100),
  expectedStatus: optionalText(40),
  error: requiredText("ошибка", 5000),
});

export const jobWaitSchema = z.object({
  jobId: requiredText("задание", 100),
  expectedStatus: optionalText(40),
  reason: requiredText("причина ожидания", 2000),
});

export const jobDangerousResumeSchema = z.object({
  jobId: requiredText("задание", 100),
  expectedStatus: optionalText(40),
  confirmation: requiredText("подтверждение проверки", 300),
});

export const jobLogSchema = z.object({
  jobId: requiredText("задание", 100),
  level: z.enum(["debug", "info", "warn", "error"]).default("info"),
  message: requiredText("сообщение журнала", 5000),
  data: optionalText(10_000),
});

export const settingSchema = z.object({
  key: requiredText("ключ", 120),
  value: z.string().trim().max(5000),
  isSecret: z.preprocess((value) => value === "on" || value === "true", z.boolean()).default(false),
});

export const testRunStartSchema = z.object({
  label: optionalText(200),
});

export const testRunCleanupSchema = z.object({
  testRunId: requiredText("testRunId", 100),
  confirmation: requiredText("подтверждение очистки", 300),
});

export const CRITIC_MODE_VALUES = [
  "originality",
  "ai-style",
  "added-value",
  "competitor-challenge",
  "full-review",
] as const;

export const criticRunSchema = z.object({
  articleId: requiredText("статья", 100),
  mode: z.enum(CRITIC_MODE_VALUES).default("full-review"),
  force: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(false),
});

export const criticFindingActionSchema = z.object({
  findingId: requiredText("finding", 100),
  note: optionalText(5000),
});

export const criticResearchRequestSchema = z.object({
  articleId: requiredText("статья", 100),
  mode: z.enum(CRITIC_MODE_VALUES).default("full-review"),
  note: optionalText(5000),
});

export const criticSettingsSchema = z.object({
  enabled: z.preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean()),
  requiredFullReview: z.preprocess(
    (value) => value === "on" || value === "true" || value === "1",
    z.boolean(),
  ),
  higherBetterGreen: z.coerce.number().int().min(0).max(100),
  higherBetterYellow: z.coerce.number().int().min(0).max(100),
  higherWorseGreen: z.coerce.number().int().min(0).max(100),
  higherWorseYellow: z.coerce.number().int().min(0).max(100),
  maxCompetitors: z.coerce.number().int().min(1).max(50),
  maxInternalArticles: z.coerce.number().int().min(1).max(50),
  minEvidence: z.coerce.number().int().min(1).max(10),
  competitorFreshnessDays: z.coerce.number().int().min(1).max(3650),
  autoFixEnabled: z.preprocess(
    (value) => value === "on" || value === "true" || value === "1",
    z.boolean(),
  ),
  riskAcceptanceEnabled: z.preprocess(
    (value) => value === "on" || value === "true" || value === "1",
    z.boolean(),
  ),
  riskAcceptanceRole: requiredText("роль принятия риска", 120),
  riskAcceptanceNoteRequired: z.preprocess(
    (value) => value === "on" || value === "true" || value === "1",
    z.boolean(),
  ),
  blockingSeverityTest: optionalText(200),
  blockingSeverityStaging: optionalText(200),
  blockingSeverityProduction: optionalText(200),
  allowPartialTest: z.preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean()),
  allowPartialStaging: z.preprocess(
    (value) => value === "on" || value === "true" || value === "1",
    z.boolean(),
  ),
  allowPartialProduction: z.preprocess(
    (value) => value === "on" || value === "true" || value === "1",
    z.boolean(),
  ),
  allowInsufficientTest: z.preprocess(
    (value) => value === "on" || value === "true" || value === "1",
    z.boolean(),
  ),
  allowInsufficientStaging: z.preprocess(
    (value) => value === "on" || value === "true" || value === "1",
    z.boolean(),
  ),
  allowInsufficientProduction: z.preprocess(
    (value) => value === "on" || value === "true" || value === "1",
    z.boolean(),
  ),
});

export const calibrationRunCreateSchema = z.object({
  name: requiredText("название прогона", 200),
  description: optionalText(5000),
  topicsRequested: z.coerce.number().int().min(3).max(10).default(10),
  topicsSelected: z.coerce.number().int().min(1).max(10).default(5),
  variantsPerTopic: z.coerce.number().int().min(1).max(8).default(4),
  articleTypes: z.array(z.enum(ARTICLE_TYPES)).min(1).default([...ARTICLE_TYPES]),
  articleLength: z.enum(["short", "medium", "long"]).default("medium"),
  difficulty: z.enum(["easy", "mixed", "hard"]).default("mixed"),
  generationConcurrency: z.coerce.number().int().min(1).max(4).default(1),
  criticConcurrency: z.coerce.number().int().min(1).max(4).default(1),
  includeSyntheticCompetitors: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(true),
  includeExpertVariants: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(true),
  includeWeakVariants: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(true),
  includeBorderlineVariants: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(true),
  runFullReview: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(true),
  requireAllFindings: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(false),
  maxFindingsPerArticle: z.coerce.number().int().min(1).max(200).default(30),
  randomSeed: optionalText(200),
  comment: optionalText(5000),
});

export const calibrationTopicActionSchema = z.object({
  runId: requiredText("прогон", 100),
  topicId: requiredText("тема", 100),
  expectedStatus: z.string().trim().max(40),
  title: optionalText(500),
  articleType: z.enum(ARTICLE_TYPES).optional(),
  selectionStatus: z.enum(["proposed", "selected", "rejected"]).optional(),
  selectionReason: optionalText(2000),
});

export const calibrationArticleEvaluationSchema = z.object({
  runId: requiredText("прогон", 100),
  calibrationArticleId: requiredText("статья", 100),
  reviewer: optionalText(120),
  overallQuality: z.coerce.number().int().min(0).max(100),
  originality: z.coerce.number().int().min(0).max(100),
  templateStyleRisk: z.coerce.number().int().min(0).max(100),
  expertContribution: z.coerce.number().int().min(0).max(100),
  practicalValue: z.coerce.number().int().min(0).max(100),
  competitorAdvantage: z.coerce.number().int().min(0).max(100),
  publishDecision: z.enum(CALIBRATION_DECISIONS),
  confidence: z.enum(["low", "medium", "high"]).default("medium"),
  simplifiedVerdict: z.enum(CALIBRATION_SIMPLIFIED).optional(),
  usefulSections: optionalText(10_000),
  weakSections: optionalText(10_000),
  comments: optionalText(20_000),
});

export const calibrationFindingEvaluationSchema = z.object({
  runId: requiredText("прогон", 100),
  criticFindingId: requiredText("finding", 100),
  reviewer: optionalText(120),
  evaluation: z.enum(CALIBRATION_FINDING_EVALUATIONS),
  severityAssessment: z.enum(CALIBRATION_SEVERITY_ASSESSMENTS),
  usefulness: z.enum(CALIBRATION_USEFULNESS),
  reason: optionalText(5000),
  suggestedSeverity: optionalText(40),
  keepRule: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(true),
  changeRule: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(false),
  disableRule: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(false),
  articleTypeDependent: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(false),
});

export const calibrationPreferredVariantSchema = z.object({
  runId: requiredText("прогон", 100),
  calibrationTopicId: requiredText("тема", 100),
  preferredVariantId: optionalText(100),
  secondBestVariantId: optionalText(100),
  rejectedAll: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(false),
  selectionReason: optionalText(5000),
});

export const calibrationRecommendationActionSchema = z.object({
  runId: requiredText("прогон", 100),
  recommendationId: requiredText("рекомендация", 100),
  decision: z.enum([
    "ACCEPTED",
    "REJECTED",
    "APPLIED_TO_TEST",
    "APPLIED_TO_STAGING",
  ]),
  note: optionalText(5000),
});

export const calibrationBulkFindingActionSchema = z.object({
  runId: requiredText("прогон", 100),
  category: requiredText("категория", 120),
  evaluation: z.enum(CALIBRATION_FINDING_EVALUATIONS),
  severityAssessment: z.enum(CALIBRATION_SEVERITY_ASSESSMENTS),
  usefulness: z.enum(CALIBRATION_USEFULNESS),
  reason: optionalText(5000),
});

export const benchmarkRunCreateSchema = z.object({
  name: requiredText("название benchmark", 200),
  description: optionalText(5000),
  topicsRequested: z.coerce.number().int().min(3).max(10).default(10),
  topicsSelected: z.coerce.number().int().min(1).max(10).default(5),
});

export const benchmarkTopicActionSchema = z.object({
  runId: requiredText("benchmark run", 100),
  topicId: requiredText("тема", 100),
  expectedStatus: z.string().trim().max(40),
  selectionStatus: z.enum(["proposed", "selected", "rejected"]).optional(),
  title: optionalText(500),
  reason: optionalText(2000),
});

export const writerEvaluationSchema = z.object({
  runId: requiredText("benchmark run", 100),
  writerVariantId: requiredText("writer variant", 100),
  overallQuality: z.coerce.number().int().min(0).max(5),
  usefulness: z.coerce.number().int().min(0).max(5),
  naturalness: z.coerce.number().int().min(0).max(5),
  specificity: z.coerce.number().int().min(0).max(5),
  practicality: z.coerce.number().int().min(0).max(5),
  water: z.coerce.number().int().min(0).max(5),
  wouldRead: z.preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean()).default(false),
  wouldPublishAfterEditing: z.preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean()).default(false),
  rank: z.coerce.number().int().min(1).max(8).optional(),
  comments: optionalText(10_000),
});

export const goldApproveSchema = z.object({
  runId: requiredText("benchmark run", 100),
  benchmarkTopicId: requiredText("тема benchmark", 100),
  writerVariantId: requiredText("writer variant", 100),
  expectedStatus: z.string().trim().max(40),
  editedMarkdown: optionalText(200_000),
  note: optionalText(5000),
});

export const benchmarkHumanValidationSchema = z.object({
  runId: requiredText("benchmark run", 100),
  criticResultId: optionalText(100),
  criticFindingId: optionalText(100),
  machineDefectId: optionalText(100),
  mutationId: optionalText(100),
  validation: z.enum([
    "CORRECT",
    "PARTIALLY_CORRECT",
    "FALSE_POSITIVE",
    "NOT_SURE",
    "TRUE_MISS",
    "NOT_A_REAL_PROBLEM",
  ]),
  usefulness: z.enum(["USEFUL", "PARTIALLY_USEFUL", "NOISY", "NOT_USEFUL"]).optional(),
  severity: z.enum(["TOO_LOW", "CORRECT", "TOO_HIGH", "SHOULD_NOT_EXIST"]).optional(),
  reason: optionalText(5000),
});

export const modelConfigurationSchema = z.object({
  id: requiredText("model configuration", 100),
  name: requiredText("название модели", 200),
  provider: z.enum(["none", "mock", "heuristic", "openai-compatible", "opencode-go"]),
  modelId: optionalText(200),
  baseUrl: optionalText(500),
  apiKeyEnv: optionalText(120),
  temperature: z.coerce.number().min(0).max(2).default(0.7),
  enabled: z.preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean()).default(true),
});

export const researchImportSchema = z.object({
  researchRunId: requiredText("исследование", 100),
  region: requiredText("регион", 120),
  queries: z
    .array(
      z.object({
        phrase: requiredText("фраза", 300),
        frequency: z.coerce.number().int().min(0).optional(),
        broadFrequency: z.coerce.number().int().min(0).optional(),
        cluster: optionalText(160),
        intent: optionalText(80),
      }),
    )
    .min(1, "Передайте хотя бы один запрос.")
    .max(2000, "За один импорт можно передать не более 2000 запросов."),
});

export type ProjectInput = z.infer<typeof projectSchema>;
export type ResearchRunInput = z.infer<typeof researchRunSchema>;
export type DirectionInput = z.infer<typeof directionSchema>;
export type TopicInput = z.infer<typeof topicSchema>;
export type ArticleSaveInput = z.infer<typeof articleSaveSchema>;
export type PublicationInput = z.infer<typeof publicationSchema>;
export type ResearchImportInput = z.infer<typeof researchImportSchema>;

// --- Мастер настройки проекта, база знаний и каналы ---

export const projectCreateSchema = z.object({
  name: requiredText("название проекта", 120),
  siteUrl: optionalText(500),
  description: optionalText(2000),
  mission: optionalText(2000),
});

export const channelTypes = [
  "site",
  "blog",
  "social_group",
  "telegram",
  "vk",
  "dzen",
  "youtube",
  "other",
] as const;

export const channelStatuses = ["planned", "active", "paused", "archived"] as const;

export const channelSchema = z.object({
  name: requiredText("название канала", 160),
  type: z.enum(channelTypes).default("blog"),
  url: optionalText(1000),
  platform: optionalText(160),
  description: optionalText(5000),
  audience: optionalText(500),
  status: z.enum(channelStatuses).default("planned"),
  priority,
});

export const brandFieldsSchema = z.object({
  siteUrl: z.string().trim().max(1000),
  businessDescription: z.string().trim().max(20_000),
  productsServices: z.string().trim().max(20_000),
  targetAudience: z.string().trim().max(20_000),
  decisionMakers: z.string().trim().max(20_000),
  geography: z.string().trim().max(20_000),
  clientProblems: z.string().trim().max(20_000),
  clientNeeds: z.string().trim().max(20_000),
  advantages: z.string().trim().max(20_000),
  expertiseAreas: z.string().trim().max(20_000),
  realCases: z.string().trim().max(20_000),
  knownCompetitors: z.string().trim().max(20_000),
  desiredTone: z.string().trim().max(20_000),
  visualStyle: z.string().trim().max(20_000),
  forbiddenTopics: z.string().trim().max(20_000),
  primaryCta: z.string().trim().max(20_000),
  cmsUsed: z.string().trim().max(20_000),
  publicationFrequency: z.string().trim().max(20_000),
  approvalWorkflow: z.string().trim().max(20_000),
});

export const brandStepSchema = z
  .object({
    stepId: z.string().trim().min(1, "Не указан шаг мастера."),
    value: z.string().trim().max(20_000, "Слишком длинный ответ."),
  })
  .superRefine((data, ctx) => {
    if (data.stepId === "project-name" && data.value.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: "Название проекта обязательно.",
      });
    }
  });

export const brandProfileSaveSchema = z.object({
  projectName: requiredText("название проекта", 120),
  ...brandFieldsSchema.shape,
});

export type BrandProfileSaveInput = z.infer<typeof brandProfileSaveSchema>;

const importChannelSchema = z.object({
  name: requiredText("название канала", 160),
  type: z.enum(channelTypes).default("blog"),
  url: z.string().trim().max(1000).nullish(),
  platform: z.string().trim().max(160).nullish(),
  description: z.string().trim().max(5000).nullish(),
  audience: z.string().trim().max(500).nullish(),
  status: z.enum(channelStatuses).default("planned"),
  priority: z.coerce.number().int().min(1).max(5).default(3),
});

const importResearchSchema = z.object({
  name: requiredText("название исследования", 160),
  goal: z.string().trim().max(2000).nullish(),
  region: z.string().trim().max(120).default("Россия"),
  status: z.enum(RESEARCH_STATUSES).default("draft"),
  source: z.string().trim().max(120).default("wordstat-browser"),
  notes: z.string().trim().max(5000).nullish(),
  seedQueries: z
    .array(
      z.object({
        query: requiredText("seed-запрос", 300),
        region: z.string().trim().max(120).default("Россия"),
        status: z.string().trim().max(40).default("planned"),
        resultCount: z.coerce.number().int().min(0).nullish(),
      }),
    )
    .default([]),
  clusters: z
    .array(
      z.object({
        name: requiredText("название кластера", 160),
        intent: z.string().trim().max(80).nullish(),
      }),
    )
    .default([]),
  keywords: z
    .array(
      z.object({
        phrase: requiredText("ключевая фраза", 300),
        frequency: z.coerce.number().int().min(0).nullish(),
        broadFrequency: z.coerce.number().int().min(0).nullish(),
        region: z.string().trim().max(120).default("Россия"),
        intent: z.string().trim().max(80).nullish(),
        priority: z.coerce.number().int().min(1).max(5).default(3),
        status: z.string().trim().max(40).default("imported"),
        clusterName: z.string().trim().max(160).nullish(),
      }),
    )
    .default([]),
  pains: z
    .array(
      z.object({
        title: requiredText("боль", 300),
        description: z.string().trim().max(5000).nullish(),
        severity: z.coerce.number().int().min(1).max(5).default(3),
        frequency: z.coerce.number().int().min(0).nullish(),
        status: z.string().trim().max(40).default("confirmed"),
      }),
    )
    .default([]),
  needs: z
    .array(
      z.object({
        title: requiredText("потребность", 300),
        description: z.string().trim().max(5000).nullish(),
        priority: z.coerce.number().int().min(1).max(5).default(3),
        status: z.string().trim().max(40).default("open"),
      }),
    )
    .default([]),
  competitorSolutions: z
    .array(
      z.object({
        title: requiredText("решение конкурента", 300),
        description: z.string().trim().max(5000).nullish(),
        url: z.string().trim().max(1000).nullish(),
        format: z.string().trim().max(80).nullish(),
        effectiveness: z.coerce.number().int().min(1).max(5).nullish(),
        competitorName: requiredText("конкурент", 160),
        painTitle: z.string().trim().max(300).nullish(),
      }),
    )
    .default([]),
  gaps: z
    .array(
      z.object({
        title: requiredText("контент-гэп", 300),
        description: z.string().trim().max(5000).nullish(),
        opportunity: z.string().trim().max(5000).nullish(),
        priority: z.coerce.number().int().min(1).max(5).default(3),
        status: z.string().trim().max(40).default("open"),
        competitorName: z.string().trim().max(160).nullish(),
        keywordPhrase: z.string().trim().max(300).nullish(),
      }),
    )
    .default([]),
});

const importDirectionSchema = z.object({
  name: requiredText("название направления", 160),
  slug: requiredText("slug направления", 100),
  description: z.string().trim().max(3000).nullish(),
  targetAudience: z.string().trim().max(500).nullish(),
  goal: z.string().trim().max(2000).nullish(),
  priority: z.coerce.number().int().min(1).max(5).default(3),
  status: z.string().trim().max(40).default("active"),
});

const importTopicSchema = z.object({
  title: requiredText("название темы", 250),
  slug: requiredText("slug темы", 100),
  angle: z.string().trim().max(2000).nullish(),
  targetQuery: z.string().trim().max(300).nullish(),
  intent: z.string().trim().max(80).nullish(),
  priority: z.coerce.number().int().min(1).max(5).default(3),
  status: z.enum(TOPIC_STATUSES).default("idea"),
  directionSlug: z.string().trim().max(100).nullish(),
  channelName: z.string().trim().max(160).nullish(),
});

const importArticleSchema = z.object({
  title: requiredText("название статьи", 250),
  slug: requiredText("slug статьи", 100),
  excerpt: z.string().trim().max(1000).nullish(),
  markdown: z.string().max(200_000).default(""),
  status: z.enum(ARTICLE_STATUSES).default("idea"),
  author: z.string().trim().max(120).nullish(),
  editor: z.string().trim().max(120).nullish(),
  seoTitle: z.string().trim().max(250).nullish(),
  seoDescription: z.string().trim().max(500).nullish(),
  topicSlug: z.string().trim().max(100).nullish(),
  channelName: z.string().trim().max(160).nullish(),
});

export const knowledgeBundleSchema = z.object({
  format: z.literal("content-factory-knowledge", {
    message: "Это не файл базы знаний Content Factory.",
  }),
  version: z.coerce.number().int().min(1).max(10),
  exportedAt: z.string().trim().max(80).optional(),
  project: z.object({
    name: requiredText("название проекта", 120),
    slug: requiredText("slug проекта", 100),
    description: z.string().trim().max(2000).nullish(),
    mission: z.string().trim().max(2000).nullish(),
    siteUrl: z.string().trim().max(500).nullish(),
    defaultLocale: z.string().trim().max(20).default("ru-RU"),
  }),
  brand: brandFieldsSchema.partial().optional(),
  channels: z.array(importChannelSchema).max(200).default([]),
  research: z.array(importResearchSchema).max(100).default([]),
  directions: z.array(importDirectionSchema).max(200).default([]),
  topics: z.array(importTopicSchema).max(2000).default([]),
  articles: z.array(importArticleSchema).max(5000).default([]),
});

export type ChannelInput = z.infer<typeof channelSchema>;
export type BrandFieldsInput = z.infer<typeof brandFieldsSchema>;
export type KnowledgeBundleInput = z.infer<typeof knowledgeBundleSchema>;

// --- Wordstat: запуски через браузерный skill ---

export const WORDSTAT_DEVICES = ["all", "desktop", "smartphone", "tablet"] as const;
export const WORDSTAT_STATUSES = [
  "draft",
  "running",
  "paused",
  "waiting_manual",
  "stopped",
  "completed",
  "failed",
] as const;
export const WORDSTAT_QUERY_STATUSES = [
  "pending",
  "running",
  "done",
  "failed",
  "skipped",
] as const;
export const WORDSTAT_RESULT_TYPES = [
  "popular",
  "similar",
  "dynamic",
  "region",
  "other",
] as const;
export const WORDSTAT_SOURCES = ["csv", "table", "graph", "regions", "mixed", "browser"] as const;

const checkbox = z.preprocess((value) => value === "on" || value === "true", z.boolean()).default(false);

export const wordstatRunCreateSchema = z.object({
  directionId: optionalId,
  phrases: z.string().trim().max(30_000, "Слишком длинный список фраз.").optional(),
  region: requiredText("регион", 120),
  device: z.enum(WORDSTAT_DEVICES).default("all"),
  includeDynamics: checkbox,
  includeRegions: checkbox,
  collectPhrase: checkbox,
  collectWordForms: checkbox,
  collectExact: checkbox,
  refineTop: z.coerce.number().int().min(0, "Минимум 0.").max(100, "Максимум 100.").default(10),
  maxPhrases: z.coerce
    .number()
    .int()
    .min(1, "Минимум 1 фраза.")
    .max(500, "Максимум 500 фраз за запуск."),
  delaySeconds: z.coerce
    .number()
    .int()
    .min(1, "Минимальная задержка — 1 секунда.")
    .max(60, "Максимальная задержка — 60 секунд."),
  mode: z.literal("visible").default("visible"),
});

export const wordstatManualSchema = z.object({
  reason: z.enum(["auth", "captcha", "other"]),
  instruction: z.string().trim().max(2000).optional(),
});

export const wordstatResultSchema = z.object({
  phrase: requiredText("фраза", 300),
  frequency: z.coerce.number().int().min(0).nullish(),
  resultType: z.enum(WORDSTAT_RESULT_TYPES).default("popular"),
  region: z.string().trim().max(120).optional(),
  device: z.enum(WORDSTAT_DEVICES).optional(),
  period: z.string().trim().max(120).nullish(),
  source: z.enum(WORDSTAT_SOURCES).default("browser"),
  evidencePath: z.string().trim().max(1000).nullish(),
  metadata: z.string().trim().max(5000).nullish(),
});

export const wordstatCompleteSchema = z.object({
  status: z.enum(["done", "failed", "skipped"]),
  frequency: z.coerce.number().int().min(0).nullish(),
  period: z.string().trim().max(120).nullish(),
  source: z.enum(WORDSTAT_SOURCES).default("browser"),
  evidencePath: z.string().trim().max(1000).nullish(),
  screenshotPath: z.string().trim().max(1000).nullish(),
  error: z.string().trim().max(5000).nullish(),
  results: z.array(wordstatResultSchema).max(5000).default([]),
});

export type WordstatRunCreateInput = z.infer<typeof wordstatRunCreateSchema>;
export type WordstatCompleteInput = z.infer<typeof wordstatCompleteSchema>;

// --- Комплексное исследование ---

export const COMPREHENSIVE_EVIDENCE_LEVELS = [
  "FOUND",
  "INFERRED",
  "EXPERT",
  "UNKNOWN",
] as const;

const findingLimit = z.coerce
  .number()
  .int()
  .min(1, "Лимит блока: минимум 1 находка.")
  .max(200, "Лимит блока: максимум 200 находок.");

export const comprehensiveResearchCreateSchema = z.object({
  productService: requiredText("продукт или услугу", 500),
  targetAudience: requiredText("целевую аудиторию", 3000),
  region: requiredText("регион", 160),
  seedQueries: z.string().trim().max(30_000).optional(),
  competitors: z.string().trim().max(20_000).optional(),
  depth: z.enum(["quick", "standard", "deep"]).default("standard"),
  maxResults: z.coerce
    .number()
    .int()
    .min(10, "Минимум 10 результатов.")
    .max(1000, "Максимум 1000 результатов.")
    .default(120),
  limit_wordstat: findingLimit.default(20),
  limit_serp: findingLimit.default(15),
  limit_competitors: findingLimit.default(15),
  limit_pains: findingLimit.default(12),
  limit_needs: findingLimit.default(12),
  limit_solutions: findingLimit.default(15),
  limit_gaps: findingLimit.default(12),
});

export const comprehensiveFindingSchema = z.object({
  category: z.string().trim().max(120).default("general"),
  title: requiredText("название находки", 300),
  summary: optionalText(10_000),
  payload: z.record(z.string(), z.unknown()).default({}),
  evidenceLevel: z.enum(COMPREHENSIVE_EVIDENCE_LEVELS).default("UNKNOWN"),
  sourceUrl: optionalText(2000),
  confidence: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.enum(["high", "medium", "low"]).optional(),
  ),
});

export const comprehensiveBlockCompleteSchema = z.object({
  summary: optionalText(20_000),
  payload: z.record(z.string(), z.unknown()).optional(),
  findings: z.array(comprehensiveFindingSchema).max(500).default([]),
  truncated: z.boolean().default(false),
});

export type ComprehensiveFindingInput = z.infer<typeof comprehensiveFindingSchema>;

// --- Матрица возможностей ---

export const opportunityDirectionSchema = z.object({
  painId: requiredText("боль", 100),
  name: requiredText("название направления", 160),
  description: optionalText(3000),
  goal: optionalText(2000),
  priority,
});

export const opportunityTopicSchema = z.object({
  painId: requiredText("боль", 100),
  title: requiredText("название темы", 250),
  directionId: optionalId,
  channelId: optionalId,
  priority,
});

export const opportunitySplitSchema = z.object({
  painId: requiredText("боль", 100),
  title: requiredText("название новой боли", 300),
  context: optionalText(5000),
  consequences: optionalText(5000),
  possibleMaterial: optionalText(500),
});

export const opportunityExcludeSchema = z.object({
  painId: requiredText("боль", 100),
  excluded: z.preprocess((value) => value === "1" || value === "true", z.boolean()).default(true),
  reason: optionalText(1000),
});

export const opportunityResearchSchema = z.object({
  painId: requiredText("боль", 100),
  note: optionalText(2000),
});

export const opportunityCommentSchema = z.object({
  painId: requiredText("боль", 100),
  comment: requiredText("комментарий", 10_000),
});

export const opportunityCardSchema = z.object({
  painId: requiredText("боль", 100),
  expertise: optionalText(5000),
  possibleMaterial: optionalText(1000),
  possibleOffer: optionalText(1000),
  openQuestions: optionalText(5000),
});

// --- Мультиканальная публикация: VK POST (MOCK/EXPORT) ---

export const channelVariantCreateSchema = z.object({
  articleId: requiredText("статья", 100),
  articleVersionId: requiredText("версия статьи", 100),
  channelId: requiredText("канал", 100),
  title: optionalText(500),
  body: optionalText(50_000),
  excerpt: optionalText(2000),
  cta: optionalText(500),
  hashtagsJson: optionalText(5000),
});

export const channelVariantUpdateSchema = z.object({
  variantId: requiredText("вариант", 100),
  expectedStatus: optionalText(40),
  expectedVersion: z.coerce.number().int().min(1).optional(),
  title: optionalText(500),
  body: optionalText(50_000),
  excerpt: optionalText(2000),
  cta: optionalText(500),
  hashtagsJson: optionalText(5000),
});

export const channelVariantTransitionSchema = z.object({
  variantId: requiredText("вариант", 100),
  expectedStatus: optionalText(40),
  expectedVersion: z.coerce.number().int().min(1).optional(),
  toStatus: z.enum(CHANNEL_VARIANT_STATUSES),
  note: optionalText(1000),
});

export const channelVariantMockPublishSchema = z.object({
  variantId: requiredText("вариант", 100),
  expectedStatus: optionalText(40),
  expectedVersion: z.coerce.number().int().min(1).optional(),
  confirmation: optionalText(500),
  mode: z.enum(["success", "transient", "permanent", "rate_limit"]).default("success"),
});

export const channelVariantExportSchema = z.object({
  variantId: requiredText("вариант", 100),
  expectedStatus: optionalText(40),
  expectedVersion: z.coerce.number().int().min(1).optional(),
  confirmation: optionalText(500),
});

export const channelVariantStatusSyncSchema = z.object({
  variantId: requiredText("вариант", 100),
  expectedStatus: optionalText(40),
  expectedVersion: z.coerce.number().int().min(1).optional(),
});

export const publicationPolicySchema = z.object({
  environment: z.enum(ENVIRONMENTS),
  defaultMode: z.enum(PUBLICATION_MODES),
  autopublishAllowed: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(false),
  requireHumanApproval: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(true),
  requiredReviewProfile: optionalText(160),
  requireFactCheck: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(false),
  requireContentCritic: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(false),
  requireImageRights: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(true),
  blockUnknownImageRights: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(true),
  blockHighRiskContent: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(true),
  maxPublicationsPerDay: z.coerce.number().int().min(0).max(1000),
  maxPublicationsPerChannelPerDay: z.coerce.number().int().min(0).max(1000),
  allowedTimeWindowsJson: optionalText(2000),
  minimumIntervalMinutes: z.coerce.number().int().min(0).max(10080),
});

export const channelPublicationOverrideSchema = z.object({
  channelId: requiredText("канал", 100),
  publicationModeOverride: optionalText(40),
  autopublishAllowedOverride: z
    .preprocess(
      (value) => (value === "" || value === null || value === undefined ? undefined : value),
      z.preprocess(
        (value) => value === "on" || value === "true" || value === "1",
        z.boolean().optional(),
      ),
    )
    .optional(),
  requireHumanApprovalOverride: z
    .preprocess(
      (value) => (value === "" || value === null || value === undefined ? undefined : value),
      z.preprocess(
        (value) => value === "on" || value === "true" || value === "1",
        z.boolean().optional(),
      ),
    )
    .optional(),
  reviewProfileOverride: optionalText(160),
  requireFactCheckOverride: optionalSwitch,
  requireContentCriticOverride: optionalSwitch,
  requireImageRightsOverride: optionalSwitch,
  maxPublicationsPerDayOverride: optionalPositiveInt,
  allowedTimeWindowsOverrideJson: optionalText(2000),
  minimumIntervalMinutesOverride: optionalPositiveInt,
});

export const imageRightsManifestSchema = z.object({
  imageAssetId: requiredText("изображение", 100),
  expectedVersion: z.coerce.number().int().min(1).optional(),
  sourceUrl: optionalText(2000),
  originalSourceUrl: optionalText(2000),
  sourceType: optionalText(80),
  author: optionalText(200),
  license: optionalText(160),
  licenseUrl: optionalText(2000),
  commercialUseAllowed: optionalSwitch,
  derivativesAllowed: optionalSwitch,
  attributionRequired: optionalSwitch,
  attributionText: optionalText(2000),
  watermarkDetected: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(false),
  logoDetected: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(false),
  personalDataRisk: z
    .preprocess((value) => value === "on" || value === "true" || value === "1", z.boolean())
    .default(false),
  rightsStatus: z.enum(IMAGE_RIGHTS_STATUSES).default("UNKNOWN"),
  notes: optionalText(3000),
});
