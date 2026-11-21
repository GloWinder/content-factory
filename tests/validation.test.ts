import { describe, expect, it } from "vitest";
import {
  articleSaveSchema,
  publicationConfirmSchema,
  publicationSchema,
  researchImportSchema,
  settingSchema,
} from "@/lib/validation";

describe("publication validation", () => {
  it("по умолчанию создаёт draft", () => {
    const parsed = publicationSchema.parse({
      articleId: "art_1",
      channel: "cms",
      mode: "draft",
    });
    expect(parsed.mode).toBe("draft");
  });

  it("требует явную фразу PUBLISH для подтверждения", () => {
    const bad = publicationConfirmSchema.safeParse({
      publicationId: "pub_1",
      confirmation: "publish",
    });
    expect(bad.success).toBe(false);

    const good = publicationConfirmSchema.safeParse({
      publicationId: "pub_1",
      confirmation: "PUBLISH",
    });
    expect(good.success).toBe(true);
  });

  it("не принимает неизвестный режим публикации", () => {
    const parsed = publicationSchema.safeParse({
      articleId: "art_1",
      channel: "cms",
      mode: "publish-now",
    });
    expect(parsed.success).toBe(false);
  });
});

describe("research import validation", () => {
  it("принимает массив запросов", () => {
    const parsed = researchImportSchema.parse({
      researchRunId: "run_1",
      region: "Россия",
      queries: [{ phrase: "операционная аналитика", frequency: 4100 }],
    });
    expect(parsed.queries[0].phrase).toBe("операционная аналитика");
  });

  it("отклоняет пустой импорт", () => {
    const parsed = researchImportSchema.safeParse({
      researchRunId: "run_1",
      region: "Россия",
      queries: [],
    });
    expect(parsed.success).toBe(false);
  });
});

describe("settings and article validation", () => {
  it("понимает чекбокс секрета как boolean", () => {
    const parsed = settingSchema.parse({
      key: "custom.setting",
      value: "value",
      isSecret: "on",
    });
    expect(parsed.isSecret).toBe(true);
  });

  it("не даёт сохранить статью без заголовка", () => {
    const parsed = articleSaveSchema.safeParse({
      articleId: "art_1",
      title: "   ",
      markdown: "text",
    });
    expect(parsed.success).toBe(false);
  });
});
