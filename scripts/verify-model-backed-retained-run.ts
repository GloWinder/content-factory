#!/usr/bin/env node
/**
 * Read-only проверка задачи на СОХРАНЁННОМ (retained) реальном запуске.
 *
 * Безопасность:
 * - исходный файл БД НЕ изменяется: работа идёт на копии;
 * - исходные ArticleVersion не изменяются;
 * - реальных model calls нет: recovery для завершённого прогона — noop,
 *   редакторская правка детерминированная.
 *
 * Что собирает в evidence-артефакты:
 * - recovery preview (completed/missing/next/paid/estimated);
 * - resume-from-stage (noop при отсутствии недостающих стадий → нет повторной оплаты);
 * - состояние статьи и версий до правки (включая снимок ручной v2);
 * - редакторскую правку v1 → v2: review по 11 осям, diff, provenance, changeNote;
 * - сводку retained-артефактов (traces/reservations/versions, publications=0).
 *
 * Запуск: npx tsx scripts/verify-model-backed-retained-run.ts
 */
import { execSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const SOURCE_DB =
  process.env.CONTENT_FACTORY_RETAINED_DB ??
  path.join(process.cwd(), "..", "..", "AppData", "Local", "Temp", "opencode", "model-backed.db");
const OUT_DIR = path.join(process.cwd(), "docs", "model-backed-real-quality", "evidence");
const COPY_DB = path.join(process.cwd(), "..", "..", "AppData", "Local", "Temp", "opencode", `mbrq-retained-copy-${process.pid}.db`);

if (!existsSync(SOURCE_DB)) {
  console.error(`Retained DB не найдена: ${SOURCE_DB}`);
  process.exit(1);
}

mkdirSync(OUT_DIR, { recursive: true });
copyFileSync(SOURCE_DB, COPY_DB);
for (const suffix of ["-wal", "-shm"]) {
  if (existsSync(`${SOURCE_DB}${suffix}`)) copyFileSync(`${SOURCE_DB}${suffix}`, `${COPY_DB}${suffix}`);
}

process.env.DATABASE_URL = `file:${COPY_DB.replace(/\\/g, "/")}`;
delete process.env.CONTENT_FACTORY_MODEL_BACKED_ENABLED;

// Копия retained-БД создана до additive-миграции review/provenance/diff.
// Миграция применяется только к КОПИИ (ADD COLUMN, существующие строки не меняются).
execSync("npx prisma migrate deploy", {
  cwd: process.cwd(),
  env: { ...process.env },
  stdio: "pipe",
});
console.log("Миграции применены к копии retained-БД (исходный файл не изменён).");

const facts: Array<{ name: string; ok: boolean; detail: string }> = [];
function fact(name: string, ok: boolean, detail: string) {
  facts.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
}

function writeJson(file: string, value: unknown) {
  writeFileSync(path.join(OUT_DIR, file), `${JSON.stringify(value, null, 2)}\n`, "utf8");
  console.log(`→ evidence: docs/model-backed-real-quality/evidence/${file}`);
}

async function main() {
  const { prisma } = await import("../src/lib/db");
  const { buildRecoveryPreview, resumeFactoryFromStage } = await import("../src/lib/model-backed/recovery");
  const { buildEditorialRevisionPreview, applyEditorialRevision } = await import(
    "../src/lib/model-backed/editorial-revision-service"
  );

  try {
    const retainedRuns = await prisma.testRun.findMany({
      where: { OR: [{ retainedForManualReview: true }, { status: { in: ["AWAITING_MANUAL_REVIEW", "PARTIAL_REVIEW_REQUIRED"] } }] },
      orderBy: { createdAt: "desc" },
    });
    if (retainedRuns.length === 0) throw new Error("Retained test run не найден.");

    const runInventory = [] as Array<Record<string, unknown>>;
    let testRun = null as (typeof retainedRuns)[number] | null;
    for (const candidate of retainedRuns) {
      const [articleCount, factoryRunCount] = await Promise.all([
        prisma.article.count({ where: { testRunId: candidate.id } }),
        prisma.factoryRun.count({ where: { testRunId: candidate.id } }),
      ]);
      runInventory.push({
        id: candidate.id,
        label: candidate.label,
        status: candidate.status,
        reviewStatus: candidate.reviewStatus,
        retainedForManualReview: candidate.retainedForManualReview,
        articles: articleCount,
        factoryRuns: factoryRunCount,
      });
      // Целевой запуск: полный контур — есть статья, приоритет AWAITING_MANUAL_REVIEW.
      if (!testRun && articleCount > 0 && candidate.status === "AWAITING_MANUAL_REVIEW") testRun = candidate;
      if (!testRun && articleCount > 0) testRun = candidate;
    }
    testRun = testRun ?? retainedRuns[0];
    writeJson("00-retained-runs.json", { inventory: runInventory, chosen: testRun.id });
    fact(
      "1. Retained run найден",
      true,
      `${testRun.id} (${testRun.label ?? "-"}) status=${testRun.status} reviewStatus=${testRun.reviewStatus ?? "-"} · всего retained: ${retainedRuns.length}`,
    );

    const factoryRuns = await prisma.factoryRun.findMany({ where: { testRunId: testRun.id }, orderBy: { createdAt: "desc" } });
    const articles = await prisma.article.findMany({ where: { testRunId: testRun.id }, orderBy: { createdAt: "desc" } });
    const [traces, reservations] = await Promise.all([
      prisma.modelCallTrace.count({ where: { testRunId: testRun.id } }),
      prisma.modelGenerationReservation.count({ where: { testRunId: testRun.id } }),
    ]);
    fact("2. Артефакты найдены", factoryRuns.length > 0 && articles.length > 0, `factoryRuns=${factoryRuns.length} articles=${articles.length} traces=${traces} reservations=${reservations}`);

    // ------------------------------------------------------------- recovery
    const run = factoryRuns[0];
    const preview = await buildRecoveryPreview(run.id);
    writeJson("01-recovery-preview.json", preview);
    fact(
      "3. Recovery preview: повторно ничего не запускается",
      Boolean(preview) &&
        preview!.wouldReRunPaidStages.length === 0 &&
        preview!.completedStages.length > 0 &&
        preview!.remainingStages.every((stage) => !preview!.completedStages.includes(stage)),
      `completed=[${preview!.completedStages}] remaining=[${preview!.remainingStages}] wouldReRun=[${preview!.wouldReRunPaidStages}]`,
    );
    fact(
      "4. Recovery preview: стоимость не выдумана, подтверждение обязательно",
      preview!.estimatedCost === null && preview!.costStatus === "UNKNOWN" && preview!.requiresManualConfirmation === true && preview!.defaultModelCalls === 0,
      `costStatus=${preview!.costStatus} defaultModelCalls=${preview!.defaultModelCalls}`,
    );

    const resume = await resumeFactoryFromStage({ factoryRunId: run.id, confirm: true, boundedMaxCalls: 4 });
    writeJson("02-resume-from-stage.json", {
      ok: resume!.ok,
      noop: resume!.noop,
      blocked: resume!.blocked,
      reason: resume!.reason,
      executedStages: resume!.executedStages,
      skippedCompletedStages: resume!.skippedCompletedStages,
      skippedNotAutoResumable: resume!.skippedNotAutoResumable,
      providerCalls: resume!.providerCalls,
      boundedMaxCalls: resume!.boundedMaxCalls,
    });
    fact(
      "5. Resume: повторных платных стадий нет",
      resume!.executedStages.length === 0 &&
        resume!.providerCalls === 0 &&
        (resume!.noop === true || resume!.blocked === true),
      `reason=${resume!.reason} executed=[${resume!.executedStages}] providerCalls=${resume!.providerCalls}`,
    );

    const tracesAfter = await prisma.modelCallTrace.count({ where: { testRunId: testRun.id } });
    fact("6. Повторный вызов не добавил трасс", tracesAfter === traces, `traces ${traces} → ${tracesAfter}`);

    // --------------------------------------------------- article & versions
    const article = articles[0];
    const versionsBefore = await prisma.articleVersion.findMany({
      where: { articleId: article.id },
      orderBy: { version: "asc" },
    });
    const manualV2 = versionsBefore.find((version) => version.version === 2) ?? null;
    const publications = await prisma.publication.count({ where: { articleId: article.id } });

    writeJson("03-article-state.json", {
      testRun: { id: testRun.id, label: testRun.label, status: testRun.status, reviewStatus: testRun.reviewStatus },
      factoryRun: { id: run.id, status: run.status, generationMode: run.generationMode, channel: run.channel },
      article: {
        id: article.id,
        title: article.title,
        status: article.status,
        language: article.language,
        briefId: article.briefId,
        channelId: article.channelId,
        writerProfileId: article.writerProfileId,
        workflowJson: article.workflowJson,
        markdownLength: article.markdown.length,
      },
      versions: versionsBefore.map((version) => ({
        id: version.id,
        version: version.version,
        changeNote: version.changeNote,
        markdownLength: version.markdown.length,
        hasReview: Boolean(version.reviewJson),
        hasProvenance: Boolean(version.provenanceJson),
        hasDiff: Boolean(version.diffJson),
      })),
      retainedTotals: { traces, reservations, publications, modelCallsAfterResume: tracesAfter },
    });
    fact(
      "7. Состояние статьи зафиксировано",
      Boolean(manualV2),
      `versions=${versionsBefore.map((version) => `v${version.version}`).join(", ")} manualV2=${manualV2 ? manualV2.id : "нет"} publications=${publications}`,
    );

    // Воспроизводим целевой контур: v1 (черновик MODEL_BACKED) → новая версия.
    // Ручная v2 из прошлого этапа сохранена в 03-article-state.json и в самом
    // retained-файле; на копии она снимается, чтобы код создал ровно v2 из v1.
    const v1 = versionsBefore.find((version) => version.version === 1);
    if (!v1) throw new Error("ArticleVersion v1 не найдена.");
    if (manualV2) await prisma.articleVersion.delete({ where: { id: manualV2.id } });
    await prisma.article.update({ where: { id: article.id }, data: { markdown: v1.markdown, title: v1.title } });
    fact("8. На копии оставлена v1 как источник (retained-файл не тронут)", true, `source v1=${v1.id}, ${v1.markdown.length} символов`);

    const editorial = await buildEditorialRevisionPreview(article.id, {
      rationale: "Воспроизведение редакторского контура: согласован период; сняты неподтверждённые обобщения",
    });
    if (!editorial) throw new Error("Editorial preview не построен.");

    writeJson("04-editorial-revision-preview.json", {
      articleId: editorial.articleId,
      language: editorial.language,
      channel: editorial.channel,
      channelResolvedVia: editorial.channelResolvedVia,
      briefResolvedVia: editorial.briefResolvedVia,
      sourceVersion: editorial.sourceVersion,
      targetVersion: editorial.targetVersion,
      applied: editorial.applied,
      willCreateVersion: editorial.willCreateVersion,
      humanEditingMode: editorial.humanEditingMode,
      requiresManualConfirmation: editorial.requiresManualConfirmation,
      defaultModelCalls: editorial.defaultModelCalls,
      appliedRules: editorial.appliedRules,
      blockers: editorial.blockers,
      humanRequiredIssues: editorial.humanRequiredIssues,
      diffSummary: editorial.diffSummary,
      invariant: editorial.invariant,
      reviewBefore: { verdict: editorial.reviewBefore.verdict, summary: editorial.reviewBefore.summary, axes: editorial.reviewBefore.axes },
      reviewAfter: { verdict: editorial.reviewAfter.verdict, summary: editorial.reviewAfter.summary, axes: editorial.reviewAfter.axes },
      diff: editorial.revision.diff,
      provenance: editorial.provenance,
    });
    fact(
      "9. Editorial preview: v1 → v2 применимо, review по 11 осям",
      editorial.sourceVersion === 1 &&
        editorial.targetVersion === 2 &&
        editorial.reviewBefore.axes.length === 11 &&
        editorial.reviewAfter.axes.length === 11,
      `applied=${editorial.applied} review=${editorial.reviewBefore.verdict} → ${editorial.reviewAfter.verdict} diff=+${editorial.diffSummary.added}/-${editorial.diffSummary.removed}`,
    );
    fact(
      "9b. ТЗ и канал найдены по контуру MODEL_BACKED (статья без прямых связей)",
      editorial.briefResolvedVia === "FACTORY_VARIANT_BRIEF" &&
        editorial.channelResolvedVia === "FACTORY_RUN" &&
        editorial.channel === "DZEN",
      `briefVia=${editorial.briefResolvedVia} channelVia=${editorial.channelResolvedVia} channel=${editorial.channel}`,
    );
    const nonTrivialAxes = editorial.reviewBefore.axes.filter((axis) => axis.evidence.length > 0).length;
    fact(
      "9c. Оси проверены по реальным данным, а не по пустому месту",
      nonTrivialAxes >= 9 &&
        editorial.reviewBefore.axes.find((axis) => axis.axis === "BRIEF")?.status === "PASS" &&
        editorial.reviewBefore.axes.find((axis) => axis.axis === "CHANNEL")?.status === "PASS",
      `осей с evidence: ${nonTrivialAxes}/11; BRIEF=${editorial.reviewBefore.axes.find((axis) => axis.axis === "BRIEF")?.status} CHANNEL=${editorial.reviewBefore.axes.find((axis) => axis.axis === "CHANNEL")?.status} FORBIDDEN=${editorial.reviewBefore.axes.find((axis) => axis.axis === "FORBIDDEN_CLAIMS")?.status}`,
    );

    const noConfirm = await applyEditorialRevision(article.id, { confirm: false });
    fact("10. Без подтверждения версия не создаётся", noConfirm.ok === false && noConfirm.reason === "CONFIRMATION_REQUIRED", `reason=${noConfirm.reason}`);

    // Retained-черновик уже прошёл ручную редактуру: детерминированные правила
    // могут ничего не менять. Это корректный no-op, а не сбой: новая версия
    // появляется только когда правка реально меняет текст. Оба исхода фиксируются.
    const versionsBeforeApply = await prisma.articleVersion.count({ where: { articleId: article.id } });
    const applied = await applyEditorialRevision(article.id, { confirm: true, mode: "BALANCED", rationale: "Воспроизведение редакторского контура" });
    const appliedIsNoop = applied.ok === false && applied.reason === "REVISION_NOT_APPLICABLE";
    const versionsAfterApply = await prisma.articleVersion.count({ where: { articleId: article.id } });
    fact(
      appliedIsNoop ? "11. Правка не нужна: детерминированные правила текст не меняют" : "11. Создана новая ArticleVersion v2 из существующего Draft",
      appliedIsNoop
        ? versionsAfterApply === versionsBeforeApply && applied.newVersionId === null
        : applied.ok === true && applied.newVersion === 2 && Boolean(applied.newVersionId),
      appliedIsNoop
        ? `reason=${applied.reason} versions ${versionsBeforeApply} → ${versionsAfterApply} appliedRules=[${editorial.appliedRules.join(", ") || "нет"}]`
        : `newVersion=${applied.newVersion} id=${applied.newVersionId}`,
    );

    // Механизм применения (v+1, review/provenance/diff, неизменность v1) доказывается
    // на контролируемом варианте с реально нарушающей фразой, если черновик уже чист.
    let createdViaFallback = false;
    if (appliedIsNoop) {
      const violation = "Гарантированно лучший результат покажет только пилот.";
      const seeded = await prisma.articleVersion.create({
        data: {
          articleId: article.id,
          version: versionsBeforeApply + 1,
          title: v1.title,
          markdown: `${v1.markdown.replace(/\s+$/u, "")}\n\n${violation}\n`,
          status: v1.status,
          changeNote: "E2E: временная версия с нарушением для проверки контура применения",
        },
      });
      await prisma.article.update({ where: { id: article.id }, data: { markdown: seeded.markdown } });
      createdViaFallback = true;
    }
    const applyResult = createdViaFallback
      ? await applyEditorialRevision(article.id, { confirm: true, mode: "BALANCED", rationale: "E2E: контролируемое нарушение для проверки контура применения" })
      : applied;
    const createdVersionId = applyResult.newVersionId!;
    fact(
      "11b. Контур применения создаёт версию v+1 и снимает нарушение",
      applyResult.ok === true && Boolean(createdVersionId),
      createdViaFallback
        ? `контролируемое нарушение: v${versionsBeforeApply + 1} → v${applyResult.newVersion}`
        : "применено к retained-черновику",
    );

    const v1After = await prisma.articleVersion.findUniqueOrThrow({ where: { id: v1.id } });
    const v2 = await prisma.articleVersion.findUniqueOrThrow({ where: { id: createdVersionId } });
    const articleAfter = await prisma.article.findUniqueOrThrow({ where: { id: article.id } });
    const audit = await prisma.auditLog.findFirst({
      where: { entityId: article.id, action: "article.editorialRevision.apply" },
      orderBy: { createdAt: "desc" },
    });

    writeJson("05-article-version-v2.json", {
      v1: { id: v1After.id, version: v1After.version, markdownLength: v1After.markdown.length, changeNote: v1After.changeNote, unchanged: v1After.markdown === v1.markdown && v1After.reviewJson === null },
      v2: {
        id: v2.id,
        version: v2.version,
        markdownLength: v2.markdown.length,
        changeNote: v2.changeNote,
        reviewJson: JSON.parse(v2.reviewJson ?? "null"),
        provenanceJson: JSON.parse(v2.provenanceJson ?? "null"),
        diffJson: JSON.parse(v2.diffJson ?? "null"),
      },
      article: { markdownLength: articleAfter.markdown.length, updated: articleAfter.markdown === v2.markdown, workflowJson: articleAfter.workflowJson },
      audit: audit ? { action: audit.action, summary: audit.summary, details: JSON.parse(audit.details ?? "null") } : null,
    });
    fact("12. Исходная v1 не изменена", v1After.markdown === v1.markdown && v1After.changeNote === v1.changeNote && v1After.reviewJson === null, `v1 ${v1After.markdown.length} символов, reviewJson=${v1After.reviewJson}`);
    fact(
      "13. v2 содержит review/provenance/diff",
      Boolean(v2.reviewJson && v2.provenanceJson && v2.diffJson) && (JSON.parse(v2.provenanceJson!).modelCalls ?? -1) === 0,
      `v2 ${v2.markdown.length} символов, provenance.modelCalls=${JSON.parse(v2.provenanceJson!).modelCalls}`,
    );
    fact("14. Текущая статья обновлена на v2", articleAfter.markdown === v2.markdown, `article=${articleAfter.markdown.length} символов`);
    fact("15. Аудит записан", Boolean(audit), audit?.summary ?? "нет");

    const finalTotals = await Promise.all([
      prisma.modelCallTrace.count({ where: { testRunId: testRun.id } }),
      prisma.modelGenerationReservation.count({ where: { testRunId: testRun.id } }),
      prisma.publication.count({ where: { articleId: article.id } }),
      prisma.articleVersion.count({ where: { articleId: article.id } }),
    ]);
    writeJson("06-retained-artifacts.json", {
      testRunId: testRun.id,
      retainedForManualReview: testRun.retainedForManualReview,
      traces: finalTotals[0],
      reservations: finalTotals[1],
      publications: finalTotals[2],
      versionsAfter: finalTotals[3],
      realModelCalls: 0,
      // В артефакт пишем только имя файла: абсолютный локальный путь не нужен
      // для доказательства и раскрывает машинно-специфичный каталог.
      sourceDbUntouched: path.basename(SOURCE_DB),
      workingCopy: path.basename(COPY_DB),
    });
    fact(
      "16. Итог: реальных model calls 0, публикаций 0",
      finalTotals[0] === traces && finalTotals[1] === reservations && finalTotals[2] === 0 && (createdViaFallback ? finalTotals[3] === 3 : finalTotals[3] === 2),
      `traces=${finalTotals[0]} reservations=${finalTotals[1]} publications=${finalTotals[2]} versions=${finalTotals[3]}`,
    );

    writeJson("07-facts.json", { generatedAt: new Date().toISOString(), sourceDb: path.basename(SOURCE_DB), workingCopy: path.basename(COPY_DB), facts });
    const failed = facts.filter((item) => !item.ok);
    console.log(`\nИТОГ: ${facts.length - failed.length}/${facts.length} фактов PASS.`);
    if (failed.length > 0) {
      console.error("Провалены:", failed.map((item) => item.name).join("; "));
      process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect();
    // Убираем временную копию retained-БД и её sidecars, чтобы не копить файлы
    // с данными в temp. Исходный retained-файл не затрагивается.
    for (const suffix of ["", "-wal", "-shm"]) {
      try {
        rmSync(`${COPY_DB}${suffix}`, { force: true });
      } catch {
        // Windows может держать файловый дескриптор; копия некритична.
      }
    }
  }
}

main().catch((error) => {
  console.error(`VERIFY FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
