import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

describe("research detail mobile overflow regression (390px)", () => {
  it("keyword phrases wrap instead of stretching the table", () => {
    const src = read("src/app/research/[id]/page.tsx");
    expect(src).toContain('td className="max-w-[280px] break-words text-fog-2"');
  });

  it("approval fingerprint breaks instead of overflowing the column", () => {
    const src = read("src/app/research/[id]/page.tsx");
    expect(src).toContain("break-all font-mono");
  });

  it("page header title wraps on narrow screens", () => {
    const src = read("src/components/ui.tsx");
    expect(src).toContain("sm:text-[30px] break-words");
  });

  it("grid columns allow shrink so long pre/table content cannot stretch the layout", () => {
    const src = read("src/app/research/[id]/page.tsx");
    expect(src).toContain('className="min-w-0 space-y-5 xl:col-span-2"');
    expect(src).toContain('className="min-w-0 space-y-5"');
  });
});
