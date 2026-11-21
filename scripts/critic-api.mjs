#!/usr/bin/env node
/**
 * CLI-мост к Content Critic.
 *
 *   node scripts/critic-api.mjs <articleId> [full-review|originality|ai-style|added-value|competitor-challenge] [--force]
 *
 * Читает CONTENT_FACTORY_API_TOKEN из .env и не печатает секрет.
 * Не публикует статью и не меняет CMS.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

const BASE = process.env.CONTENT_FACTORY_BASE_URL?.trim() || "http://localhost:3000";

async function readToken() {
  if (process.env.CONTENT_FACTORY_API_TOKEN?.trim()) {
    return process.env.CONTENT_FACTORY_API_TOKEN.trim();
  }
  const content = await readFile(path.join(process.cwd(), ".env"), "utf8").catch(() => "");
  const match = content.match(/^CONTENT_FACTORY_API_TOKEN=(.*)$/m);
  if (!match) return null;
  return match[1].trim().replace(/^["']|["']$/g, "");
}

function usage() {
  console.error(`Usage:
  node scripts/critic-api.mjs <articleId> [full-review|originality|ai-style|added-value|competitor-challenge] [--force]`);
  process.exitCode = 2;
}

async function main() {
  const [articleId, rawMode, ...rest] = process.argv.slice(2);
  if (!articleId) return usage();
  const modes = ["full-review", "originality", "ai-style", "added-value", "competitor-challenge"];
  const mode = rawMode && modes.includes(rawMode) ? rawMode : "full-review";
  const force = rest.includes("--force") || rawMode === "--force";
  const token = await readToken();
  if (!token) {
    console.error("CONTENT_FACTORY_API_TOKEN не задан в .env.");
    process.exitCode = 2;
    return;
  }

  const response = await fetch(`${BASE}/api/critic/review`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ articleId, mode, force, createdBy: "opencode" }),
  });
  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { ok: false, message: text.slice(0, 1000) };
  }
  console.log(JSON.stringify(json, null, 2));
  if (!response.ok || json.ok === false) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
