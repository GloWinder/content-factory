import { describe, expect, it } from "vitest";
import { analyzeStyleText, originalityGuard } from "@/lib/style-references";

describe("style references deterministic analysis", () => {
  it("counts sentences, paragraphs, questions and lists", () => {
    const features = Object.fromEntries(analyzeStyleText("Первый абзац.\n\nВторой абзац?\n- пункт").map((item) => [item.featureKey, item.value]));
    expect(features.paragraph_count).toBe(2);
    expect(features.question_count).toBe(1);
    expect(features.list_density).toBeGreaterThan(0);
    expect(features.word_count).toBeGreaterThan(0);
  });

  it("flags long exact overlap", () => {
    const reference = "один два три четыре пять шесть семь восемь девять десять одиннадцать двенадцать";
    const candidate = `начало ${reference} конец`;
    const result = originalityGuard(reference, candidate);
    expect(result.ok).toBe(false);
    expect(result.overlaps.length).toBeGreaterThan(0);
  });

  it("allows short common phrases and project terms", () => {
    const result = originalityGuard("семейный бюджет и расходы", "семейный бюджет помогает учитывать расходы");
    expect(result.ok).toBe(true);
  });
});
