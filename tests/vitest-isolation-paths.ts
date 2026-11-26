import os from "node:os";
import path from "node:path";

/**
 * Shared locations for the vitest database isolation layer.
 *
 * The whole suite runs against SQLite, which allows only one writer at a time.
 * Running every test file against a single shared database file makes the
 * repeated runs contend for that file and time out. Instead, each test file
 * gets its own copy of a migrated template database, so files never share a
 * writable SQLite file and consecutive runs are independent.
 */
export const ISOLATION_ROOT = path.join(os.tmpdir(), "opencode", "cf-vitest-isolation");
export const TEMPLATE_DB = path.join(ISOLATION_ROOT, "template.db");

export function toFileUrl(filePath: string): string {
  return `file:${filePath.replace(/\\/g, "/")}`;
}

export function isPerFileDbName(name: string): boolean {
  return name.startsWith("file-");
}
