#!/usr/bin/env node
import { workerExecutionContext } from "../src/lib/execution-context";
/**
 * E2E для CAMPAIGN CALENDAR через ПРОИЗВОДСТВЕННЫЙ контур
 * (src/lib/planning-service.ts — единственный путь изменения данных
 * планирования; prisma напрямую — только fixture setup/cleanup).
 *
 * Сценарии ТЗ: стратегия (транзакция/версии/идемпотентность/NEEDS_UPDATE/
 * optimistic check/impact preview), генерация плана (кампании по статусу/
 * датам/таймзоне/каналам/темам/exclusions/priority, campaignId в слотах,
 * standalone-слоты, per-slot research basis), идемпотентность generatorKey,
 * запрет auto-дата, утверждение плана с причиной риска, семантика кампаний
 * (SELECTED_RUBRICS, SELECTED_TOPICS, MANUAL_PLACEMENT, STANDALONE_ONLY,
 * EVERY_N, MIXED; границы периода в таймзоне кампании, детерминизм
 * нескольких кампаний), слоты (перенос с конфликтом, статусы, удаление,
 * изоляция), применение кампании к материалу (вариант без мутации исходника,
 * идемпотентность), исключение, preview, версии площадок (детерминированные,
 * без model calls), публикационные комплекты (полный черновик PENDING,
 * фактическое отклонение дубля по operationId, утверждение ≠ публикация,
 * version++, cross-project).
 *
 * Все записи — только в изолированную test DB (E2E_DATABASE_URL задаётся
 * ДО запуска, до импорта lib-модулей). Retained DB data/content-factory.db
 * запрещена и отклоняется на старте. Реальные model calls: 0. Публикации: 0.
 *
 * BASE для read-only smoke страниц фиксируется до динамических импортов
 * (см. e2e-ux-phase-b.ts).
 */

const DB_URL = (process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL ?? "").trim();
const BASE = process.env.CONTENT_FACTORY_BASE_URL?.trim() || "http://127.0.0.1:3187";

// --- Безопасность БД: изолированная test DB обязательна. ------------------
if (!DB_URL) {
  console.error("E2E: задайте E2E_DATABASE_URL (file:...test.db с применёнными миграциями).");
  process.exit(1);
}
const normalizedDb = DB_URL.toLowerCase().replace(/\\/g, "/");
if (normalizedDb.includes("content-factory.db") && !normalizedDb.includes("opencode")) {
  console.error("E2E: DATABASE_URL указывает на retained БД data/content-factory.db — запрещено.");
  process.exit(1);
}
process.env.DATABASE_URL = DB_URL;
process.env.CONTENT_FACTORY_MODEL_BACKED_ENABLED = "false";

type PlanningServiceModule = typeof import("../src/lib/planning-service");
type ServiceResult<T> = import("../src/lib/planning-service").ServiceResult<T>;
type StrategyInput = import("../src/lib/planning-service").StrategyInput;
type PrismaClient = import("@prisma/client").PrismaClient;

const slugStamp = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
const createdProjects: string[] = [];

