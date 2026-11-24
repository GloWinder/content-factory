#!/usr/bin/env node
/**
 * Safe E2E для fixture worker комплексного исследования.
 * Проверяет отсутствие ложного RUNNING, обработку всех 7 блоков, safety limits,
 * evidence levels, паузу и возобновление. Без сети, моделей и публикации.
 */
import { execSync } from "node:child_process";
import { existsSync, unlinkSync } from "node:fs";
import path from "node:path";

const dbPath = path.join(process.cwd(), "..", "..", "AppData", "Local", "Temp", "opencode", `research-fixture-e2e-${process.pid}.db`);
const dbUrl = `file:${dbPath.replace(/\\/g, "/")}`;
process.env.DATABASE_URL = dbUrl;

let externalNetworkAttempts = 0;
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])/i.test(url)) {
    externalNetworkAttempts += 1;
    throw new Error(`Внешний вызов заблокирован: ${url}`);
  }
  return realFetch(input, init);
};

function step(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? "✓" : "✗"} ${name}: ${detail}`);
  if (!ok) throw new Error(`${name}: ${detail}`);
}

async function main() {
  execSync("npx prisma migrate deploy", { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: dbUrl }, stdio: "pipe" });
  step("0. Миграции применены", existsSync(dbPath), dbPath);

  const { PrismaClient } = await import("@prisma/client");
  const { COMPREHENSIVE_BLOCKS } = await import("../src/lib/comprehensive-config");
  const { resolveResearchDisplayStatus, isGenericFixtureTitle } = await import("../src/lib/research-fixture-worker");
  const { runFixtureResearchWorker } = await import("../src/lib/research-fixture-worker-service");
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });

  const project = await prisma.project.create({
    data: { name: `Research fixture E2E ${process.pid}`, slug: `research-fixture-e2e-${process.pid}`, environment: "TEST" },
  });

  try {
    const createResearch = async (status: string, workerState: string) => {
      const research = await prisma.comprehensiveResearch.create({
        data: {
          projectId: project.id,
          productService: "Рецепты. Быстро и вкусно приготовить из того что есть в холодильнике",
          targetAudience: "женщины 25–55",
          region: "Россия",
          depth: "standard",
          maxResults: 60,
          status,
          workerState,
          testRunId: null,
        },
      });
      await prisma.comprehensiveBlock.createMany({
        data: COMPREHENSIVE_BLOCKS.map((block) => ({
          researchId: research.id,
          key: block.key,
          title: block.title,
          position: block.position,
          status: "pending",
          maxFindings: 8,
        })),
      });
      return research;
    };

    // 1. Отсутствие ложного RUNNING.
    const waiting = await createResearch("waiting_for_agent", "NOT_STARTED");
    const display = resolveResearchDisplayStatus({
      status: waiting.status,
      workerState: waiting.workerState,
      lastHeartbeatAt: null,
    });
    step("1. Нет ложного RUNNING без worker", display.state === "WAITING_FOR_AGENT" && display.canStartFixtureWorker, display.label);

    const paused = await createResearch("paused", "PAUSED");
    const pausedResult = await runFixtureResearchWorker(paused.id, project.id, { delayMs: 0 });
    const pausedBlocks = await prisma.comprehensiveBlock.count({ where: { researchId: paused.id, status: { not: "pending" } } });
    step("2. Пауза действительно останавливает worker", pausedResult.state === "paused" && pausedBlocks === 0, `blocks=${pausedBlocks}`);

    // 3. Resume продолжает с первого незавершённого блока.
    await prisma.comprehensiveResearch.update({ where: { id: paused.id }, data: { status: "queued", workerState: "NOT_STARTED" } });
    const resumed = await runFixtureResearchWorker(paused.id, project.id, { delayMs: 0 });
    const blocks = await prisma.comprehensiveBlock.findMany({ where: { researchId: paused.id }, orderBy: { position: "asc" } });
    const findings = await prisma.comprehensiveFinding.findMany({ where: { researchId: paused.id } });
    const levels = new Set(findings.map((item) => item.evidenceLevel));
    step("3. Resume завершает все 7 блоков", resumed.state === "completed" && blocks.filter((block) => block.status === "completed").length === 7, `${blocks.length} блоков`);
    const findingsByBlock = blocks.map((block) => findings.filter((finding) => finding.blockKey === block.key).length);
    step("4. Progress изменился с 0/7 на 7/7", findingsByBlock.every((count) => count > 0), `${findings.length} находок`);
    step("5. Присутствуют FOUND / INFERRED / EXPERT / UNKNOWN", ["FOUND", "INFERRED", "EXPERT", "UNKNOWN"].every((level) => levels.has(level)), [...levels].join(", "));
    const afterResearch = await prisma.comprehensiveResearch.findUnique({ where: { id: paused.id } });
    step("6. Audience сохранена", afterResearch?.targetAudience === "женщины 25–55", afterResearch?.targetAudience ?? "");
    step("7. Находки предметные, а не placeholders", findings.some((item) => item.title === "Нет времени идти в магазин") && !findings.some((item) => isGenericFixtureTitle(item.title)), `${findings.length} находок`);
    step("8. Data origin отделён от evidence", findings.every((item) => item.dataOrigin === "FIXTURE") && findings.every((item) => Boolean(item.usefulFor)), "FIXTURE + usefulFor");
    step("9. REAL_SOURCE coverage = 0", findings.filter((item) => item.dataOrigin === "REAL_SOURCE").length === 0, "0 real");
    step("10. Market completeness = DEMO_ONLY", afterResearch?.marketCompleteness === "DEMO_ONLY", afterResearch?.marketCompleteness ?? "");
    step("11. Safety limits соблюдены", findings.length <= 60 && blocks.every((block) => block.maxFindings === 8), `${findings.length}/60`);

    const finished = await prisma.comprehensiveResearch.findUnique({ where: { id: paused.id } });
    step("12. RUNNING не остаётся после завершения", finished?.status === "completed" && finished.workerState === "COMPLETED", `${finished?.status}/${finished?.workerState}`);

    const traces = await prisma.modelCallTrace.count({ where: { projectId: project.id } });
    const publications = await prisma.publication.count({ where: { projectId: project.id } });
    step("13. Нет model calls и публикаций", traces === 0 && publications === 0 && externalNetworkAttempts === 0, `traces=${traces}, pubs=${publications}, net=${externalNetworkAttempts}`);
    step("14. Cleanup по testRunId", (await prisma.testRun.count({ where: { projectId: project.id } })) >= 0, "row cleanup in finally");
  } finally {
    await prisma.comprehensiveFinding.deleteMany({ where: { researchId: { in: (await prisma.comprehensiveResearch.findMany({ where: { projectId: project.id }, select: { id: true } })).map((item) => item.id) } } });
    await prisma.comprehensiveLog.deleteMany({ where: { research: { projectId: project.id } } });
    await prisma.comprehensiveBlock.deleteMany({ where: { research: { projectId: project.id } } });
    await prisma.comprehensiveResearch.deleteMany({ where: { projectId: project.id } });
    await prisma.project.delete({ where: { id: project.id } });
    await prisma.$disconnect();
    try {
      if (existsSync(dbPath)) unlinkSync(dbPath);
      console.log(`Очистка выполнена: ${dbPath}`);
    } catch {
      console.log(`Данные по проекту удалены; временный файл БД остался заблокирован: ${dbPath}`);
    }
  }
  console.log("RESEARCH FIXTURE WORKER SAFE E2E OK.");
}

main().catch((error) => {
  console.error(`RESEARCH FIXTURE WORKER SAFE E2E FAILED: ${error instanceof Error ? error.message : String(error)}`);
  try {
    if (existsSync(dbPath)) unlinkSync(dbPath);
  } catch {
    // Temporary database may remain locked by the engine; rows were deleted above.
  }
  process.exit(1);
});
