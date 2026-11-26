import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { ISOLATION_ROOT, TEMPLATE_DB, isPerFileDbName, toFileUrl } from "./vitest-isolation-paths";

/**
 * Create a migrated SQLite template database once per run.
 *
 * Every test file copies this template, so no two files ever write to the same
 * SQLite file. The template is created only when missing, which lets two
 * consecutive `npm test` runs share the same already-migrated template instead
 * of recreating it between runs.
 */
export default function setup() {
  mkdirSync(ISOLATION_ROOT, { recursive: true });

  if (!existsSync(TEMPLATE_DB)) {
    execSync("npx prisma migrate deploy", {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: toFileUrl(TEMPLATE_DB) },
      stdio: "pipe",
    });
  }

  return () => {
    for (const name of readdirSync(ISOLATION_ROOT)) {
      if (isPerFileDbName(name)) {
        rmSync(path.join(ISOLATION_ROOT, name), { force: true });
      }
    }
  };
}
