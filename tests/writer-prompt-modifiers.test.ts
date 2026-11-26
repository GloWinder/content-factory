import { describe, expect, it } from "vitest";
import {
  WRITER_PRESETS,
  assessConceptBriefPreservation,
  cleanInstruction,
  compileWriterPrompt,
  isProtectedModifier,
  normalizeCategory,
  normalizeScope,
  normalizeSource,
  normalizeStrength,
  pluralizeInstructions,
  resolveWriterContextData,
  sortModifiers,
  type PromptModifier,
} from "@/lib/writer-prompt-modifiers";

describe("writer prompt modifiers core", () => {
  it("normalizes allowed values and falls back safely", () => {
    expect(normalizeCategory("tone")).toBe("CUSTOM");
    expect(normalizeCategory("TONE")).toBe("TONE");
    expect(normalizeStrength("REQUIRED")).toBe("REQUIRED");
    expect(normalizeStrength("unknown")).toBe("PREFERRED");
    expect(normalizeScope("ARTICLE")).toBe("ARTICLE");
    expect(normalizeScope("unknown")).toBe("PROJECT");
    expect(normalizeSource("PRESET")).toBe("PRESET");
    expect(normalizeSource("unknown")).toBe("USER_CREATED");
  });

  it("sorts modifiers by strength, priority, category and id", () => {
    const modifiers = [
      { id: "b", strength: "PREFERRED", priority: 10, category: "STYLE" },
      { id: "a", strength: "REQUIRED", priority: 10, category: "TONE" },
      { id: "c", strength: "FORBIDDEN", priority: 1, category: "FORBIDDEN_PATTERN" },
    ] as PromptModifier[];
    expect(sortModifiers(modifiers).map((item) => item.id)).toEqual(["a", "b", "c"]);
  });

  it("compiles deterministic output and stable hash", () => {
    const profile = { id: "profile-1", version: 1, name: "Profile", description: "Desc", language: "ru-RU" };
    const modifiers = [
      { id: "m1", profileId: "profile-1", category: "TONE", instruction: "Пиши мягко.", strength: "REQUIRED", priority: 10, enabled: true, scope: "PROJECT", source: "USER_CREATED", provenanceJson: "{}", createdAt: new Date(), updatedAt: new Date() },
    ] as PromptModifier[];
    const first = compileWriterPrompt({ profile, modifiers, audience: "женщины 30–55", targetCharacters: 3700 });
    const second = compileWriterPrompt({ profile, modifiers, audience: "женщины 30–55", targetCharacters: 3700 });
    expect(first.compiledHash).toBe(second.compiledHash);
    expect(first.modifierIds).toEqual(["m1"]);
    expect(first.sections.some((section) => section.title === "Required Modifiers")).toBe(true);
    expect(first.sections.some((section) => section.title === "Forbidden Patterns")).toBe(false);
  });

  it("detects required conflicts", () => {
    const profile = { id: "profile-1", version: 1, name: "Profile", description: null, language: "ru-RU" };
    const modifiers = [
      { id: "m1", profileId: "profile-1", category: "STYLE", instruction: "Пиши коротко.", strength: "REQUIRED", priority: 10, enabled: true, scope: "PROJECT", source: "USER_CREATED", provenanceJson: "{}", createdAt: new Date(), updatedAt: new Date() },
      { id: "m2", profileId: "profile-1", category: "STYLE", instruction: "Пиши длинно.", strength: "REQUIRED", priority: 20, enabled: true, scope: "PROJECT", source: "USER_CREATED", provenanceJson: "{}", createdAt: new Date(), updatedAt: new Date() },
    ] as PromptModifier[];
    const compiled = compileWriterPrompt({ profile, modifiers });
    expect(compiled.rejectedConflicts.length).toBeGreaterThan(0);
  });

  it("excludes disabled modifiers", () => {
    const profile = { id: "profile-1", version: 1, name: "Profile", description: null, language: "ru-RU" };
    const modifiers = [
      { id: "m1", profileId: "profile-1", category: "TONE", instruction: "Не пиши строго.", strength: "REQUIRED", priority: 10, enabled: false, scope: "PROJECT", source: "USER_CREATED", provenanceJson: "{}", createdAt: new Date(), updatedAt: new Date() },
    ] as PromptModifier[];
    const compiled = compileWriterPrompt({ profile, modifiers });
    expect(compiled.modifierIds).toEqual([]);
  });

  it("detects Concept/Brief preservation mismatch", () => {
    const result = assessConceptBriefPreservation(
      { title: "Concept", angle: "7 дней, 4 группы", format: "Чек-лист", cta: "CTA", structure: ["шаг"] },
      { title: "Brief", outline: "месяц, 4–5 групп", cta: "CTA" },
    );
    expect(result.ok).toBe(false);
    expect(result.warnings.join(" ")).toContain("7 дней");
    expect(result.warnings.join(" ")).toContain("4–5 групп");
  });

  it("resolves audience and channel without substituting project name or environment", () => {
    const result = resolveWriterContextData({
      projectAudience: "Операционные директора",
      projectChannel: "Блог на сайте",
      articleAudience: "BI-команды",
      articleChannel: "Telegram",
    });
    expect(result.audience).toBe("BI-команды");
    expect(result.channel).toBe("Telegram");
    expect(result.audience).not.toBe("Пульс — операционная аналитика");
    expect(result.channel).not.toBe("TEST");
  });

  it("shows honest unknown audience and channel", () => {
    const result = resolveWriterContextData({});
    expect(result.audience).toBe("Аудитория не указана");
    expect(result.channel).toBe("Канал не указан");
    expect(result.isUnknownAudience).toBe(true);
    expect(result.isUnknownChannel).toBe(true);
  });

  it("normalizes punctuation without double dots or semicolon-dot", () => {
    expect(cleanInstruction("Используй мягкий тон.;")).toBe("Используй мягкий тон.");
    expect(cleanInstruction("Не используй канцелярит..")).toBe("Не используй канцелярит.");
    expect(cleanInstruction("Пиши просто")).toBe("Пиши просто.");
  });

  it("pluralizes instructions correctly", () => {
    expect(pluralizeInstructions(1)).toBe("1 инструкция");
    expect(pluralizeInstructions(2)).toBe("2 инструкции");
    expect(pluralizeInstructions(5)).toBe("5 инструкций");
    expect(pluralizeInstructions(31)).toBe("31 инструкция");
  });

  it("protects required project-default rules", () => {
    const modifier = {
      id: "m1", profileId: "p1", category: "FACTUALITY", instruction: "Не выдумывать.", strength: "REQUIRED", priority: 10, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT", provenanceJson: "{}", createdAt: new Date(), updatedAt: new Date(),
    } as PromptModifier;
    expect(isProtectedModifier(modifier)).toBe(true);
  });

  it("applies Dzen length modifier only to Dzen channel", () => {
    const profile = { id: "profile-1", version: 1, name: "Profile", description: null, language: "ru-RU" };
    const modifiers = [
      { id: "m1", profileId: "profile-1", category: "LENGTH", instruction: "Для DZEN ориентироваться примерно на 3700 символов.", strength: "PREFERRED", priority: 40, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT", provenanceJson: "{}", createdAt: new Date(), updatedAt: new Date() },
    ] as PromptModifier[];
    const dzen = compileWriterPrompt({ profile, modifiers, channel: "DZEN", targetCharacters: null });
    const blog = compileWriterPrompt({ profile, modifiers, channel: "Блог на сайте", targetCharacters: null });
    expect(dzen.sections.some((section) => section.items.some((item) => item.includes("3700")))).toBe(true);
    expect(blog.sections.some((section) => section.items.some((item) => item.includes("3700")))).toBe(false);
  });

  it("lets explicit Brief target override Dzen modifier", () => {
    const profile = { id: "profile-1", version: 1, name: "Profile", description: null, language: "ru-RU" };
    const modifiers = [
      { id: "m1", profileId: "profile-1", category: "LENGTH", instruction: "Для DZEN ориентироваться примерно на 3700 символов.", strength: "PREFERRED", priority: 40, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT", provenanceJson: "{}", createdAt: new Date(), updatedAt: new Date() },
    ] as PromptModifier[];
    const compiled = compileWriterPrompt({ profile, modifiers, channel: "Дзен", targetCharacters: 2500 });
    expect(compiled.sections.some((section) => section.title === "Length" && section.items.includes("Target characters: 2500."))).toBe(true);
  });

  it("has six visible presets", () => {
    expect(WRITER_PRESETS.map((preset) => preset.key)).toEqual([
      "conversational", "calm_expert", "practical_helper", "soft", "not_too_strict", "dzen",
    ]);
  });
});
