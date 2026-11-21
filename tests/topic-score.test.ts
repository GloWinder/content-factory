import { describe, expect, it } from "vitest";
import {
  TOPIC_SCORE_DEFAULT_WEIGHTS,
  calculateTopicScore,
  initialTopicScoreValues,
  parseTopicScoreWeights,
  topicScoreValuesFrom,
  topicScoreWeightTotal,
} from "@/lib/topic-score";
import { topicScoreWeightsSchema } from "@/lib/validation";

describe("веса оценки темы", () => {
  it("по умолчанию дают ровно 100%", () => {
    expect(topicScoreWeightTotal(TOPIC_SCORE_DEFAULT_WEIGHTS)).toBe(100);
    expect(TOPIC_SCORE_DEFAULT_WEIGHTS.demand).toBe(20);
    expect(TOPIC_SCORE_DEFAULT_WEIGHTS.pain).toBe(15);
    expect(TOPIC_SCORE_DEFAULT_WEIGHTS.commercial).toBe(5);
  });

  it("принимают только сумму 100", () => {
    expect(topicScoreWeightsSchema.safeParse(TOPIC_SCORE_DEFAULT_WEIGHTS).success).toBe(true);
    expect(
      topicScoreWeightsSchema.safeParse({ ...TOPIC_SCORE_DEFAULT_WEIGHTS, demand: 21 }).success,
    ).toBe(false);
  });

  it("некорректная настройка откатывается к весам по умолчанию", () => {
    expect(parseTopicScoreWeights("не json")).toEqual(TOPIC_SCORE_DEFAULT_WEIGHTS);
    expect(parseTopicScoreWeights(JSON.stringify({ demand: 100 }))).toEqual(
      TOPIC_SCORE_DEFAULT_WEIGHTS,
    );
  });
});

describe("расчёт внутренней оценки", () => {
  it("даёт 0 и 100 на границах", () => {
    const values = {
      demand: 0,
      pain: 0,
      need: 0,
      product: 0,
      expertise: 0,
      competitorWeakness: 0,
      gap: 0,
      commercial: 0,
      uniqueness: 0,
    };
    expect(calculateTopicScore(values, TOPIC_SCORE_DEFAULT_WEIGHTS).total).toBe(0);

    const max = Object.fromEntries(
      Object.keys(values).map((key) => [key, 5]),
    ) as typeof values;
    expect(calculateTopicScore(max, TOPIC_SCORE_DEFAULT_WEIGHTS).total).toBe(100);
  });

  it("считает вклад по весу критерия", () => {
    const values = {
      demand: 5,
      pain: 0,
      need: 0,
      product: 0,
      expertise: 0,
      competitorWeakness: 0,
      gap: 0,
      commercial: 0,
      uniqueness: 0,
    };
    const result = calculateTopicScore(values, TOPIC_SCORE_DEFAULT_WEIGHTS);
    expect(result.total).toBe(20);
    expect(result.breakdown.find((item) => item.key === "demand")?.contribution).toBe(20);
  });

  it("ограничивает значения диапазоном 0–5", () => {
    expect(topicScoreValuesFrom({ scoreDemand: 9, scorePain: -3 }).demand).toBe(5);
    expect(topicScoreValuesFrom({ scoreDemand: 9, scorePain: -3 }).pain).toBe(0);
  });

  it("выводит стартовые оценки из данных темы", () => {
    const scores = initialTopicScoreValues({
      frequency: 3200,
      hasProduct: true,
      hasPain: true,
      hasNeed: true,
      hasExpertise: true,
      hasCompetitorWeakness: true,
      hasGap: true,
      commercialIntent: true,
      hasAngle: true,
    });
    expect(scores.demand).toBe(5);
    expect(scores.product).toBe(4);
    expect(scores.commercial).toBe(4);
  });
});
