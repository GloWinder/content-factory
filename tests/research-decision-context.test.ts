import { describe, expect, it } from "vitest";
import { renderResearchDecisionContext, type ResearchDecisionContext } from "@/lib/research-decision-context";

const item = (id: string, title: string, blockKey: string) => ({
  id,
  title,
  summary: null,
  blockKey,
  evidenceLevel: "FOUND",
  dataOrigin: "REAL_SOURCE",
  usefulFor: null,
  sourceUrl: null,
});

const context: ResearchDecisionContext = {
  researchId: "run-1",
  researchType: "researchRun",
  audience: "владельцы умного дома",
  channel: "DZEN",
  contentGoal: "PRACTICAL_SOLUTION",
  region: "Россия",
  completedAt: "2026-11-01T10:00:00.000Z",
  evidenceStatus: "REAL_SOURCE",
  limitations: ["SERP не собран"],
  queries: [item("q1", "умный дом с нуля", "wordstat")],
  pains: [item("p1", "устройства несовместимы между собой", "pains")],
  needs: [item("n1", "простая совместимая система", "needs")],
  gaps: [item("g1", "мало сравнений по совместимости", "gaps")],
  seasonality: [],
  questions: [item("s1", "какие устройства совместимы", "serp")],
  recommendations: [],
};

describe("renderResearchDecisionContext", () => {
  it("renders compact context with provenance, not raw research", () => {
    const text = renderResearchDecisionContext(context);
    expect(text).toContain("Аудитория: владельцы умного дома");
    expect(text).toContain("Дата исследования: 2026-11-01");
    expect(text).toContain("Evidence status: REAL_SOURCE");
    expect(text).toContain("Подтверждённые боли:");
    expect(text).toContain("- устройства несовместимы между собой");
    expect(text).toContain("[FOUND/REAL_SOURCE]");
    expect(text).toContain("Ограничения:");
    expect(text).toContain("- SERP не собран");
    // Компактность: не более 5 пунктов на секцию
    expect(text.split("\n").length).toBeLessThan(60);
  });

  it("renders explicit no-data message for missing context", () => {
    expect(renderResearchDecisionContext(null)).toBe("Исследование: данных нет.");
  });

  it("keeps evidence status honest when data is fixture", () => {
    const text = renderResearchDecisionContext({
      ...context,
      evidenceStatus: "FIXTURE",
      limitations: ["Данные демо-набора"],
    });
    expect(text).toContain("Evidence status: FIXTURE");
    expect(text).toContain("Данные демо-набора");
  });
});
