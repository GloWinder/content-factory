import { describe, expect, it } from "vitest";
import { cleanQueries, isJunkQuery, normalizeQuery, suggestComplexity } from "@/lib/topics";
import { suggestTopicFormat } from "@/lib/topic-formats";
import { directionGenerateTopicsSchema, topicResearchImportSchema } from "@/lib/validation";

describe("очистка запросов", () => {
  it("нормализует регистр и пробелы", () => {
    expect(normalizeQuery("  BI   для   производства ")).toBe("bi для производства");
  });

  it("отбрасывает мусорные и короткие запросы", () => {
    expect(isJunkQuery("скачать бесплатно")).toBe(true);
    expect(isJunkQuery("вакансии аналитика")).toBe(true);
    expect(isJunkQuery("ok")).toBe(true);
    expect(isJunkQuery("bi для производства")).toBe(false);
  });

  it("удаляет дубли и сохраняет порядок", () => {
    expect(
      cleanQueries(["BI для производства", "bi  для производства", "скачать", "дашборд"]),
    ).toEqual(["BI для производства", "дашборд"]);
  });
});

describe("подбор формата темы", () => {
  it("выбирает калькулятор для расчёта стоимости", () => {
    expect(suggestTopicFormat({ query: "сколько стоит ручная отчётность" })).toBe("calculator");
  });

  it("выбирает чек-лист для проверки", () => {
    expect(suggestTopicFormat({ query: "чек-лист качества данных" })).toBe("checklist");
  });

  it("выбирает инструкцию для внедрения", () => {
    expect(suggestTopicFormat({ query: "как внедрить bi на производстве" })).toBe("instruction");
  });

  it("выбирает сравнение для выбора", () => {
    expect(suggestTopicFormat({ query: "bi или excel: что лучше" })).toBe("comparison");
  });

  it("оставляет статью по умолчанию", () => {
    expect(suggestTopicFormat({ query: "операционная аналитика", intent: "informational" })).toBe(
      "article",
    );
  });

  it("оценивает сложность по формату", () => {
    expect(suggestComplexity("research")).toBe(4);
    expect(suggestComplexity("checklist")).toBe(2);
    expect(suggestComplexity("article")).toBe(3);
  });
});

describe("схема сборки тем из направления", () => {
  it("требует направление и ограничивает количество", () => {
    expect(directionGenerateTopicsSchema.safeParse({}).success).toBe(false);
    const parsed = directionGenerateTopicsSchema.parse({ directionId: "dir_1" });
    expect(parsed.limit).toBe(5);
    expect(directionGenerateTopicsSchema.safeParse({ directionId: "dir_1", limit: "50" }).success).toBe(
      false,
    );
  });
});

describe("импорт исследования темы", () => {
  it("принимает частичное обновление паспорта", () => {
    const parsed = topicResearchImportSchema.parse({
      targetQuery: "bi для производства",
      frequency: "900",
      format: "case",
      complexity: 4,
    });
    expect(parsed.frequency).toBe(900);
    expect(parsed.format).toBe("case");
  });

  it("отклоняет неизвестный формат", () => {
    expect(topicResearchImportSchema.safeParse({ format: "video" }).success).toBe(false);
  });
});
