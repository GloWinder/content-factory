import { describe, expect, it } from "vitest";
import {
  buildRiskAcceptance,
  evaluateTopicResearchFit,
  formatDeviationWarnings,
  researchFitOptions,
  type DeviationWarning,
} from "@/lib/deviation-warning";
import type { ResearchDecisionContext } from "@/lib/research-decision-context";

const item = (id: string, title: string, blockKey = "pains") => ({
  id,
  title,
  summary: "пример",
  blockKey,
  evidenceLevel: "EXPERT",
  dataOrigin: "FIXTURE",
  usefulFor: "как использовать",
  sourceUrl: null,
});

const context = (overrides?: Partial<ResearchDecisionContext>): ResearchDecisionContext => ({
  researchId: "run-1",
  researchType: "researchRun",
  audience: "владельцы умного дома",
  channel: null,
  contentGoal: null,
  region: "Россия",
  completedAt: new Date().toISOString(),
  evidenceStatus: "REAL_SOURCE",
  limitations: [],
  queries: [item("q1", "умный дом с нуля", "wordstat")],
  pains: [item("p1", "устройства несовместимы между собой")],
  needs: [item("n1", "простая совместимая система умного дома")],
  gaps: [item("g1", "мало сравнений по совместимости", "gaps")],
  seasonality: [],
  questions: [],
  recommendations: [],
  ...overrides,
});

describe("evaluateTopicResearchFit", () => {
  it("returns NO_RESEARCH with warning when context is missing", () => {
    const result = evaluateTopicResearchFit({
      title: "Лампа накаливания в умном доме",
      angle: null,
      targetQuery: null,
      context: null,
    });
    expect(result.verdict).toBe("NO_RESEARCH");
    expect(result.warnings.map((warning) => warning.code)).toContain("RESEARCH_CONTEXT_MISSING");
  });

  it("warns when topic weakly matches researched pains and needs", () => {
    const result = evaluateTopicResearchFit({
      title: "Лампа накаливания: история изобретения Эдисона",
      angle: "Исторический очерк",
      targetQuery: "лампа накаливания история",
      context: context(),
    });
    expect(result.verdict).toBe("WEAK");
    expect(result.warnings.map((warning) => warning.code)).toContain("TOPIC_WEAKLY_MATCHES_RESEARCH");
  });

  it("returns FIT when topic covers researched pains, needs and queries", () => {
    const result = evaluateTopicResearchFit({
      title: "Умный дом с нуля: совместимые устройства для простой системы",
      angle: "Совместимость устройств",
      targetQuery: "умный дом с нуля",
      context: context(),
    });
    expect(result.verdict).toBe("FITS");
    expect(result.warnings).toHaveLength(0);
  });

  it("warns about absolute claims without proof", () => {
    const result = evaluateTopicResearchFit({
      title: "Лучший умный дом: все устройства всегда совместимы",
      angle: null,
      targetQuery: null,
      context: context(),
    });
    expect(result.warnings.map((warning) => warning.code)).toContain("ABSOLUTE_CLAIM_NEEDS_PROOF");
  });

  it("warns when research is older than 90 days", () => {
    const result = evaluateTopicResearchFit({
      title: "Умный дом с нуля: совместимые устройства для простой системы",
      angle: "Совместимость устройств",
      targetQuery: "умный дом с нуля",
      context: context({ completedAt: new Date(Date.now() - 91 * 86_400_000).toISOString() }),
    });
    expect(result.warnings.map((warning) => warning.code)).toContain("RESEARCH_OUTDATED");
  });
});

describe("researchFitOptions", () => {
  it("offers at least three continuation options even without research", () => {
    const options = researchFitOptions(null);
    expect(options.length).toBeGreaterThanOrEqual(3);
    expect(options.some((option) => option.includes("принятия риска"))).toBe(true);
  });

  it("builds options from research gaps, needs and pains", () => {
    const options = researchFitOptions(context());
    expect(options.some((option) => option.includes("мало сравнений по совместимости"))).toBe(true);
    expect(options.some((option) => option.includes("простая совместимая система"))).toBe(true);
    expect(options.some((option) => option.includes("Продолжить без изменений после принятия риска"))).toBe(true);
  });

  it("warns with both absolute claim and weak research match for incandescent lamp topic", () => {
    const result = evaluateTopicResearchFit({
      title: "Почему лампа накаливания — лучший выбор для умного дома",
      angle: null,
      targetQuery: "лампа накаливания умный дом",
      context: context(),
    });
    const codes = result.warnings.map((warning) => warning.code);
    expect(codes).toContain("ABSOLUTE_CLAIM_NEEDS_PROOF");
    expect(codes).toContain("TOPIC_WEAKLY_MATCHES_RESEARCH");
    expect(result.verdict).toBe("WEAK");
  });

  it("offers continuation option and coverage grounds in weak-match warning", () => {
    const result = evaluateTopicResearchFit({
      title: "Почему лампа накаливания — лучший выбор для умного дома",
      angle: null,
      targetQuery: "лампа накаливания умный дом",
      context: context(),
    });
    const weak = result.warnings.find((warning) => warning.code === "TOPIC_WEAKLY_MATCHES_RESEARCH");
    expect(weak).toBeTruthy();
    expect(weak?.grounds[0]).toContain("покрыта данными исследования");
    expect(weak?.options.some((option) => option.includes("принятия риска"))).toBe(true);
  });
});

describe("buildRiskAcceptance", () => {
  it("records reason, warning codes and provenance for audit", () => {
    const warning: DeviationWarning = {
      code: "TOPIC_WEAKLY_MATCHES_RESEARCH",
      title: "Тема слабо соответствует исследованию",
      warning: "Тема слабо соответствует данным исследования. Это может снизить ожидаемый отклик.",
      grounds: ["Совпадение с болями: 0%."],
      consequences: ["Материал может слабее откликаться у основной аудитории."],
      options: [],
    };
    const acceptance = buildRiskAcceptance({
      reason: "Тема нужна к сроку; риск принят",
      warnings: [warning],
      context: context(),
    });
    expect(acceptance.reason).toBe("Тема нужна к сроку; риск принят");
    expect(acceptance.warningCodes).toEqual(["TOPIC_WEAKLY_MATCHES_RESEARCH"]);
    expect(acceptance.provenance.researchId).toBe("run-1");
    expect(acceptance.provenance.evidenceStatus).toBe("REAL_SOURCE");
    expect(acceptance.acceptedAt).toBeTruthy();
  });
});

describe("formatDeviationWarnings", () => {
  it("renders warning pattern: grounds, consequences, options", () => {
    const warning: DeviationWarning = {
      code: "TOPIC_WEAKLY_MATCHES_RESEARCH",
      title: "Тема слабо соответствует исследованию",
      warning: "Тема слабо соответствует данным исследования. Это может снизить ожидаемый отклик.",
      grounds: ["Совпадение с болями: 0%."],
      consequences: ["Материал может слабее откликаться у основной аудитории."],
      options: [],
    };
    const text = formatDeviationWarnings([warning], context());
    expect(text).toContain("Предупреждение (действие не блокируется)");
    expect(text).toContain("Тема слабо соответствует");
    expect(text).toContain("Основания:");
    expect(text).toContain("Варианты:");
  });

  it("returns empty string without warnings", () => {
    expect(formatDeviationWarnings([], context())).toBe("");
  });
});
