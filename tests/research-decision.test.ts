import { describe, expect, it } from "vitest";
import {
  buildResearchDecisionSummary,
  buildTopicRecommendations,
  researchHumanLabel,
  isImportantFinding,
} from "@/lib/research-decision";

const finding = (blockKey: string, title: string, evidenceLevel: string, dataOrigin: string, id?: string) => ({
  id: id ?? `${blockKey}-${title}`,
  blockKey,
  title,
  summary: "Пример находки",
  evidenceLevel,
  dataOrigin,
  usefulFor: "Как использовать",
  payload: "{}",
});

const findings = [
  finding("wordstat", "что приготовить из того что есть в холодильнике", "FOUND", "FIXTURE", "q1"),
  finding("wordstat", "быстрый ужин из простых продуктов", "FOUND", "FIXTURE", "q2"),
  finding("pains", "Нет времени идти в магазин", "EXPERT", "FIXTURE", "p1"),
  finding("pains", "Продукты остаются и портятся", "EXPERT", "FIXTURE", "p2"),
  finding("needs", "Получить рецепт по имеющимся продуктам", "EXPERT", "FIXTURE", "n1"),
  finding("needs", "Уложиться в 20–30 минут", "EXPERT", "FIXTURE", "n2"),
  finding("competitors", "Сервис подбора рецепта по списку продуктов", "INFERRED", "FIXTURE", "c1"),
  finding("solutions", "Мало времени → подборки блюд до 20–30 минут", "INFERRED", "FIXTURE", "s1"),
  finding("gaps", "Редко предлагают несколько замен ингредиента", "INFERRED", "FIXTURE", "g1"),
  finding("gaps", "Не учитывают количество порций", "INFERRED", "FIXTURE", "g2"),
  finding("serp", "Реальные данные не собраны", "UNKNOWN", "FIXTURE", "u1"),
];

describe("research decision layer", () => {
  it("builds a human summary from existing findings with provenance", () => {
    const summary = buildResearchDecisionSummary({
      productService: "Рецепты из холодильника",
      targetAudience: "женщины 25–60",
      region: "Россия",
      findings,
    });
    expect(summary.queries.map((item) => item.title)).toContain("что приготовить из того что есть в холодильнике");
    expect(summary.pains.map((item) => item.title)).toContain("Нет времени идти в магазин");
    expect(summary.needs.map((item) => item.title)).toContain("Уложиться в 20–30 минут");
    expect(summary.gaps.map((item) => item.title)).toContain("Не учитывают количество порций");
    expect(summary.competitorApproaches.length).toBeGreaterThan(0);
    expect(summary.queries[0].sourceFindingIds).toEqual(["q1"]);
    expect(summary.audience).toBe("женщины 25–60");
  });

  it("creates explainable topic recommendations from pains needs and gaps", () => {
    const summary = buildResearchDecisionSummary({
      productService: "Рецепты из холодильника",
      targetAudience: "женщины 25–60",
      region: "Россия",
      findings,
    });
    const topics = buildTopicRecommendations(summary, { channel: "DZEN", primaryGoal: "PRACTICAL_SOLUTION" });
    expect(topics.length).toBeGreaterThanOrEqual(3);
    expect(topics.length).toBeLessThanOrEqual(5);
    expect(topics[0]).toMatchObject({
      audience: "женщины 25–60",
      channel: "DZEN",
      format: expect.any(String),
      reason: expect.stringContaining("Нет времени идти в магазин"),
      gap: expect.stringContaining("замен ингредиента"),
    });
    expect(topics[0].basisFindingIds.length).toBeGreaterThan(0);
    expect(topics[0].unknowns.length).toBeGreaterThan(0);
  });

  it("marks only findings actually used in summary or recommendations as important", () => {
    expect(isImportantFinding("p1", ["p1", "g1"])).toBe(true);
    expect(isImportantFinding("u1", ["p1", "g1"])).toBe(false);
  });

  it("uses human labels in simple UX", () => {
    expect(researchHumanLabel("FOUND")).toBe("Подтверждено");
    expect(researchHumanLabel("INFERRED")).toBe("Аналитический вывод");
    expect(researchHumanLabel("EXPERT")).toBe("Экспертная гипотеза");
    expect(researchHumanLabel("UNKNOWN")).toBe("Нужно проверить");
    expect(researchHumanLabel("DEMO_ONLY")).toBe("Демонстрационные данные");
  });
});
