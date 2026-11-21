#!/usr/bin/env node
/**
 * CLI к Model Routing API.
 *
 *   node scripts/model-routing-api.mjs list [environment]
 *   node scripts/model-routing-api.mjs role <ROLE> [environment]
 *   node scripts/model-routing-api.mjs diagnostics [environment] [ROLE]
 *   node scripts/model-routing-api.mjs preview <agentId> <taskType> [environment] [mode]
 *   node scripts/model-routing-api.mjs execute <agentId> <taskType> [environment] [mode]
 *   node scripts/model-routing-api.mjs history [environment]
 *   node scripts/model-routing-api.mjs rollback <versionId> <environment> [confirmation]
 *
 * PRODUCTION rollback требует точную фразу APPLY MODEL ROUTING: <projectId>:PRODUCTION.
 * Секреты не печатаются.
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
  node scripts/model-routing-api.mjs list [environment]
  node scripts/model-routing-api.mjs role <ROLE> [environment]
  node scripts/model-routing-api.mjs diagnostics [environment] [ROLE]
  node scripts/model-routing-api.mjs preview <agentId> <taskType> [environment] [mode]
  node scripts/model-routing-api.mjs execute <agentId> <taskType> [environment] [mode]
  node scripts/model-routing-api.mjs history [environment]
  node scripts/model-routing-api.mjs rollback <versionId> <environment> [confirmation]`);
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
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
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
    case "list":
      await call("GET", "/api/settings/models");
      break;
    case "role": {
      const role = args[0];
      if (!role) return usage();
      const env = (args[1] || "TEST").toUpperCase();
      const result = await call("GET", `/api/settings/model-roles?environment=${encodeURIComponent(env)}`);
      const selected = result?.roles?.find((row) => row.role === role);
      if (!selected) {
        console.error(`Роль ${role} не найдена.`);
        process.exitCode = 1;
        return;
      }
      console.log(JSON.stringify(selected, null, 2));
      break;
    }
    case "diagnostics": {
      const env = (args[0] || "TEST").toUpperCase();
      const role = args[1];
      await call("POST", "/api/settings/models/diagnostics", {
        environment: env,
        ...(role ? { role } : {}),
      });
      break;
    }
    case "preview": {
      const [agentId, taskType, rawEnv = "TEST", rawMode = "BALANCED"] = args;
      if (!agentId || !taskType) return usage();
      await call("POST", "/api/settings/models/routing-preview", {
        environment: rawEnv.toUpperCase(),
        agentId,
        taskType,
        mode: rawMode.toUpperCase(),
        markPrimaryUnavailable: false,
      });
      break;
    }
    case "execute": {
      const [agentId, taskType, rawEnv = "TEST", rawMode = "BALANCED"] = args;
      if (!agentId || !taskType) return usage();
      await call("POST", "/api/settings/models/routing-preview/execute", {
        environment: rawEnv.toUpperCase(),
        agentId,
        taskType,
        mode: rawMode.toUpperCase(),
        markPrimaryUnavailable: false,
      });
      break;
    }
    case "history":
      await call("GET", `/api/settings/models/history?environment=${encodeURIComponent(environment)}`);
      break;
    case "rollback": {
      const [versionId, rawEnv, confirmation] = args;
      if (!versionId) return usage();
      await call("POST", `/api/settings/models/history/${encodeURIComponent(versionId)}/rollback`, {
        environment: (rawEnv || "TEST").toUpperCase(),
        ...(confirmation ? { confirmation } : {}),
        reason: "Rollback через /model-routing",
      });
      break;
    }
    default:
      return usage();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
