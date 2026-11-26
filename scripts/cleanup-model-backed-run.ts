#!/usr/bin/env node
/**
 * Явная очистка сохранённого MODEL_BACKED smoke run.
 * Без testRunId не работает. Не трогает model configuration, budgets и чужие TestRun.
 */
import { pathToFileURL } from "node:url";
import path from "node:path";

const testRunId = process.argv[2]?.trim();
if (!testRunId || !/^[a-z0-9]{20,}$/i.test(testRunId)) {
  console.error("Usage: npm run test:e2e:model-backed-factory:cleanup -- <testRunId>");
  process.exit(2);
}

try {
  process.loadEnvFile(path.join(process.cwd(), ".env"));
} catch {
  // .env может отсутствовать в CI; DATABASE_URL тогда задаётся окружением.
}

const root = pathToFileURL(path.join(process.cwd(), "src/lib")).href + "/";
const load = (name: string) => import(`${root}${name}`);

(async () => {
  const { cleanupRetainedRun, retainedArtifactSummary } = await load("model-backed/retention.ts");
  const before = await retainedArtifactSummary(testRunId);
  console.log("DELETE_PREVIEW " + JSON.stringify(before));
  const result = await cleanupRetainedRun(testRunId);
  if (result.idempotent) {
    console.log("CLEANUP_IDEMPOTENT " + result.message);
  } else {
    console.log("CLEANUP_DONE " + JSON.stringify({ testRunId, before: result.before }));
  }
})().catch((error) => {
  console.error(`CLEANUP_FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
