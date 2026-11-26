#!/usr/bin/env node
import { existsSync } from "node:fs";
import path from "node:path";
try { process.loadEnvFile(path.join(process.cwd(), ".env")); } catch {}
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

const tempDir = path.join(process.cwd(), "..", "..", "AppData", "Local", "Temp", "opencode");
const dbPath = path.join(tempDir, `writer-style-references-e2e-${process.pid}.db`);
const dbUrl = process.env.DATABASE_URL || `file:${dbPath.replace(/\\/g, "/")}`;
process.env.DATABASE_URL = dbUrl;
if (!process.env.DATABASE_URL?.startsWith("file:") === false && !existsSync(dbPath)) {
  execSync("npx prisma migrate deploy", { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: dbUrl }, stdio: "pipe" });
}

const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });

function step(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
  if (!ok) throw new Error(`${name}: ${detail}`);
}

async function main() {
  const { ensureDefaultWriterProfile } = await import("../src/lib/writer-prompt-modifiers");
  const { createStyleReference, analyzeStyleReference, confirmStyleReference, listStyleObservationsByReference } = await import("../src/lib/style-references");
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
  const project = await prisma.project.create({ data: { name: `Style Ref E2E ${suffix}`, slug: `style-ref-e2e-${suffix}`, environment: "TEST" } });
  try {
    const profile = await ensureDefaultWriterProfile(project.id);
    const reference = await createStyleReference({
      projectId: project.id,
      profileId: profile.id,
      name: "Positive sample",
      polarity: "POSITIVE",
      sourceText: "Мы начали с простой ситуации. Затем разложили расходы на группы. В конце предложили маленькое действие.",
      ownershipStatus: "USER_OWNED",
      allowedUse: "STYLE_ANALYSIS_ONLY",
    });
    step("create reference", Boolean(reference.id), reference.id);
    const observations = await analyzeStyleReference(reference.id);
    step("deterministic observations", observations.length > 0, `count=${observations.length}`);
    const selected = observations.filter((item) => item.selected).map((item) => item.id);
    const created = await confirmStyleReference({ referenceId: reference.id, profileId: profile.id, observationIds: selected, allowedUse: "STYLE_ANALYSIS_ONLY" });
    step("confirm observations", created === selected.length, `created=${created}`);
    const modifiers = await prisma.promptModifier.findMany({ where: { profileId: profile.id, source: "REFERENCE_ANALYSIS" } });
    step("modifiers created", modifiers.length === created, `modifiers=${modifiers.length}`);
    step("provenance saved", modifiers.every((item) => JSON.parse(item.provenanceJson).referenceId === reference.id), "referenceId present");
    const negative = await createStyleReference({
      projectId: project.id,
      profileId: profile.id,
      name: "Negative sample",
      polarity: "NEGATIVE",
      sourceText: "В современном мире важно понимать, что ни для кого не секрет: давайте разберёмся. Мы используем канцелярит и списки.",
      ownershipStatus: "USER_OWNED",
      allowedUse: "NEGATIVE_REFERENCE",
    });
    await analyzeStyleReference(negative.id);
    const negativeObs = await listStyleObservationsByReference(negative.id);
    const selectedNegative = negativeObs.filter((item) => item.selected).map((item) => item.id);
    const negativeCreated = await confirmStyleReference({ referenceId: negative.id, profileId: profile.id, observationIds: selectedNegative, allowedUse: "NEGATIVE_REFERENCE" });
    step("negative modifiers", negativeCreated === selectedNegative.length, `created=${negativeCreated}`);
    const forbidden = await prisma.promptModifier.findMany({ where: { profileId: profile.id, source: "REFERENCE_ANALYSIS", strength: "FORBIDDEN" } });
    step("negative becomes forbidden", forbidden.length > 0, `forbidden=${forbidden.length}`);
    console.log("WRITER STYLE REFERENCES CORE E2E OK (no model calls, no publications)");
  } finally {
    await prisma.project.delete({ where: { id: project.id } }).catch(() => null);
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("WRITER STYLE REFERENCES CORE E2E FAILED");
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
export {};
