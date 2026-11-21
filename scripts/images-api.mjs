#!/usr/bin/env node
/**
 * Локальный CLI-мост к изображениям.
 * Читает CONTENT_FACTORY_API_TOKEN из .env и не печатает его.
 *
 *   node scripts/images-api.mjs show <imageId>
 *   node scripts/images-api.mjs import <imageId> --file <payload.json>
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
  node scripts/images-api.mjs show <imageId>
  node scripts/images-api.mjs import <imageId> --file <payload.json>`);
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
  const [command, imageId, ...rest] = process.argv.slice(2);
  if (!command || !imageId) return usage();

  const token = await readToken();
  if (!token) {
    console.error("CONTENT_FACTORY_API_TOKEN не задан в .env.");
    process.exitCode = 2;
    return;
  }

  const endpoint = `/api/images/${encodeURIComponent(imageId)}`;
  switch (command) {
    case "show":
      return request("GET", endpoint, { token });
    case "import": {
      const fileIndex = rest.indexOf("--file");
      const file = fileIndex >= 0 ? rest[fileIndex + 1] : null;
      if (!file) {
        console.error("Нужен --file <payload.json>");
        process.exitCode = 2;
        return;
      }
      const payload = JSON.parse(await readFile(file, "utf8"));
      return request("POST", endpoint, { token, body: payload });
    }
    default:
      return usage();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
