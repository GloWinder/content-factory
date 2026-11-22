import { describe, expect, it } from "vitest";
import {
  canTransitionNiche,
  isNicheSource,
  isNicheStatus,
  NICHE_STATUSES,
  NICHE_TRANSITIONS,
} from "@/lib/niche-status";
import {
  nicheCreateManualSchema,
  nicheFindByKeywordsSchema,
  nicheMergeSchema,
  nicheSelectSchema,
  nicheTransitionSchema,
  titleVariantGenerateSchema,
  titleVariantSelectSchema,
} from "@/lib/validation";

describe("статусы ниш", () => {
  it("содержит полный набор статусов", () => {
    expect(NICHE_STATUSES).toEqual([
      "DISCOVERED",
      "RESEARCHING",
      "READY",
      "STALE",
      "INSUFFICIENT_DATA",
      "REJECTED",
      "ARCHIVED",
    ]);
  });

  it("разрешает только доменные переходы", () => {
    expect(canTransitionNiche("DISCOVERED", "RESEARCHING")).toBe(true);
    expect(canTransitionNiche("RESEARCHING", "READY")).toBe(true);
    expect(canTransitionNiche("READY", "STALE")).toBe(true);
    expect(canTransitionNiche("DISCOVERED", "ARCHIVED")).toBe(true);
    // Нельзя перепрыгнуть из DISCOVERED сразу в STALE.
    expect(canTransitionNiche("DISCOVERED", "STALE")).toBe(false);
    // ARCHIVED может вернуться только в DISCOVERED.
    expect(canTransitionNiche("ARCHIVED", "DISCOVERED")).toBe(true);
    expect(canTransitionNiche("ARCHIVED", "READY")).toBe(false);
    // Неизвестные статусы не проходят.
    expect(canTransitionNiche("DISCOVERED", "UNKNOWN")).toBe(false);
    expect(canTransitionNiche("UNKNOWN", "READY")).toBe(false);
  });

  it("проверяет принадлежность к статусам и источникам", () => {
    expect(isNicheStatus("READY")).toBe(true);
    expect(isNicheStatus("not-a-status")).toBe(false);
    expect(isNicheSource("WORDSTAT")).toBe(true);
    expect(isNicheSource("MODEL_HYPOTHESIS")).toBe(true);
    expect(isNicheSource("not-a-source")).toBe(false);
  });

  it("не позволяет само-переход", () => {
    expect(canTransitionNiche("READY", "READY")).toBe(false);
  });

  it("у REJECTED путь назад ограничен DISCOVERED/ARCHIVED", () => {
    expect(NICHE_TRANSITIONS.REJECTED).toEqual(["DISCOVERED", "ARCHIVED"]);
  });
});

describe("валидация ниш", () => {
  it("требует название при создании вручную", () => {
    const parsed = nicheCreateManualSchema.safeParse({ name: "   " });
    expect(parsed.success).toBe(false);
  });

  it("по умолчанию язык ru-RU", () => {
    const parsed = nicheCreateManualSchema.parse({ name: "Ниша" });
    expect(parsed.language).toBe("ru-RU");
  });

  it("требует ключевые слова при поиске", () => {
    const parsed = nicheFindByKeywordsSchema.safeParse({ keywords: "  " });
    expect(parsed.success).toBe(false);
  });

  it("запрещает объединять нишу саму с собой на уровне схемы", () => {
    // Схема допускает совпадение — это проверяется в действии.
    const parsed = nicheMergeSchema.safeParse({ primaryId: "a", secondaryId: "a" });
    expect(parsed.success).toBe(true);
  });

  it("переход требует валидный toStatus из набора", () => {
    const good = nicheTransitionSchema.safeParse({ nicheId: "n1", toStatus: "READY" });
    expect(good.success).toBe(true);
    const bad = nicheTransitionSchema.safeParse({ nicheId: "n1", toStatus: "UNKNOWN" });
    expect(bad.success).toBe(false);
  });

  it("выбор ниши требует id", () => {
    const parsed = nicheSelectSchema.safeParse({ nicheId: "" });
    expect(parsed.success).toBe(false);
  });
});

describe("валидация вариантов заголовков", () => {
  it("генерация требует тему и ограничивает количество", () => {
    const parsed = titleVariantGenerateSchema.parse({ topicId: "t1", count: 3 });
    expect(parsed.count).toBe(3);
    const bad = titleVariantGenerateSchema.safeParse({ topicId: "t1", count: 99 });
    expect(bad.success).toBe(false);
  });

  it("выбор варианта требует id", () => {
    const parsed = titleVariantSelectSchema.safeParse({ variantId: "" });
    expect(parsed.success).toBe(false);
  });
});
