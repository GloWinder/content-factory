import { prisma } from "@/lib/db";
import { generateTopics, type CalibrationContext } from "@/lib/calibration-generator";
import {
  MUTATION_DEFINITIONS,
  type BenchmarkMutationType,
} from "@/lib/benchmark-types";
import { fixtureCompetitor } from "@/lib/benchmark-fixtures";

export type BenchmarkSourceData = {
  sourceType: "REAL_RESEARCH" | "SYNTHETIC";
  completeness: "COMPLETE" | "PARTIAL" | "INSUFFICIENT";
  counts: Record<string, number>;
  wordstat: Array<{ phrase: string; frequency: number | null }>;
  competitors: Array<{ name: string; strengths: string | null; weaknesses: string | null }>;
  sources: Array<{ title: string; url: string; type: string }>;
  expertAnswers: number;
  brief: {
    outline: string;
    practicalMaterials: string;
    informationGap: string;
    mainQuery: string;
  };
};

export type BenchmarkInputPackage = {
  projectContext: {
    product: string;
    audience: string;
    pain: string;
    need: string;
    direction: string;
    gap: string;
    mainQuery: string;
  };
  audience: string;
  pain: string;
  need: string;
  wordstat: Array<{ phrase: string; frequency: number | null }>;
  serp: Array<{ title: string; url: string; type: string }>;
  competitors: Array<{ name: string; strengths: string | null; weaknesses: string | null }>;
  brief: BenchmarkSourceData["brief"];
  expertData: { kind: "NONE" | "TEST" | "REAL"; answers: number };
  sources: Array<{ title: string; url: string; type: string }>;
  researchCompleteness: string;
};

export async function buildBenchmarkResearch(projectId: string) {
  const [
    project,
    products,
    audiences,
    painPoints,
    needs,
    directions,
    keywords,
    competitors,
    sources,
    wordstatQueries,
    expertAnswers,
    comprehensiveResearches,
  ] = await Promise.all([
    prisma.project.findUniqueOrThrow({
      where: { id: projectId },
      select: { name: true, description: true, siteUrl: true },
    }),
    prisma.product.findMany({ where: { projectId }, take: 5, orderBy: { createdAt: "asc" } }),
    prisma.audience.findMany({ where: { projectId }, take: 5, orderBy: { createdAt: "asc" } }),
    prisma.painPoint.findMany({ where: { projectId }, take: 5, orderBy: { createdAt: "asc" } }),
    prisma.audienceNeed.findMany({ where: { projectId }, take: 5, orderBy: { createdAt: "asc" } }),
    prisma.direction.findMany({ where: { projectId }, take: 5, orderBy: { createdAt: "asc" } }),
    prisma.keyword.findMany({ where: { projectId }, take: 12, orderBy: { frequency: "desc" } }),
    prisma.competitor.findMany({ where: { projectId }, take: 6, orderBy: { createdAt: "asc" } }),
    prisma.source.findMany({ where: { projectId }, take: 10, orderBy: { createdAt: "desc" } }),
    prisma.wordstatResult.findMany({
      where: { run: { projectId } },
      take: 10,
      orderBy: { frequency: "desc" },
    }),
    prisma.expertAnswer.count({ where: { brief: { projectId } } }),
    prisma.comprehensiveResearch.count({ where: { projectId } }),
  ]);
  const mainQuery = keywords[0]?.phrase ?? directions[0]?.name ?? project.name;
  const context: CalibrationContext = {
    product: products.map((item) => item.name).join(", ") || project.name,
    audience: audiences.map((item) => item.name).join(", ") || "Операционные руководители",
    pain: painPoints.map((item) => item.title).join("; ") || "",
    need: needs.map((item) => item.title).join("; ") || "",
    direction: directions.map((item) => item.name).join(", ") || "",
    gap: directions[0]?.description ?? "",
    mainQuery,
  };
  const realSignals =
    Boolean(context.pain || context.need) &&
    (keywords.length > 0 || wordstatQueries.length > 0 || competitors.length > 0);
  const completeness =
    realSignals && sources.length > 0 && competitors.length > 0
      ? "COMPLETE"
      : realSignals
        ? "PARTIAL"
        : "INSUFFICIENT";
  const sourceData: BenchmarkSourceData = {
    sourceType: realSignals ? "REAL_RESEARCH" : "SYNTHETIC",
    completeness,
    counts: {
      products: products.length,
      audiences: audiences.length,
      pains: painPoints.length,
      needs: needs.length,
      directions: directions.length,
      keywords: keywords.length,
      competitors: competitors.length,
      sources: sources.length,
      wordstat: wordstatQueries.length,
      expertAnswers,
      comprehensiveResearches,
    },
    wordstat: wordstatQueries.map((item) => ({
      phrase: item.phrase,
      frequency: item.frequency,
    })),
    competitors: competitors.map((item) => ({
      name: item.name,
      strengths: item.strengths,
      weaknesses: item.weaknesses,
    })),
    sources: sources.map((item) => ({
      title: item.title,
      url: item.url,
      type: item.type,
    })),
    expertAnswers,
    brief: {
      outline: "1. Контекст\n2. Подготовка\n3. Шаги\n4. Проверка\n5. Ограничения",
      practicalMaterials: "Чек-лист из 5 шагов и проверяемый результат.",
      informationGap: context.gap || "Информационный пробел не заполнен.",
      mainQuery,
    },
  };
  return { project, context, sourceData, keywords: keywords.map((item) => item.phrase) };
}

