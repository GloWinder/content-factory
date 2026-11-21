#!/usr/bin/env node
/**
 * Локальный CLI-мост к комплексному исследованию.
 * Читает CONTENT_FACTORY_API_TOKEN из .env и не печатает его.
 *
 *   node scripts/research-api.mjs state <researchId>
 *   node scripts/research-api.mjs next <researchId>
 *   node scripts/research-api.mjs complete <researchId> <blockKey> --file <payload.json>
 *   node scripts/research-api.mjs manual <researchId> <auth|captcha|other> [instruction]
 *
 * payload.json может содержать "truncated": true, если собраны не все результаты.
 * Лимиты блоков и общий safety-limit возвращаются в state/next. Продолжение
 * усечённого блока выполняется кнопкой в интерфейсе исследования.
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
  node scripts/research-api.mjs state <researchId>
  node scripts/research-api.mjs next <researchId>
  node scripts/research-api.mjs complete <researchId> <blockKey> --file <payload.json>
  node scripts/research-api.mjs manual <researchId> <auth|captcha|other> [instruction]`);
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
  const [command, researchId, ...rest] = process.argv.slice(2);
  if (!command || !researchId) return usage();

  const token = await readToken();
  if (!token) {
    console.error("CONTENT_FACTORY_API_TOKEN не задан в .env.");
    process.exitCode = 2;
    return;
  }

  const base = `/api/research/comprehensive/${encodeURIComponent(researchId)}`;

  switch (command) {
    case "state":
      return request("GET", `${base}/state`, { token });
    case "next":
      return request("POST", `${base}/next`, { token });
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
      const blockKey = rest[0];
      const fileIndex = rest.indexOf("--file");
      const file = fileIndex >= 0 ? rest[fileIndex + 1] : null;
      if (!blockKey || !file) {
        console.error("Нужны blockKey и --file <payload.json>");
        process.exitCode = 2;
        return;
      }
      const payload = JSON.parse(await readFile(file, "utf8"));
      return request(
        "POST",
        `${base}/blocks/${encodeURIComponent(blockKey)}/complete`,
        { token, body: payload },
      );
    }
    default:
      return usage();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
