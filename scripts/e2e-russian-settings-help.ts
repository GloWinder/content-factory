#!/usr/bin/env node
import { getUxHelp } from "../src/lib/ux-help";

const keys = [
  "model.provider", "model.model", "model.role", "model.reviewer", "model.temperature",
  "model.maxOutputTokens", "model.timeout", "model.retries", "model.structuredOutput",
  "budget.scope", "budget.period", "budget.limitType", "budget.limitValue",
  "budget.warningThreshold", "budget.action", "budget.enabled",
  "writer.profile", "writer.preset", "writer.ruleStrength", "writer.ruleScope",
  "style.reference", "prompt.version",
];

let failed = 0;
for (const key of keys) {
  const help = getUxHelp(key);
  const ok = Boolean(help?.title && help?.short);
  console.log(`${ok ? "PASS" : "FAIL"} help ${key}: ${help?.title ?? "missing"}`);
  if (!ok) failed += 1;
}
if (failed > 0) throw new Error(`${failed} help entries missing`);
console.log("RUSSIAN SETTINGS HELP E2E OK");
export {};
