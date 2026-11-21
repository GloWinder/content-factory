#!/usr/bin/env node
/**
 * CLI-мост к Content Critic Calibration.
 *
 *   node scripts/critic-calibration-api.mjs create "Название"
 *   node scripts/critic-calibration-api.mjs topics <runId>
 *   node scripts/critic-calibration-api.mjs generate <runId>
 *   node scripts/critic-calibration-api.mjs review <runId>
 *   node scripts/critic-calibration-api.mjs analyze <runId>
 *   node scripts/critic-calibration-api.mjs report <runId>
 *   node scripts/critic-calibration-api.mjs cleanup <runId>
 *
 * Не публикует статьи и не создаёт production CMS-записи.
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

async function request(method, endpoint, token, body) {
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
    json = { ok: false, message: text.slice(0, 1000) };
  }
  console.log(JSON.stringify(json, null, 2));
  if (!response.ok || json.ok === false) process.exitCode = 1;
  return json;
}

async function main() {
  const [command, id, ...rest] = process.argv.slice(2);
  const token = await readToken();
  if (!token) {
    console.error("CONTENT_FACTORY_API_TOKEN не задан в .env.");
    process.exitCode = 2;
    return;
  }
  if (command === "create") {
    const name =
      [id, ...rest].filter(Boolean).join(" ") ||
      `Калибровка Critic ${new Date().toISOString().slice(0, 10)}`;
    return request("POST", "/api/critic/calibration", token, {
      name,
      description: "Manual calibration run; TEST only.",
      topicsRequested: 10,
      topicsSelected: 5,
      variantsPerTopic: 4,
      articleTypes: ["HOW_TO","COMPARISON","EXPERT_ARTICLE","CHECKLIST","CASE","FAQ","REVIEW","PROBLEM_SOLUTION","DECISION_GUIDE","ANALYTICAL"],
      includeSyntheticCompetitors: true,
      includeExpertVariants: true,
      includeWeakVariants: true,
      includeBorderlineVariants: true,
      runFullReview: true,
      requireAllFindings: false,
      maxFindingsPerArticle: 30,
      randomSeed: `cli-${Date.now()}`,
    });
  }
  if (!id) {
    console.error("Нужен runId.");
    process.exitCode = 2;
    return;
  }
  switch (command) {
    case "topics":
      return request("GET", `/api/critic/calibration/${encodeURIComponent(id)}`, token);
    case "generate":
      return request("POST", `/api/critic/calibration/${encodeURIComponent(id)}/generate`, token, { expectedStatus: "topic-selection" });
    case "review":
      console.log(JSON.stringify({ ok: true, url: `${BASE}/critic/calibration/${id}`, message: "Откройте страницу для blind review." }, null, 2));
      return null;
    case "analyze":
      return request("POST", `/api/critic/calibration/${encodeURIComponent(id)}/analyze`, token, {});
    case "report":
      return request("GET", `/api/critic/calibration/${encodeURIComponent(id)}/report`, token);
    case "cleanup":
      return request("POST", `/api/critic/calibration/${encodeURIComponent(id)}/cleanup`, token, {});
    default:
      console.error("Неизвестная команда. Используйте create|topics|generate|review|analyze|report|cleanup.");
      process.exitCode = 2;
      return null;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
