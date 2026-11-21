#!/usr/bin/env node
/**
 * CLI к Token Efficiency API.
 *
 *   node scripts/token-efficiency-api.mjs status [environment]
 *   node scripts/token-efficiency-api.mjs analyze [environment]
 *   node scripts/token-efficiency-api.mjs calls [environment]
 *   node scripts/token-efficiency-api.mjs agent <agentId> [environment]
 *   node scripts/token-efficiency-api.mjs role <role> [environment]
 *   node scripts/token-efficiency-api.mjs recommendations [environment]
 *   node scripts/token-efficiency-api.mjs budgets [environment]
 *   node scripts/token-efficiency-api.mjs history [environment]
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
  node scripts/token-efficiency-api.mjs status [environment]
  node scripts/token-efficiency-api.mjs analyze [environment]
  node scripts/token-efficiency-api.mjs calls [environment]
  node scripts/token-efficiency-api.mjs agent <agentId> [environment]
  node scripts/token-efficiency-api.mjs role <role> [environment]
  node scripts/token-efficiency-api.mjs recommendations [environment]
  node scripts/token-efficiency-api.mjs budgets [environment]
  node scripts/token-efficiency-api.mjs history [environment]`);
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
      await call("GET", `/api/token-efficiency/overview?environment=${encodeURIComponent(environment)}`);
      break;
    case "analyze":
      await call("POST", "/api/token-efficiency/analyze", { environment });
      break;
    case "calls":
      await call("GET", `/api/token-efficiency/calls?environment=${encodeURIComponent(environment)}`);
      break;
    case "agent":
      if (!args[0]) return usage();
      await call("GET", `/api/token-efficiency/agents?environment=${encodeURIComponent(environment)}`);
      break;
    case "role":
      if (!args[0]) return usage();
      await call("GET", `/api/token-efficiency/roles?environment=${encodeURIComponent(environment)}`);
      break;
    case "recommendations":
      await call("GET", `/api/token-efficiency/recommendations?environment=${encodeURIComponent(environment)}`);
      break;
    case "budgets":
      await call("GET", `/api/token-efficiency/budgets?environment=${encodeURIComponent(environment)}`);
      break;
    case "history":
      await call("GET", "/api/token-efficiency/history");
      break;
    default:
      return usage();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
