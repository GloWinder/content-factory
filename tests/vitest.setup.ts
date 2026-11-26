import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import { afterAll } from "vitest";
import { ISOLATION_ROOT, TEMPLATE_DB, toFileUrl } from "./vitest-isolation-paths";

/**
 * Give the current test file its own SQLite database copy.
 *
 * Runs before the test file is imported, so `process.env.DATABASE_URL` is set
 * before any Prisma client is constructed. `process.loadEnvFile` does not
 * override variables that already exist, so tests that still call it cannot
 * pull the database back to a shared file.
 */
const isolatedDb = path.join(ISOLATION_ROOT, `file-${process.pid}-${randomUUID()}.db`);

if (existsSync(TEMPLATE_DB)) {
  copyFileSync(TEMPLATE_DB, isolatedDb);
  process.env.DATABASE_URL = toFileUrl(isolatedDb);
}

/**
 * Tests call `process.loadEnvFile()` in `beforeAll` to pick up a developer
 * `.env`. That throws `ENOENT` when no `.env` exists (fresh clone, CI), which
 * hid a hard dependency on a hand-edited file. Keep the behaviour when the file
 * is present, but make a missing file a no-op: the database URL is already
 * provided by this setup layer.
 */
const originalLoadEnvFile = process.loadEnvFile?.bind(process);
if (originalLoadEnvFile) {
  process.loadEnvFile = ((filePath?: string) => {
    try {
      originalLoadEnvFile(filePath);
    } catch {
      // No .env in this environment; DATABASE_URL comes from the isolation layer.
    }
  }) as typeof process.loadEnvFile;
}

// Drop a client cached on globalThis so it binds to this file's database.
delete (globalThis as { prisma?: unknown }).prisma;

afterAll(async () => {
  const cached = (globalThis as { prisma?: { $disconnect(): Promise<void> } }).prisma;
  if (cached) {
    await cached.$disconnect().catch(() => undefined);
  }
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    try {
      rmSync(`${isolatedDb}${suffix}`, { force: true });
    } catch {
      // Windows may still hold the file handle until the worker exits.
    }
  }
});