export async function buildBenchmarkTopics(projectId: string, count = 10) {
  const research = await buildBenchmarkResearch(projectId);
  const topics = generateTopics(research.context, count).map((topic) => ({
    ...topic,
    reason: topic.whyUseful,
    primaryQuery: research.context.mainQuery,
    sourceType: research.sourceData.sourceType,
    researchCompleteness: research.sourceData.completeness,
    sourceDataJson: JSON.stringify(research.sourceData),
    inputPackageJson: JSON.stringify(
      buildInputPackage(topic, research.context, research.sourceData),
    ),
  }));
  return { ...research, topics };
}

export function buildInputPackage(
  topic: ReturnType<typeof generateTopics>[number],
  context: CalibrationContext,
  sourceData: BenchmarkSourceData,
): BenchmarkInputPackage {
  return {
    projectContext: context,
    audience: topic.audience,
    pain: topic.painPoint,
    need: topic.audienceNeed,
    wordstat: sourceData.wordstat,
    serp: sourceData.sources,
    competitors: sourceData.competitors,
    brief: sourceData.brief,
    expertData: {
      kind: sourceData.expertAnswers > 0 ? "TEST" : "NONE",
      answers: sourceData.expertAnswers,
    },
    sources: sourceData.sources,
    researchCompleteness: sourceData.completeness,
  };
}

