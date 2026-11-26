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
  const url = "http://127.0.0.1:3188/model-review/cmwwhswxn000173vgwma1pba6";
  const page = await fetch(url);
  check("review page", page.ok, `HTTP ${page.status}`);
  const html = await page.text();
  check("full text block", html.includes("Полный текст"), "rendered article is visible");
  check("raw markdown block", html.includes("Исходный Markdown"), "source markdown is available");
  check("download link", html.includes("Скачать Markdown"), "download action is present");
  check("concept/brief warning", html.includes("Brief изменил параметры выбранной концепции"), "difference warning is visible");
  check("required claims label", html.includes("Required Claims"), "claims are not called sources");
  check("sources zero", html.includes("Внешние источники не приложены"), "missing sources are shown honestly");
  check("character count", html.includes("3646"), "article character count is visible");
  check("versions", html.includes("Версии статьи") && html.includes("v2"), "article versions are visible");
  const download = await fetch("http://127.0.0.1:3188/api/articles/cmwwlfqtb000f73bkji5es5ac/markdown");
  check("download markdown", download.ok, `HTTP ${download.status}`);
  const markdown = await download.text();
  check("download body", markdown.length >= 3000, `length=${markdown.length}`);
  check("no trace token in markdown", !markdown.includes("ModelCallTrace") && !markdown.includes("promptHash"), "markdown is clean");
  console.log("MODEL REVIEW DISPLAY E2E OK");
}
main().catch((error) => {
  console.error("MODEL REVIEW DISPLAY E2E FAILED");
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
export {};
