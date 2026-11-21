import { describe, expect, it } from "vitest";
import {
  BRAND_FIELD_KEYS,
  BRAND_STEPS,
  isFilled,
  missingFields,
  renderBrandFile,
  renderChannelsFile,
  renderMarketFile,
  type MarketSummary,
} from "@/lib/brand-profile";
import { knowledgeBundleSchema } from "@/lib/validation";

const project = {
  name: "Тестовый проект",
  slug: "test-project",
  description: null,
  mission: null,
  siteUrl: null,
  defaultLocale: "ru-RU",
};

describe("мастер настройки проекта", () => {
  it("содержит ровно 20 последовательных шагов", () => {
    expect(BRAND_STEPS).toHaveLength(20);
    expect(BRAND_STEPS.map((step) => step.number)).toEqual(
      Array.from({ length: 20 }, (_, index) => index + 1),
    );
  });

  it("не дублирует идентификаторы и покрывает все поля профиля", () => {
    const ids = BRAND_STEPS.map((step) => step.id);
    expect(new Set(ids).size).toBe(ids.length);

    const fields = BRAND_STEPS.map((step) => step.field).filter((field) => field !== "projectName");
    expect(new Set(fields)).toEqual(new Set(BRAND_FIELD_KEYS));
  });

  it("помечает незаполненные важные поля как TODO", () => {
    const missing = missingFields({ businessDescription: "Есть описание" });
    expect(missing.some((step) => step.field === "realCases")).toBe(true);
    expect(missing.some((step) => step.field === "geography")).toBe(true);
    expect(missing.some((step) => step.field === "businessDescription")).toBe(false);
  });

  it("не считает пробелы заполненным значением", () => {
    expect(isFilled("   ")).toBe(false);
    expect(isFilled("факт")).toBe(true);
  });
});

describe("Markdown базы знаний", () => {
  it("пишет TODO вместо выдуманных данных", () => {
    const step = BRAND_STEPS.find((item) => item.field === "geography")!;
    const content = renderBrandFile(step, project, {});
    expect(content).toContain("**TODO:**");
    expect(content).toContain("Не придумывайте данные");
    expect(content).not.toContain("Москва");
  });

  it("сохраняет введённый ответ без изменений", () => {
    const step = BRAND_STEPS.find((item) => item.field === "geography")!;
    const content = renderBrandFile(step, project, { geography: "Россия, онлайн" });
    expect(content).toContain("Россия, онлайн");
    expect(content).not.toContain("**TODO:**");
  });

  it("помечает отсутствие каналов как TODO", () => {
    const content = renderChannelsFile(project.name, []);
    expect(content).toContain("**TODO:**");
    expect(content).toContain("Не придумывайте площадки");
  });

  it("собирает рыночный файл с честными TODO", () => {
    const market: MarketSummary = {
      topKeywords: [],
      pains: [],
      needs: [],
      competitors: [],
      improvements: [],
      runs: [],
    };
    const content = renderMarketFile(project.name, market);
    expect(content).toContain("Исследование рынка");
    expect(content.match(/\*\*TODO:\*\*/g)?.length ?? 0).toBeGreaterThanOrEqual(5);
  });
});

describe("схема импорта базы знаний", () => {
  it("принимает минимальный корректный bundle", () => {
    const parsed = knowledgeBundleSchema.safeParse({
      format: "content-factory-knowledge",
      version: 1,
      project: { name: "Проект", slug: "project" },
      brand: { businessDescription: "Описание" },
      channels: [],
      research: [],
      directions: [],
      topics: [],
      articles: [],
    });
    expect(parsed.success).toBe(true);
  });

  it("отклоняет чужой формат файла", () => {
    const parsed = knowledgeBundleSchema.safeParse({
      format: "something-else",
      version: 1,
      project: { name: "Проект", slug: "project" },
    });
    expect(parsed.success).toBe(false);
  });

  it("требует slug проекта и название", () => {
    const parsed = knowledgeBundleSchema.safeParse({
      format: "content-factory-knowledge",
      version: 1,
      project: { name: "", slug: "" },
    });
    expect(parsed.success).toBe(false);
  });
});
