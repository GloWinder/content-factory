import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ISOLATION_ROOT, TEMPLATE_DB, isPerFileDbName, toFileUrl } from "./vitest-isolation-paths";
import { computeMigrationsFingerprint } from "./vitest-template-fingerprint";

/**
 * Create a migrated SQLite template database once per run.
 *
 * Every test file copies this template, so no two files ever write to the same
 * SQLite file. The template is reused between runs, but only while it still
 * matches the current migrations: the stored fingerprint is compared on every
 * run and a stale template is rebuilt, so schema changes can never be tested
 * against an outdated database.
 */

const FINGERPRINT_FILE = path.join(ISOLATION_ROOT, "template.fingerprint");

function removeTemplate() {
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    rmSync(`${TEMPLATE_DB}${suffix}`, { force: true });
  }
}

export default function setup() {
  mkdirSync(ISOLATION_ROOT, { recursive: true });

  const fingerprint = computeMigrationsFingerprint(process.cwd());
  const stored = existsSync(FINGERPRINT_FILE) ? readFileSync(FINGERPRINT_FILE, "utf8").trim() : "";

  if (!existsSync(TEMPLATE_DB) || stored !== fingerprint) {
    removeTemplate();
    execSync("npx prisma migrate deploy", {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: toFileUrl(TEMPLATE_DB) },
      stdio: "pipe",
    });
    writeFileSync(FINGERPRINT_FILE, fingerprint, "utf8");
  }

  return () => {
    for (const name of readdirSync(ISOLATION_ROOT)) {
      if (isPerFileDbName(name)) {
        rmSync(path.join(ISOLATION_ROOT, name), { force: true });
      }
    }
  };
}
