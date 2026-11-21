import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const benchmarkDir = path.join(root, "benchmarks", "human-editing-skill-benchmark");
const externalDir = path.join(root, "benchmarks", "external-skills", "copy-editing");
const config = JSON.parse(readFileSync(path.join(benchmarkDir, "benchmark.json"), "utf8"));

describe("HUMAN_EDITING_SKILL_BENCHMARK static preparation", () => {
  it("is prepared for exactly 4 fixtures x 3 modes without running", () => {
    expect(config.id).toBe("HUMAN_EDITING_SKILL_BENCHMARK");
    expect(config.status).toBe("STATIC_READY_AWAITING_APPROVAL");
    expect(config.waitingFor).toBe("HUMAN_EDITING_BENCHMARK_REVIEW");
    expect(config.fixtures).toHaveLength(4);
    expect(config.modes.map((mode: { id: string }) => mode.id)).toEqual(["A", "B", "C"]);
    expect(config.expectedModelCalls).toBe(12);
    expect(config.safety.noRealModelCallsBeforeApproval).toBe(true);
    expect(config.safety.noAutomaticWinnerApplication).toBe(true);
  });

  it("uses one frozen model configuration and identical generation settings", () => {
    expect(config.modelConfiguration.sameForAllModes).toBe(true);
    expect(config.modelConfiguration.slot).toBeTruthy();
    expect(config.generation.sameForAllModes).toBe(true);
    expect(config.generation.maxOutputTokens).toBe(1200);
    expect(config.generation.reasoningMode).toBe("STANDARD");
  });

  it("every fixture has the required review metadata", () => {
    const required = [
      "## Input text",
      "## Immutable facts",
      "## Forbidden claims",
      "## Required meaning",
      "## Allowed stylistic changes",
      "## Expected non-changes",
    ];
    for (const fixture of config.fixtures as Array<{ id: string; path: string }>) {
      const file = path.join(root, fixture.path);
      expect(existsSync(file), fixture.path).toBe(true);
      const text = readFileSync(file, "utf8");
      for (const heading of required) expect(text, `${fixture.id}: ${heading}`).toContain(heading);
    }
  });

  it("external copy-editing copy is isolated, MIT and script-free", () => {
    expect(existsSync(path.join(externalDir, "SKILL.md"))).toBe(true);
    expect(existsSync(path.join(externalDir, "PROVENANCE.md"))).toBe(true);
    expect(readFileSync(path.join(externalDir, "LICENSE"), "utf8")).toContain("MIT License");
    expect(readFileSync(path.join(externalDir, "PROVENANCE.md"), "utf8")).toContain(
      "5b2b400eec1e7e1cec76245a715d0b0d4fd2a9c1",
    );
    const files = readdirSync(externalDir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name);
    for (const name of files) {
      expect(name).not.toMatch(/\.(sh|ps1|bat|cmd|js|mjs|ts|py)$/);
    }
  });

  it("blind mapping is not committed and no outputs are prepared as results", () => {
    expect(existsSync(path.join(benchmarkDir, "review", "blind-mapping.local.json"))).toBe(false);
    expect(existsSync(path.join(benchmarkDir, "outputs"))).toBe(false);
    expect(config.blindReview.hideModeAndSkillUntilEvaluationComplete).toBe(true);
    expect(config.blindReview.noAutomaticPromotion).toBe(true);
  });
});
