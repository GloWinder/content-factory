import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const file = path.join(process.cwd(), ".opencode", "skills", "project-context", "SKILL.md");
const text = readFileSync(file, "utf8");

describe("project-context least privilege", () => {
  it("is explicitly read-only and does not write artifacts", () => {
    expect(text).toContain("read-only");
    expect(text).toContain("`edit` — **не использовать**");
    expect(text).toContain("Skill ничего не сохраняет");
    expect(text).toContain("Результат возвращается в ответе");
    expect(text).not.toContain("Запиши контекстный пакет");
    expect(text).not.toContain("Файл: `work/");
  });

  it("only declares read/validation tools", () => {
    const tools = text.match(/## 4\. Используемые инструменты([\s\S]*?)## 5\./)?.[1] ?? "";
    expect(tools).toContain("`read`, `glob`, `grep`");
    expect(tools).toContain("`webfetch`");
    expect(tools).toContain("`edit` — **не использовать**");
    expect(tools).not.toContain("browser*");
    expect(tools).not.toContain("`shell` —");
  });

  it("does not execute implementation, CMS, routing or publication actions", () => {
    expect(text).not.toContain("cms-draft");
    expect(text).not.toContain("cms-publishing");
    expect(text).not.toContain("article-writing");
    expect(text).not.toContain("human-editing");
    expect(text).not.toContain("seo-audit");
    expect(text).not.toContain("image-generation");
    expect(text).not.toContain("callModel");
    expect(text).not.toContain("PUBLISH");
    expect(text).toContain("Менять readiness, Model Routing, PreferenceProfile или запускать реальные model calls");
  });
});
