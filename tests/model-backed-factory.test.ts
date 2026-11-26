import { afterEach, describe, expect, it } from "vitest";
import {
  isModelBackedOptInEnabled,
  normalizeGenerationMode,
} from "@/lib/model-backed/generation-service";
import { costStatusOf, type ModelUsage } from "@/lib/model-backed/model-client";
import {
  MODEL_BACKED_TASK_TYPES,
  PROMPT_REGISTRY,
  parsePromptResponse,
  promptHash,
} from "@/lib/model-backed/prompt-registry";
import {
  toArticleConcepts,
  toArticleDraft,
  toFactoryBriefSnapshot,
  toFactoryTitles,
} from "@/lib/model-backed/factory-adapters";
import { buildFactoryBrief } from "@/lib/smart-content-factory";
import { roleForTaskType } from "@/lib/model-routing-types";

const emptyUsage: ModelUsage = {
  inputTokens: null, cachedInputTokens: null, outputTokens: null, reasoningTokens: null,
  totalTokens: null, listCost: null, allowanceCost: null, billingSource: null,
};

afterEach(() => {
  delete process.env.CONTENT_FACTORY_MODEL_BACKED_ENABLED;
});

describe("MODEL_BACKED configuration boundary", () => {
  it("defaults to fixture mode and never enables real calls implicitly", () => {
    delete process.env.CONTENT_FACTORY_MODEL_BACKED_ENABLED;
    expect(normalizeGenerationMode(null)).toBe("FIXTURE");
    expect(normalizeGenerationMode("MODEL")).toBe("FIXTURE");
    expect(normalizeGenerationMode("MODEL_BACKED")).toBe("MODEL_BACKED");
    expect(isModelBackedOptInEnabled()).toBe(false);
    process.env.CONTENT_FACTORY_MODEL_BACKED_ENABLED = "1";
    expect(isModelBackedOptInEnabled()).toBe(false);
    process.env.CONTENT_FACTORY_MODEL_BACKED_ENABLED = "true";
    expect(isModelBackedOptInEnabled()).toBe(true);
  });

  it("maps every factory prompt task to the writer role", () => {
    for (const taskType of Object.values(MODEL_BACKED_TASK_TYPES)) {
      expect(roleForTaskType(taskType)).toBe("WRITER_MODEL");
      expect(PROMPT_REGISTRY[taskType].version).toBe("v1");
      expect(promptHash(taskType)).toMatch(/^[a-f0-9]{64}$/);
    }
  });

  it("validates structured responses and rejects invalid ones", () => {
    const task = MODEL_BACKED_TASK_TYPES.FACTORY_TITLES;
    const valid = {
      titles: [1, 2, 3].map((index) => ({
        text: `Честный заголовок ${index} про бюджет`, titleType: "DIRECT_USEFUL",
        readerPromise: "Понять расходы", appeal: "Ясная польза", explanation: "Без обещаний",
      })),
    };
    expect(parsePromptResponse(task, JSON.stringify(valid))).toEqual(valid);
    expect(() => parsePromptResponse(task, JSON.stringify({ titles: [{ text: "x" }] }))).toThrow();
  });
});

describe("MODEL_BACKED cost status", () => {
  it("does not present unknown usage as zero", () => {
    expect(costStatusOf(emptyUsage)).toBe("UNKNOWN");
    expect(costStatusOf({ ...emptyUsage, inputTokens: 10 })).toBe("PARTIAL");
    expect(costStatusOf({ ...emptyUsage, listCost: 0.0001 })).toBe("KNOWN");
  });
});

describe("MODEL_BACKED factory adapters", () => {
  it("keeps model titles honest and attributed", () => {
    const titles = toFactoryTitles({ titles: [{
      text: "Семейный бюджет: практический разбор", titleType: "UNKNOWN_TYPE",
      readerPromise: "Понять расходы", appeal: "Польза", explanation: "По теме",
    }] }, { targetAudience: "женщины 30–55" });
    expect(titles[0]).toMatchObject({
      titleType: "DIRECT_USEFUL", targetAudience: "женщины 30–55",
      evidenceSupport: "UNVERIFIED", honesty: "CAUTION",
    });
    expect(titles[0].explanation).toContain("MODEL_BACKED");
  });

  it("marks concepts as model-backed and keeps channel length", () => {
    const concepts = toArticleConcepts({ concepts: [{
      title: "Бюджет: план действий", angle: "От проблемы к шагу", format: "Чек-лист",
      opening: "Начнём сучетом", structure: ["Шаг 1", "Шаг 2"], retentionStrategy: "Проверяемые шаги",
      readerPromise: "Понять расходы", competitorDifference: "Свой угол", contentGapCovered: "Нет ответа на вопрос", cta: "Сделать шаг",
    }] }, { topic: "Бюджет", audience: "женщины 30–55", channel: "DZEN" });
    expect(concepts[0]).toMatchObject({ provenance: "MODEL_BACKED", selected: false, targetCharacters: 3700 });
  });

  it("merges model brief into the existing brief snapshot", () => {
    const base = buildFactoryBrief({
      concept: {
        id: "concept-1", title: "Бюджет", angle: "План", format: "Чек-лист", opening: "Старт",
        structure: ["Шаг"], retentionStrategy: "Шаг", readerPromise: "Результат",
        competitorDifference: "Отличие", contentGapCovered: "Пробел", targetCharacters: 3700,
        cta: "Шаг", provenance: "MODEL_BACKED", selected: false,
      },
      topic: { title: "Бюджет", audience: "женщины 30–55", pain: "Траты", need: "Ясность", intent: "HOWTO" },
      goal: "PRACTICAL_SOLUTION", channel: "DZEN", title: "Бюджет: план",
    });
    const merged = toFactoryBriefSnapshot({
      title: "Бюджет по шагам", outline: ["Введение", "Шаги"], expectedResult: "Ясность",
      uniqueAngle: "Свой угол", cta: "Начать", requiredClaims: ["Проверить"], forbiddenClaims: ["Не обещать"],
    }, base);
    expect(merged.outline).toBe("Введение\nШаги");
    expect(merged.uniqueAngle).toBe("Свой угол");
    expect(merged.risks.join(" ")).toContain("MODEL_BACKED");
    expect(merged.sourceConceptId).toBe("concept-1");
  });

  it("composes markdown and explicit human gates from model sections", () => {
    const draft = toArticleDraft({
      sections: [
        { heading: "Ситуация", paragraphs: ["Длинный абзац про расходы семьи и их учёт."] },
        { heading: "Шаги", paragraphs: ["Первый шаг — записать траты за неделю."] },
        { heading: "Итог", paragraphs: ["Сверить результат с ожиданием и выбрать следующий шаг."] },
      ],
    }, "Бюджет: план");
    expect(draft.markdown).toContain("# Бюджет: план");
    expect(draft.markdown).toContain("## Ситуация");
    expect(draft.workflow.map((step) => step.key)).toEqual(["model_backed_draft", "human_checks"]);
    expect(draft.seoWarnings).toEqual([]);
  });
});
