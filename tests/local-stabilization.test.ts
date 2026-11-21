import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  MODEL_ROLE_AGENTS,
  MODEL_ROLE_MODEL_REQUIRED,
  SUGGESTED_AGENT_ROLE,
  TASK_TYPES_BY_ROLE,
  roleForTaskType,
} from "@/lib/model-routing-types";

const root = process.cwd();
const agentsDir = path.join(root, ".opencode", "agents");
const skillsDir = path.join(root, ".opencode", "skills");

function agentText(id: string) {
  return readFileSync(path.join(agentsDir, `${id}.md`), "utf8");
}

function frontmatter(text: string) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return match?.[1] ?? "";
}

function skillPermissions(fm: string) {
  return [...fm.matchAll(/- action: skill\r?\n\s+resource: "([^"]+)"/g)].map((m) => m[1]);
}

function subagentPermissions(fm: string) {
  return [...fm.matchAll(/- action: subagent\r?\n\s+resource: "([^"]+)"/g)].map((m) => m[1]);
}

describe("director least privilege", () => {
  const fm = frontmatter(agentText("content-director"));
  const body = agentText("content-director");

  it("director has only the orchestration skill", () => {
    expect(skillPermissions(fm)).toEqual(["project-context"]);
  });

  it("director cannot execute implementation skills directly", () => {
    const forbidden = [
      "wordstat-browser-research",
      "search-results-research",
      "competitor-research",
      "article-writing",
      "fact-check",
      "seo-audit",
      "human-editing",
      "image-generation",
      "cms-draft",
      "cms-publishing",
    ];
    const allowed = new Set(skillPermissions(fm));
    for (const skill of forbidden) expect(allowed.has(skill)).toBe(false);
    expect(fm).not.toMatch(/- action: edit\b/);
    expect(fm).not.toMatch(/- action: shell\b/);
    expect(fm).not.toMatch(/- action: '?browser\*?'/);
  });

  it("director keeps specialized subagents", () => {
    const allowed = new Set(subagentPermissions(fm));
    expect(allowed.has("competitor-researcher")).toBe(true);
    expect(allowed.has("competitor-analyst")).toBe(true);
    expect(allowed.has("article-writer")).toBe(true);
    expect(allowed.has("publisher")).toBe(true);
    expect(body).toContain("Границы orchestration");
  });
});

describe("competitor responsibility separation", () => {
  it("researcher and analyst are different roles", () => {
    expect(SUGGESTED_AGENT_ROLE["competitor-researcher"]).toBe("RESEARCH_MODEL");
    expect(SUGGESTED_AGENT_ROLE["competitor-analyst"]).toBe("STRATEGY_MODEL");

    expect(MODEL_ROLE_AGENTS.RESEARCH_MODEL).toContain("competitor-researcher");
    expect(MODEL_ROLE_AGENTS.RESEARCH_MODEL).not.toContain("competitor-analyst");
    expect(MODEL_ROLE_AGENTS.STRATEGY_MODEL).toContain("competitor-analyst");
    expect(MODEL_ROLE_AGENTS.STRATEGY_MODEL).not.toContain("competitor-researcher");
  });

  it("task types are separated", () => {
    expect(roleForTaskType("COMPETITOR_RESEARCH")).toBe("RESEARCH_MODEL");
    expect(roleForTaskType("COMPETITOR_ANALYSIS")).toBe("STRATEGY_MODEL");
    expect(roleForTaskType("COMPETITOR_SOLUTION_ANALYSIS")).toBe("STRATEGY_MODEL");
  });

  it("researcher does not have strategic browser workflow and analyst does not fetch pages", () => {
    const researcher = agentText("competitor-researcher");
    const analyst = agentText("competitor-analyst");
    expect(researcher).toContain("competitor-research");
    expect(researcher).toContain("web-evidence-acquisition");
    expect(researcher).toContain("provenance");
    expect(analyst).not.toMatch(/- action: webfetch\b/);
    expect(analyst).not.toMatch(/- action: websearch\b/);
    expect(analyst).not.toMatch(/- action: '?browser\*?'/);
    expect(analyst).toContain("competitor-solution-analysis");
  });
});

