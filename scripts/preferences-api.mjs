#!/usr/bin/env node
/**
 * CLI к Preference Learning API.
 *
 *   node scripts/preferences-api.mjs status [environment]
 *   node scripts/preferences-api.mjs events [environment]
 *   node scripts/preferences-api.mjs analyze [environment]
 *   node scripts/preferences-api.mjs hypotheses [environment]
 *   node scripts/preferences-api.mjs profile [environment]
 *   node scripts/preferences-api.mjs context <agentId> <taskType> [environment]
 *   node scripts/preferences-api.mjs effectiveness-test
 *   node scripts/preferences-api.mjs drift [environment]
 *   node scripts/preferences-api.mjs history [environment]
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

const BASE = process.env.CONTENT_FACTORY_BASE_URL?.trim() || "http://localhost:3000";

async function readToken() {
  if (process.env.CONTENT_FACTORY_API_TOKEN?.trim()) return process.env.CONTENT_FACTORY_API_TOKEN.trim();
  const content = await readFile(path.join(process.cwd(), ".env"), "utf8").catch(() => "");
  const match = content.match(/^CONTENT_FACTORY_API_TOKEN=(.*)$/m);
  if (!match) return null;
  return match[1].trim().replace(/^["']|["']$/g, "");
}

function usage() {
  console.error(`Usage:
  node scripts/preferences-api.mjs status [environment]
  node scripts/preferences-api.mjs events [environment]
  node scripts/preferences-api.mjs analyze [environment]
  node scripts/preferences-api.mjs hypotheses [environment]
  node scripts/preferences-api.mjs profile [environment]
  node scripts/preferences-api.mjs context <agentId> <taskType> [environment]
  node scripts/preferences-api.mjs effectiveness-test
  node scripts/preferences-api.mjs drift [environment]
  node scripts/preferences-api.mjs history [environment]`);
  process.exitCode = 2;
}

async function call(method, endpoint, body) {
  const token = await readToken();
  if (!token) {
    console.error("CONTENT_FACTORY_API_TOKEN не задан в .env.");
    process.exitCode = 2;
    return null;
  }
  const response = await fetch(`${BASE}${endpoint}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { ok: false, message: text.slice(0, 2000) };
  }
  console.log(JSON.stringify(json, null, 2));
  if (!response.ok || json.ok === false) process.exitCode = 1;
  return json;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const environment = (args[0] || "TEST").toUpperCase();
  switch (command) {
    case "status":
      await call("GET", `/api/preferences?environment=${encodeURIComponent(environment)}`);
      break;
    case "events":
      await call("GET", `/api/preferences/events?environment=${encodeURIComponent(environment)}`);
      break;
    case "analyze":
      await call("POST", "/api/preferences/analyze", { environment });
      break;
    case "hypotheses":
      await call("GET", `/api/preferences/hypotheses?environment=${encodeURIComponent(environment)}`);
      break;
    case "profile":
      await call("GET", `/api/preferences/profiles?environment=${encodeURIComponent(environment)}`);
      break;
    case "context": {
      const [agentId, taskType, rawEnv = "TEST"] = args;
      if (!agentId || !taskType) return usage();
      await call(
        "GET",
        `/api/preferences/context-preview?environment=${encodeURIComponent(rawEnv.toUpperCase())}&agentId=${encodeURIComponent(agentId)}&taskType=${encodeURIComponent(taskType)}`,
      );
      break;
    }
    case "effectiveness-test":
      console.error("Для теста нужны profileId, taskType и blind evaluation JSON; используйте POST /api/preferences/effectiveness-test из UI или API.");
      usage();
      break;
    case "drift":
      await call("POST", "/api/preferences/drift", { environment });
      break;
    case "history":
      await call("GET", `/api/preferences/history?environment=${encodeURIComponent(environment)}`);
      break;
    default:
      return usage();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
