#!/usr/bin/env node
async function loadEnv() {
  const { readFile } = await import("node:fs/promises");
  const path = await import("node:path");
  try { process.loadEnvFile(path.join(process.cwd(), ".env")); } catch {
    const content = await readFile(path.join(process.cwd(), ".env"), "utf8").catch(() => "");
    for (const line of content.split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
    }
  }
}
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
  if (!ok) throw new Error(`${name}: ${detail}`);
}
async function main() {
  await loadEnv();
  const base = process.env.CONTENT_FACTORY_BASE_URL ?? "http://127.0.0.1:3192";
  const settings = await fetch(`${base}/settings`);
  check("settings route", settings.ok, `HTTP ${settings.status}`);
  const settingsHtml = await settings.text();
  check("settings search", settingsHtml.includes("Найти настройку"), "search input present");
  check("author and style group", settingsHtml.includes("Автор и стиль"), "group present");
  check("profile link", settingsHtml.includes("/writer-profile"), "profile link present");
  check("references link", settingsHtml.includes("/style-references"), "references link present");
  for (const route of ["/writer-profile", "/style-references", "/prompts", "/settings/models", "/token-efficiency"]) {
    const resp = await fetch(`${base}${route}`);
    check(`route ${route}`, resp.ok, `HTTP ${resp.status}`);
  }
  console.log("UX SETTINGS FOUNDATION E2E OK");
}
main().catch((error) => {
  console.error("UX SETTINGS FOUNDATION E2E FAILED");
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
export {};
