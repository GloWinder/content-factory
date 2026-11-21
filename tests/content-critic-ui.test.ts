import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.join(process.cwd(), "src");
const FORBIDDEN = [
  /вероятность ии/i,
  /процент текста.{0,20}ии/i,
  /гарантированно человеческий/i,
  /гарантированно уникальный/i,
  /гарантированно попад[её]т в топ/i,
];

async function files(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const result: string[] = [];
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...(await files(full)));
    else if (/\.(tsx?|mdx?)$/.test(entry.name)) result.push(full);
  }
  return result;
}

describe("Content Critic UI wording", () => {
  it("не содержит запрещённых формулировок об авторстве и гарантиях", async () => {
    const all = await files(ROOT);
    const violations: string[] = [];
    for (const file of all) {
      const content = await readFile(file, "utf8");
      for (const pattern of FORBIDDEN) {
        if (pattern.test(content)) {
          violations.push(`${path.relative(ROOT, file)}: ${pattern}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
