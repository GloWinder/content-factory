import { describe, expect, it } from "vitest";
import { planArticleImages } from "@/lib/image-director";
import { imageSchema } from "@/lib/validation";

describe("visual-director", () => {
  it("планирует обложку и визуал для сравнения", () => {
    const plan = planArticleImages({
      title: "Как выбрать KPI",
      excerpt: "Разбор выбора KPI",
      markdown: "# Как выбрать KPI\n\n## Сравнение вариантов\n\nТекст\n\n## Этапы внедрения\n\nТекст",
    });
    expect(plan[0].purpose).toBe("cover");
    expect(plan.some((item) => item.purpose === "comparison")).toBe(true);
    expect(plan.some((item) => item.purpose === "sequence")).toBe(true);
    expect(plan.every((item) => item.prompt.length > 0)).toBe(true);
  });

  it("запрещает генерацию, если нужен реальный интерфейс", () => {
    const plan = planArticleImages({
      title: "Дашборд для планёрки",
      excerpt: "Экраны дашборда",
      markdown: "# Дашборд\n\n## Схема экранов\n\nСкриншот интерфейса",
    });
    expect(plan[0].useRealScreenshot).toBe(true);
    expect(plan[0].generationAllowed).toBe(false);
    expect(plan[0].screenshotReason).toContain("реальный скриншот");
  });

  it("не создаёт план для пустой статьи", () => {
    expect(planArticleImages({ title: "Пусто", markdown: "", excerpt: null })).toEqual([]);
  });
});

describe("схема изображения", () => {
  it("понимает чекбоксы и значения по умолчанию", () => {
    const parsed = imageSchema.parse({
      title: "Обложка",
      generationAllowed: "on",
      useRealScreenshot: "on",
      purpose: "cover",
      aspectRatio: "16:9",
      format: "webp",
    });
    expect(parsed.generationAllowed).toBe(true);
    expect(parsed.useRealScreenshot).toBe(true);
    expect(parsed.status).toBe("planned");
  });

  it("отклоняет неизвестный тип изображения", () => {
    expect(imageSchema.safeParse({ title: "X", purpose: "video", format: "webp" }).success).toBe(
      false,
    );
  });
});
