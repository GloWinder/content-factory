import { describe, expect, it } from "vitest";
import { excerptFromMarkdown, estimateReadingTime } from "@/lib/markdown";
import { plural, slugify, truncate } from "@/lib/format";

describe("slugify", () => {
  it("транслитерирует кириллицу", () => {
    expect(slugify("Как выбрать KPI для директора")).toBe("kak-vybrat-kpi-dlya-direktora");
  });

  it("убирает лишние символы и ограничивает длину", () => {
    expect(slugify("  Привет, мир!  ")).toBe("privet-mir");
    expect(slugify("а".repeat(200)).length).toBeLessThanOrEqual(80);
  });
});

describe("markdown helpers", () => {
  it("считает время чтения минимум одну минуту", () => {
    expect(estimateReadingTime("")).toBe(1);
    expect(estimateReadingTime("слово ".repeat(400))).toBe(3);
  });

  it("строит excerpt без markdown-разметки", () => {
    const excerpt = excerptFromMarkdown("# Заголовок\n\n**Текст** и [ссылка](https://example.com).");
    expect(excerpt).toContain("Заголовок");
    expect(excerpt).not.toContain("#");
    expect(excerpt).not.toContain("https://");
  });
});

describe("format helpers", () => {
  it("склоняет русские существительные", () => {
    expect(plural(1, "статья", "статьи", "статей")).toBe("статья");
    expect(plural(3, "статья", "статьи", "статей")).toBe("статьи");
    expect(plural(11, "статья", "статьи", "статей")).toBe("статей");
  });

  it("обрезает длинный текст", () => {
    expect(truncate("abcdef", 4)).toBe("abc…");
  });
});
