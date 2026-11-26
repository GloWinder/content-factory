import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { searchSettings } from "@/lib/settings-search";
import { getUxHelp } from "@/lib/ux-help";
import { MODEL_ROLE_LABELS } from "@/lib/model-routing-types";

const root = process.cwd();
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

describe("settings search aliases", () => {
  it("finds the expected entry for each query", () => {
    expect(searchSettings("автор").some((e) => e.key === "writer.profile")).toBe(true);
    expect(searchSettings("стиль").some((e) => e.key === "writer.profile")).toBe(true);
    expect(searchSettings("примеры стиля").some((e) => e.key === "style.reference")).toBe(true);
    expect(searchSettings("промпт").some((e) => e.key === "prompt.registry")).toBe(true);
    expect(searchSettings("стоимость").some((e) => e.key === "budget.limit")).toBe(true);
    expect(searchSettings("токены").some((e) => e.key === "budget.limit")).toBe(true);
    expect(searchSettings("модель").some((e) => e.key === "model.temperature")).toBe(true);
    expect(searchSettings("длина текста").some((e) => e.key === "writer.profile")).toBe(true);
    expect(searchSettings("длина текста").some((e) => e.key === "model.maxOutputTokens")).toBe(true);
    expect(searchSettings("объём статьи").some((e) => e.key === "model.maxOutputTokens")).toBe(true);
    expect(searchSettings("максимальный ответ").some((e) => e.key === "model.maxOutputTokens")).toBe(true);
  });

  it("has a dedicated entry for style references", () => {
    const entry = searchSettings("примеры стиля").find((e) => e.key === "style.reference");
    expect(entry?.route).toBe("/style-references");
  });
});

describe("prompt help", () => {
  it("prompt.version explains versioning, preview and safety, and routes to prompts docs", () => {
    const help = getUxHelp("prompt.version");
    expect(help).toBeTruthy();
    expect(help?.docsRoute).toBe("/docs?section=prompts");
    expect(help?.short).toContain("версию");
    expect(help?.short).toContain("вызов модели");
  });

  it("prompts page uses prompt.version, not writer.profile", () => {
    const src = read("src/app/prompts/page.tsx");
    expect(src).toContain('helpKey="prompt.version"');
    expect(src).not.toContain('helpKey="writer.profile"');
  });
});

describe("russian simple UX labels", () => {
  it("translates the model role labels in scope", () => {
    expect(MODEL_ROLE_LABELS.STRATEGY_MODEL).toBe("Стратегическая модель");
    expect(MODEL_ROLE_LABELS.CODING_MODEL).toBe("Модель для кода");
  });

  it("writer profile eyebrow is Russian", () => {
    const src = read("src/app/writer-profile/page.tsx");
    expect(src).toContain('eyebrow="Профиль автора"');
    expect(src).not.toContain('eyebrow="Writer Profile"');
  });

  it("token efficiency tabs are Russian", () => {
    const src = read("src/app/token-efficiency/page.tsx");
    const russian: Array<[string, string]> = [
      ["overview", "Обзор"], ["calls", "Вызовы"], ["context", "Контекст"],
      ["agents", "Агенты"], ["roles", "Роли"], ["cache", "Кэш"],
      ["recommendations", "Рекомендации"], ["experiments", "Эксперименты"],
      ["budgets", "Лимиты"], ["history", "История"],
    ];
    const english: Array<[string, string]> = [
      ["overview", "Overview"], ["calls", "Calls"], ["context", "Context"],
      ["agents", "Agents"], ["roles", "Roles"], ["cache", "Cache"],
      ["recommendations", "Recommendations"], ["experiments", "Experiments"],
      ["budgets", "Budgets"], ["history", "History"],
    ];
    for (const [key, label] of russian) {
      expect(src, `tab ${key} should be Russian`).toContain(`["${key}", "${label}"]`);
    }
    for (const [key, en] of english) {
      expect(src, `English tab ${en} still present`).not.toContain(`["${key}", "${en}"]`);
    }
  });

  it("settings page translates the listed feature labels", () => {
    const src = read("src/app/settings/page.tsx");
    expect(src).toContain('title="Критик контента"');
    expect(src).toContain('title="Выбор модели"');
    expect(src).not.toContain('title="Content Critic"');
    expect(src).not.toContain('title="Model Routing"');
    expect(src).not.toContain("Открыть Model Arena");
  });

  it("settings models page translates routing preview and arena", () => {
    const src = read("src/app/settings/models/page.tsx");
    expect(src).toContain("Предпросмотр выбора модели");
    expect(src).not.toContain('"Routing Preview"');
    expect(src).not.toContain('"Model Arena"');
  });

  it("style references editor translates allowed use and ownership", () => {
    const src = read("src/components/style-references-editor.tsx");
    expect(src).toContain("Разрешённое использование");
    expect(src).toContain("Права на материал");
    expect(src).not.toContain(">Allowed use");
    expect(src).not.toContain(">Ownership");
    expect(src).not.toContain("Positive и Negative");
  });
});
