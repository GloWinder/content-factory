import { createHash } from "node:crypto";
import { z } from "zod";

export const MODEL_BACKED_TASK_TYPES = {
  FACTORY_TITLES: "FACTORY_TITLES",
  FACTORY_CONCEPTS: "FACTORY_CONCEPTS",
  FACTORY_BRIEF: "FACTORY_BRIEF",
  FACTORY_ARTICLE: "FACTORY_ARTICLE",
} as const;

export type ModelBackedTaskType = (typeof MODEL_BACKED_TASK_TYPES)[keyof typeof MODEL_BACKED_TASK_TYPES];

const titlesSchema = z.object({
  titles: z.array(z.object({
    text: z.string().trim().min(8).max(160),
    titleType: z.string().trim().min(2).max(60),
    readerPromise: z.string().trim().min(3).max(300),
    appeal: z.string().trim().min(3).max(300),
    explanation: z.string().trim().min(3).max(600),
  })).min(3).max(10),
});

const conceptsSchema = z.object({
  concepts: z.array(z.object({
    title: z.string().trim().min(8).max(240),
    angle: z.string().trim().min(8).max(400),
    format: z.string().trim().min(3).max(80),
    opening: z.string().trim().min(8).max(600),
    structure: z.array(z.string().trim().min(3).max(200)).min(2).max(8),
    retentionStrategy: z.string().trim().min(8).max(400),
    readerPromise: z.string().trim().min(8).max(400),
    competitorDifference: z.string().trim().min(8).max(400),
    contentGapCovered: z.string().trim().min(8).max(400),
    cta: z.string().trim().min(3).max(200),
  })).min(3).max(5),
});

const briefSchema = z.object({
  title: z.string().trim().min(8).max(240),
  outline: z.array(z.string().trim().min(3).max(240)).min(2).max(10),
  expectedResult: z.string().trim().min(8).max(600),
  uniqueAngle: z.string().trim().min(8).max(600),
  cta: z.string().trim().min(3).max(300),
  requiredClaims: z.array(z.string().trim().min(3).max(300)).min(1).max(8),
  forbiddenClaims: z.array(z.string().trim().min(3).max(300)).min(1).max(8),
});

const articleSchema = z.object({
  sections: z.array(z.object({
    heading: z.string().trim().min(3).max(160),
    paragraphs: z.array(z.string().trim().min(40).max(8000)).min(1).max(12),
  })).min(3).max(12),
});

type PromptEntry = {
  id: string;
  version: string;
  taskType: ModelBackedTaskType;
  system: string;
  buildUser: (variables: Record<string, string>) => string;
  schema: z.ZodType;
};

const FACTORY_RULES = [
  "Отвечай строго валидным JSON без пояснений вне JSON.",
  "Не выдумывай факты, частотности, цитаты и источники.",
  "Если данных недостаточно, прямо укажи неизвестное в тексте поля.",
  "Не обещай гарантированный результат и не используй отклоняющиеся формулировки.",
  "Учитывай аудиторию, канал и цель; текст — на русском языке.",
].join(" ");

function variablesBlock(variables: Record<string, string>) {
  return Object.entries(variables)
    .map(([key, value]) => `${key}: ${String(value).slice(0, 6000)}`)
    .join("\n");
}

export const PROMPT_REGISTRY: Record<ModelBackedTaskType, PromptEntry> = {
  [MODEL_BACKED_TASK_TYPES.FACTORY_TITLES]: {
    id: "factory.titles",
    version: "v1",
    taskType: MODEL_BACKED_TASK_TYPES.FACTORY_TITLES,
    system: `Ты редактор заголовков. ${FACTORY_RULES} Верни {"titles":[{"text","titleType","readerPromise","appeal","explanation"}]}.`,
    buildUser: (variables) => `Подбери 5 разных по типу честных заголовков.\n${variablesBlock(variables)}`,
    schema: titlesSchema,
  },
  [MODEL_BACKED_TASK_TYPES.FACTORY_CONCEPTS]: {
    id: "factory.concepts",
    version: "v1",
    taskType: MODEL_BACKED_TASK_TYPES.FACTORY_CONCEPTS,
    system: `Ты контент-стратег. ${FACTORY_RULES} Верни {"concepts":[{"title","angle","format","opening","structure","retentionStrategy","readerPromise","competitorDifference","contentGapCovered","cta"}]}.`,
    buildUser: (variables) => `Предложи 4 содержательно разные концепции статьи.\n${variablesBlock(variables)}`,
    schema: conceptsSchema,
  },
  [MODEL_BACKED_TASK_TYPES.FACTORY_BRIEF]: {
    id: "factory.brief",
    version: "v1",
    taskType: MODEL_BACKED_TASK_TYPES.FACTORY_BRIEF,
    system: `Ты автор ТЗ. ${FACTORY_RULES} Верни {"title","outline","expectedResult","uniqueAngle","cta","requiredClaims","forbiddenClaims"}.`,
    buildUser: (variables) => `Подготовь ТЗ для одного конкретного варианта статьи.\n${variablesBlock(variables)}`,
    schema: briefSchema,
  },
  [MODEL_BACKED_TASK_TYPES.FACTORY_ARTICLE]: {
    id: "factory.article",
    version: "v1",
    taskType: MODEL_BACKED_TASK_TYPES.FACTORY_ARTICLE,
    system: `Ты автор практических статей. ${FACTORY_RULES} Верни {"sections":[{"heading","paragraphs"}]}. Первая секция — без заголовка уровня H1; всего 4–7 секций.`,
    buildUser: (variables) => `Напиши черновик статьи по утверждённому ТЗ.\n${variablesBlock(variables)}`,
    schema: articleSchema,
  },
};

export function promptHash(taskType: ModelBackedTaskType) {
  const entry = PROMPT_REGISTRY[taskType];
  return createHash("sha256").update(`${entry.id}@${entry.version}\n${entry.system}`).digest("hex");
}

export function parsePromptResponse<T extends ModelBackedTaskType>(
  taskType: T,
  content: string,
): z.infer<(typeof PROMPT_REGISTRY)[T]["schema"]> {
  const parsed = JSON.parse(content) as unknown;
  return PROMPT_REGISTRY[taskType].schema.parse(parsed) as z.infer<(typeof PROMPT_REGISTRY)[T]["schema"]>;
}
