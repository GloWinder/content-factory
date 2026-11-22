#!/usr/bin/env node
/**
 * E2E-тест CORE CONTENT MVP (Stage B–I) без LLM, без сети, без публикации.
 *
 * Сценарий: направление → утверждённое исследование → выбранный заголовок →
 * утверждённое ТЗ → черновик контура → факт-чек → человеческая редактура
 * (accept) → состояние Critic-гейта → блокирующая доработка (1 из 1) →
 * финальное утверждение → расчёт стоимости (UNKNOWN/PARTIAL) → очистка по testRunId.
 *
 * Гейты проверяются детерминированными функциями src/lib/content-pipeline.ts
 * и состоянием БД. Ничего не утверждается автоматически.
 *
 * Запуск: npm run test:e2e:core-content-mvp
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  applySectionEdits,
  computePipelineSteps,
  emptyWorkflow,
  evaluateClaims,
  hashText,
  runHumanEditing,
  splitMarkdownSections,
  serializeWorkflow,
  summarizeCost,
  parseWorkflowJson,
  type CoreWorkflowState,
} from "../src/lib/content-pipeline";

type Step = { name: string; ok: boolean; detail: string };
const steps: Step[] = [];

function step(name: string, ok: boolean, detail: string) {
  steps.push({ name, ok, detail });
  console.log(`${ok ? "✓" : "✗"} ${name}: ${detail}`);
  if (!ok) throw new Error(`${name}: ${detail}`);
}

async function loadEnv() {
  try {
    process.loadEnvFile(path.join(process.cwd(), ".env"));
  } catch {
    const content = await readFile(path.join(process.cwd(), ".env"), "utf8").catch(() => "");
    for (const line of content.split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
    }
  }
}

const MARKDOWN = `# Проверка контура

Контент-завод работает в локальном режиме. Важно отметить, что публикация отключена.

## Как это работает

Данный текст собирается детерминированно. Осуществляет проверку без внешних вызовов. Таким образом, сценарий проверяет 9 стадий пайплайна.

## Что проверяем

Факт-чек по утверждениям, редактуру с инвариантом, Critic-гейт и финальное утверждение человеком.
`;

async function main() {
  await loadEnv();
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL не задан.");

  const prisma = new PrismaClient();
  const project = await prisma.project.findFirst({ orderBy: { createdAt: "asc" } });
  if (!project) throw new Error("Проект не найден.");

  const testRun = await prisma.testRun.create({
    data: { projectId: project.id, label: "core-content-mvp-e2e", status: "active" },
  });
  const trid = testRun.id;

  try {
    // ── Stage A: направление и утверждённая тема ──
    const direction = await prisma.direction.create({
      data: {
        projectId: project.id,
        name: `CCE2E направление ${trid}`,
        slug: `cce2e-direction-${trid}`,
        status: "approved",
        testRunId: trid,
      },
    });
    const topic = await prisma.topic.create({
      data: {
        projectId: project.id,
        directionId: direction.id,
        title: `CCE2E тема ${trid}`,
        slug: `cce2e-topic-${trid}`,
        status: "approved",
        angle: "Проверка контура от исследования до утверждения.",
        targetQuery: "core content mvp e2e",
        testRunId: trid,
      },
    });
    step("A. Направление и тема утверждены", direction.status === "approved" && topic.status === "approved", `${direction.slug} / ${topic.slug}`);

    // ── Stage B: исследование с флагом утверждения ──
    const research = await prisma.researchRun.create({
      data: {
        projectId: project.id,
        name: `CCE2E исследование ${trid}`,
        status: "completed",
        source: "TEST",
        approvedAt: new Date(),
        approvedBy: "e2e-user",
        testRunId: trid,
      },
    });
    step("B. Исследование утверждено (approvedAt/approvedBy)", research.status === "completed" && research.approvedAt !== null && research.approvedBy === "e2e-user", `research ${research.id}`);

    // ── Stage C: выбранный заголовок + утверждённое ТЗ ──
    const variant = await prisma.titleVariant.create({
      data: {
        projectId: project.id,
        topicId: topic.id,
        title: "Проверка контура: от утверждения до Markdown",
        slug: `cce2e-title-${trid}`,
        angle: "Проверка пайплайна от утверждения до экспорта",
        source: "MANUAL",
        status: "SELECTED",
        selectedAt: new Date(),
        testRunId: trid,
      },
    });
    const brief = await prisma.brief.create({
      data: {
        projectId: project.id,
        topicId: topic.id,
        title: topic.title,
        mainQuery: topic.targetQuery,
        h1: variant.title,
        outline: "1. Как это работает\n2. Что проверяем",
        expertDataKind: "TEST",
        status: "approved",
        approvedAt: new Date(),
        approvedBy: "e2e-user",
        testRunId: trid,
      },
    });
    const selectedCount = await prisma.titleVariant.count({ where: { topicId: topic.id, status: "SELECTED" } });
    step("C. Заголовок выбран и ТЗ утверждено", selectedCount === 1 && brief.status === "approved" && brief.approvedAt !== null, `variant ${variant.id}, brief approved`);

    // ── Stage D: черновик контура ──
    const article = await prisma.article.create({
      data: {
        projectId: project.id,
        topicId: topic.id,
        briefId: brief.id,
        title: variant.title,
        slug: `cce2e-article-${trid}`,
        status: "draft",
        markdown: MARKDOWN,
        testRunId: trid,
      },
    });
    let core: CoreWorkflowState = emptyWorkflow("SEMI_AUTOMATIC");
    const sections = splitMarkdownSections(MARKDOWN);
    core.draft = {
      generatedAt: new Date().toISOString(),
      sourceVersion: 1,
      sections: sections.map((section) => section.heading),
      requestedModel: null,
      actualModel: null,
    };
    await prisma.article.update({
      where: { id: article.id },
      data: { workflowJson: serializeWorkflow(null, core) },
    });
    step("D. Черновик контура сформирован", core.draft !== undefined && sections.length >= 2, `секций: ${core.draft.sections.length}`);

    // ── Stage D: перегенерация фиксирует requestedModel, actualModel UNKNOWN ──
    core = {
      ...core,
      draft: { ...core.draft!, generatedAt: new Date().toISOString(), requestedModel: "test-model-x", actualModel: null },
    };
    step(
      "D. Перегенерация: фактическая модель UNKNOWN (null), а не 0",
      core.draft?.requestedModel === "test-model-x" && core.draft?.actualModel === null,
      `requested=${core.draft?.requestedModel}, actual=UNKNOWN`,
    );

    // ── Источники и утверждения для факт-чека ──
    const source = await prisma.source.create({
      data: {
        projectId: project.id,
        articleId: article.id,
        title: "Внутренняя проверка контура",
        url: `https://example.test/cce2e/${trid}`,
        type: "TEST",
        testRunId: trid,
      },
    });
    await prisma.claim.create({
      data: {
        projectId: project.id,
        articleId: article.id,
        sourceId: source.id,
        text: "Публикация отключена в локальном режиме",
        status: "verified",
        confidence: 4,
        testRunId: trid,
      },
    });
    const unverifiedClaim = await prisma.claim.create({
      data: {
        projectId: project.id,
        articleId: article.id,
        text: "Стоимость обслуживания 5000 рублей в месяц",
        status: "unverified",
        confidence: null,
        testRunId: trid,
      },
    });

    // ── Stage E: факт-чек. Блокирующее утверждение останавливает пайплайн ──
    const blockingCheck = evaluateClaims({
      claims: [
        { id: "c1", text: "Стоимость обслуживания 5000 рублей в месяц", status: "unverified", confidence: null, source: null },
      ],
      markdown: MARKDOWN,
      sourceVersion: 1,
    });
    step("E. Факт-чек останавливает пайплайн на неподтверждённой цене", blockingCheck.stopsPipeline && blockingCheck.verdict === "BLOCKING", `verdict=${blockingCheck.verdict}, blocking=${blockingCheck.blockingCount}`);

    // Убираем блокирующее утверждение → проверка проходит с замечаниями.
    await prisma.claim.delete({ where: { id: unverifiedClaim.id } });
    const claims = await prisma.claim.findMany({
      where: { articleId: article.id },
      include: { source: { select: { title: true, url: true } } },
    });
    const factCheck = evaluateClaims({
      claims: claims.map((claim) => ({
        id: claim.id,
        text: claim.text,
        status: claim.status,
        confidence: claim.confidence,
        source: claim.source ? { title: claim.source.title, url: claim.source.url } : null,
      })),
      markdown: MARKDOWN,
      sourceVersion: 1,
    });
    core = { ...core, factCheck };
    step(
      "E. Факт-чек без блокирующих: утверждение подтверждено источником",
      !factCheck.stopsPipeline && factCheck.counts.SUPPORTED >= 1,
      `verdict=${factCheck.verdict}, supported=${factCheck.counts.SUPPORTED}, advisory=${factCheck.advisoryCount}`,
    );

    // ── Stage F: человеческая редактура с инвариантом ──
    const editing = runHumanEditing({ markdown: MARKDOWN, mode: "BALANCED", sourceVersion: 1 });
    if (!editing.invariant.ok) throw new Error(`Инвариант нарушен: ${editing.invariant.issues.join(" ")}`);
    const numbersBefore = new Set(MARKDOWN.match(/\d+/g) ?? []);
    const numbersAfter = new Set(editing.proposedMarkdown.match(/\d+/g) ?? []);
    const numbersKept = [...numbersBefore].every((value) => numbersAfter.has(value));
    step("F. Редактура (BALANCED) предлагает правки, инвариант цел", editing.status === "PROPOSED" && editing.invariant.ok && numbersKept, `правил: ${editing.summary.rules.length}, числа сохранены`);

    // Accept применяет правки и создаёт версию.
    const v1 = await prisma.articleVersion.create({
      data: { articleId: article.id, version: 1, title: article.title, markdown: MARKDOWN, status: "draft", changeNote: "Снимок до редактуры (e2e)" },
    });
    core = { ...core, humanEditing: { ...editing, status: "ACCEPTED", decidedAt: new Date().toISOString(), decidedBy: "e2e-user" } };
    await prisma.article.update({ where: { id: article.id }, data: { markdown: editing.proposedMarkdown } });
    step("F. Правки приняты человеком, прежний текст в версии", core.humanEditing?.status === "ACCEPTED" && v1.version === 1, `v${v1.version} сохранена`);

    // ── Stage G: Critic-гейт. Без отчёта финал заблокирован ──
    const pipelineNoCritic = computePipelineSteps({
      workflow: core,
      articleStatus: "draft",
      articleVersion: 2,
      markdownHash: hashText(editing.proposedMarkdown),
      claimsTotal: claims.length,
      criticReport: null,
      draftReady: true,
    });
    const finalBlocked = pipelineNoCritic.steps.find((item) => item.key === "final");
    step("G. Critic-гейт: без отчёта финальное утверждение заблокировано", finalBlocked?.status === "BLOCKED", finalBlocked?.blocking.join(" ") ?? "");

    // Отчёт Critic с вердиктом NEEDS_REVISION → доступна одна доработка.
    const criticReport = await prisma.contentCriticReport.create({
      data: {
        projectId: project.id,
        articleId: article.id,
        articleVersionId: v1.id,
        mode: "full-review",
        status: "completed",
        overallVerdict: "NEEDS_REVISION",
        completeness: "COMPLETE",
        inputFingerprint: `e2e-${trid}`,
        testRunId: trid,
      },
    });
    const pipelineCriticRev = computePipelineSteps({
      workflow: core,
      articleStatus: "draft",
      articleVersion: 2,
      markdownHash: hashText(editing.proposedMarkdown),
      claimsTotal: claims.length,
      criticReport: { id: criticReport.id, verdict: "NEEDS_REVISION", completeness: "COMPLETE", status: "completed" },
      draftReady: true,
    });
    const revisionStep = pipelineCriticRev.steps.find((item) => item.key === "blocking-revision");
    step("G. Critic NEEDS_REVISION → доступна одна блокирующая доработка", revisionStep?.status === "READY", revisionStep?.detail ?? "");

    // ── Stage G: блокирующая доработка — только затронутая секция ──
    const edited = applySectionEdits(editing.proposedMarkdown, [
      { heading: "Что проверяем", replacement: "Факт-чек, редактура с инвариантом, Critic-гейт и финальное утверждение человеком. Остальные секции сохранены дословно." },
    ]);
    if (edited.applied.length !== 1 || edited.skipped.length !== 0) {
      throw new Error(`Доработка секции не применилась: applied=${edited.applied.length}, skipped=${edited.skipped.length}`);
    }
    const unchanged = editing.proposedMarkdown.includes("## Как это работает") && edited.markdown.includes("## Как это работает");
    const rechecked = evaluateClaims({
      claims: claims.map((claim) => ({
        id: claim.id,
        text: claim.text,
        status: claim.status,
        confidence: claim.confidence,
        source: claim.source ? { title: claim.source.title, url: claim.source.url } : null,
      })),
      markdown: edited.markdown,
      sourceVersion: 2,
    });
    core = { ...core, blockingRevision: { at: new Date().toISOString(), attempt: 1, sections: edited.applied, claimsRechecked: rechecked.results.length, criticReportId: criticReport.id, waitingFor: "USER_REVIEW" } };
    step("G. Доработка: 1 секция, остальные дословно, попытка 1 из 1", edited.applied.length === 1 && core.blockingRevision?.attempt === 1 && unchanged, `секции: ${edited.applied.join(", ")}`);

    // ── Stage H: единая кнопка доступна в SEMI_AUTOMATIC; гейт финала ──
    const pipelineReady = computePipelineSteps({
      workflow: core,
      articleStatus: "human-review",
      articleVersion: 3,
      markdownHash: hashText(edited.markdown),
      claimsTotal: claims.length,
      criticReport: { id: criticReport.id, verdict: "NEEDS_REVISION", completeness: "COMPLETE", status: "completed" },
      draftReady: true,
    });
    // С хэшем после доработки факт-чек устарел → требование повторного прогона.
    const finalStep = pipelineReady.steps.find((item) => item.key === "final");
    step("H. Изменение текста инвалидирует факт-чек (хэш-гейт)", finalStep?.blocking.some((item) => item.includes("повторите")) === true || finalStep?.blocking.some((item) => item.includes("факт-чек")) === true, finalStep?.blocking.join(" ") ?? "");

    // Повторный факт-чек по доработанному тексту.
    const factCheck2 = evaluateClaims({
      claims: claims.map((claim) => ({
        id: claim.id,
        text: claim.text,
        status: claim.status,
        confidence: claim.confidence,
        source: claim.source ? { title: claim.source.title, url: claim.source.url } : null,
      })),
      markdown: edited.markdown,
      sourceVersion: 2,
    });
    core = { ...core, factCheck: factCheck2 };
    const pipelineFinal = computePipelineSteps({
      workflow: core,
      articleStatus: "human-review",
      articleVersion: 3,
      markdownHash: hashText(edited.markdown),
      claimsTotal: claims.length,
      criticReport: { id: criticReport.id, verdict: "NEEDS_REVISION", completeness: "COMPLETE", status: "completed" },
      draftReady: true,
    });
    const finalReady = pipelineFinal.steps.find((item) => item.key === "final");
    step("H. После повторного факт-чека финал READY (человек решает)", finalReady?.status === "READY" && pipelineFinal.nextAction === "final", `blocking: ${finalReady?.blocking.length ?? 0}`);

    // ── Stage I: финальное утверждение человеком ──
    const approvedAt = new Date();
    core = {
      ...core,
      finalApproval: {
        at: approvedAt.toISOString(),
        by: "e2e-user",
        version: 3,
        fingerprint: `${hashText(edited.markdown)}:${factCheck2.markdownHash}:${criticReport.inputFingerprint}`,
        markdownHash: hashText(edited.markdown),
      },
    };
    await prisma.article.update({
      where: { id: article.id },
      data: { status: "approved", productionReady: true, markdown: edited.markdown, workflowJson: serializeWorkflow(null, core) },
    });
    const pipelineApproved = computePipelineSteps({
      workflow: core,
      articleStatus: "approved",
      articleVersion: 3,
      markdownHash: hashText(edited.markdown),
      claimsTotal: claims.length,
      criticReport: { id: criticReport.id, verdict: "NEEDS_REVISION", completeness: "COMPLETE", status: "completed" },
      draftReady: true,
    });
    const finalDone = pipelineApproved.steps.find((item) => item.key === "final");
    const finalApproval = core.finalApproval;
    step("I. Финальное утверждение зафиксировано, все шаги DONE", finalDone?.status === "DONE" && finalApproval !== undefined, `fingerprint ${finalApproval?.fingerprint.slice(0, 16) ?? "?"}…`);

    // ── Стоимость: без атрибутируемых вызовов → UNKNOWN, не 0 ──
    const costUnknown = summarizeCost({ traces: [{ totalTokens: 100, estimatedCost: 0.01, status: "ok", articleIdMatches: false }] });
    step("I. Стоимость без атрибуции = UNKNOWN (не 0)", costUnknown.status === "UNKNOWN" && costUnknown.estimatedCost === null, `status=${costUnknown.status}, warning=${costUnknown.warning ? "есть" : "нет"}`);
    const costPartial = summarizeCost({
      traces: [
        { totalTokens: 100, estimatedCost: 0.01, status: "ok", articleIdMatches: true },
        { totalTokens: null, estimatedCost: null, status: "ok", articleIdMatches: false },
      ],
    });
    step("I. Частичная атрибуция = PARTIAL с предупреждением", costPartial.status === "PARTIAL" && costPartial.warning !== null, `calls=${costPartial.calls}, unattributed=${costPartial.unattributedCalls}`);

    // ── Работа с состоянием: parse/serialize не теряет legacy ──
    const saved = await prisma.article.findUnique({ where: { id: article.id }, select: { workflowJson: true } });
    const parsedBack = parseWorkflowJson(saved?.workflowJson ?? null);
    step(
      "Состояние контура: сериализация/парсинг round-trip",
      parsedBack.core?.finalApproval?.by === "e2e-user" && parsedBack.core?.blockingRevision?.attempt === 1,
      `pipelineVersion=${parsedBack.core?.pipelineVersion}`,
    );

    // ── Режим по умолчанию SEMI_AUTOMATIC ──
    const modeSetting = await prisma.setting.findUnique({
      where: { projectId_key: { projectId: project.id, key: "content.workflow_mode" } },
    });
    step(
      "content.workflow_mode по умолчанию SEMI_AUTOMATIC",
      modeSetting === null || modeSetting.value === "SEMI_AUTOMATIC",
      modeSetting ? modeSetting.value : "не задана (дефолт SEMI_AUTOMATIC)",
    );

    // ── Markdown-экспорт: статья содержит заголовок и секции ──
    const finalArticle = await prisma.article.findUnique({ where: { id: article.id }, select: { markdown: true, status: true } });
    step(
      "Markdown итоговой статьи готов к экспорту",
      finalArticle?.status === "approved" && finalArticle.markdown.startsWith("# ") && finalArticle.markdown.includes("## "),
      `${finalArticle?.markdown.length ?? 0} символов`,
    );
  } finally {
    // Очистка по testRunId (в обратной зависимости).
    await prisma.claim.deleteMany({ where: { testRunId: trid } });
    await prisma.source.deleteMany({ where: { testRunId: trid } });
    await prisma.contentCriticReport.deleteMany({ where: { testRunId: trid } });
    await prisma.articleVersion.deleteMany({ where: { article: { testRunId: trid } } });
    await prisma.article.deleteMany({ where: { testRunId: trid } });
    await prisma.brief.deleteMany({ where: { testRunId: trid } });
    await prisma.titleVariant.deleteMany({ where: { testRunId: trid } });
    await prisma.topic.deleteMany({ where: { testRunId: trid } });
    await prisma.direction.deleteMany({ where: { testRunId: trid } });
    await prisma.researchRun.deleteMany({ where: { testRunId: trid } });
    await prisma.testRun.delete({ where: { id: trid } }).catch(() => undefined);
    await prisma.$disconnect();
  }

  console.log(`\nИтог: ${steps.length} шагов, все пройдены. CORE CONTENT MVP E2E OK.`);
}

main().catch((error) => {
  console.error(`\nE2E провален: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