function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? "✓" : "✗"} ${name}: ${detail}`);
  if (!ok) throw new Error(`${name}: ${detail}`);
}

function unwrap<T>(name: string, result: ServiceResult<T>): NonNullable<T> {
  if (!result.ok) throw new Error(`${name}: не прошёл — ${result.message}`);
  if (result.data === undefined || result.data === null) {
    throw new Error(`${name}: нет data`);
  }
  return result.data as NonNullable<T>;
}

function expectFail(
  name: string,
  result: ServiceResult<unknown>,
  detail: string,
  expectedCode?: string,
) {
  const failed = !result.ok;
  const codeMatch = expectedCode === undefined || (result as { code?: string }).code === expectedCode;
  check(
    name,
    failed && codeMatch,
    `${failed ? "ожидаемо отклонено" : "неожиданный успех"} — ${detail} (${result.message}; code=${(result as { code?: string }).code ?? "—"})`,
  );
}

type Svc = PlanningServiceModule;
type Prisma = PrismaClient;

/**
 * E2E работает с доменными сервисами как WORKER (не как server action):
 * тот же производственный путь, другой actorType. Контекст собирается
 * извне (transport), как это будет делать будущий SaaS-воркер.
 */
function e2eCtx(projectId: string, timezone = "Europe/Moscow") {
  return workerExecutionContext(projectId, timezone, `e2e-cc-${slugStamp}`);
}

// --- Fixture helpers (единственное место с прямой записью через prisma). --

async function mkProject(prisma: Prisma, name: string, projectType: string) {
  const project = await prisma.project.create({
    data: { name, slug: `e2e-cc-${slugStamp}-${name}`, projectType, environment: "TEST" },
  });
  createdProjects.push(project.id);
  return project;
}

function strategyInput(overrides: Partial<StrategyInput> = {}): StrategyInput {
  return {
    goal: "Регулярные публикации для аудитории",
    planningHorizon: "week",
    planningHorizonWeeks: 1,
    rubrics: ["заметки"],
    channelFrequency: {},
    evergreenRatio: 60,
    promotionalMaxShare: 20,
    preferredDays: ["mon", "wed"],
    automationLevel: "RECOMMENDATIONS_ONLY",
    ...overrides,
  };
}

async function mkCampaign(
  prisma: Prisma,
  projectId: string,
  overrides: Record<string, unknown> = {},
) {
  return prisma.campaign.create({
    data: {
      projectId,
      name: "Кампания E2E",
      campaignType: "SEASONAL",
      status: "ACTIVE",
      startAt: new Date("2026-12-01T00:00:00.000Z"),
      endAt: new Date("2027-01-08T23:59:59.000Z"),
      timezone: "Europe/Moscow",
      priority: 3,
      enabled: true,
      offerText: "Запись открыта",
      callToAction: "Запишитесь заранее",
      recurrenceMode: "MIXED",
      everyNMaterials: 3,
      standalonePerWeek: 1,
      channelIdsJson: "[]",
      topicIdsJson: "[]",
      rubricIdsJson: "[]",
      forbiddenClaimsJson: JSON.stringify(["гарантия результата"]),
      afterEndAction: "RETURN_TO_BASE_PLAN",
      ...overrides,
    },
  });
}

async function mkArticleWithVersion(
  prisma: Prisma,
  projectId: string,
  title: string,
  markdown: string,
) {
  const article = await prisma.article.create({
    data: { projectId, title, slug: `e2e-cc-${slugStamp}-${title}`, status: "draft", markdown },
  });
  const version = await prisma.articleVersion.create({
    data: { articleId: article.id, version: 1, title, markdown, status: "draft" },
  });
  return { article, version };
}

async function mkResearchPool(prisma: Prisma, projectId: string, suffix: string) {
  const run = await prisma.researchRun.create({
    data: {
      projectId,
      name: `Исследование ${suffix}`,
      status: "completed",
      startedAt: new Date(Date.now() - 5 * 86_400_000),
      completedAt: new Date(Date.now() - 3 * 86_400_000),
      approvedAt: new Date(Date.now() - 3 * 86_400_000),
      source: "manual",
    },
  });
  const pains = await Promise.all(
    ["несовместимые устройства", "сложная настройка", "высокая цена ошибки"].map((title, i) =>
      prisma.painPoint.create({
        data: {
          projectId,
          researchRunId: run.id,
          title: `${title} ${suffix}`,
          evidenceLevel: "EXPERT",
          priority: i + 1,
        },
      }),
    ),
  );
  const needs = await Promise.all(
    ["простая совместимая система", "понятный план внедрения", "поддержка после покупки"].map((title, i) =>
      prisma.audienceNeed.create({
        data: { projectId, researchRunId: run.id, title: `${title} ${suffix}`, priority: i + 1 },
      }),
    ),
  );
  const gaps = await Promise.all(
    ["нет сравнения по совместимости", "нет чек-листа запуска"].map((title, i) =>
      prisma.contentGap.create({
        data: { projectId, researchRunId: run.id, title: `${title} ${suffix}`, priority: i + 1, opportunity: "материал" },
      }),
    ),
  );
  return { run, pains, needs, gaps };
}

// --- Сценарии. -------------------------------------------------------------

async function scenario1Strategy(svc: Svc, prisma: Prisma) {
  console.log("\n— Сценарий 1–5: стратегия — транзакция, версии, идемпотентность, NEEDS_UPDATE, optimistic check");
  const project = await mkProject(prisma, "strategy", "PERSONAL_BLOG");
  const channel = await prisma.channel.create({
    data: { projectId: project.id, name: "Telegram", type: "social", priority: 1 },
  });

  const created = await svc.saveContentStrategyService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    data: strategyInput({ channelFrequency: { [channel.id]: 2 } }),
  });
  const createdData = unwrap("создание стратегии", created);
  check("стратегия создана (version 1)", createdData.version === 1, created.message);

  const auditCreated = await prisma.auditLog.findFirst({
    where: { projectId: project.id, action: "contentStrategy.save" },
  });
  check("создание стратегии зафиксировано в аудите", Boolean(auditCreated), "audit row exists");

  const again = await svc.saveContentStrategyService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    data: strategyInput({ channelFrequency: { [channel.id]: 2 } }),
  });
  const againData = unwrap("повторное сохранение", again);
  check(
    "повторное сохранение без изменений идемпотентно (version не растёт)",
    againData.unchanged === true && againData.version === 1,
    again.message,
  );

  // Будущие слоты → NEEDS_UPDATE при изменении стратегии.
  const plan = await svc.generateContentPlanService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    horizon: "week",
    periodStart: "2027-03-01",
    operationKey: "стратегия-доказательство",
  });
  const planData = unwrap("план для NEEDS_UPDATE-теста", plan);
  const slots = await prisma.contentPlanSlot.findMany({
    where: { planId: planData.planId },
    orderBy: { scheduledAt: "asc" },
  });
  check("слоты будущего периода созданы", slots.length > 0, `${slots.length} slots`);

  const changed = await svc.saveContentStrategyService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    data: strategyInput({
      channelFrequency: { [channel.id]: 2 },
      evergreenRatio: 75,
      rubrics: ["заметки", "разборы"],
    }),
  });
  const changedData = unwrap("изменение стратегии", changed);
  check(
    "изменение стратегии → version++ и будущие слоты NEEDS_UPDATE",
    changedData.version === 2 && changedData.markedNeedsUpdate === slots.length,
    `${changed.message} (marked=${changedData.markedNeedsUpdate})`,
  );
  const after = await prisma.contentPlanSlot.findMany({ where: { planId: planData.planId } });
  check(
    "слоты не удалены, а помечены NEEDS_UPDATE",
    after.length === slots.length && after.every((s) => s.status === "NEEDS_UPDATE"),
    `count=${after.length}, status=${after[0]?.status}`,
  );

  const stale = await svc.saveContentStrategyService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    data: strategyInput({ channelFrequency: { [channel.id]: 2 }, evergreenRatio: 80 }),
    expectedVersion: 1,
  });
  expectFail("optimistic check: устаревшая версия отклонена", stale, "expectedVersion=1, current=2", "stale");

  const preview = await svc.strategyImpactPreviewService(
    project.id,
    strategyInput({ channelFrequency: { [channel.id]: 2 }, evergreenRatio: 80 }),
  );
  check(
    "impact preview считает слоты и показывает изменение",
    preview.slotsTotal === slots.length && preview.unchanged === false,
    `total=${preview.slotsTotal}, unchanged=${preview.unchanged}`,
  );

  const personal = await prisma.contentStrategy.findUnique({ where: { projectId: project.id } });
  check(
    "PERSONAL_BLOG: promotionalMaxShare сохраняется без автокоммерции",
    personal?.promotionalMaxShare === 20,
    `promotionalMaxShare=${personal?.promotionalMaxShare}`,
  );
}

async function scenario6PlanGeneration(svc: Svc, prisma: Prisma) {
  console.log("\n— Сценарий 6–9: генерация плана — идемпотентность, auto-дата, research basis, утверждение");
  const project = await mkProject(prisma, "genplan", "PERSONAL_BLOG");
  const channel = await prisma.channel.create({
    data: { projectId: project.id, name: "Телеграм-канал", type: "social", priority: 1 },
  });
  await svc.saveContentStrategyService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    data: strategyInput({ channelFrequency: { [channel.id]: 3 } }),
  });

  // БЕЗ исследования: честная пометка + причина риска при утверждении.
  const plan = await svc.generateContentPlanService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    horizon: "week",
    periodStart: "2027-02-01",
    operationKey: "февраль-без-исследования",
  });
  const planData = unwrap("план без исследования", plan);
  check("needsRiskAcceptance=true без исследования", planData.needsRiskAcceptance === true, String(planData.needsRiskAcceptance));

  const slots = await prisma.contentPlanSlot.findMany({
    where: { planId: planData.planId },
    orderBy: { scheduledAt: "asc" },
  });
  check("3 слота на неделю по частоте стратегии", slots.length === 3, `${slots.length} slots`);

  const bases = slots.map((s) => JSON.parse(s.researchBasisJson) as { reason: string; unconfirmed: boolean });
  check(
    "каждый слот честно помечен «не подтверждено»",
    bases.every((b) => b.unconfirmed && b.reason.includes("исследования нет")),
    bases[0]?.reason ?? "",
  );

  const audit = await prisma.auditLog.findFirst({
    where: { projectId: project.id, action: "contentPlan.generate" },
  });
  check("генерация плана в аудите", Boolean(audit), "audit row exists");

  // Идемпотентность: тот же operationKey → тот же план, дубликата нет.
  const rerun = await svc.generateContentPlanService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    horizon: "week",
    periodStart: "2027-02-01",
    operationKey: "февраль-без-исследования",
  });
  const rerunData = unwrap("повторная генерация", rerun);
  check(
    "повторная генерация с тем же ключом возвращает существующий план",
    rerunData.planId === planData.planId,
    `${rerun.message} (same id: ${rerunData.planId === planData.planId})`,
  );
  const planCount = await prisma.contentPlan.count({ where: { projectId: project.id } });
  check("дубликат плана не создан", planCount === 1, `count=${planCount}`);

  // Запрет auto-дата как единственной идентичности.
  const autoDate = await svc.generateContentPlanService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    horizon: "week",
    periodStart: "2027-02-01",
    operationKey: "auto-2027-02-01",
  });
  expectFail("ключ auto-дата отклонён", autoDate, "auto-2027-02-01");

  // ExecutionContext: контекст чужого проекта отклоняется на входе в сервис.
  const foreignCtx = await svc.generateContentPlanService({
    projectId: project.id,
    horizon: "week",
    periodStart: "2027-02-08",
    operationKey: "контекст-чужого-проекта",
    ctx: workerExecutionContext("other-project", "Europe/Moscow", `e2e-cc-${slugStamp}-foreign`),
  });
  expectFail(
    "контекст другого проекта отклонён (ctx.projectId ≠ projectId)",
    foreignCtx,
    "ctx.projectId mismatch",
    "cross_project",
  );

  const shortKey = await svc.generateContentPlanService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    horizon: "week",
    periodStart: "2027-02-01",
    operationKey: "ab",
  });
  expectFail("слишком короткий ключ отклонён", shortKey, "ab");

  // Утверждение: risk_required без причины; с причиной — ACTIVE.
  const noReason = await svc.approveContentPlanService({ projectId: project.id, ctx: e2eCtx(project.id), planId: planData.planId });
  expectFail("утверждение без причины риска отклонено", noReason, "unconfirmed plan", "risk_required");

  const withReason = await svc.approveContentPlanService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    planId: planData.planId,
    riskReason: "Сезонный спрос подтверждён практикой прошлых лет",
  });
  check("утверждение с причиной риска прошло", withReason.ok, withReason.message);
  const approvedPlan = await prisma.contentPlan.findUnique({ where: { id: planData.planId } });
  check("план ACTIVE, причина в provenance", approvedPlan?.status === "ACTIVE" && approvedPlan.provenanceJson.includes("Сезонный"), "ACTIVE + provenance");
  const approveAudit = await prisma.auditLog.findFirst({
    where: { projectId: project.id, action: "contentPlan.approve" },
  });
  check("утверждение плана в аудите", Boolean(approveAudit), "audit row exists");
}

async function scenario10ConfirmedResearch(svc: Svc, prisma: Prisma) {
  console.log("\n— Сценарий 10: план с утверждённым исследованием — per-slot research basis");
  const project = await mkProject(prisma, "research", "PRODUCT_CHANNEL");
  const channel = await prisma.channel.create({
    data: { projectId: project.id, name: "Telegram", type: "social", priority: 1 },
  });
  await mkResearchPool(prisma, project.id, "genplan");
  await svc.saveContentStrategyService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    data: strategyInput({ channelFrequency: { [channel.id]: 4 }, automationLevel: "MIXED_CONTROL" }),
  });

  const plan = await svc.generateContentPlanService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    horizon: "week",
    periodStart: "2027-02-08",
    operationKey: "неделя-с-исследованием",
  });
  const planData = unwrap("план с исследованием", plan);
  check("needsRiskAcceptance=false при подтверждённом исследовании", planData.needsRiskAcceptance === false, String(planData.needsRiskAcceptance));

  const slots = await prisma.contentPlanSlot.findMany({
    where: { planId: planData.planId },
    orderBy: { scheduledAt: "asc" },
  });
  const bases = slots.map(
    (s) =>
      JSON.parse(s.researchBasisJson) as {
        unconfirmed: boolean;
        reason: string;
        painPointId: string | null;
        audienceId: string | null;
        gapId: string | null;
        confidence: string;
      },
  );
  check(
    "основание на каждый слот подтверждено исследованием",
    bases.every((b) => !b.unconfirmed && b.reason.includes("привязана к исследованию")),
    bases[0]?.reason ?? "",
  );
  check(
    "per-slot basis: слоты привязаны к разным болям (не один общий JSON)",
    new Set(bases.map((b) => b.painPointId)).size > 1 && bases.every((b) => b.painPointId),
    `unique pains=${new Set(bases.map((b) => b.painPointId)).size}/${bases.length}`,
  );
  check(
    "per-slot basis: заполнены audienceId/gapId и confidence",
    bases.every((b) => b.audienceId && b.gapId && ["high", "medium", "low"].includes(b.confidence)),
    `audience/gap заполнены, confidence=${bases[0]?.confidence}`,
  );
  const approve = await svc.approveContentPlanService({ projectId: project.id, ctx: e2eCtx(project.id), planId: planData.planId });
  check("утверждение без причины риска проходит при подтверждённом исследовании", approve.ok, approve.message);
}

async function scenario11CampaignsInGeneration(svc: Svc, prisma: Prisma) {
  console.log("\n— Сценарий 11–16: кампании в генерации плана — применимость и детерминизм");
  const project = await mkProject(prisma, "salon", "CLIENT_MULTICHANNEL");
  const [tg, max, vk] = await Promise.all(
    ["Telegram", "MAX", "ВКонтакте"].map((name, i) =>
      prisma.channel.create({ data: { projectId: project.id, name, type: "social", priority: i + 1 } }),
    ),
  );
  await svc.saveContentStrategyService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    data: strategyInput({ channelFrequency: { [tg.id]: 3, [max.id]: 2, [vk.id]: 1 } }),
  });

  // MIXED: каждый 3-й + 1 акционный в неделю, только в Telegram.
  const ny = await mkCampaign(prisma, project.id, {
    name: "Новогодняя запись",
    recurrenceMode: "MIXED",
    everyNMaterials: 3,
    standalonePerWeek: 1,
    channelIdsJson: JSON.stringify([tg.id]),
    startAt: new Date("2027-02-01T00:00:00.000Z"),
    endAt: new Date("2027-03-01T00:00:00.000Z"),
  });

  const plan = await svc.generateContentPlanService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    horizon: "week",
    periodStart: "2027-02-08",
    operationKey: "салон-новогодняя",
  });
  const planData = unwrap("план салона", plan);
  const slots = await prisma.contentPlanSlot.findMany({
    where: { planId: planData.planId },
    orderBy: { scheduledAt: "asc" },
  });
  const tgSlots = slots.filter((s) => s.channelId === tg.id && s.source === "system");
  const maxSlots = slots.filter((s) => s.channelId === max.id);
  const standalone = slots.filter((s) => s.source === "campaign");

  check("обычные слоты по частотам каналов", tgSlots.length === 3 && maxSlots.length === 2, `tg=${tgSlots.length}, max=${maxSlots.length}`);
  check(
    "каждый 3-й материал Telegram: индекс 2 из 3",
    tgSlots.filter((s) => s.campaignId === ny.id).length === 1 && tgSlots[2].campaignId === ny.id,
    `applied=${tgSlots.filter((s) => s.campaignId === ny.id).length}`,
  );
  check(
    "канальный таргетинг: слоты MAX и ВК без кампании",
    maxSlots.every((s) => s.campaignId === null) &&
      slots.filter((s) => s.channelId === vk.id).every((s) => s.campaignId === null),
    "other channels clean",
  );
  check(
    "standalone-акционные слоты созданы (1/нед., source=campaign)",
    standalone.length === 1 && standalone[0].campaignId === ny.id && standalone[0].channelId === tg.id,
    `standalone=${standalone.length}`,
  );
  const standaloneBasis = JSON.parse(standalone[0].researchBasisJson) as { reason: string };
  check("standalone слот: пометка акционного материала в основании", standaloneBasis.reason.includes("акционн"), standaloneBasis.reason.slice(0, 80));

  const campaignSlot = slots.find((s) => s.campaignId === ny.id && s.source === "system")!;
  const provenance = JSON.parse(campaignSlot.provenanceJson) as { campaignId: string | null; campaignReason: string };
  check(
    "campaignId и причина в provenance слота",
    provenance.campaignId === ny.id && provenance.campaignReason.length > 0,
    provenance.campaignReason.slice(0, 60),
  );

  // STANDALONE_ONLY: только отдельные материалы, мягких вставок нет.
  const project2 = await mkProject(prisma, "standalone", "PRODUCT_CHANNEL");
  const ch2 = await prisma.channel.create({ data: { projectId: project2.id, name: "Telegram", type: "social", priority: 1 } });
  await svc.saveContentStrategyService({
    projectId: project2.id,
    ctx: e2eCtx(project2.id),
    data: strategyInput({ channelFrequency: { [ch2.id]: 3 } }),
  });
  await mkCampaign(prisma, project2.id, {
    name: "Только анонсы",
    recurrenceMode: "STANDALONE_ONLY",
    standalonePerWeek: 2,
    startAt: new Date("2027-01-01T00:00:00.000Z"),
    endAt: new Date("2027-04-01T00:00:00.000Z"),
  });
  const plan2 = await svc.generateContentPlanService({
    projectId: project2.id,
    ctx: e2eCtx(project2.id),
    horizon: "week",
    periodStart: "2027-02-08",
    operationKey: "standalone-only",
  });
  const plan2Data = unwrap("план STANDALONE_ONLY", plan2);
  const slots2 = await prisma.contentPlanSlot.findMany({ where: { planId: plan2Data.planId } });
  check(
    "STANDALONE_ONLY: обычные слоты без кампании, 2 акционных в неделю",
    plan2Data.campaignAppliedCount === 0 &&
      slots2.filter((s) => s.source === "system").every((s) => s.campaignId === null) &&
      slots2.filter((s) => s.source === "campaign").length === 2,
    `applied=${plan2Data.campaignAppliedCount}, standalone=${slots2.filter((s) => s.source === "campaign").length}`,
  );

  // MANUAL_PLACEMENT: автоматическая генерация не применяет.
  const project3 = await mkProject(prisma, "manual", "PRODUCT_CHANNEL");
  const ch3 = await prisma.channel.create({ data: { projectId: project3.id, name: "Telegram", type: "social", priority: 1 } });
  await svc.saveContentStrategyService({
    projectId: project3.id,
    ctx: e2eCtx(project3.id),
    data: strategyInput({ channelFrequency: { [ch3.id]: 3 } }),
  });
  await mkCampaign(prisma, project3.id, { name: "Ручная вставка", recurrenceMode: "MANUAL_PLACEMENT", standalonePerWeek: 0 });
  const plan3 = await svc.generateContentPlanService({
    projectId: project3.id,
    ctx: e2eCtx(project3.id),
    horizon: "week",
    periodStart: "2027-02-08",
    operationKey: "manual-placement",
  });
  const plan3Data = unwrap("план MANUAL_PLACEMENT", plan3);
  const slots3 = await prisma.contentPlanSlot.findMany({ where: { planId: plan3Data.planId } });
  check(
    "MANUAL_PLACEMENT: ни одного применения и ни одного standalone в генерации",
    plan3Data.campaignAppliedCount === 0 && plan3Data.standaloneSlotCount === 0 && slots3.every((s) => s.campaignId === null),
    `applied=${plan3Data.campaignAppliedCount}, standalone=${plan3Data.standaloneSlotCount}`,
  );

  // PAUSED/отключённая/вне периода: не применяются.
  const project4 = await mkProject(prisma, "paused", "PRODUCT_CHANNEL");
  const ch4 = await prisma.channel.create({ data: { projectId: project4.id, name: "Telegram", type: "social", priority: 1 } });
  await svc.saveContentStrategyService({
    projectId: project4.id,
    ctx: e2eCtx(project4.id),
    data: strategyInput({ channelFrequency: { [ch4.id]: 3 } }),
  });
  await mkCampaign(prisma, project4.id, { name: "Пауза", status: "PAUSED", recurrenceMode: "MIXED" });
  await mkCampaign(prisma, project4.id, { name: "Отключена", enabled: false, recurrenceMode: "MIXED" });
  await mkCampaign(prisma, project4.id, {
    name: "Прошла",
    recurrenceMode: "MIXED",
    startAt: new Date("2026-11-01T00:00:00.000Z"),
    endAt: new Date("2026-11-30T00:00:00.000Z"),
  });
  const plan4 = await svc.generateContentPlanService({
    projectId: project4.id,
    ctx: e2eCtx(project4.id),
    horizon: "week",
    periodStart: "2027-02-08",
    operationKey: "paused-finished",
  });
  const plan4Data = unwrap("план PAUSED/вне периода", plan4);
  const slots4 = await prisma.contentPlanSlot.findMany({ where: { planId: plan4Data.planId } });
  check(
    "PAUSED/disabled/вне периода: кампании не применяются",
    plan4Data.campaignAppliedCount === 0 && plan4Data.standaloneSlotCount === 0 && slots4.every((s) => s.campaignId === null),
    `applied=${plan4Data.campaignAppliedCount}`,
  );

  // SELECTED_TOPICS: список включения (через preview на реальных слотах).
  const topic = await prisma.topic.create({
    data: { projectId: project.id, title: "Тема кампании", slug: `e2e-topic-${slugStamp}` },
  });
  const selected = await mkCampaign(prisma, project.id, {
    name: "Только тема",
    recurrenceMode: "SELECTED_TOPICS",
    topicIdsJson: JSON.stringify([topic.id]),
    everyNMaterials: null,
    standalonePerWeek: 0,
    startAt: new Date("2027-01-01T00:00:00.000Z"),
    endAt: new Date("2027-04-01T00:00:00.000Z"),
  });
  const topicSlot = await prisma.contentPlanSlot.create({
    data: {
      projectId: project.id,
      planId: planData.planId,
      scheduledAt: new Date("2027-02-10T12:00:00.000Z"),
      channelId: tg.id,
      topicId: topic.id,
      status: "PROPOSED",
      source: "system",
    },
  });
  const noTopicSlot = await prisma.contentPlanSlot.create({
    data: {
      projectId: project.id,
      planId: planData.planId,
      scheduledAt: new Date("2027-02-11T12:00:00.000Z"),
      channelId: tg.id,
      status: "PROPOSED",
      source: "system",
    },
  });
  const preview = await svc.previewCampaignApplicationService({ projectId: project.id, ctx: e2eCtx(project.id), campaignId: selected.id });
  const pv = unwrap("preview SELECTED_TOPICS", preview);
  const withTopic = pv.affectedSlots.find((s) => s.slotId === topicSlot.id);
  const withoutTopic = pv.affectedSlots.find((s) => s.slotId === noTopicSlot.id);
  check(
    "SELECTED_TOPICS — включение: слот с темой применяется, без темы — нет",
    withTopic?.applied === true && withoutTopic?.applied === false,
    `withTopic=${withTopic?.applied}, withoutTopic=${withoutTopic?.applied}`,
  );

  // Детерминизм нескольких кампаний: priority → специфичность → createdAt → id.
  const project5 = await mkProject(prisma, "prio", "CLIENT_MULTICHANNEL");
  const ch5 = await prisma.channel.create({ data: { projectId: project5.id, name: "Telegram", type: "social", priority: 1 } });
  await svc.saveContentStrategyService({
    projectId: project5.id,
    ctx: e2eCtx(project5.id),
    data: strategyInput({ channelFrequency: { [ch5.id]: 3 } }),
  });
  await mkCampaign(prisma, project5.id, {
    name: "Низкий приоритет",
    priority: 5,
    recurrenceMode: "MIXED",
    everyNMaterials: 2,
    standalonePerWeek: 0,
    startAt: new Date("2026-12-01T00:00:00.000Z"),
    endAt: new Date("2027-06-01T00:00:00.000Z"),
  });
  const high = await mkCampaign(prisma, project5.id, {
    name: "Высокий приоритет",
    priority: 1,
    recurrenceMode: "MIXED",
    everyNMaterials: 2,
    standalonePerWeek: 0,
    startAt: new Date("2026-12-01T00:00:00.000Z"),
    endAt: new Date("2027-06-01T00:00:00.000Z"),
  });
  const plan5 = await svc.generateContentPlanService({
    projectId: project5.id,
    ctx: e2eCtx(project5.id),
    horizon: "week",
    periodStart: "2027-02-08",
    operationKey: "приоритеты",
  });
  const plan5Data = unwrap("план приоритетов", plan5);
  const slots5 = await prisma.contentPlanSlot.findMany({ where: { planId: plan5Data.planId } });
  const applied5 = slots5.filter((s) => s.campaignId);
  check(
    "побеждает кампания с приоритетом 1; конфликт показан в warnings",
    applied5.length > 0 &&
      applied5.every((s) => s.campaignId === high.id) &&
      plan5Data.warnings.some((w) => w.includes("Низкий приоритет")),
    `applied=${applied5.length}, winner=${applied5[0]?.campaignId === high.id}, conflictShown=${plan5Data.warnings.some((w) => w.includes("Низкий приоритет"))}`,
  );
  const winnerProvenance = JSON.parse(applied5[0].provenanceJson) as { campaignReason: string };
  check(
    "provenance слота содержит причину победы",
    winnerProvenance.campaignReason.includes("Высокий приоритет"),
    winnerProvenance.campaignReason.slice(0, 80),
  );
}

async function scenario17Boundaries(svc: Svc, prisma: Prisma) {
  console.log("\n— Сценарий 17: границы периода в таймзоне кампании");
  const project = await mkProject(prisma, "bounds", "PRODUCT_CHANNEL");
  const channel = await prisma.channel.create({
    data: { projectId: project.id, name: "Telegram", type: "social", priority: 1 },
  });
  await svc.saveContentStrategyService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    data: strategyInput({ channelFrequency: { [channel.id]: 1 } }),
  });
  const plan = await svc.generateContentPlanService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    horizon: "week",
    periodStart: "2027-02-08",
    operationKey: "границы-периода",
  });
  const planData = unwrap("план границ", plan);

  // Кампании: startAt = 2027-02-10 00:00 Москвы; endAt = конец дня 2027-02-20.
  // Режим SELECTED_RUBRICS применяется к подходящим слотам без modulo everyN,
  // чтобы проверка изолировала именно границы периода, а не «каждый N-й».
  const { zonedDateTime } = await import("../src/lib/campaign");
  const start = zonedDateTime("2027-02-10T00:00", "Europe/Moscow")!;
  const end = zonedDateTime("2027-02-20T23:59:59", "Europe/Moscow")!;
  const campaign = await mkCampaign(prisma, project.id, {
    name: "Границы",
    recurrenceMode: "SELECTED_RUBRICS",
    rubricIdsJson: JSON.stringify(["уход"]),
    everyNMaterials: null,
    standalonePerWeek: 0,
    startAt: start,
    endAt: end,
    channelIdsJson: JSON.stringify([channel.id]),
  });

  const at = (iso: string) => zonedDateTime(iso, "Europe/Moscow")!;
  const mk = (iso: string) =>
    prisma.contentPlanSlot.create({
      data: {
        projectId: project.id,
        planId: planData.planId,
        scheduledAt: at(iso),
        channelId: channel.id,
        rubric: "уход",
        status: "PROPOSED",
        source: "system",
      },
    });
  const exactStart = await mk("2027-02-10T00:00");
  const lastDayEvening = await mk("2027-02-20T22:00");
  const afterMidnight = await mk("2027-02-21T00:30");
  const dayAfter = await mk("2027-02-22T10:00");

  const preview = await svc.previewCampaignApplicationService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    campaignId: campaign.id,
    slotLimit: 200,
  });
  const pv = unwrap("preview границ", preview);
  const get = (id: string) => pv.affectedSlots.find((s) => s.slotId === id);
  check(
    "startAt включительно: слот ровно в момент начала применяется",
    get(exactStart.id)?.applied === true,
    `applied=${get(exactStart.id)?.applied}, reason=${get(exactStart.id)?.reason}`,
  );
  check(
    "endAt — конец локального дня таймзоны кампании: вечер последнего дня применяется",
    get(lastDayEvening.id)?.applied === true,
    `applied=${get(lastDayEvening.id)?.applied}`,
  );
  // Вне периода preview не применяет кампанию: слот либо отсутствует в области
  // применения, либо помечен как неприменённый.
  check(
    "после полуночи следующего дня не применяется",
    get(afterMidnight.id)?.applied !== true,
    `applied=${get(afterMidnight.id)?.applied}`,
  );
  check(
    "слот через день после периода не применяется",
    get(dayAfter.id)?.applied !== true,
    `applied=${get(dayAfter.id)?.applied}`,
  );
}


function wallInTz(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

async function scenario18SlotActions(svc: Svc, prisma: Prisma) {
  console.log("\n— Сценарий 18–20: слоты — перенос с конфликтом, статусы, удаление, изоляция");
  const project = await mkProject(prisma, "slots", "PRODUCT_CHANNEL");
  const other = await mkProject(prisma, "slots-other", "PRODUCT_CHANNEL");
  const channel = await prisma.channel.create({
    data: { projectId: project.id, name: "Telegram", type: "social", priority: 1 },
  });
  await svc.saveContentStrategyService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    data: strategyInput({ channelFrequency: { [channel.id]: 2 } }),
  });
  const plan = await svc.generateContentPlanService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    horizon: "week",
    periodStart: "2027-02-08",
    operationKey: "слоты-действия",
  });
  const planData = unwrap("план слотов", plan);
  const slots = await prisma.contentPlanSlot.findMany({
    where: { planId: planData.planId, channelId: channel.id },
    orderBy: { scheduledAt: "asc" },
  });
  const [a, b] = slots;

  // Конфликт: перенос на занятое время отклонён (время слота A — настенное в Москве).
  const aWall = wallInTz(a.scheduledAt, "Europe/Moscow");
  const conflict = await svc.moveSlotService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    slotId: b.id,
    scheduledAt: aWall,
    timezone: "Europe/Moscow",
  });
  expectFail("перенос на конфликтное время отклонён", conflict, `target = время слота A (${aWall})`);

  const moved = await svc.moveSlotService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    slotId: b.id,
    scheduledAt: "2027-02-09T18:30",
    timezone: "Europe/Moscow",
  });
  check("перенос на свободное время проходит", moved.ok, moved.message);
  const movedRow = await prisma.contentPlanSlot.findUnique({ where: { id: b.id } });
  check("после переноса manualOverride=true", movedRow?.manualOverride === true, String(movedRow?.manualOverride));

  const { zonedDateTime } = await import("../src/lib/campaign");
  const movedTo = zonedDateTime("2027-02-09T18:30", "Europe/Moscow")!;
  check(
    "время переноса — настенное в таймзоне проекта",
    movedRow?.scheduledAt.getTime() === movedTo.getTime(),
    `${movedRow?.scheduledAt.toISOString()} vs ${movedTo.toISOString()}`,
  );

  const transitioned = await svc.transitionSlotService({ projectId: project.id, ctx: e2eCtx(project.id), slotId: a.id, status: "IN_PRODUCTION" });
  check(
    "смена статуса слота",
    transitioned.ok && (await prisma.contentPlanSlot.findUnique({ where: { id: a.id } }))?.status === "IN_PRODUCTION",
    transitioned.message,
  );

  // Удаление: материал не удаляется.
  const { article } = await mkArticleWithVersion(prisma, project.id, "Материал слота", "Текст материала для проверки удаления слота.");
  await prisma.contentPlanSlot.update({ where: { id: a.id }, data: { articleId: article.id } });
  const deleted = await svc.deleteSlotService({ projectId: project.id, ctx: e2eCtx(project.id), slotId: a.id });
  check("удаление слота", deleted.ok, deleted.message);
  const articleAfter = await prisma.article.findUnique({ where: { id: article.id } });
  check("материал не удалён вместе со слотом", articleAfter?.title === "Материал слота", articleAfter?.title ?? "missing");

  // Изоляция: чужой канал отклонён.
  const otherChannel = await prisma.channel.create({
    data: { projectId: other.id, name: "Telegram", type: "social", priority: 1 },
  });
  const isolated = await svc.updateSlotService({ projectId: project.id, ctx: e2eCtx(project.id), slotId: b.id, channelId: otherChannel.id });
  expectFail("смена канала на чужой проект отклонена", isolated, "cross-project channel");
  const foreignSlot = await svc.moveSlotService({ projectId: other.id, ctx: e2eCtx(other.id), slotId: b.id, scheduledAt: "2027-03-01T10:00" });
  expectFail("действие со слотом чужого проекта отклонено", foreignSlot, "cross-project slot");
}

async function scenario21ApplyCampaign(svc: Svc, prisma: Prisma) {
  console.log("\n— Сценарий 21–23: применение кампании к материалу — вариант без мутации исходника, исключение");
  const project = await mkProject(prisma, "apply", "CLIENT_MULTICHANNEL");
  const channel = await prisma.channel.create({
    data: { projectId: project.id, name: "Telegram", type: "social", priority: 1 },
  });
  await svc.saveContentStrategyService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    data: strategyInput({ channelFrequency: { [channel.id]: 2 } }),
  });
  const plan = await svc.generateContentPlanService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    horizon: "week",
    periodStart: new Date().toISOString().slice(0, 10),
    operationKey: "применение-кампании",
  });
  const planData = unwrap("план применения кампании", plan);
  const slot = await prisma.contentPlanSlot.findFirst({ where: { planId: planData.planId, channelId: channel.id } });

  const markdown = "Полный текст материала про уход зимой. ".repeat(12);
  const { article, version } = await mkArticleWithVersion(prisma, project.id, "Уход зимой", markdown);
  await prisma.contentPlanSlot.update({ where: { id: slot!.id }, data: { articleId: article.id } });

  const campaign = await mkCampaign(prisma, project.id, {
    name: "Сезонная",
    recurrenceMode: "MANUAL_PLACEMENT",
    startAt: new Date(Date.now() - 86_400_000),
    endAt: new Date(Date.now() + 30 * 86_400_000),
  });

  const before = await prisma.articleVersion.findFirst({ where: { articleId: article.id } });

  const applied = await svc.applyCampaignToArticleService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    campaignId: campaign.id,
    articleId: article.id,
    slotId: slot!.id,
    operationId: "ручная-вставка-зима",
    manual: true,
  });
  check("MANUAL_PLACEMENT применяется вручную", applied.ok, applied.message);

  const variant = await prisma.campaignVariant.findUnique({
    where: { campaignId_articleId: { campaignId: campaign.id, articleId: article.id } },
  });
  check("вариант кампании создан с source version", Boolean(variant && variant.sourceVersionId === version.id), "variant + sourceVersion");
  const prov = JSON.parse(variant!.provenanceJson) as { operationId: string; campaignVersion: number; manual: boolean };
  check(
    "provenance варианта: operationId, campaignVersion, manual",
    prov.operationId === "ручная-вставка-зима" && prov.campaignVersion === 1 && prov.manual,
    JSON.stringify(prov),
  );

  const after = await prisma.articleVersion.findFirst({ where: { articleId: article.id } });
  const count = await prisma.articleVersion.count({ where: { articleId: article.id } });
  check(
    "исходный материал не мутирован (markdown и число версий не изменились)",
    after?.markdown === before?.markdown && count === 1,
    `versions=${count}`,
  );

  // Идемпотентность: повторная операция возвращает существующий вариант.
  const repeat = await svc.applyCampaignToArticleService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    campaignId: campaign.id,
    articleId: article.id,
    slotId: slot!.id,
    operationId: "ручная-вставка-зима-повтор",
    manual: true,
  });
  const repeatData = unwrap("повторное применение", repeat);
  check("повторное применение возвращает существующий вариант (без дубля)", repeatData.variantId === variant!.id, repeat.message);

  // MANUAL_PLACEMENT автоматом — отклонён.
  const autoManual = await svc.applyCampaignToArticleService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    campaignId: campaign.id,
    articleId: article.id,
    operationId: "авто-вставка-зима",
    manual: false,
  });
  expectFail("MANUAL_PLACEMENT без manual отклонён", autoManual, "manual=false");

  // Вне периода — отклонён.
  const finished = await mkCampaign(prisma, project.id, {
    name: "Завершённая",
    status: "FINISHED",
    startAt: new Date("2026-11-01T00:00:00.000Z"),
    endAt: new Date("2026-11-30T00:00:00.000Z"),
  });
  const outside = await svc.applyCampaignToArticleService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    campaignId: finished.id,
    articleId: article.id,
    operationId: "вне-периода",
    manual: true,
  });
  expectFail("применение вне периода отклонено", outside, "finished campaign");

  // Cross-project.
  const otherProject = await mkProject(prisma, "apply-other", "CLIENT_MULTICHANNEL");
  const cross = await svc.applyCampaignToArticleService({
    projectId: otherProject.id,
    ctx: e2eCtx(otherProject.id),
    campaignId: campaign.id,
    articleId: article.id,
    operationId: "чужой-проект",
    manual: true,
  });
  expectFail("cross-project применение отклонено", cross, "campaign from another project");

  // Исключение слота.
  const excluded = await svc.excludeSlotFromCampaignService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    slotId: slot!.id,
    reason: "Материал не должен содержать акцентов",
  });
  check("исключение слота из кампании", excluded.ok, excluded.message);
  const excludedRow = await prisma.contentPlanSlot.findUnique({ where: { id: slot!.id } });
  check(
    "слот исключён: campaignExcluded=true, campaignId=null",
    excludedRow?.campaignExcluded === true && excludedRow?.campaignId === null,
    "excluded",
  );
  const reapply = await svc.applyCampaignToArticleService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    campaignId: campaign.id,
    articleId: article.id,
    slotId: slot!.id,
    operationId: "после-исключения",
    manual: true,
  });
  expectFail("применение к исключённому слоту отклонено", reapply, "excluded slot");

  const audit = await prisma.auditLog.findFirst({
    where: { projectId: project.id, action: "campaign.applyToArticle" },
  });
  check("применение кампании в аудите", Boolean(audit), "audit row exists");
}

async function scenario24ChannelVariant(svc: Svc, prisma: Prisma) {
  console.log("\n— Сценарий 24: версия для площадки — детерминированная адаптация без model calls");
  const project = await mkProject(prisma, "variants", "CLIENT_MULTICHANNEL");
  const [tg, max] = await Promise.all([
    prisma.channel.create({ data: { projectId: project.id, name: "Telegram", type: "social", priority: 1 } }),
    prisma.channel.create({ data: { projectId: project.id, name: "MAX", type: "social", priority: 2 } }),
  ]);

  const markdown = [
    "Первый абзац: полный текст материала про уход за кожей зимой, достаточно длинный для безопасной адаптации под площадку.",
    "Второй абзац: практические наблюдения и детали режима ухода, которые важны читателю в холодный период.",
    "Третий абзац: выводы и следующий шаг для читателя, дочитавшего материал до конца.",
  ].join("\n\n");
  const { article, version } = await mkArticleWithVersion(prisma, project.id, "Уход за кожей зимой", markdown);

  const created = await svc.createChannelVariantService({ projectId: project.id, ctx: e2eCtx(project.id), articleId: article.id, channelId: tg.id });
  const createdData = unwrap("версия Telegram", created);
  check("версия для Telegram создана", createdData.needsManualAdaptation === false, created.message);

  const variant = await prisma.channelVariant.findUnique({
    where: { sourceArticleId_channelId: { sourceArticleId: article.id, channelId: tg.id } },
  });
  const content = JSON.parse(variant!.contentJson) as { body: string | null; sourceChars: number };
  check(
    "тело версии — фактический текст материала (не выдумка)",
    typeof content.body === "string" && content.body.length > 0 && content.sourceChars === markdown.trim().length,
    `body=${content.body?.length ?? 0} chars, source=${content.sourceChars}`,
  );
  const prov = JSON.parse(variant!.provenanceJson) as { modelCalls: number; deterministic: boolean };
  check("provenance: deterministic=true, modelCalls=0", prov.deterministic === true && prov.modelCalls === 0, JSON.stringify(prov));

  const sourceAfter = await prisma.articleVersion.findUnique({ where: { id: version.id } });
  check("исходная версия не изменена", sourceAfter?.markdown === markdown, "source unchanged");
  check("sourceVersionId зафиксирован", variant?.sourceVersionId === version.id, "sourceVersionId ok");

  const duplicate = await svc.createChannelVariantService({ projectId: project.id, ctx: e2eCtx(project.id), articleId: article.id, channelId: tg.id, targetLength: "short" });
  const duplicateData = unwrap("дубликат версии", duplicate);
  check("дубликат версии для площадки отклонён (возвращена существующая)", duplicateData.variantId === variant!.id, duplicate.message);

  // Короткий исходник → NEEDS_MANUAL_ADAPTATION, без выдуманного текста.
  const { article: short } = await mkArticleWithVersion(prisma, project.id, "Короткая заметка", "Совсем коротко.");
  const shortVariant = await svc.createChannelVariantService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    articleId: short.id,
    channelId: max.id,
  });
  const shortData = unwrap("короткая версия", shortVariant);
  check("короткий исходник → NEEDS_MANUAL_ADAPTATION", shortData.needsManualAdaptation === true, shortVariant.message);
  const shortRow = await prisma.channelVariant.findUnique({
    where: { sourceArticleId_channelId: { sourceArticleId: short.id, channelId: max.id } },
  });
  const shortContent = JSON.parse(shortRow!.contentJson) as { body: string | null };
  check("выдуманный текст не создаётся (body=null)", shortContent.body === null, String(shortContent.body));
  check("статус версии — NEEDS_MANUAL_ADAPTATION", shortRow?.status === "NEEDS_MANUAL_ADAPTATION", String(shortRow?.status));

  // Cross-project.
  const other = await mkProject(prisma, "variants-other", "CLIENT_MULTICHANNEL");
  const otherChannel = await prisma.channel.create({
    data: { projectId: other.id, name: "Telegram", type: "social", priority: 1 },
  });
  const cross = await svc.createChannelVariantService({
    projectId: other.id,
    ctx: e2eCtx(other.id),
    articleId: article.id,
    channelId: otherChannel.id,
  });
  expectFail("cross-project создание версии отклонено", cross, "article from another project");
}

async function scenario25PublicationPackage(svc: Svc, prisma: Prisma) {
  console.log("\n— Сценарий 25–27: публикационный комплект — полный черновик, идемпотентность, утверждение");
  const project = await mkProject(prisma, "packages", "CLIENT_MULTICHANNEL");
  const channel = await prisma.channel.create({
    data: { projectId: project.id, name: "Telegram", type: "social", priority: 1 },
  });
  await svc.saveContentStrategyService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    data: strategyInput({ channelFrequency: { [channel.id]: 2 } }),
  });
  const plan = await svc.generateContentPlanService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    horizon: "week",
    periodStart: "2027-02-08",
    operationKey: "комплекты",
  });
  const planData = unwrap("план комплектов", plan);
  const slot = await prisma.contentPlanSlot.findFirst({ where: { planId: planData.planId, channelId: channel.id } });

  const markdown = [
    "Полный текст материала про новогодние укладки, достаточный по объёму для безопасной адаптации под площадку Telegram и сохранения смысла.",
    "Второй абзац с практическими деталями и выводами для читателя, который планирует запись заранее и хочет попасть в расписание до праздников.",
    "Третий абзац: что важно уточнить у мастера заранее, чтобы результат совпал с ожиданиями и укладка продержалась все праздники.",
    "Четвёртый абзац: как подготовить волосы к укладке и что сделать после, чтобы сохранить форму и блеск.",
  ].join("\n\n");
  const { article, version } = await mkArticleWithVersion(prisma, project.id, "Новогодние укладки", markdown);
  await prisma.imageAsset.create({
    data: {
      projectId: project.id,
      articleId: article.id,
      title: "Обложка",
      alt: "Новогодняя укладка крупным планом",
      imageType: "cover",
      placement: "header",
      status: "approved",
    },
  });
  await prisma.contentPlanSlot.update({ where: { id: slot!.id }, data: { articleId: article.id } });

  // Версия для площадки + кампания → комплект берёт их метаданные.
  const tgVariant = await svc.createChannelVariantService({ projectId: project.id, ctx: e2eCtx(project.id), articleId: article.id, channelId: channel.id });
  check("версия площадки для комплекта создана", tgVariant.ok, tgVariant.message);
  const campaign = await mkCampaign(prisma, project.id, {
    name: "Новогодняя",
    promoCode: "НОВЫЙГОД",
    startAt: new Date(Date.now() - 86_400_000),
    endAt: new Date("2027-04-01T00:00:00.000Z"),
  });
  const applied = await svc.applyCampaignToArticleService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    campaignId: campaign.id,
    articleId: article.id,
    slotId: slot!.id,
    operationId: "комплект-кампания",
    manual: true,
  });
  check("кампания применена для комплекта", applied.ok, applied.message);

  const prepared = await svc.preparePublicationPackageService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    articleId: article.id,
    channelId: channel.id,
    slotId: slot!.id,
    operationId: "комплект-новогодние-укладки-тг",
  });
  const preparedData = unwrap("подготовка комплекта", prepared);
  check("комплект подготовлен (не дубликат)", preparedData.duplicate === false, prepared.message);

  const pkg = await prisma.publicationPackage.findUnique({ where: { operationId: "комплект-новогодние-укладки-тг" } });
  check("operationId зафиксирован", pkg?.operationId === "комплект-новогодние-укладки-тг", String(pkg?.operationId));
  check(
    "status=PENDING, approvalStatus=PENDING, version=1",
    pkg?.status === "PENDING" && pkg?.approvalStatus === "PENDING" && pkg?.version === 1,
    `${pkg?.status}/${pkg?.approvalStatus}/${pkg?.version}`,
  );
  check("channelId записан (изоляция: id+projectId)", pkg?.channelId === channel.id, String(pkg?.channelId));
  check("articleVersionId связан с комплектом", pkg?.articleVersionId === version.id, String(pkg?.articleVersionId));
  check(
    "тело комплекта — из версии площадки (адаптированное, не исходник целиком)",
    (pkg?.body?.length ?? 0) > 0 && pkg?.body !== markdown,
    `body=${pkg?.body?.length ?? 0} chars`,
  );
  const images = JSON.parse(pkg!.imagesJson) as { title: string; alt: string }[];
  const alt = JSON.parse(pkg!.altTextsJson) as { alt: string }[];
  check(
    "изображения и alt-тексты в комплекте",
    images.length === 1 && images[0].alt === "Новогодняя укладка крупным планом" && alt.length === 1,
    `images=${images.length}, alt=${alt.length}`,
  );
  const campaignMeta = JSON.parse(pkg!.campaignMetadataJson) as { campaignId: string; promoCode: string | null; validUntil: string };
  check(
    "метаданные кампании в комплекте (id/версия/промокод/срок)",
    campaignMeta.campaignId === campaign.id && campaignMeta.promoCode === "НОВЫЙГОД" && Boolean(campaignMeta.validUntil),
    campaignMeta.promoCode ?? "",
  );
  check(
    "scheduledAt комплекта — из слота",
    pkg?.scheduledAt?.getTime() === slot?.scheduledAt.getTime(),
    `${pkg?.scheduledAt?.toISOString() ?? "—"}`,
  );
  const pkgProv = JSON.parse(pkg!.provenanceJson) as { note: string };
  check(
    "provenance: честная пометка про отдельный этап отправки",
    pkgProv.note.includes("Отправка на площадку будет подключена на отдельном этапе"),
    pkgProv.note.slice(0, 60),
  );

  // Фактическое отклонение дубля: тот же operationId → существующий комплект, count=1.
  const duplicate = await svc.preparePublicationPackageService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    articleId: article.id,
    channelId: channel.id,
    slotId: slot!.id,
    operationId: "комплект-новогодние-укладки-тг",
  });
  const duplicateData = unwrap("дубль комплекта", duplicate);
  check(
    "дубль комплекта отклонён: возвращен существующий packageId",
    duplicateData.duplicate === true && duplicateData.packageId === pkg!.id,
    duplicate.message,
  );
  const count = await prisma.publicationPackage.count({ where: { projectId: project.id } });
  check("в БД ровно один комплект с этим operationId", count === 1, `count=${count}`);

  // Изменение: version++, до APPROVED можно менять.
  const updated = await svc.updatePublicationPackageService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    packageId: pkg!.id,
    title: "Новогодние укладки (изменено)",
    ctaText: "Записывайтесь заранее",
  });
  check("комплект изменён", updated.ok, updated.message);
  const pkgV2 = await prisma.publicationPackage.findUnique({ where: { operationId: "комплект-новогодние-укладки-тг" } });
  check(
    "version инкрементирован при изменении",
    pkgV2?.version === 2 && pkgV2?.title === "Новогодние укладки (изменено)",
    `version=${pkgV2?.version}`,
  );

  // Утверждение ≠ публикация.
  const approvedAction = await svc.approvePublicationPackageService({ projectId: project.id, ctx: e2eCtx(project.id), packageId: pkg!.id });
  check("комплект утверждён", approvedAction.ok, approvedAction.message);
  const approved = await prisma.publicationPackage.findUnique({ where: { operationId: "комплект-новогодние-укладки-тг" } });
  check(
    "approvedBy/approvedAt зафиксированы, публикация НЕ выполнена",
    approved?.approvalStatus === "APPROVED" && Boolean(approved?.approvedBy) && approved?.status === "PENDING",
    `${approved?.approvalStatus}/${approved?.status}`,
  );

  // Изменение утверждённого комплекта отклонено.
  const editApproved = await svc.updatePublicationPackageService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    packageId: pkg!.id,
    title: "Попытка изменить утверждённое",
  });
  expectFail("изменение утверждённого комплекта отклонено (stale)", editApproved, "APPROVED package", "stale");

  // Возврат на доработку → можно менять снова.
  const rejected = await svc.rejectPublicationPackageService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    packageId: pkg!.id,
    reason: "Нужно уточнить CTA",
  });
  check("возврат на доработку", rejected.ok, rejected.message);
  const afterReject = await prisma.publicationPackage.findUnique({ where: { operationId: "комплект-новогодние-укладки-тг" } });
  check(
    "после возврата approvalStatus=PENDING, version выросла",
    afterReject?.approvalStatus === "PENDING" && (afterReject?.version ?? 0) > 2,
    `version=${afterReject?.version}`,
  );
  const reupdate = await svc.updatePublicationPackageService({
    projectId: project.id,
    ctx: e2eCtx(project.id),
    packageId: pkg!.id,
    ctaText: "Записывайтесь заранее — мест мало",
  });
  check("после возврата комплект снова редактируется", reupdate.ok, reupdate.message);

  // Публикация не выполнялась: записей Publication для проекта нет.
  const publications = await prisma.publication.count({ where: { projectId: project.id } });
  check("publication=0: коннекторы не вызывались", publications === 0, `publications=${publications}`);

  // Cross-project: чужой канал отклонён.
  const other = await mkProject(prisma, "packages-other", "CLIENT_MULTICHANNEL");
  const crossChannel = await prisma.channel.create({
    data: { projectId: other.id, name: "Telegram", type: "social", priority: 1 },
  });
  const cross = await svc.preparePublicationPackageService({
    projectId: other.id,
    ctx: e2eCtx(other.id),
    articleId: article.id,
    channelId: crossChannel.id,
    operationId: "чужой-канал-комплект",
  });
  expectFail("cross-project комплект отклонён", cross, "article/channel from different projects");
  const foreign = await svc.approvePublicationPackageService({ projectId: other.id, ctx: e2eCtx(other.id), packageId: pkg!.id });
  expectFail("утверждение чужого комплекта отклонено", foreign, "cross-project package");

  const audit = await prisma.auditLog.findFirst({
    where: { projectId: project.id, action: "publicationPackage.prepare" },
  });
  check("подготовка комплекта в аудите", Boolean(audit), "audit row exists");
}

async function scenario29NotificationInbox(svc: Svc, prisma: Prisma) {
  console.log("\n— Сценарий 29: Notification & Decision Inbox — граница (ADR-007)");
  const project = await mkProject(prisma, "inbox", "PERSONAL_BLOG");
  const channel = await prisma.channel.create({
    data: { projectId: project.id, name: "Telegram", type: "social", priority: 1 },
  });
  await svc.saveContentStrategyService({
    projectId: project.id,
    data: strategyInput({ channelFrequency: { [channel.id]: 1 } }),
    ctx: e2eCtx(project.id),
  });

  // 1. Блокер плана (needsRiskAcceptance) формирует единый NotificationEvent.
  const plan = await svc.generateContentPlanService({
    projectId: project.id,
    horizon: "week",
    periodStart: "2027-03-01",
    operationKey: "inbox-риски-плана",
    ctx: e2eCtx(project.id),
  });
  const planData = unwrap("план для inbox", plan);
  const riskJob = await prisma.job.findFirst({
    where: { projectId: project.id, type: "notification-event", relatedId: planData.planId },
  });
  check("блокер плана сформировал NotificationEvent (waiting-user)", Boolean(riskJob && riskJob.status === "waiting-user"), `status=${riskJob?.status ?? "none"}`);
  const riskEvent = riskJob ? (JSON.parse(riskJob.payload ?? "{}") as Record<string, unknown>) : {};
  check(
    "событие: priority=BLOCKED, actionRequired, dedupeKey, correlationId, entityId",
    riskEvent.priority === "BLOCKED" && riskEvent.actionRequired === true &&
      typeof riskEvent.dedupeKey === "string" &&
      typeof riskEvent.correlationId === "string" && riskEvent.correlationId.startsWith("CF-") &&
      riskEvent.entityId === planData.planId,
    JSON.stringify({ priority: riskEvent.priority, dedupeKey: riskEvent.dedupeKey, correlationId: riskEvent.correlationId }),
  );
  check("приватного payload в событии нет (только title/summary, без body)", !("body" in riskEvent) && typeof riskEvent.summary === "string", `keys=${Object.keys(riskEvent).slice(0, 8).join(",")}`);
  const planRequest =
    ((riskEvent.provenance as { decisionRequest?: Record<string, unknown> } | undefined) ?? {}).decisionRequest ?? null;
  check(
    "план-blocker — полноценный DecisionRequest (contentPlan, без APPROVE, с CANCEL)",
    Boolean(
      planRequest &&
        planRequest.entityType === "contentPlan" &&
        planRequest.entityId === planData.planId &&
        planRequest.expectedVersion === 0 &&
        Array.isArray(planRequest.allowedDecisions) &&
        !(planRequest.allowedDecisions as string[]).includes("APPROVE") &&
        (planRequest.allowedDecisions as string[]).includes("APPROVE_WITH_NOTES") &&
        (planRequest.allowedDecisions as string[]).includes("CANCEL"),
    ),
    JSON.stringify({ entityType: planRequest?.entityType, expectedVersion: planRequest?.expectedVersion, allowed: planRequest?.allowedDecisions }),
  );

  // 2. Идемпотентность: повторная генерация с тем же ключом не дублирует событие.
  const rerun = await svc.generateContentPlanService({
    projectId: project.id,
    horizon: "week",
    periodStart: "2027-03-01",
    operationKey: "inbox-риски-плана",
    ctx: e2eCtx(project.id),
  });
  const eventCount = await prisma.job.count({
    where: { projectId: project.id, type: "notification-event", relatedId: planData.planId },
  });
  check("повторная генерация идемпотентна: событие одно", rerun.ok && eventCount === 1, `events=${eventCount}`);

  // 3. Публикационный комплект → DecisionRequest с expectedVersion.
  const article = await mkArticleWithVersion(
    prisma,
    project.id,
    "Материал для inbox",
    "Полный текст материала для проверки границы уведомлений и решений, достаточный по объёму для адаптации под Telegram без искажения смысла.",
  );
  await svc.createChannelVariantService({
    projectId: project.id,
    articleId: article.article.id,
    channelId: channel.id,
    ctx: e2eCtx(project.id),
  });
  const prepared = await svc.preparePublicationPackageService({
    projectId: project.id,
    articleId: article.article.id,
    channelId: channel.id,
    operationId: "inbox-комплект-1",
    ctx: e2eCtx(project.id),
  });
  const preparedData = unwrap("комплект для inbox", prepared);
  const decisionJob = await prisma.job.findFirst({
    where: { projectId: project.id, type: "notification-event", relatedId: preparedData.packageId },
  });
  check("DecisionRequest создан для комплекта (waiting-user)", Boolean(decisionJob && decisionJob.status === "waiting-user"), `status=${decisionJob?.status ?? "none"}`);
  const decisionEvent = decisionJob
    ? (JSON.parse(decisionJob.payload ?? "{}") as { provenance?: { decisionRequest?: Record<string, unknown> } })
    : { provenance: undefined };
  const request = decisionEvent.provenance?.decisionRequest ?? null;
  check(
    "DecisionRequest: expectedVersion=1, allowedDecisions, requiresReason, question",
    Boolean(
      request &&
      request.expectedVersion === 1 &&
      Array.isArray(request.allowedDecisions) &&
      (request.allowedDecisions as string[]).includes("APPROVE") &&
      Array.isArray(request.requiresReason) &&
      typeof request.question === "string",
    ),
    JSON.stringify({ expectedVersion: request?.expectedVersion, allowed: request?.allowedDecisions }),
  );

  // 4. §7: версия изменилась — старое решение НЕ применяется (честный ответ).
  await svc.updatePublicationPackageService({
    projectId: project.id,
    packageId: preparedData.packageId,
    title: "Изменён после отправки на согласование",
    ctx: e2eCtx(project.id),
  });
  const staleDecision = await svc.resolvePlanningDecisionService({
    projectId: project.id,
    eventId: decisionJob!.id,
    decision: "APPROVE",
    ctx: e2eCtx(project.id),
  });
  expectFail("устаревшее решение отклонено (expectedVersion=1, текущая 2)", staleDecision, "version changed", "stale");

  // 5. Свежий комплект: APPROVE применяется через resolver (единый DecisionService).
  const prepared2 = await svc.preparePublicationPackageService({
    projectId: project.id,
    articleId: article.article.id,
    channelId: channel.id,
    operationId: "inbox-комплект-2",
    ctx: e2eCtx(project.id),
  });
  const prepared2Data = unwrap("второй комплект", prepared2);
  const decisionJob2 = await prisma.job.findFirst({
    where: { projectId: project.id, type: "notification-event", relatedId: prepared2Data.packageId },
  });
  const approve = await svc.resolvePlanningDecisionService({
    projectId: project.id,
    eventId: decisionJob2!.id,
    decision: "APPROVE",
    ctx: e2eCtx(project.id),
  });
  check("решение APPROVE применено через resolver", approve.ok, approve.message);
  const approvedPkg = await prisma.publicationPackage.findUnique({
    where: { operationId: "inbox-комплект-2" },
  });
  check("комплект утверждён решением (не публикацией)", approvedPkg?.approvalStatus === "APPROVED", `approvalStatus=${approvedPkg?.approvalStatus}`);
  const closedJob = await prisma.job.findUnique({ where: { id: decisionJob2!.id } });
  const closedEvent = closedJob
    ? (JSON.parse(closedJob.payload ?? "{}") as { resolvedAt?: string | null; resolution?: string | null })
    : null;
  check("событие закрыто: resolvedAt/resolution, Job completed", Boolean(closedEvent?.resolvedAt && closedEvent?.resolution === "APPROVE" && closedJob?.status === "completed"), `status=${closedJob?.status}, resolution=${closedEvent?.resolution}`);

  // 6. Недопустимое для запроса решение отклонено.
  const prepared3 = await svc.preparePublicationPackageService({
    projectId: project.id,
    articleId: article.article.id,
    channelId: channel.id,
    operationId: "inbox-комплект-3",
    ctx: e2eCtx(project.id),
  });
  const prepared3Data = unwrap("третий комплект", prepared3);
  const decisionJob3 = await prisma.job.findFirst({
    where: { projectId: project.id, type: "notification-event", relatedId: prepared3Data.packageId },
  });
  const cancel = await svc.resolvePlanningDecisionService({
    projectId: project.id,
    eventId: decisionJob3!.id,
    decision: "CANCEL",
    ctx: e2eCtx(project.id),
  });
  expectFail("решение CANCEL не предусмотрено запросом", cancel, "not in allowedDecisions", "not_allowed");

  // 7. Cross-project: ctx чужого проекта отклоняется до применения решения (§7),
  // а событие чужого проекта и вовсе невидимо из другого projectId (изоляция запроса).
  const other = await mkProject(prisma, "inbox-other", "PERSONAL_BLOG");
  const foreignCtx = await svc.resolvePlanningDecisionService({
    projectId: project.id,
    eventId: decisionJob3!.id,
    decision: "APPROVE",
    ctx: e2eCtx(other.id),
  });
  expectFail("ctx чужого проекта отклонён в resolver (до применения)", foreignCtx, "ctx.projectId mismatch", "cross_project");
  const invisibleEvent = await svc.resolvePlanningDecisionService({
    projectId: other.id,
    eventId: decisionJob3!.id,
    decision: "APPROVE",
    ctx: e2eCtx(other.id),
  });
  expectFail("событие чужого проекта невидимо из другого проекта", invisibleEvent, "job scoped by projectId", "not_found");

  // 8. REQUEST_CHANGES: без причины отклонён, с причиной — возврат на доработку.
  const noReason = await svc.resolvePlanningDecisionService({
    projectId: project.id,
    eventId: decisionJob3!.id,
    decision: "REQUEST_CHANGES",
    ctx: e2eCtx(project.id),
  });
  expectFail("REQUEST_CHANGES без причины отклонён", noReason, "reason required", "reason_required");
  const withReason = await svc.resolvePlanningDecisionService({
    projectId: project.id,
    eventId: decisionJob3!.id,
    decision: "REQUEST_CHANGES",
    reason: "Переписать заголовок и добавить сроки",
    ctx: e2eCtx(project.id),
  });
  check("REQUEST_CHANGES с причиной возвращает комплект на доработку", withReason.ok, withReason.message);

  // 9. Worker-точка dispatchDueNotifications: in-app, без внешних вызовов.
  const notif = await import("../src/lib/notification-inbox");
  const dispatch = await notif.dispatchDueNotifications(prisma, {
    ctx: workerExecutionContext(project.id, "Europe/Moscow", "e2e-dispatch"),
    projectId: project.id,
  });
  const dispatchData = dispatch.ok ? dispatch.data : undefined;
  check(
    "dispatchDueNotifications отработал: только in-app канал",
    dispatch.ok && (dispatchData?.channels ?? []).every((c) => c === "in-app"),
    `dispatched=${dispatchData?.dispatched ?? "?"}, channels=${(dispatchData?.channels ?? []).join(",")}`,
  );

  // 10. Audit: эмиссия и закрытие решения зафиксированы.
  const emitAudit = await prisma.auditLog.findFirst({
    where: { projectId: project.id, action: "notification.emit" },
  });
  const resolvedAudit = await prisma.auditLog.findFirst({
    where: { projectId: project.id, action: "notification.decisionResolved" },
  });
  check("audit: notification.emit записан", Boolean(emitAudit), "audit row");
  check("audit: notification.decisionResolved записан", Boolean(resolvedAudit), "audit row");

  // 11. D5: расширенные production-path проверки границы (expired, повторное
  // решение, запрещённая операция, идемпотентность dispatch, семантика решений
  // по плану, прямое утверждение, CANCEL, stale/cross-project, полный audit).

  // 11a. expired: срок ответа истёк — решение отклоняется ДО применения.
  const expiredReq = await notif.createDecisionRequestService(prisma, {
    projectId: project.id,
    ctx: e2eCtx(project.id),
    eventType: "decision-required.publication-package",
    title: "Истёкшее согласование",
    summary: "test expired",
    entityType: "publicationPackage",
    entityId: prepared3Data.packageId,
    entityVersion: 1,
    question: "Утвердить?",
    expectedVersion: 1,
    allowedDecisions: ["APPROVE", "CANCEL"],
    expiresAt: new Date(Date.now() - 60_000),
    dedupeKey: `expired:${project.id}`,
    operationId: "inbox-expired",
  });
  const expiredEventId = unwrap("expired request", expiredReq).eventId;
  const expiredResolve = await svc.resolvePlanningDecisionService({
    projectId: project.id,
    eventId: expiredEventId,
    decision: "APPROVE",
    ctx: e2eCtx(project.id),
  });
  expectFail("просроченное решение отклонено", expiredResolve, "expired", "expired");

  // 11b. repeated decision: повторное решение по закрытому запросу отклонено.
  const repeat = await svc.resolvePlanningDecisionService({
    projectId: project.id,
    eventId: decisionJob2!.id,
    decision: "APPROVE",
    ctx: e2eCtx(project.id),
  });
  expectFail("повторное решение по закрытому запросу отклонено", repeat, "already resolved", "already_resolved");

  // 11c. forbidden external op: plain APPROVE запрещён для плана (нет в allowedDecisions).
  const forbidden = await svc.resolvePlanningDecisionService({
    projectId: project.id,
    eventId: riskJob!.id,
    decision: "APPROVE",
    ctx: e2eCtx(project.id),
  });
  expectFail("plain APPROVE запрещён для плана (запрещённая внешняя операция)", forbidden, "not in allowedDecisions", "not_allowed");

  // 11d. dispatch idempotency: повторный прогон не доставляет дубль.
  const dispatch2 = await notif.dispatchDueNotifications(prisma, {
    ctx: workerExecutionContext(project.id, "Europe/Moscow", "e2e-dispatch-2"),
    projectId: project.id,
  });
  const dispatch2Data = dispatch2.ok ? dispatch2.data : undefined;
  check(
    "dispatchDueNotifications идемпотентен: повторный прогон не дублирует доставку",
    dispatch2.ok && dispatch2Data?.dispatched === 0 && (dispatch2Data?.skippedAlreadyDispatched ?? 0) >= 1,
    `dispatched=${dispatch2Data?.dispatched}, skippedAlreadyDispatched=${dispatch2Data?.skippedAlreadyDispatched}`,
  );

  // 11e. APPROVE_WITH_NOTES утверждает план с причиной (production resolver).
  const approvePlan = await svc.resolvePlanningDecisionService({
    projectId: project.id,
    eventId: riskJob!.id,
    decision: "APPROVE_WITH_NOTES",
    reason: "Принимаем риск неподтверждённого исследования: тема приоритетна для аудитории",
    ctx: e2eCtx(project.id),
  });
  check("APPROVE_WITH_NOTES утверждает план через resolver", approvePlan.ok, approvePlan.message);
  const planAfterApprove = await prisma.contentPlan.findUnique({ where: { id: planData.planId } });
  check("план переведён в ACTIVE после APPROVE_WITH_NOTES", planAfterApprove?.status === "ACTIVE", `status=${planAfterApprove?.status}`);

  // 11f. audit full set (D1): полный набор полей в audit закрытия решения.
  const resolvedAuditFull = await prisma.auditLog.findFirst({
    where: { projectId: project.id, action: "notification.decisionResolved", entityId: riskJob!.id },
  });
  const detailsFull = resolvedAuditFull?.details ? (JSON.parse(resolvedAuditFull.details) as Record<string, unknown>) : null;
  check(
    "audit закрытия решения содержит полный набор D1 (actorId/actorType/expectedVersion/operationId/result/correlationId)",
    Boolean(
      detailsFull &&
        typeof detailsFull.actorId === "string" &&
        typeof detailsFull.actorType === "string" &&
        detailsFull.projectId === project.id &&
        typeof detailsFull.entityType === "string" &&
        typeof detailsFull.entityId === "string" &&
        typeof detailsFull.expectedVersion === "number" &&
        (detailsFull.operationId === null || typeof detailsFull.operationId === "string") &&
        typeof detailsFull.decision === "string" &&
        detailsFull.result === "APPLIED" &&
        typeof detailsFull.correlationId === "string" &&
        typeof detailsFull.resolvedAt === "string" &&
        typeof detailsFull.timestamp === "string",
    ),
    JSON.stringify({ result: detailsFull?.result, expectedVersion: detailsFull?.expectedVersion, operationId: detailsFull?.operationId, actorType: detailsFull?.actorType }),
  );

  // 11g. REQUEST_CHANGES не утверждает план (остаётся DRAFT).
  const planRC = await svc.generateContentPlanService({
    projectId: project.id,
    horizon: "week",
    periodStart: "2027-03-08",
    operationKey: "inbox-rc-плана",
    ctx: e2eCtx(project.id),
  });
  const planRCData = unwrap("план для REQUEST_CHANGES", planRC);
  const rcJob = await prisma.job.findFirst({
    where: { projectId: project.id, type: "notification-event", relatedId: planRCData.planId },
  });
  const rcResolve = await svc.resolvePlanningDecisionService({
    projectId: project.id,
    eventId: rcJob!.id,
    decision: "REQUEST_CHANGES",
    reason: "Добавить подтверждённые данные по совместимости",
    ctx: e2eCtx(project.id),
  });
  check("REQUEST_CHANGES применён к плану", rcResolve.ok, rcResolve.message);
  const planAfterRC = await prisma.contentPlan.findUnique({ where: { id: planRCData.planId } });
  check("REQUEST_CHANGES НЕ утверждает план (остаётся DRAFT)", planAfterRC?.status === "DRAFT", `status=${planAfterRC?.status}`);
  const rcJobClosed = await prisma.job.findUnique({ where: { id: rcJob!.id } });
  const rcEvent = rcJobClosed
    ? (JSON.parse(rcJobClosed.payload ?? "{}") as { provenance?: { decisionRequest?: { status?: string } } })
    : null;
  check(
    "REQUEST_CHANGES: request RESOLVED, Job completed",
    rcJobClosed?.status === "completed" && rcEvent?.provenance?.decisionRequest?.status === "RESOLVED",
    `status=${rcJobClosed?.status}, requestStatus=${rcEvent?.provenance?.decisionRequest?.status}`,
  );

  // 11h. CANCEL отменяет запрос, НЕ трогает план, result=CANCELED.
  const planCancel = await svc.generateContentPlanService({
    projectId: project.id,
    horizon: "week",
    periodStart: "2027-03-15",
    operationKey: "inbox-cancel-плана",
    ctx: e2eCtx(project.id),
  });
  const planCancelData = unwrap("план для CANCEL", planCancel);
  const cancelJob = await prisma.job.findFirst({
    where: { projectId: project.id, type: "notification-event", relatedId: planCancelData.planId },
  });
  const cancelResolve = await svc.resolvePlanningDecisionService({
    projectId: project.id,
    eventId: cancelJob!.id,
    decision: "CANCEL",
    ctx: e2eCtx(project.id),
  });
  check("CANCEL применён к запросу плана", cancelResolve.ok, cancelResolve.message);
  const planAfterCancel = await prisma.contentPlan.findUnique({ where: { id: planCancelData.planId } });
  check("CANCEL НЕ трогает план (остаётся DRAFT)", planAfterCancel?.status === "DRAFT", `status=${planAfterCancel?.status}`);
  const cancelJobClosed = await prisma.job.findUnique({ where: { id: cancelJob!.id } });
  const cancelEvent = cancelJobClosed
    ? (JSON.parse(cancelJobClosed.payload ?? "{}") as { provenance?: { decisionRequest?: { status?: string } }; resolution?: string | null })
    : null;
  check(
    "CANCEL: request CANCELLED, resolution=CANCEL",
    cancelJobClosed?.status === "completed" && cancelEvent?.provenance?.decisionRequest?.status === "CANCELLED" && cancelEvent?.resolution === "CANCEL",
    `requestStatus=${cancelEvent?.provenance?.decisionRequest?.status}, resolution=${cancelEvent?.resolution}`,
  );

  // 11i. stale plan: версия изменилась после отправки — старое решение НЕ применяется.
  const planStale = await svc.generateContentPlanService({
    projectId: project.id,
    horizon: "week",
    periodStart: "2027-03-22",
    operationKey: "inbox-stale-плана",
    ctx: e2eCtx(project.id),
  });
  const planStaleData = unwrap("план для stale", planStale);
  const staleJob = await prisma.job.findFirst({
    where: { projectId: project.id, type: "notification-event", relatedId: planStaleData.planId },
  });
  const staleSlot = await prisma.contentPlanSlot.findFirst({ where: { planId: planStaleData.planId } });
  await svc.updateSlotService({
    projectId: project.id,
    slotId: staleSlot!.id,
    rubric: "изменено после согласования",
    ctx: e2eCtx(project.id),
  });
  const staleResolve = await svc.resolvePlanningDecisionService({
    projectId: project.id,
    eventId: staleJob!.id,
    decision: "APPROVE_WITH_NOTES",
    reason: "Принимаем риск: изменения внесены после отправки",
    ctx: e2eCtx(project.id),
  });
  expectFail("устаревшее решение по плану отклонено", staleResolve, "plan version changed", "stale");

  // 11j. cross-project plan: ctx чужого проекта отклоняется для решения по плану.
  const planCross = await svc.generateContentPlanService({
    projectId: project.id,
    horizon: "week",
    periodStart: "2027-03-29",
    operationKey: "inbox-cross-плана",
    ctx: e2eCtx(project.id),
  });
  const planCrossData = unwrap("план для cross-project", planCross);
  const crossJob = await prisma.job.findFirst({
    where: { projectId: project.id, type: "notification-event", relatedId: planCrossData.planId },
  });
  const crossResolve = await svc.resolvePlanningDecisionService({
    projectId: project.id,
    eventId: crossJob!.id,
    decision: "APPROVE_WITH_NOTES",
    reason: "Принимаем риск по чужому контексту",
    ctx: e2eCtx(other.id),
  });
  expectFail("ctx чужого проекта отклонён для решения по плану", crossResolve, "ctx.projectId mismatch", "cross_project");

  // 11k. direct approval cleanup: approveContentPlanService закрывает связанные DecisionRequest/BLOCKED event.
  const planDirect = await svc.generateContentPlanService({
    projectId: project.id,
    horizon: "week",
    periodStart: "2027-04-05",
    operationKey: "inbox-direct-плана",
    ctx: e2eCtx(project.id),
  });
  const planDirectData = unwrap("план для direct approval", planDirect);
  const directJob = await prisma.job.findFirst({
    where: { projectId: project.id, type: "notification-event", relatedId: planDirectData.planId },
  });
  check("план для прямого утверждения имеет BLOCKED событие", Boolean(directJob && directJob.status === "waiting-user"), `status=${directJob?.status ?? "none"}`);
  const directApprove = await svc.approveContentPlanService({
    projectId: project.id,
    planId: planDirectData.planId,
    riskReason: "Принимаем риск: решение принято напрямую из приложения",
    ctx: e2eCtx(project.id),
  });
  check("прямое утверждение плана прошло", directApprove.ok, directApprove.message);
  const directJobClosed = await prisma.job.findUnique({ where: { id: directJob!.id } });
  const directEvent = directJobClosed
    ? (JSON.parse(directJobClosed.payload ?? "{}") as { provenance?: { decisionRequest?: { status?: string } } })
    : null;
  check(
    "прямое утверждение закрыло связанный DecisionRequest/BLOCKED event",
    directJobClosed?.status === "completed" && directEvent?.provenance?.decisionRequest?.status === "RESOLVED",
    `status=${directJobClosed?.status}, requestStatus=${directEvent?.provenance?.decisionRequest?.status}`,
  );
}

async function scenario28Pages() {
  console.log("\n— Сценарий 28: read-only smoke страниц планирования");
  const url = new URL(BASE);
  check("локальный сервер", ["localhost", "127.0.0.1", "::1"].includes(url.hostname), url.hostname);
  const pages: Array<[string, string, string[]]> = [
    ["/planning", "стратегия", ["Контент-стратегия"]],
    ["/planning/plan", "контент-план", ["Контент-план"]],
    ["/planning/calendar", "календарь", ["Календарь"]],
    ["/planning/queue", "очередь", ["Очередь"]],
    ["/planning/campaigns", "кампании", ["Кампании"]],
    ["/planning/packages", "комплекты", ["Публикационные комплекты"]],
  ];
  for (const [path, label, markers] of pages) {
    const response = await fetch(new URL(path, url));
    check(`${label} открывается (${path})`, response.ok, `HTTP ${response.status}`);
    const html = await response.text();
    for (const marker of markers) {
      check(`${label}: маркер «${marker}»`, html.includes(marker), marker);
    }
  }
}

async function main() {
  const startedAt = Date.now();
  console.log("E2E CAMPAIGN CALENDAR (production path: planning-service)");
  console.log(`DB: ${DB_URL}`);
  console.log(`BASE: ${BASE}`);

  const svc = (await import("../src/lib/planning-service")) as Svc;
  const { prisma } = await import("../src/lib/db");

  await scenario1Strategy(svc, prisma);
  await scenario6PlanGeneration(svc, prisma);
  await scenario10ConfirmedResearch(svc, prisma);
  await scenario11CampaignsInGeneration(svc, prisma);
  await scenario17Boundaries(svc, prisma);
  await scenario18SlotActions(svc, prisma);
  await scenario21ApplyCampaign(svc, prisma);
  await scenario24ChannelVariant(svc, prisma);
  await scenario25PublicationPackage(svc, prisma);
  await scenario29NotificationInbox(svc, prisma);

  let pagesOk = true;
  try {
    await scenario28Pages();
  } catch (error) {
    pagesOk = false;
    console.log(`⚠ smoke страниц не пройден: ${(error as Error).message}`);
  }

  // Cleanup: удаляем только собственные fixture-проекты (каскадно).
  for (const id of createdProjects) {
    await prisma.project.delete({ where: { id } }).catch(() => null);
  }
  await prisma.$disconnect?.();

  console.log(`\nE2E CAMPAIGN CALENDAR: OK (${Math.round((Date.now() - startedAt) / 1000)}s)`);
  console.log("model calls: 0; публикации: 0; запись только в изолированную test DB.");
  if (!pagesOk) {
    console.log("NOTE: page smoke не пройден — запустите с поднятым dev-сервером (CONTENT_FACTORY_BASE_URL).");
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(`\nE2E CAMPAIGN CALENDAR FAILED: ${(error as Error).message}`);
  process.exit(1);
});