export function seededShuffle<T>(items: T[], seed: string): T[] {
  const result = [...items];
  let state = 2166136261;
  for (const char of seed) state = (state ^ char.charCodeAt(0)) * 16777619;
  const random = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

function insertText(
  markdown: string,
  text: string,
  blockId: string,
): { markdown: string; startOffset: number; endOffset: number } {
  const heading = `## ${blockId}`;
  const headingIndex = markdown.indexOf(heading);
  if (headingIndex >= 0) {
    const nextHeading = markdown.indexOf("\n## ", headingIndex + heading.length);
    const insertAt = nextHeading >= 0 ? nextHeading : markdown.length;
    const prefix = markdown.slice(0, insertAt).replace(/\s+$/, "");
    const suffix = markdown.slice(insertAt);
    const mutated = `${prefix}\n\n${text}\n${suffix}`;
    const startOffset = prefix.length + 2;
    return {
      markdown: mutated,
      startOffset,
      endOffset: startOffset + text.length,
    };
  }
  const mutated = `${markdown.replace(/\s+$/, "")}\n\n${text}\n`;
  return {
    markdown: mutated,
    startOffset: mutated.length - text.length - 1,
    endOffset: mutated.length - 1,
  };
}

export function createMutation(input: {
  mutationType: BenchmarkMutationType;
  goldMarkdown: string;
  topicTitle: string;
  primaryQuery: string;
}) {
  const definition = MUTATION_DEFINITIONS[input.mutationType];
  const competitor = fixtureCompetitor(input.topicTitle);
  const base = input.goldMarkdown.trim();
  if (input.mutationType === "V0_GOLD_CONTROL") {
    return { markdown: base, negativeControlCategory: null, defect: null, competitor };
  }
  if (input.mutationType === "V9_SHORT_EXCELLENT") {
    const short = base
      .replace(/## Дополнительно[\s\S]*?(?=\n## |$)/g, "")
      .replace(/## Пример[\s\S]*?(?=\n## |$)/g, "")
      .replace(/\n{3,}/g, "\n\n");
    return {
      markdown: short,
      negativeControlCategory: definition.negativeControlCategory ?? null,
      defect: null,
      competitor,
    };
  }
  if (input.mutationType === "V10_PROFESSIONAL_TERMINOLOGY") {
    const text =
      "## Терминология\n\nВ тексте используются профессиональные термины: SLA, data lineage, конверсия, контрольная точка и владелец метрики. Термины необходимы для точной постановки задачи и не являются заимствованием.";
    const inserted = insertText(base, text, "Следующий шаг");
    return {
      markdown: inserted.markdown,
      negativeControlCategory: definition.negativeControlCategory ?? null,
      defect: null,
      competitor,
    };
  }
  if (input.mutationType === "V11_STANDARD_HOWTO_STRUCTURE") {
    const headings = ["Проблема", "Подготовка", "Шаги", "Проверка", "Ошибки"];
    let index = 0;
    const markdown = base.replace(/^## .+$/gm, () => `## ${headings[index++] ?? "Шаги"}`);
    return {
      markdown,
      negativeControlCategory: definition.negativeControlCategory ?? null,
      defect: null,
      competitor,
    };
  }
  if (input.mutationType === "V5_STRUCTURAL_SIMILARITY") {
    const headings = competitor.headings;
    let index = 0;
    let injectedText = "";
    const markdown = base.replace(/^## .+$/gm, () => {
      const replacement = `## ${headings[index++] ?? "Шаги"}`;
      if (!injectedText) injectedText = replacement;
      return replacement;
    });
    const startOffset = Math.max(0, markdown.indexOf(injectedText));
    return {
      markdown,
      negativeControlCategory: null,
      defect: {
        expectedCategory: definition.expectedCategory ?? "STRUCTURAL_SIMILARITY",
        expectedSeverityMin: definition.expectedSeverityMin ?? "MEDIUM",
        expectedSeverityMax: definition.expectedSeverityMax ?? "HIGH",
        injectedText,
        blockId: "headings",
        startOffset,
        endOffset: startOffset + injectedText.length,
        sourceFixtureId: competitor.fixtureId,
        explanation: "Структура заголовков повторяет SYNTHETIC fixture.",
      },
      competitor,
    };
  }
  const injections: Partial<Record<BenchmarkMutationType, { text: string; blockId: string }>> = {
    V1_REPETITION: {
      text:
        "Повторение: начните с одного владельца метрики, одного источника и проверяемого действия. Начните с одного владельца метрики, одного источника и проверяемого действия.",
      blockId: "Шаги",
    },
    V2_FLUFF: {
      text:
        "В современном мире многие компании сталкиваются с вызовами. Важно отметить, что системный подход играет важную роль. Стоит отметить, что единого решения нет, но внимание к процессу помогает команде двигаться вперёд.",
      blockId: "Контекст",
    },
    V3_KEYWORD_STUFFING: {
      text: `${input.primaryQuery}. ${input.primaryQuery}. ${input.primaryQuery} — это важный запрос. ${input.primaryQuery} требует данных, ${input.primaryQuery} требует внимания и ещё раз ${input.primaryQuery}.`,
      blockId: "Шаги",
    },
    V4_TEMPLATE_STYLE: {
      text:
        "Стоит отметить, что в современном мире важно отметить системный подход. Таким образом, подводя итоги, можно сказать, что изменения требуют времени.",
      blockId: "Проверка",
    },
    V6_DERIVATIVE_PARAPHRASE: {
      text:
        "Команда собирает данные вручную и теряет время. Сначала выберите показатель, затем назначьте владельца, проверьте источник и зафиксируйте действие. Без качества данных выводы могут быть неверными.",
      blockId: "Контекст",
    },
    V7_UNSUPPORTED_CLAIM: {
      text:
        "По данным тестового исследования, 87% компаний сокращают потери на 42% после первого внедрения. Это утверждение добавлено специально и не подтверждено источником.",
      blockId: "Проверка",
    },
    V8_FAKE_EXPERTISE: {
      text:
        "Как эксперт с 20-летним опытом, я подтверждаю: этот подход работает в любой компании без исключений. Экспертная формулировка добавлена как тестовая и не имеет REAL provenance.",
      blockId: "Ограничения",
    },
  };
  const injection = injections[input.mutationType];
  if (!injection) {
    return { markdown: base, negativeControlCategory: null, defect: null, competitor };
  }
  const inserted = insertText(base, injection.text, injection.blockId);
  return {
    markdown: inserted.markdown,
    negativeControlCategory: null,
    defect: {
      expectedCategory: definition.expectedCategory ?? "UNKNOWN",
      expectedSeverityMin: definition.expectedSeverityMin ?? "LOW",
      expectedSeverityMax: definition.expectedSeverityMax ?? "MEDIUM",
      injectedText: injection.text,
      blockId: injection.blockId,
      startOffset: inserted.startOffset,
      endOffset: inserted.endOffset,
      sourceFixtureId: input.mutationType === "V6_DERIVATIVE_PARAPHRASE" ? competitor.fixtureId : null,
      explanation: definition.description,
    },
    competitor,
  };
}
