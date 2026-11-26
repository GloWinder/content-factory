#!/usr/bin/env node
/**
 * Budget Editor UX smoke test.
 *
 * Seeds a deterministic, testRun-scoped TokenBudget fixture (no model calls, no
 * publication), verifies the budgets page and the exact-record edit view render
 * it, then deletes only that fixture. The integration/production database is
 * never mutated beyond the scoped fixture that this script removes itself.
 */
import { prisma } from "../src/lib/db";

async function loadEnv() {
  const { readFile } = await import("node:fs/promises");
  const path = await import("node:path");
  try {
    process.loadEnvFile(path.join(process.cwd(), ".env"));
  } catch {
    const content = await readFile(path.join(process.cwd(), ".env"), "utf8").catch(() => "");
    for (const line of content.split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
    }
  }
}

async function fetchWithFallback(pathname: string) {
  const candidates = process.env.CONTENT_FACTORY_BASE_URL
    ? [process.env.CONTENT_FACTORY_BASE_URL]
    : ["http://127.0.0.1:3188", "http://127.0.0.1:3000", "http://localhost:3000"];
  let lastError: unknown;
  for (const base of candidates) {
    try {
      const url = new URL(pathname, base);
      const response = await fetch(url);
      return { base, response, url };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("No reachable server");
}

function check(name: string, condition: boolean, detail: string) {
  console.log(`${condition ? "PASS" : "FAIL"} ${name}: ${detail}`);
  if (!condition) throw new Error(`${name}: ${detail}`);
}

async function main() {
  await loadEnv();
  const project = await prisma.project.findFirst({ orderBy: { createdAt: "asc" } });
  check("project exists", Boolean(project), "a project is available for the scoped fixture");

  const testRunId = `e2e-budget-ux-${Date.now()}`;
  const scopeValue = `budget-ux-agent-${testRunId}`;
  const fixture = await prisma.tokenBudget.create({
    data: {
      projectId: project!.id,
      environment: "TEST",
      scopeType: "AGENT",
      scopeValue,
      periodType: "DAY",
      limitType: "CALL_COUNT",
      limitValue: 100,
      warningThreshold: 0.8,
      action: "BLOCK",
      enabled: true,
      testRunId,
      createdBy: "e2e-budget-editor-ux",
      updatedBy: "e2e-budget-editor-ux",
    },
  });

  try {
    const health = await fetchWithFallback("/api/health");
    check("health endpoint", health.response.ok, `HTTP ${health.response.status} via ${health.base}`);
    const page = await fetchWithFallback("/token-efficiency?tab=budgets&environment=TEST");
    check("budgets page", page.response.ok, `HTTP ${page.response.status} via ${page.base}`);
    const html = await page.response.text();
    check("budget row", html.includes(scopeValue) && html.includes("CALL_COUNT"), "fixture row renders scope and limit type");
    check("edit button", html.includes("Редактировать"), "row edit action is rendered");
    check("create button", html.includes("Создать бюджет"), "separate create action is rendered");
    check("read-only composite markers", html.includes("Composite key в Edit mode read-only") || html.includes("composite key"), "edit mode explains read-only key");
    check("enabled column", html.includes("Enabled") || html.includes("Включён") || html.includes("включён"), "enabled state is visible");
    check("readiness preview", html.includes("Readiness preview"), "readiness preview is rendered without model call");
    check("scope value guard", html.includes("значение 8 вводить в Limit value"), "scope value cannot receive limit value");
    check("no delete without backend", !html.includes("Удалить бюджет"), "delete is not exposed without safe backend action");

    const editPage = await fetchWithFallback(`/token-efficiency?tab=budgets&environment=TEST&edit=${fixture.id}`);
    check("edit record page", editPage.response.ok, `HTTP ${editPage.response.status}`);
    const editHtml = await editPage.response.text();
    check("edit loads exact record", editHtml.includes("Редактирование бюджета") && editHtml.includes("100"), "edit mode loads the fixture limit value");
  } finally {
    await prisma.tokenBudget.deleteMany({ where: { testRunId } });
  }

  const remaining = await prisma.tokenBudget.count({ where: { testRunId } });
  check("fixture cleanup", remaining === 0, "only the scoped fixture was removed");
  console.log("BUDGET EDITOR UX E2E OK (scoped fixture, no model calls, no publications, DB restored).");
}

main()
  .catch((error) => {
    console.error("BUDGET EDITOR UX E2E FAILED");
    console.error(error instanceof Error ? error.stack : error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

export {};
