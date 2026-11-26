import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { cleanupTestRunData } from "@/lib/test-run-service";
import { ISOLATION_ROOT } from "./vitest-isolation-paths";

/**
 * Guards the vitest database isolation layer: every test file must run against
 * its own SQLite copy, and fixture cleanup must stay inside its own test run
 * without touching retained rows.
 */

const suffix = `isolation-${process.pid}-${Date.now()}`;
let projectId: string;
let testRunId: string;
let otherRunId: string;
let retainedTopicId: string;

beforeAll(async () => {
  const project = await prisma.project.create({
    data: {
      name: `Isolation ${suffix}`,
      slug: `isolation-${suffix}`,
      environment: "TEST",
    },
  });
  projectId = project.id;
  const run = await prisma.testRun.create({ data: { projectId, label: `${suffix}-run`, status: "active" } });
  testRunId = run.id;
  const other = await prisma.testRun.create({ data: { projectId, label: `${suffix}-other`, status: "active" } });
  otherRunId = other.id;
  const retained = await prisma.topic.create({
    data: { projectId, title: "Retained topic", slug: `retained-${suffix}` },
  });
  retainedTopicId = retained.id;
});

afterAll(async () => {
  await prisma.testRun.deleteMany({ where: { projectId } }).catch(() => null);
  await prisma.topic.deleteMany({ where: { projectId } }).catch(() => null);
  await prisma.project.delete({ where: { id: projectId } }).catch(() => null);
});

describe("test database isolation", () => {
  it("runs against a per-file SQLite database inside the isolation root", () => {
    const url = process.env.DATABASE_URL ?? "";
    expect(url.startsWith("file:")).toBe(true);
    const filePath = url.slice("file:".length).replace(/\//g, path.sep);
    expect(filePath.startsWith(ISOLATION_ROOT)).toBe(true);
    expect(path.basename(filePath)).toMatch(/^file-\d+-[0-9a-fA-F-]{36}\.db$/);
  });

  it("scopes cleanup to its own test run and preserves retained and other-run rows", async () => {
    for (let i = 0; i < 3; i += 1) {
      await prisma.topic.create({
        data: { projectId, title: `Run topic ${i}`, slug: `run-${i}-${suffix}`, testRunId },
      });
    }
    await prisma.topic.create({
      data: { projectId, title: "Other run topic", slug: `other-${suffix}`, testRunId: otherRunId },
    });

    expect(await prisma.topic.count({ where: { projectId, testRunId } })).toBe(3);
    expect(await prisma.topic.count({ where: { projectId, testRunId: otherRunId } })).toBe(1);
    expect(await prisma.topic.count({ where: { projectId, testRunId: null } })).toBe(1);

    await cleanupTestRunData(projectId, testRunId);

    expect(await prisma.topic.count({ where: { projectId, testRunId } })).toBe(0);
    expect(await prisma.topic.count({ where: { projectId, testRunId: otherRunId } })).toBe(1);
    expect(await prisma.topic.count({ where: { projectId, testRunId: null } })).toBe(1);
    expect(await prisma.topic.findUnique({ where: { id: retainedTopicId } })).not.toBeNull();
  });
});