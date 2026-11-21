import { describe, expect, it } from "vitest";
import {
  opportunityCardSchema,
  opportunityCommentSchema,
  opportunityDirectionSchema,
  opportunityExcludeSchema,
  opportunitySplitSchema,
  opportunityTopicSchema,
} from "@/lib/validation";

describe("Opportunity matrix actions", () => {
  it("валидирует создание направления и темы", () => {
    const direction = opportunityDirectionSchema.parse({
      painId: "pain_1",
      name: "Операционная эффективность",
      priority: "5",
    });
    expect(direction.priority).toBe(5);

    const topic = opportunityTopicSchema.parse({
      painId: "pain_1",
      title: "Дашборд для планёрки",
      priority: "4",
    });
    expect(topic.title).toBe("Дашборд для планёрки");
  });

  it("понимает исключение и восстановление", () => {
    const excluded = opportunityExcludeSchema.parse({
      painId: "pain_1",
      excluded: "1",
      reason: "Дубль",
    });
    expect(excluded.excluded).toBe(true);

    const restored = opportunityExcludeSchema.parse({
      painId: "pain_1",
      excluded: "0",
    });
    expect(restored.excluded).toBe(false);
  });

  it("валидирует разделение, комментарий и карточку", () => {
    expect(
      opportunitySplitSchema.parse({
        painId: "pain_1",
        title: "Ночная смена",
      }).title,
    ).toBe("Ночная смена");

    expect(
      opportunityCommentSchema.safeParse({ painId: "pain_1", comment: "" }).success,
    ).toBe(false);

    const card = opportunityCardSchema.parse({
      painId: "pain_1",
      expertise: "Аудит данных",
      possibleMaterial: "Гайд",
      possibleOffer: "Пульс.Мониторинг",
      openQuestions: "Сколько источников?",
    });
    expect(card.possibleOffer).toBe("Пульс.Мониторинг");
  });
});
