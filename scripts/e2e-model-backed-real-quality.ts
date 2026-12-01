#!/usr/bin/env node
/**
 * Safe E2E редакторского контура MODEL_BACKED: recovery/resume без повторной
 * оплаты и детерминированная редакторская правка без model call.
 *
 * По умолчанию РЕАЛЬНЫХ вызовов моделей нет: recovery-стадии выполняет
 * детерминированный stub-runner, редакторская правка полностью детерминирована.
 *
 * Модель-вызовы не выполняются вообще. Если задан
 * CONTENT_FACTORY_MODEL_BACKED_REAL_QUALITY_REAL=1, скрипт не выполняет
 * реальных платных стадий: требуется отдельное явное одобрение человека.
 */
import { execSync } from "node:child_process";
import { existsSync, unlinkSync } from "node:fs";
import path from "node:path";

try {
  process.loadEnvFile(path.join(process.cwd(), ".env"));
} catch {
  // .env не обязателен: используются изолированные тестовые значения.
}

if (process.env.CONTENT_FACTORY_MODEL_BACKED_REAL_QUALITY_REAL === "1") {
  console.log(
    "SKIP REAL OPT-IN E2E: реальные платные стадии выполняются только после отдельного ручного одобрения (cost preview → budget → bounded limit → подтверждение).",
  );
  process.exit(0);
}

const tempDir = path.join(process.cwd(), "..", "..", "AppData", "Local", "Temp", "opencode");
const dbPath = path.join(tempDir, `model-backed-real-quality-e2e-${process.pid}.db`);
const dbUrl = `file:${dbPath.replace(/\\/g, "/")}`;
process.env.DATABASE_URL = dbUrl;
delete process.env.CONTENT_FACTORY_MODEL_BACKED_ENABLED;

const steps: Array<{ name: string; ok: boolean; detail: string }> = [];
function step(name: string, ok: boolean, detail: string) {
  steps.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
  if (!ok) throw new Error(`${name}: ${detail}`);
}

let disallowedNetworkAttempts = 0;
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//i.test(url)) {
    disallowedNetworkAttempts += 1;
    throw new Error(`Сетевой вызов вне разрешённого хоста заблокирован: ${url}`);
  }
  return realFetch(input, init);
};

function unlinkIfExists(file: string) {
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    const target = `${file}${suffix}`;
    if (existsSync(target)) unlinkSync(target);
  }
}

const suffix = `mbrq-${process.pid}`;

