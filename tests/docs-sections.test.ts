import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DOC_SECTIONS } from "@/lib/docs-sections";

const root = process.cwd();

describe("docs section registry", () => {
  it("maps every section to an existing, non-trivial file", () => {
    for (const [key, section] of Object.entries(DOC_SECTIONS)) {
      const fullPath = path.join(root, section.file);
      expect(existsSync(fullPath), `missing file for section ${key}: ${section.file}`).toBe(true);
      const content = readFileSync(fullPath, "utf8");
      expect(content.trim().length, `empty file for section ${key}: ${section.file}`).toBeGreaterThan(200);
    }
  });

  it("style-references resolves to a real document, not the fallback", () => {
    const section = DOC_SECTIONS["style-references"];
    expect(section).toBeDefined();
    const content = readFileSync(path.join(root, section.file), "utf8");
    expect(content).not.toContain("пока не найден");
    expect(content).toContain("Style Reference");
  });

  it("uses Russian section titles", () => {
    expect(DOC_SECTIONS["style-references"].title).toBe("Примеры стиля");
    expect(DOC_SECTIONS["prompts"].title).toBe("Промпты");
    expect(DOC_SECTIONS["prompt-preview"].title).toBe("Предпросмотр промпта");
  });

  it("docs page exposes section-aware metadata", () => {
    const src = readFileSync(path.join(root, "src/app/docs/page.tsx"), "utf8");
    expect(src).toContain("generateMetadata");
    expect(src).toContain("DOC_SECTIONS[section]");
  });
});
