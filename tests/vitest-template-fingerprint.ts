import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Fingerprint of everything that determines the shape of the template database.
 *
 * The migrated template is reused between runs, so it must be rebuilt whenever
 * the migrations (or the Prisma schema) change. Content hashing keeps this
 * stable across checkouts, unlike timestamps, which differ per clone.
 */

function collectFiles(dir: string, base: string, out: string[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir).sort()) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      collectFiles(full, base, out);
    } else {
      out.push(path.relative(base, full).split(path.sep).join("/"));
    }
  }
}

export function computeMigrationsFingerprint(repoRoot: string): string {
  const base = path.join(repoRoot, "prisma");
  const files: string[] = [];
  collectFiles(path.join(base, "migrations"), base, files);

  const schema = path.join(base, "schema.prisma");
  if (existsSync(schema)) {
    files.push("schema.prisma");
  }

  const hash = createHash("sha256");
  for (const relative of files.sort()) {
    hash.update(relative);
    hash.update("\u0000");
    hash.update(readFileSync(path.join(base, relative)));
    hash.update("\u0000");
  }
  return hash.digest("hex");
}
