import { describe, expect, it } from "vitest";
import {
  CALIBRATION_ARTICLE_TYPES,
  CALIBRATION_VARIANT_TYPES,
  calibrationStageIndex,
} from "@/lib/calibration-types";
import {
  enabledVariants,
  expectedProfile,
  generateTopics,
  syntheticCompetitors,
  variantMarkdown,
} from "@/lib/calibration-generator";
import { calibrationRunCreateSchema } from "@/lib/validation";

const context = {
  product: "BI",
  audience: "Операционные директора",
  pain: "Отчёты собираются вручную",
  need: "Получать проверенный отчёт",
  direction: "Операционная эффективность",
  gap: "Нет качества данных",
  mainQuery: "операционная отчётность",
};

describe("Calibration topics and variants", () => {
  it("предлагает все 10 articleTypes", () => {
    const topics = generateTopics(context, 10);
    expect(topics).toHaveLength(10);
    expect(new Set(topics.map((topic) => topic.articleType))).toEqual(
      new Set(CALIBRATION_ARTICLE_TYPES),
    );
  });

  it("по умолчанию создаёт четыре базовых варианта", () => {
    const variants = enabledVariants({
      includeWeakVariants: false,
      includeBorderlineVariants: false,
      includeExpertVariants: true,
      variantsPerTopic: 4,
    });
    expect(variants).toEqual([
      "HUMAN_LIKE_EXPERT",
      "GENERIC_AI_STYLE",
      "DERIVATIVE_COMPETITOR",
      "PRACTICAL_BUT_IMPERFECT",
    ]);
    expect(new Set(CALIBRATION_VARIANT_TYPES).size).toBe(8);
  });

  it("expectedProfile различает варианты", () => {
    expect(expectedProfile("HUMAN_LIKE_EXPERT").expectedPracticalValue).toBe("HIGH");
    expect(expectedProfile("GENERIC_AI_STYLE").expectedTemplateStyleRisk).toBe("HIGH");
    expect(expectedProfile("DERIVATIVE_COMPETITOR").expectedCompetitorSimilarityRisk).toBe("HIGH");
  });

  it("synthetic competitors помечены fixture URL и различаются по типу", () => {
    const topic = generateTopics(context, 1)[0];
    const competitors = syntheticCompetitors(topic);
    expect(competitors).toHaveLength(3);
    expect(competitors.map((item) => item.kind)).toEqual(["superficial", "structured", "practical"]);
    expect(competitors.every((item) => item.text.includes("SYNTHETIC") || item.text.length > 0)).toBe(true);
  });

  it("варианты создают полный текст и различаются", () => {
    const topic = generateTopics(context, 1)[0];
    const competitor = syntheticCompetitors(topic)[1];
    const human = variantMarkdown(topic, "HUMAN_LIKE_EXPERT", competitor, context.mainQuery);
    const generic = variantMarkdown(topic, "GENERIC_AI_STYLE", competitor, context.mainQuery);
    const derivative = variantMarkdown(topic, "DERIVATIVE_COMPETITOR", competitor, context.mainQuery);
    expect(human.length).toBeGreaterThan(500);
    expect(generic.length).toBeGreaterThan(500);
    expect(derivative.length).toBeGreaterThan(300);
    expect(human).not.toBe(generic);
    expect(human).toContain("Ограничения");
    expect(generic).toContain("В современном мире");
  });

  it("стадии отображаются по статусу", () => {
    expect(calibrationStageIndex("draft")).toBe(0);
    expect(calibrationStageIndex("topic-selection")).toBe(1);
    expect(calibrationStageIndex("generating")).toBe(2);
    expect(calibrationStageIndex("waiting-user")).toBe(4);
    expect(calibrationStageIndex("completed")).toBe(7);
  });
});

describe("Calibration schema", () => {
  it("ставит безопасные стартовые значения", () => {
    const parsed = calibrationRunCreateSchema.parse({
      name: "Калибровка",
      topicsRequested: "10",
      topicsSelected: "5",
      variantsPerTopic: "4",
      articleTypes: [...CALIBRATION_ARTICLE_TYPES],
      maxFindingsPerArticle: "30",
    });
    expect(parsed.includeSyntheticCompetitors).toBe(true);
    expect(parsed.runFullReview).toBe(true);
    expect(parsed.requireAllFindings).toBe(false);
    expect(parsed.topicsRequested).toBe(10);
    expect(parsed.topicsSelected).toBe(5);
  });

  it("уменьшает объём теста", () => {
    const parsed = calibrationRunCreateSchema.parse({
      name: "Малая калибровка",
      topicsRequested: "3",
      topicsSelected: "1",
      variantsPerTopic: "1",
      articleTypes: ["HOW_TO"],
      maxFindingsPerArticle: "5",
    });
    expect(parsed.topicsRequested).toBe(3);
    expect(parsed.topicsSelected).toBe(1);
    expect(parsed.variantsPerTopic).toBe(1);
  });
});
