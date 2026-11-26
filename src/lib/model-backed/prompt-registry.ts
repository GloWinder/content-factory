import { createHash } from "node:crypto";
import { z } from "zod";

export const MODEL_BACKED_TASK_TYPES = {
  FACTORY_TITLES: "FACTORY_TITLES",
  FACTORY_CONCEPTS: "FACTORY_CONCEPTS",
  FACTORY_BRIEF: "FACTORY_BRIEF",
  FACTORY_ARTICLE: "FACTORY_ARTICLE",
} as const;

export type ModelBackedTaskType = (typeof MODEL_BACKED_TASK_TYPES)[keyof typeof MODEL_BACKED_TASK_TYPES];

function normalizeListItem(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const parts = Object.values(value as Record<string, unknown>)
      .map((item) => (typeof item === "string" ? item.trim() : typeof item === "number" ? String(item) : null))
      .filter((item): item is string => Boolean(item));
    if (parts.length) return parts.join(": ");
  }
  return String(value ?? "").trim();
}

function stringList(min: number, max: number, itemMax = 8000) {
  return z.preprocess(
    (value) => typeof value === "string"
      ? value.split(/\r?\n|;+/).map((item) => item.trim()).filter(Boolean)
      : Array.isArray(value)
        ? value.map(normalizeListItem).filter(Boolean)
        : value,
    z.array(z.string().trim().min(1).max(itemMax)).min(min).max(max),
  );
}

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
    title: z.string().trim().min(5).max(160),
    angle: z.string().trim().min(5).max(240),
    format: z.string().trim().min(3).max(160),
    opening: z.string().trim().min(5).max(300),
    structure: stringList(1, 8),
    retentionStrategy: z.string().trim().min(5).max(240),
    readerPromise: z.string().trim().min(5).max(240),
    competitorDifference: z.string().trim().min(5).max(240),
    contentGapCovered: z.string().trim().min(5).max(240),
    cta: z.string().trim().min(3).max(160),
  })).min(3).max(5),
});

const briefSchema = z.object({
  title: z.string().trim().min(8).max(240),
  outline: stringList(1, 10),
  expectedResult: z.string().trim().min(8).max(600),
  uniqueAngle: z.string().trim().min(8).max(600),
  cta: z.string().trim().min(3).max(300),
  requiredClaims: stringList(1, 8),
  forbiddenClaims: stringList(1, 8),
});

const articleSchema = z.object({
  sections: z.array(z.object({
    heading: z.string().trim().max(160).nullish().transform((value) => value ?? ""),
    paragraphs: stringList(1, 12, 8000),
  })).min(2).max(12),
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
    buildUser: (variables) => `Предложи ровно 3 содержательно разные концепции статьи. Формулировки краткие.\n${variablesBlock(variables)}`,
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

export type PromptValidationDiagnostic = {
  errorType: "ok" | "malformed_json" | "schema_mismatch" | "empty_content";
  rootType: string;
  topLevelKeys: string[];
  arrayLengths: Record<string, number>;
  failingPaths: Array<{ path: string; code: string; expected?: string; received?: string; message: string }>;
  contentLength: number;
  finishReason: string | null;
  truncation: boolean;
  errorSummary: string | null;
};

function collectArrayLengths(value: unknown, path = "", depth = 0, result: Record<string, number> = {}) {
  if (depth > 2) return result;
  if (Array.isArray(value)) {
    result[path || "root"] = value.length;
    value.forEach((item, index) => collectArrayLengths(item, `${path}[${index}]`, depth + 1, result));
  } else if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      collectArrayLengths(nested, path ? `${path}.${key}` : key, depth, result);
    }
  }
  return result;
}

export function diagnosePromptResponse<T extends ModelBackedTaskType>(
  taskType: T,
  content: string | null,
  finishReason: string | null = null,
): PromptValidationDiagnostic {
  const contentLength = content?.length ?? 0;
  if (!content || !content.trim()) {
    return {
      errorType: "empty_content",
      rootType: "null",
      topLevelKeys: [],
      arrayLengths: {},
      failingPaths: [],
      contentLength,
      finishReason,
      truncation: false,
      errorSummary: "Model API вернул пустой content.",
    };
  }
  let parsed: unknown;
  try {
    const clean = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    parsed = JSON.parse(clean) as unknown;
  } catch (error) {
    return {
      errorType: "malformed_json",
      rootType: "string",
      topLevelKeys: [],
      arrayLengths: {},
      failingPaths: [{ path: "root", code: "invalid_json", message: error instanceof Error ? error.message.slice(0, 300) : "JSON parse error" }],
      contentLength,
      finishReason,
      truncation: finishReason !== null && finishReason !== "stop",
      errorSummary: "Model API вернул синтаксически повреждённый JSON.",
    };
  }
  const topLevelKeys = Array.isArray(parsed) ? [`length:${parsed.length}`] : parsed && typeof parsed === "object" ? Object.keys(parsed as object) : [];
  const arrayLengths = collectArrayLengths(parsed);
  try {
    PROMPT_REGISTRY[taskType].schema.parse(parsed);
    return {
      errorType: "ok",
      rootType: Array.isArray(parsed) ? "array" : typeof parsed,
      topLevelKeys,
      arrayLengths,
      failingPaths: [],
      contentLength,
      finishReason,
      truncation: finishReason !== null && finishReason !== "stop",
      errorSummary: null,
    };
  } catch (error) {
    const issues = error instanceof z.ZodError ? error.issues : [];
    return {
      errorType: "schema_mismatch",
      rootType: Array.isArray(parsed) ? "array" : typeof parsed,
      topLevelKeys,
      arrayLengths,
      failingPaths: issues.map((issue) => ({
        path: issue.path.join(".") || "root",
        code: issue.code,
        expected: "expected" in issue ? String(issue.expected) : undefined,
        received: "received" in issue ? String(issue.received) : undefined,
        message: issue.message,
      })),
      contentLength,
      finishReason,
      truncation: finishReason !== null && finishReason !== "stop",
      errorSummary: issues.length
        ? `Schema mismatch: ${issues.map((issue) => `${issue.path.join(".") || "root"} (${issue.code})`).join("; ")}`
        : "Ответ модели не прошёл валидацию Prompt Registry.",
    };
  }
}

export function repairJsonSyntax(value: string) {
  // Только безопасная нормализация синтаксиса: убираем trailing commas.
  // Семантика, поля, enum и границы массивов по-прежнему проверяются Zod.
  return value.replace(/,\s*([}\]])/g, "$1");
}

export function parsePromptResponse<T extends ModelBackedTaskType>(
  taskType: T,
  content: string,
): z.infer<(typeof PROMPT_REGISTRY)[T]["schema"]> {
  const clean = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  const parsed = JSON.parse(repairJsonSyntax(clean)) as unknown;
  return PROMPT_REGISTRY[taskType].schema.parse(parsed) as z.infer<(typeof PROMPT_REGISTRY)[T]["schema"]>;
}
