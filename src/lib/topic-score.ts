export const TOPIC_SCORE_SETTING_KEY = "topics.score_weights";

export const TOPIC_SCORE_CRITERIA = [
  {
    key: "demand",
    label: "Спрос",
    field: "scoreDemand",
    defaultWeight: 20,
    hint: "Поисковый спрос: частотность и динамика запросов.",
  },
  {
    key: "pain",
    label: "Выраженность боли",
    field: "scorePain",
    defaultWeight: 15,
    hint: "Насколько остро и часто боль проявляется у сегмента.",
  },
  {
    key: "need",
    label: "Выраженность потребности",
    field: "scoreNeed",
    defaultWeight: 10,
    hint: "Насколько явно сегмент формулирует потребность.",
  },
  {
    key: "product",
    label: "Связь с продуктом",
    field: "scoreProduct",
    defaultWeight: 15,
    hint: "Насколько тема ведёт к продукту и его сценарию использования.",
  },
  {
    key: "expertise",
    label: "Экспертность компании",
    field: "scoreExpertise",
    defaultWeight: 10,
    hint: "Есть ли у компании реальные знания, данные и опыт по теме.",
  },
  {
    key: "competitorWeakness",
    label: "Недостатки решений конкурентов",
    field: "scoreCompetitorWeakness",
    defaultWeight: 10,
    hint: "Насколько слабо конкуренты закрывают боль.",
  },
  {
    key: "gap",
    label: "Информационный пробел",
    field: "scoreGap",
    defaultWeight: 10,
    hint: "Чего не хватает в выдаче и у конкурентов.",
  },
  {
    key: "commercial",
    label: "Коммерческий потенциал",
    field: "scoreCommercial",
    defaultWeight: 5,
    hint: "Способность темы привести к сделке или целевому действию.",
  },
  {
    key: "uniqueness",
    label: "Возможность создать уникальный материал",
    field: "scoreUniqueness",
    defaultWeight: 5,
    hint: "Есть ли уникальный угол, данные или формат.",
  },
] as const;

export type TopicScoreCriterion = (typeof TOPIC_SCORE_CRITERIA)[number];
export type TopicScoreCriterionKey = TopicScoreCriterion["key"];
export type TopicScoreField = TopicScoreCriterion["field"];

export type TopicScoreWeights = Record<TopicScoreCriterionKey, number>;
export type TopicScoreValues = Record<TopicScoreCriterionKey, number>;

export const TOPIC_SCORE_DEFAULT_WEIGHTS: TopicScoreWeights = {
  demand: 20,
  pain: 15,
  need: 10,
  product: 15,
  expertise: 10,
  competitorWeakness: 10,
  gap: 10,
  commercial: 5,
  uniqueness: 5,
};

export function topicScoreWeightTotal(weights: TopicScoreWeights): number {
  return TOPIC_SCORE_CRITERIA.reduce((sum, criterion) => sum + weights[criterion.key], 0);
}

export function isValidTopicScoreWeights(value: unknown): value is TopicScoreWeights {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  let total = 0;
  for (const criterion of TOPIC_SCORE_CRITERIA) {
    const weight = candidate[criterion.key];
    if (typeof weight !== "number" || !Number.isInteger(weight) || weight < 0 || weight > 100) {
      return false;
    }
    total += weight;
  }
  return total === 100;
}

export function parseTopicScoreWeights(raw: string | null | undefined): TopicScoreWeights {
  if (!raw) return { ...TOPIC_SCORE_DEFAULT_WEIGHTS };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (isValidTopicScoreWeights(parsed)) return { ...parsed };
  } catch {
    // Некорректное значение настройки — используем утверждённые веса по умолчанию.
  }
  return { ...TOPIC_SCORE_DEFAULT_WEIGHTS };
}

export function clampTopicScoreValue(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(5, Math.round(value)));
}

export function topicScoreValuesFrom(topic: Partial<Record<TopicScoreField, number | null>>): TopicScoreValues {
  return Object.fromEntries(
    TOPIC_SCORE_CRITERIA.map((criterion) => [
      criterion.key,
      clampTopicScoreValue(topic[criterion.field]),
    ]),
  ) as TopicScoreValues;
}

export function initialTopicScoreValues(input: {
  frequency?: number | null;
  hasProduct?: boolean;
  hasPain?: boolean;
  hasNeed?: boolean;
  hasExpertise?: boolean;
  hasCompetitorWeakness?: boolean;
  hasGap?: boolean;
  commercialIntent?: boolean;
  hasAngle?: boolean;
}): TopicScoreValues {
  const frequency = input.frequency ?? 0;
  return {
    demand: frequency >= 3000 ? 5 : frequency >= 1000 ? 4 : frequency >= 300 ? 3 : frequency > 0 ? 2 : 1,
    pain: input.hasPain ? 4 : 2,
    need: input.hasNeed ? 4 : 2,
    product: input.hasProduct ? 4 : 1,
    expertise: input.hasExpertise ? 4 : 2,
    competitorWeakness: input.hasCompetitorWeakness ? 4 : 2,
    gap: input.hasGap ? 4 : 2,
    commercial: input.commercialIntent ? 4 : input.hasProduct ? 3 : 1,
    uniqueness: input.hasAngle ? 4 : 2,
  };
}

export type TopicScoreBreakdownItem = TopicScoreCriterion & {
  value: number;
  weight: number;
  contribution: number;
};

export type TopicScoreResult = {
  total: number;
  breakdown: TopicScoreBreakdownItem[];
};

export function calculateTopicScore(
  values: TopicScoreValues,
  weights: TopicScoreWeights,
): TopicScoreResult {
  const breakdown = TOPIC_SCORE_CRITERIA.map((criterion) => {
    const value = clampTopicScoreValue(values[criterion.key]);
    const weight = weights[criterion.key];
    return {
      ...criterion,
      value,
      weight,
      contribution: Math.round(((value / 5) * weight) * 10) / 10,
    };
  });
  const total = Math.round(breakdown.reduce((sum, item) => sum + item.contribution, 0) * 10) / 10;
  return { total, breakdown };
}

export function topicScoreTone(total: number): string {
  if (total >= 75) return "text-lime";
  if (total >= 50) return "text-cyan";
  if (total >= 30) return "text-amber";
  return "text-rose";
}

export const TOPIC_SCORE_NOTE =
  "Внутренний приоритет темы. Это не вероятность выхода в топ и не прогноз позиции в поиске.";