async function main() {
  execSync("npx prisma migrate deploy", {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: dbUrl },
    stdio: "pipe",
  });
  step("1. Изолированная БД и миграции", existsSync(dbPath), dbPath);

  const { prisma } = await import("../src/lib/db");
  const { buildRecoveryPreview, resumeFactoryFromStage, createModelBackedStageRunner } = await import(
    "../src/lib/model-backed/recovery"
  );
  const { buildEditorialRevisionPreview, applyEditorialRevision } = await import(
    "../src/lib/model-backed/editorial-revision-service"
  );
  const { ensureDefaultWriterProfile } = await import("../src/lib/writer-prompt-modifiers");
  const { MODEL_BACKED_TASK_TYPES } = await import("../src/lib/model-backed/prompt-registry");

  try {
    const project = await prisma.project.create({
      data: { name: `MODEL BACKED REAL QUALITY E2E ${suffix}`, slug: `mb-real-quality-${suffix}`, environment: "TEST" },
    });
    const testRun = await prisma.testRun.create({
      data: { projectId: project.id, label: `mb-real-quality-${suffix}`, status: "active" },
    });
    await prisma.project.update({ where: { id: project.id }, data: { activeTestRunId: testRun.id } });
    const writerProfile = await ensureDefaultWriterProfile(project.id);
    step("2. Проект, запуск и Writer Profile созданы", Boolean(project.id && testRun.id && writerProfile.id), `writerProfile v${writerProfile.version}`);

    // ---------------------------------------------------------------- recovery
    const topic = await prisma.topic.create({
      data: { projectId: project.id, title: "Восстановление фабрики", slug: `mbrq-topic-${suffix}`, status: "approved", testRunId: testRun.id },
    });
    const run = await prisma.factoryRun.create({
      data: {
        projectId: project.id,
        channel: "DZEN",
        primaryGoal: "PRACTICAL_SOLUTION",
        generationMode: "MODEL_BACKED",
        selectedTopicId: topic.id,
        testRunId: testRun.id,
      },
    });

    const preview = await buildRecoveryPreview(run.id);
    step(
      "3. Preview: ни одна стадия не выполнена, порядок сохранён",
      Boolean(preview) &&
        preview!.completedStages.length === 0 &&
        preview!.remainingStages.join(",") === "TITLES,CONCEPTS,BRIEF,ARTICLE" &&
        preview!.nextStage === "TITLES",
      `completed=[${preview!.completedStages}] next=${preview!.nextStage}`,
    );
    step(
      "4. Preview: стоимость не выдумывается, по умолчанию 0 model calls",
      preview!.estimatedCost === null &&
        preview!.costStatus === "UNKNOWN" &&
        preview!.defaultModelCalls === 0 &&
        preview!.requiresManualConfirmation === true,
      `estimatedCost=${preview!.estimatedCost} costStatus=${preview!.costStatus} defaultModelCalls=${preview!.defaultModelCalls}`,
    );
    step(
      "5. Preview: авто-продолжаемы только самодостаточные стадии",
      preview!.autoResumableStages.join(",") === "TITLES,CONCEPTS" && preview!.estimatedCalls === 2,
      `autoResumable=[${preview!.autoResumableStages}] estimatedCalls=${preview!.estimatedCalls}`,
    );
    step("6. Preview: повторных платных стадий нет", preview!.wouldReRunPaidStages.length === 0, `wouldReRun=[${preview!.wouldReRunPaidStages}]`);

    const noConfirm = await resumeFactoryFromStage({ factoryRunId: run.id, confirm: false });
    step(
      "7. Resume без подтверждения заблокирован",
      noConfirm!.blocked === true && noConfirm!.reason === "CONFIRMATION_REQUIRED" && noConfirm!.providerCalls === 0,
      `reason=${noConfirm!.reason} providerCalls=${noConfirm!.providerCalls}`,
    );

    const overLimit = await resumeFactoryFromStage({ factoryRunId: run.id, confirm: true, boundedMaxCalls: 1 });
    step(
      "8. Bounded limit меньше числа стадий → отказ без вызовов",
      overLimit!.blocked === true && overLimit!.reason === "LIMIT_EXCEEDED" && overLimit!.providerCalls === 0,
      `reason=${overLimit!.reason} providerCalls=${overLimit!.providerCalls}`,
    );

    const runnerCalls: string[] = [];
    const stubRunner = async (context: { stage: string }) => {
      runnerCalls.push(context.stage);
      if (context.stage === "TITLES") {
        await prisma.titleVariant.createMany({
          data: [1, 2, 3].map((index) => ({
            projectId: project.id,
            topicId: topic.id,
            title: `Восстановление: вариант ${index}`,
            slug: `mbrq-title-${index}-${suffix}`,
            angle: "DIRECT_USEFUL",
            rationale: "deterministic stub",
            source: "MODEL_BACKED",
            status: "PROPOSED",
            generationReason: "FACTORY_MODEL_BACKED",
            testRunId: testRun.id,
          })),
        });
      }
      if (context.stage === "CONCEPTS") {
        await prisma.factoryRun.update({
          where: { id: run.id },
          data: { conceptsJson: JSON.stringify([{ id: "c1", title: "Stub concept" }]), status: "CONCEPTS_READY" },
        });
      }
      return { ok: true, status: "OK", artifact: context.stage, providerCallAttempted: false };
    };

    const resumed = await resumeFactoryFromStage({
      factoryRunId: run.id,
      confirm: true,
      boundedMaxCalls: 4,
      stageRunner: stubRunner,
    });
    step(
      "9. Resume выполнил только недостающие стадии",
      resumed!.ok === true &&
        resumed!.executedStages.join(",") === "TITLES,CONCEPTS" &&
        resumed!.skippedCompletedStages.length === 0 &&
        resumed!.skippedNotAutoResumable.join(",") === "BRIEF,ARTICLE",
      `executed=[${resumed!.executedStages}] notAuto=[${resumed!.skippedNotAutoResumable}]`,
    );
    step("10. Resume не сделал provider-вызовов", resumed!.providerCalls === 0, `providerCalls=${resumed!.providerCalls}`);

    const callsBefore = runnerCalls.length;
    const secondResume = await resumeFactoryFromStage({ factoryRunId: run.id, confirm: true, stageRunner: stubRunner });
    step(
      "11. Повторный resume не перезапускает завершённые стадии",
      secondResume!.blocked === true &&
        secondResume!.reason === "NO_AUTO_RESUMABLE_STAGE" &&
        secondResume!.executedStages.length === 0 &&
        runnerCalls.length === callsBefore,
      `reason=${secondResume!.reason} runnerCalls=${runnerCalls.length - callsBefore}`,
    );

    const afterPreview = await buildRecoveryPreview(run.id);
    step(
      "12. Preview после resume: TITLES/CONCEPTS завершены, дублей нет",
      afterPreview!.completedStages.join(",") === "TITLES,CONCEPTS" &&
        afterPreview!.remainingStages.join(",") === "BRIEF,ARTICLE" &&
        afterPreview!.wouldReRunPaidStages.length === 0,
      `completed=[${afterPreview!.completedStages}] remaining=[${afterPreview!.remainingStages}]`,
    );

    const defaultRunner = createModelBackedStageRunner();
    const defaultResult = await defaultRunner({
      factoryRunId: run.id,
      projectId: project.id,
      stage: "TITLES",
      taskType: MODEL_BACKED_TASK_TYPES.FACTORY_TITLES,
      operationId: `${run.id}:recovery:TITLES`,
      environment: "TEST",
    });
    step(
      "13. Штатный runner без opt-in не делает вызов",
      defaultResult.ok === false && defaultResult.providerCallAttempted === false,
      `status=${defaultResult.status} providerCallAttempted=${defaultResult.providerCallAttempted}`,
    );

    // ------------------------------------------------------ editorial revision
    const brief = await prisma.brief.create({
      data: {
        projectId: project.id,
        topicId: topic.id,
        title: "Восстановление фабрики: ТЗ",
        targetAudience: "малый бизнес и маркетинг",
        segment: "малый бизнес",
        uniqueAngle: "пошаговый выбор системы",
        outline: "Кому подходит\nЧто сравнивать\nИтоговый шаг",
        cta: "Выберите один посильный следующий шаг",
        requiredSources: "Стоимость и сроки подтверждайте источником",
        forbiddenClaims: "экономия без усилий",
        status: "ready",
        approvedAt: new Date(),
        approvedBy: "e2e",
        testRunId: testRun.id,
      },
    });
    const variant = await prisma.factoryVariant.create({
      data: {
        projectId: project.id,
        factoryRunId: run.id,
        sourceTopicId: topic.id,
        topicId: topic.id,
        briefId: brief.id,
        conceptId: "c1",
        conceptSnapshot: JSON.stringify({
          id: "c1",
          title: "Пошаговое руководство",
          angle: "пошаговый выбор системы аналитики",
          readerPromise: "понятный ответ на вопрос, с чего начать",
          structure: ["Кому подходит", "Что сравнивать", "Итоговый шаг"],
          cta: "Выберите один посильный следующий шаг",
          targetCharacters: 3700,
        }),
        briefSnapshot: JSON.stringify({ title: "Восстановление фабрики: ТЗ" }),
        channelProfileVersion: "dzen-project-standard-v1",
        status: "ARTICLE_CREATED",
        modelGenerationJson: JSON.stringify({ stage: "ARTICLE", promptId: "factory.article", promptVersion: "v1" }),
      },
    });
    const markdown = [
      "# Как выбрать систему аналитики",
      "",
      "## Кому подходит",
      "Малый бизнес и маркетинг получают понятный ответ на вопрос, с чего начать.",
      "Гарантированно лучший результат покажет только пилот.",
      "Все клиенты получают экономию без усилий.",
      "",
      "## Что сравнивать",
      "Пошаговый выбор системы аналитики помогает сравнивать стоимость, сроки и поддержку.",
      "Стоимость и сроки подтверждайте источником.",
      "",
      "## Итоговый шаг",
      "Выберите один посильный следующий шаг и проверьте его за неделю.",
      "",
    ].join("\n");
    const article = await prisma.article.create({
      data: {
        projectId: project.id,
        topicId: topic.id,
        briefId: brief.id,
        factoryVariantId: variant.id,
        writerProfileId: writerProfile.id,
        title: "Как выбрать систему аналитики",
        slug: `mbrq-article-${suffix}`,
        status: "draft",
        language: "ru",
        markdown,
        testRunId: testRun.id,
        workflowJson: JSON.stringify({
          generationMode: "MODEL_BACKED",
          steps: [
            { key: "model_backed_draft", label: "Черновик MODEL_BACKED", ok: true, detail: "draft" },
            { key: "human_checks", label: "Ручные проверки", ok: false, detail: "требуется редактура" },
          ],
        }),
      },
    });
    const v1 = await prisma.articleVersion.create({
      data: {
        articleId: article.id,
        version: 1,
        title: article.title,
        markdown,
        status: "draft",
        changeNote: "Черновик MODEL_BACKED recovery",
      },
    });

    const editorial = await buildEditorialRevisionPreview(article.id, { rationale: "E2E: снять обобщения и запрещённое утверждение" });
    step(
      "14. Editorial preview: версия v1 → v2 и применимость",
      Boolean(editorial) && editorial!.sourceVersion === 1 && editorial!.targetVersion === 2 && editorial!.applied === true,
      `sourceVersion=${editorial!.sourceVersion} targetVersion=${editorial!.targetVersion} applied=${editorial!.applied}`,
    );
    step(
      "15. Review по 11 осям: до правки блокирует, после — нет",
      editorial!.reviewBefore.axes.length === 11 &&
        editorial!.reviewBefore.verdict === "BLOCKING" &&
        editorial!.reviewAfter.verdict !== "BLOCKING" &&
        editorial!.reviewAfter.axes.find((axis) => axis.axis === "FORBIDDEN_CLAIMS")?.status === "PASS",
      `${editorial!.reviewBefore.verdict} → ${editorial!.reviewAfter.verdict}`,
    );
    step(
      "16. Provenance: детерминированная правка без модели",
      editorial!.provenance.modelCalls === 0 &&
        editorial!.provenance.model === null &&
        editorial!.provenance.promptId === null &&
        editorial!.provenance.transformation === "DETERMINISTIC" &&
        editorial!.provenance.revisionOrigin === "MANUAL" &&
        editorial!.provenance.generationOrigin === "MODEL_BACKED" &&
        editorial!.provenance.writerProfileId === writerProfile.id &&
        editorial!.provenance.modifiers.length > 0,
      `modelCalls=${editorial!.provenance.modelCalls} transformation=${editorial!.provenance.transformation} modifiers=${editorial!.provenance.modifiers.length}`,
    );

    const noConfirmApply = await applyEditorialRevision(article.id, { confirm: false });
    const versionsAfterRefusal = await prisma.articleVersion.count({ where: { articleId: article.id } });
    step(
      "17. Применение без подтверждения не создаёт версию",
      noConfirmApply.ok === false && noConfirmApply.reason === "CONFIRMATION_REQUIRED" && versionsAfterRefusal === 1,
      `reason=${noConfirmApply.reason} versions=${versionsAfterRefusal}`,
    );

    const applied = await applyEditorialRevision(article.id, {
      confirm: true,
      mode: "BALANCED",
      rationale: "E2E: согласован период; сняты неподтверждённые обобщения",
    });
    step(
      "18. Применение создало новую версию v2",
      applied.ok === true && applied.newVersion === 2 && Boolean(applied.newVersionId),
      `newVersion=${applied.newVersion} id=${applied.newVersionId}`,
    );

    const [v1After, v2After, articleAfter] = await Promise.all([
      prisma.articleVersion.findUniqueOrThrow({ where: { id: v1.id } }),
      prisma.articleVersion.findUniqueOrThrow({ where: { id: applied.newVersionId! } }),
      prisma.article.findUniqueOrThrow({ where: { id: article.id } }),
    ]);
    step(
      "19. Исходная версия v1 не изменена",
      v1After.markdown === markdown && v1After.changeNote === "Черновик MODEL_BACKED recovery" && v1After.reviewJson === null,
      `v1 symbols=${v1After.markdown.length} reviewJson=${v1After.reviewJson}`,
    );
    step(
      "20. v2 содержит review/provenance/diff и текст без запрещённых формулировок",
      Boolean(v2After.reviewJson && v2After.provenanceJson && v2After.diffJson) &&
        !/гарантированно/iu.test(v2After.markdown) &&
        !/экономия без усилий/iu.test(v2After.markdown) &&
        (JSON.parse(v2After.provenanceJson!).modelCalls ?? -1) === 0,
      `v2 symbols=${v2After.markdown.length} changeNote=${v2After.changeNote?.slice(0, 60)}`,
    );
    step(
      "21. Текущий текст статьи обновлён и human_checks отмечен",
      articleAfter.markdown === v2After.markdown &&
        JSON.parse(articleAfter.workflowJson ?? "{}").steps?.find((item: { key: string }) => item.key === "human_checks")?.ok === true,
      `article symbols=${articleAfter.markdown.length}`,
    );

    const audit = await prisma.auditLog.findFirst({
      where: { entityId: article.id, action: "article.editorialRevision.apply" },
      orderBy: { createdAt: "desc" },
    });
    step("22. Запись аудита редакторской правки", Boolean(audit), audit ? audit.summary : "нет");

    // Статья MODEL_BACKED может не иметь прямых связей briefId/channelId (как в
    // retained-данных): ТЗ и канал должны восстанавливаться по контуру
    // FactoryVariant → FactoryRun, иначе оси AUDIENCE/BRIEF/CHANNEL пустуют.
    await prisma.article.update({ where: { id: article.id }, data: { briefId: null, channelId: null } });
    const resolvedPreview = await buildEditorialRevisionPreview(article.id, { rationale: "E2E: проверка восстановления связей" });
    const audienceAxis = resolvedPreview!.reviewBefore.axes.find((axis) => axis.axis === "AUDIENCE");
    const briefAxis = resolvedPreview!.reviewBefore.axes.find((axis) => axis.axis === "BRIEF");
    const channelAxis = resolvedPreview!.reviewBefore.axes.find((axis) => axis.axis === "CHANNEL");
    step(
      "22b. ТЗ и канал восстановлены по FactoryVariant/FactoryRun без прямых связей статьи",
      resolvedPreview!.briefResolvedVia === "FACTORY_VARIANT_BRIEF" &&
        resolvedPreview!.channelResolvedVia === "FACTORY_RUN" &&
        resolvedPreview!.channel === "DZEN" &&
        !audienceAxis!.findings.some((finding) => finding.includes("не задана")) &&
        !channelAxis!.findings.some((finding) => finding.includes("не задан")) &&
        channelAxis!.evidence.some((item) => item.includes("канал: DZEN")) &&
        briefAxis!.status === "PASS",
      `briefVia=${resolvedPreview!.briefResolvedVia} channelVia=${resolvedPreview!.channelResolvedVia} channel=${resolvedPreview!.channel} AUDIENCE=${audienceAxis!.status} BRIEF=${briefAxis!.status} CHANNEL=${channelAxis!.status} (${channelAxis!.findings.join(" | ").slice(0, 60)})`,
    );

    const [recoveryAudit, versions, publications, traces, reservations] = await Promise.all([
      prisma.auditLog.count({ where: { entityId: run.id, action: "model.recovery.resume" } }),
      prisma.articleVersion.count({ where: { articleId: article.id } }),
      prisma.publication.count({ where: { articleId: article.id } }),
      prisma.modelCallTrace.count({ where: { testRunId: testRun.id } }),
      prisma.modelGenerationReservation.count({ where: { testRunId: testRun.id } }),
    ]);
    step("23. Аудит recovery записан", recoveryAudit >= 1, `recoveryAudit=${recoveryAudit}`);
    step("24. Версий статьи ровно 2", versions === 2, `versions=${versions}`);
    step(
      "25. Реальных model calls 0, публикаций 0, резерваций 0",
      traces === 0 && reservations === 0 && publications === 0 && disallowedNetworkAttempts === 0,
      `traces=${traces} reservations=${reservations} publications=${publications} disallowedNetwork=${disallowedNetworkAttempts}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main()
  .then(() => {
    console.log(`\nИТОГ: ${steps.filter((item) => item.ok).length}/${steps.length} шагов PASS. Реальных model calls: 0. Публикаций: 0.`);
    if (!process.env.CONTENT_FACTORY_MODEL_BACKED_RETAIN) {
      unlinkIfExists(dbPath);
      console.log("Изолированная тестовая БД удалена.");
    } else {
      console.log(`RETAIN: тестовая БД сохранена: ${dbPath}`);
    }
    process.exit(0);
  })
  .catch((error) => {
    console.error(`\nE2E FAILED: ${error instanceof Error ? error.message : String(error)}`);
    unlinkIfExists(dbPath);
    process.exit(1);
  });
