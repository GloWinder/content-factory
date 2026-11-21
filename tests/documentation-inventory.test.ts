import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const agentsDir = path.join(root, ".opencode", "agents");
const skillsDir = path.join(root, ".opencode", "skills");
const agentsDoc = readFileSync(path.join(root, "docs", "content-agents.md"), "utf8");
const skillsDoc = readFileSync(path.join(root, "docs", "content-skills.md"), "utf8");
const readme = readFileSync(path.join(root, "README.md"), "utf8");

const agentIds = readdirSync(agentsDir)
  .filter((name) => name.endsWith(".md"))
  .map((name) => name.replace(/\.md$/, ""))
  .sort();

const skillIds = readdirSync(skillsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && readFileSync(path.join(skillsDir, entry.name, "SKILL.md"), "utf8"))
  .map((entry) => entry.name)
  .sort();

describe("documentation inventory consistency", () => {
  it("agent and skill counts are factual", () => {
    expect(agentIds).toHaveLength(22);
    expect(skillIds).toHaveLength(32);
    expect(agentsDoc).toContain("22 агента");
    expect(agentsDoc).toContain("32 skill");
    expect(skillsDoc).toContain("32 skill");
    expect(readme).toContain("22 агент");
    expect(readme).toContain("32 skill");
  });

  it("all agents are documented", () => {
    for (const agentId of agentIds) {
      expect(agentsDoc, `missing agent ${agentId}`).toContain(agentId);
    }
  });

  it("all skills are documented exactly once in the matrix", () => {
    const matrixRows = skillsDoc
      .split(/\r?\n/)
      .filter((line) => line.startsWith("| `") && line.includes("` |"));
    expect(matrixRows).toHaveLength(skillIds.length);
    for (const skillId of skillIds) {
      const matches = matrixRows.filter((line) => line.startsWith(`| \`${skillId}\``));
      expect(matches, `missing or duplicated skill ${skillId}`).toHaveLength(1);
    }
  });

  it("critic-benchmark is an E2E scenario, not a skill", () => {
    expect(skillIds).not.toContain("critic-benchmark");
    expect(skillsDoc).not.toMatch(/\|\s*`critic-benchmark`/);
    expect(skillsDoc).toContain("E2E");
    expect(skillsDoc).toContain("npm run test:e2e:critic-benchmark");
  });

  it("the model routing table includes the new responsibilities", () => {
    expect(agentsDoc).toContain("competitor-researcher");
    expect(agentsDoc).toContain("performance-analyst");
    expect(agentsDoc).toContain("SYSTEM_SERVICE");
  });
});
