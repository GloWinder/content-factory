import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

describe("mobile responsive regressions", () => {
  it("settings cards allow shrink and wrap long values", () => {
    const src = read("src/app/settings/page.tsx");
    expect(src).toContain("min-w-0");
    expect(src).toContain("break-all");
    expect(src).not.toContain("truncate font-mono text-[11px] text-fog-2");
  });

  it("field help popup is collision-aware and clamped", () => {
    const src = read("src/components/field-help.tsx");
    expect(src).toContain("computePlacement");
    expect(src).toContain("right-0");
    expect(src).toContain("maxWidth");
  });

  it("field help keeps the popup open when keyboard focus moves into it", () => {
    const src = read("src/components/field-help.tsx");
    expect(src).toContain("relatedTarget");
    expect(src).toContain("popupRef.current?.contains(next)");
  });
});
