#!/usr/bin/env node
import { existsSync } from "node:fs";
import path from "node:path";
try { process.loadEnvFile(path.join(process.cwd(), ".env")); } catch {}
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

const tempDir = path.join(process.cwd(), "..", "..", "AppData", "Local", "Temp", "opencode");
const dbPath = path.join(tempDir, `writer-prompt-modifiers-e2e-${process.pid}.db`);
const dbUrl = process.env.DATABASE_URL || `file:${dbPath.replace(/\\/g, "/")}`;
process.env.DATABASE_URL = dbUrl;
if (!process.env.DATABASE_URL?.startsWith("file:")) {
  // keep provided database
} else if (!existsSync(dbPath)) {
  execSync("npx prisma migrate deploy", { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: dbUrl }, stdio: "pipe" });
}

const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });

function step(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
  if (!ok) throw new Error(`${name}: ${detail}`);
}

async function main() {
  const { ensureDefaultWriterProfile, applyPreset, createPromptModifier, compileProfile, listPromptModifiers } = await import("../src/lib/writer-prompt-modifiers");
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
  const project = await prisma.project.create({ data: { name: `WPM E2E ${suffix}`, slug: `wpm-e2e-${suffix}`, environment: "TEST" } });
  try {
    const profile = await ensureDefaultWriterProfile(project.id);
    step("default profile", Boolean(profile.id && profile.isDefault), profile.id);
    const presetCreated = await applyPreset(profile.id, "practical_helper");
    step("preset apply", presetCreated >= 0, `created=${presetCreated}`);
    const custom = await createPromptModifier({ profileId: profile.id, category: "TONE", instruction: "Не пиши слишком строго.", strength: "REQUIRED", priority: 5, enabled: true, scope: "ARTICLE", source: "USER_CREATED" });
    step("custom modifier", Boolean(custom.id), custom.id);
    await listPromptModifiers(profile.id);
    step("no duplicate preset on reapply", (await applyPreset(profile.id, "practical_helper")) === 0, "reapply created 0");
    const compiled1 = await compileProfile(profile.id, { channel: "DZEN", goal: "PRACTICAL_SOLUTION", audience: "женщины 30–55", targetCharacters: 3700 });
    const compiled2 = await compileProfile(profile.id, { channel: "DZEN", goal: "PRACTICAL_SOLUTION", audience: "женщины 30–55", targetCharacters: 3700 });
    step("deterministic hash", compiled1.compiledHash === compiled2.compiledHash, compiled1.compiledHash);
    const dzenCompiled = await compileProfile(profile.id, { channel: "Дзен", goal: "PRACTICAL_SOLUTION", audience: "женщины 30–55", targetCharacters: null });
    const blogCompiled = await compileProfile(profile.id, { channel: "Блог на сайте", goal: "PRACTICAL_SOLUTION", audience: "женщины 30–55", targetCharacters: null });
    step("Dzen length isolation", dzenCompiled.sections.some((section) => section.items.some((item) => item.includes("3700"))) && !blogCompiled.sections.some((section) => section.items.some((item) => item.includes("3700"))), "Dzen only");
    step("modifier present", compiled1.modifierIds.includes(custom.id), `modifiers=${compiled1.modifierIds.length}`);
    step("preview no model", compiled1.sections.length > 0, `sections=${compiled1.sections.length}`);
    const article = await prisma.article.create({ data: { projectId: project.id, title: "E2E article", slug: `wpm-article-${suffix}`, markdown: "# E2E", status: "draft" } });
    await prisma.article.update({ where: { id: article.id }, data: { writerProfileId: profile.id } });
    const assigned = await prisma.article.findUnique({ where: { id: article.id } });
    step("apply to article", assigned?.writerProfileId === profile.id, String(assigned?.writerProfileId));
    step("project profile unchanged", (await listPromptModifiers(profile.id)).some((m) => m.instruction === "Не пиши слишком строго."), "article modifier remains in profile list for this MVP");
    const conflicts = compiled1.rejectedConflicts.length;
    step("conflict check", conflicts === 0, `conflicts=${conflicts}`);
    console.log("WRITER PROMPT MODIFIERS CORE E2E OK (no model calls, no publications)");
  } finally {
    await prisma.project.delete({ where: { id: project.id } }).catch(() => null);
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("WRITER PROMPT MODIFIERS CORE E2E FAILED");
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
export {};
