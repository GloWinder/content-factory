#!/usr/bin/env node
/**
 * Локальный CLI-мост к API запусков Wordstat.
 * Читает CONTENT_FACTORY_API_TOKEN из .env и не печатает его.
 *
 * Использование:
 *   node scripts/wordstat-api.mjs state <runId>
 *   node scripts/wordstat-api.mjs next <runId>
 *   node scripts/wordstat-api.mjs complete <runId> <queryId> --file <payload.json>
 *   node scripts/wordstat-api.mjs manual <runId> <auth|captcha|other> [instruction]
 *   node scripts/wordstat-api.mjs heartbeat <runId>
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

const BASE = process.env.CONTENT_FACTORY_BASE_URL?.trim() || "http://localhost:3000";

async function readToken() {
  if (process.env.CONTENT_FACTORY_API_TOKEN?.trim()) {
    return process.env.CONTENT_FACTORY_API_TOKEN.trim();
  }
  const envPath = path.join(process.cwd(), ".env");
  const content = await readFile(envPath, "utf8").catch(() => "");
  const match = content.match(/^CONTENT_FACTORY_API_TOKEN=(.*)$/m);
  if (!match) return null;
  return match[1].trim().replace(/^["']|["']$/g, "");
}

function usage() {
  console.error(`Usage:
  node scripts/wordstat-api.mjs state <runId>
  node scripts/wordstat-api.mjs next <runId>
  node scripts/wordstat-api.mjs complete <runId> <queryId> --file <payload.json>
  node scripts/wordstat-api.mjs manual <runId> <auth|captcha|other> [instruction]
  node scripts/wordstat-api.mjs heartbeat <runId>`);
  process.exitCode = 2;
}

async function request(method, endpoint, { token, body } = {}) {
  const response = await fetch(`${BASE}${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { ok: false, status: response.status, message: text.slice(0, 500) };
  }
  console.log(JSON.stringify(json, null, 2));
  if (!response.ok || json.ok === false) {
    process.exitCode = 1;
  }
  return json;
}

async function main() {
  const [command, runId, ...rest] = process.argv.slice(2);
  if (!command || !runId) return usage();

  const token = await readToken();
  if (!token) {
    console.error("CONTENT_FACTORY_API_TOKEN не задан в .env. API Wordstat недоступен.");
    process.exitCode = 2;
    return;
  }

  const base = `/api/wordstat/runs/${encodeURIComponent(runId)}`;

  switch (command) {
    case "state":
      return request("GET", `${base}/state`, { token });
    case "next":
      return request("POST", `${base}/next`, { token });
    case "heartbeat":
      return request("POST", `${base}/heartbeat`, { token });
    case "manual": {
      const reason = rest[0];
      if (!["auth", "captcha", "other"].includes(reason)) {
        console.error("reason должен быть auth, captcha или other");
        process.exitCode = 2;
        return;
      }
      return request("POST", `${base}/manual`, {
        token,
        body: { reason, instruction: rest.slice(1).join(" ") || undefined },
      });
    }
    case "complete": {
      const queryId = rest[0];
      const fileIndex = rest.indexOf("--file");
      const file = fileIndex >= 0 ? rest[fileIndex + 1] : null;
      if (!queryId || !file) {
        console.error("Нужны queryId и --file <payload.json>");
        process.exitCode = 2;
        return;
      }
      const payload = JSON.parse(await readFile(file, "utf8"));
      return request("POST", `${base}/queries/${encodeURIComponent(queryId)}/complete`, {
        token,
        body: payload,
      });
    }
    default:
      return usage();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
