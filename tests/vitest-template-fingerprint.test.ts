import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { computeMigrationsFingerprint } from "./vitest-template-fingerprint";

/**
 * Guards template-database invalidation: the migrated template is reused
 * between runs, so the fingerprint must change whenever anything that shapes
 * the database changes, and must stay stable otherwise.
 */

const scratchRoots: string[] = [];

function makeRepo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "cf-fingerprint-"));
  scratchRoots.push(root);
  for (const [relative, contents] of Object.entries(files)) {
    const full = path.join(root, relative);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, contents, "utf8");
  }
  return root;
}

const baseline = {
  "prisma/schema.prisma": 'model Project {\n  id String @id\n}\n',
  "prisma/migrations/20260101000000_init/migration.sql": "CREATE TABLE Project (id TEXT PRIMARY KEY);\n",
  "prisma/migrations/migration_lock.toml": 'provider = "sqlite"\n',
};

afterAll(() => {
  for (const root of scratchRoots) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("migrations fingerprint", () => {
  it("is a stable sha256 hex digest for the repository", () => {
    const first = computeMigrationsFingerprint(process.cwd());
    const second = computeMigrationsFingerprint(process.cwd());
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).toBe(first);
  });

  it("is identical for identical migration trees", () => {
    expect(computeMigrationsFingerprint(makeRepo(baseline))).toBe(
      computeMigrationsFingerprint(makeRepo(baseline)),
    );
  });

  it("changes when an existing migration is edited", () => {
    const before = computeMigrationsFingerprint(makeRepo(baseline));
    const after = computeMigrationsFingerprint(
      makeRepo({
        ...baseline,
        "prisma/migrations/20260101000000_init/migration.sql":
          "CREATE TABLE Project (id TEXT PRIMARY KEY, name TEXT);\n",
      }),
    );
    expect(after).not.toBe(before);
  });

  it("changes when a migration is added", () => {
    const before = computeMigrationsFingerprint(makeRepo(baseline));
    const after = computeMigrationsFingerprint(
      makeRepo({
        ...baseline,
        "prisma/migrations/20260102000000_extra/migration.sql": "CREATE TABLE Extra (id TEXT);\n",
      }),
    );
    expect(after).not.toBe(before);
  });

  it("changes when the prisma schema changes without a new migration", () => {
    const before = computeMigrationsFingerprint(makeRepo(baseline));
    const after = computeMigrationsFingerprint(
      makeRepo({
        ...baseline,
        "prisma/schema.prisma": 'model Project {\n  id String @id\n  name String\n}\n',
      }),
    );
    expect(after).not.toBe(before);
  });

  it("does not depend on file modification times", () => {
    const first = makeRepo(baseline);
    const digest = computeMigrationsFingerprint(first);
    // Re-writing the same bytes updates mtime but must not change the digest.
    for (const [relative, contents] of Object.entries(baseline)) {
      writeFileSync(path.join(first, relative), contents, "utf8");
    }
    expect(computeMigrationsFingerprint(first)).toBe(digest);
  });

  it("tolerates a repository without migrations", () => {
    const root = makeRepo({ "README.md": "no prisma here\n" });
    expect(computeMigrationsFingerprint(root)).toMatch(/^[0-9a-f]{64}$/);
  });
});
