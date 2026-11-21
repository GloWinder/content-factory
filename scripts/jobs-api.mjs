#!/usr/bin/env node
/**
 * Локальный CLI-мост к очереди фоновых заданий.
 * Читает CONTENT_FACTORY_API_TOKEN из .env и не печатает его.
 *
 *   node scripts/jobs-api.mjs next [--type <type>] [--claim] [--worker opencode]
 *   node scripts/jobs-api.mjs show <jobId>
 *   node scripts/jobs-api.mjs claim <jobId> [worker]
 *   node scripts/jobs-api.mjs progress <jobId> <0-100> [stage] [message]
 *   node scripts/jobs-api.mjs log <jobId> <level> <message>
 *   node scripts/jobs-api.mjs complete <jobId> [result]
 *   node scripts/jobs-api.mjs fail <jobId> <error>
 *   node scripts/jobs-api.mjs wait <jobId> <reason>
 *   node scripts/jobs-api.mjs pause|resume|cancel <jobId>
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
  node scripts/jobs-api.mjs next [--type <type>] [--claim] [--worker opencode]
  node scripts/jobs-api.mjs show <jobId>
  node scripts/jobs-api.mjs claim <jobId> [worker]
  node scripts/jobs-api.mjs progress <jobId> <0-100> [stage] [message]
  node scripts/jobs-api.mjs log <jobId> <level> <message>
  node scripts/jobs-api.mjs complete <jobId> [result]
  node scripts/jobs-api.mjs fail <jobId> <error>
  node scripts/jobs-api.mjs wait <jobId> <reason>
  node scripts/jobs-api.mjs pause|resume|cancel <jobId>`);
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
  if (!response.ok || json.ok === false) process.exitCode = 1;
  return json;
}

async function main() {
  const [command, jobId, ...rest] = process.argv.slice(2);
  if (!command) return usage();

  const token = await readToken();
  if (!token) {
    console.error("CONTENT_FACTORY_API_TOKEN не задан в .env.");
    process.exitCode = 2;
    return;
  }

  if (command === "next") {
    const params = new URLSearchParams();
    const typeIndex = rest.indexOf("--type");
    if (typeIndex >= 0 && rest[typeIndex + 1]) params.set("type", rest[typeIndex + 1]);
    if (rest.includes("--claim")) params.set("claim", "1");
    const workerIndex = rest.indexOf("--worker");
    if (workerIndex >= 0 && rest[workerIndex + 1]) params.set("worker", rest[workerIndex + 1]);
    return request("GET", `/api/jobs/next?${params.toString()}`, { token });
  }

  if (!jobId) return usage();
  const endpoint = `/api/jobs/${encodeURIComponent(jobId)}`;

  switch (command) {
    case "show":
      return request("GET", endpoint, { token });
    case "claim":
      return request("POST", endpoint, {
        token,
        body: { action: "claim", workerId: rest[0] || "opencode" },
      });
    case "progress": {
      const progress = Number(rest[0]);
      if (!Number.isFinite(progress)) return usage();
      return request("POST", endpoint, {
        token,
        body: {
          action: "progress",
          progress,
          currentStage: rest[1],
          message: rest.slice(2).join(" ") || undefined,
        },
      });
    }
    case "log": {
      const level = rest[0];
      if (!["debug", "info", "warn", "error"].includes(level)) return usage();
      return request("POST", endpoint, {
        token,
        body: { action: "log", level, message: rest.slice(1).join(" ") },
      });
    }
    case "complete":
      return request("POST", endpoint, {
        token,
        body: { action: "complete", result: rest.join(" ") || undefined },
      });
    case "fail":
      return request("POST", endpoint, {
        token,
        body: { action: "fail", error: rest.join(" ") || "AGENT_FAILED" },
      });
    case "wait":
      return request("POST", endpoint, {
        token,
        body: { action: "wait", reason: rest.join(" ") },
      });
    case "pause":
    case "resume":
    case "cancel":
      return request("POST", endpoint, { token, body: { action: command } });
    default:
      return usage();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