describe("agent role completeness and service roles", () => {
  it("every agent file has a suggested role and every role has agents", () => {
    const files = readdirSync(agentsDir)
      .filter((name) => name.endsWith(".md"))
      .map((name) => name.replace(/\.md$/, ""))
      .sort();
    expect(files).toHaveLength(22);
    for (const agentId of files) {
      expect(SUGGESTED_AGENT_ROLE[agentId], `missing role for ${agentId}`).toBeDefined();
    }

    const mapped = Object.values(MODEL_ROLE_AGENTS).flat();
    expect(new Set(mapped).size).toBe(mapped.length);
    expect(new Set(mapped)).toEqual(new Set(files));
  });

  it("publisher is a SYSTEM_SERVICE without model requirement", () => {
    expect(SUGGESTED_AGENT_ROLE["publisher"]).toBe("SYSTEM_SERVICE");
    expect(MODEL_ROLE_AGENTS.SYSTEM_SERVICE).toEqual(["publisher"]);
    expect(MODEL_ROLE_MODEL_REQUIRED.SYSTEM_SERVICE).toBe(false);
    expect(TASK_TYPES_BY_ROLE.SYSTEM_SERVICE).toEqual([]);
    expect(TASK_TYPES_BY_ROLE.WRITER_MODEL).toContain("PUBLICATION_METADATA_PREPARATION");
  });

  it("performance analyst is routed as research and cannot change preferences", () => {
    expect(SUGGESTED_AGENT_ROLE["performance-analyst"]).toBe("RESEARCH_MODEL");
    expect(MODEL_ROLE_AGENTS.RESEARCH_MODEL).toContain("performance-analyst");
    expect(roleForTaskType("CONTENT_PERFORMANCE_ANALYSIS")).toBe("RESEARCH_MODEL");

    const text = agentText("performance-analyst");
    const fm = frontmatter(text);
    expect(text).toContain("вторичный сигнал Preference Learning");
    expect(text).toContain("PreferenceProfile");
    expect(fm).not.toMatch(/- action: websearch\b/);
    expect(fm).not.toMatch(/- action: webfetch\r?\n\s+resource: "https:\/\//);
  });

  it("UI separates service model roles from the technical role", () => {
    const ui = readFileSync(
      path.join(process.cwd(), "src", "app", "settings", "models", "page.tsx"),
      "utf8",
    );
    expect(ui).toContain("Служебные модельные роли");
    expect(ui).toContain("Технические роли");
    expect(ui).toContain("TECHNICAL_MODEL_ROLES");
    expect(ui).toContain("SYSTEM_SERVICE не является служебной модельной ролью");
  });

  it("publisher cannot use browser, shell or fetch CMS", () => {
    const text = agentText("publisher");
    const fm = frontmatter(text);
    expect(fm).not.toMatch(/- action: shell\b/);
    expect(fm).not.toMatch(/- action: '?browser\*?'/);
    expect(fm).not.toMatch(/- action: webfetch\b/);
    expect(text).toContain("modelRequired = false");
    expect(text).toContain("Publication Readiness");
    expect(text).toContain("PUBLICATION_METADATA_PREPARATION");
  });
});

describe("web evidence foundation", () => {
  const skills = [
    "browser-research",
    "wordstat-browser-research",
    "search-results-research",
    "competitor-research",
    "source-research",
  ];

  it("all five domain skills use the common foundation", () => {
    for (const skill of skills) {
      const text = readFileSync(path.join(skillsDir, skill, "SKILL.md"), "utf8");
      expect(text, `${skill} must reference web-evidence-acquisition`).toContain(
        "web-evidence-acquisition",
      );
    }
  });

  it("Wordstat authenticated queue remains explicit", () => {
    const text = readFileSync(
      path.join(skillsDir, "wordstat-browser-research", "SKILL.md"),
      "utf8",
    );
    expect(text).toContain("scripts/wordstat-api.mjs");
    expect(text).toContain("waiting_manual");
    expect(text).toContain("sourceExpression");
    expect(text).toContain("Не меняй авторизованный Wordstat workflow");
  });
});
