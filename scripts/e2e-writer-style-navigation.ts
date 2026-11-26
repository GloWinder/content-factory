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
function check(name: string, condition: boolean, detail: string) {
  console.log(`${condition ? "PASS" : "FAIL"} ${name}: ${detail}`);
  if (!condition) throw new Error(`${name}: ${detail}`);
}
async function main() {
  await loadEnv();
  const base = "http://127.0.0.1:3191";
  const settings = await fetch(`${base}/settings`);
  check("settings page", settings.ok, `HTTP ${settings.status}`);
  const settingsHtml = await settings.text();
  check("settings has author/style group", settingsHtml.includes("Автор и стиль"), "group is visible");
  check("settings has profile link", settingsHtml.includes("/writer-profile"), "profile link is present");
  check("settings has references link", settingsHtml.includes("/style-references"), "references link is present");
  const profile = await fetch(`${base}/writer-profile`);
  check("profile page", profile.ok, `HTTP ${profile.status}`);
  const profileHtml = await profile.text();
  check("profile breadcrumb", profileHtml.includes("Настройки") && profileHtml.includes("Автор и стиль") && profileHtml.includes("Профиль автора"), "breadcrumb is visible");
  check("profile link to references", profileHtml.includes("/style-references"), "cross link is present");
  const references = await fetch(`${base}/style-references`);
  check("references page", references.ok, `HTTP ${references.status}`);
  const referencesHtml = await references.text();
  check("references breadcrumb", referencesHtml.includes("Настройки") && referencesHtml.includes("Автор и стиль") && referencesHtml.includes("Примеры стиля"), "breadcrumb is visible");
  check("references link to profile", referencesHtml.includes("/writer-profile"), "cross link is present");
  console.log("WRITER STYLE NAVIGATION E2E OK");
}
main().catch((error) => {
  console.error("WRITER STYLE NAVIGATION E2E FAILED");
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
export {};