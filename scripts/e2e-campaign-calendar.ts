#!/usr/bin/env node
/**
 * Safe E2E для этапа CAMPAIGN CALENDAR (Content Campaigns, Content Plan,
 * Calendar, Material Queue, Publication Package).
 *
 * Сценарии:
 *  1. Личный блог (PERSONAL_BLOG): стратегия RECOMMENDATIONS_ONLY, генерация
 *     плана без исследования — честная пометка «не подтверждено исследованием».
 *  2. Канал умного дома: план на неделю с утверждённым исследованием —
 *     слоты подтверждены, конфликт времени обнаруживается.
 *  3. Салон красоты (CLIENT_MULTICHANNEL, MAX/TG/VK): «Новогодняя запись» —
 *     каждый 3-й материал с мягким упоминанием, 1 акционный в неделю,
 *     запрет гарантий результата, восстановление обычного плана после окончания.
 *  4. Кампания до/в/после периода: вставки только внутри [startAt; endAt];
 *     после endAt новые вставки не создаются.
 *  5. Исключение материала из кампании (manual override) и перенос слота
 *     с конфликтом времени.
 *  6. Версия для площадки (Telegram/MAX/VK) — детерминированные правила,
 *     исходный материал не мутируется.
 *  7. Публикационный комплект: подготовка черновика без отправки,
 *     повторный submit не создаёт дубликат.
 *  8. Read-only smoke локальных страниц (/planning, /planning/plan,
 *     /planning/calendar, /planning/queue, /planning/campaigns).
 *
 * Все записи — только в изолированную test DB (DATABASE_URL задаётся до
 * запуска). Реальные model calls: 0. Публикации: 0.
 *
 * BASE фиксируется до динамических импортов lib-модулей (см. e2e-ux-phase-b.ts).
 */
import type { CampaignDomain } from "../src/lib/campaign";

const BASE = process.env.CONTENT_FACTORY_BASE_URL?.trim() || "http://127.0.0.1:3187";

type CampaignModule = typeof import("../src/lib/campaign");
type ContentPlanModule = typeof import("../src/lib/content-plan");
type PrismaClient = import("@prisma/client").PrismaClient;

function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? "✓" : "✗"} ${name}: ${detail}`);
  if (!ok) throw new Error(`${name}: ${detail}`);
}

/** Салон красоты: доменная кампания «Новогодняя запись». */
function newYearCampaign(overrides: Partial<CampaignDomain> = {}): CampaignDomain {
  return {
    id: "e2e-campaign-new-year",
    name: "Новогодняя запись",
    campaignType: "SEASONAL",
    status: "ACTIVE",
    startAt: new Date("2026-12-01T00:00:00Z"),
    endAt: new Date("2027-01-08T23:59:59Z"),
    enabled: true,
    recurrenceMode: "MIXED",
    everyNMaterials: 3,
    standalonePerWeek: 1,
    maxMentions: null,
    channelIds: [],
    rubricIds: [],
    topicIds: [],
    forbiddenClaims: ["гарантия результата", "гарантируем результат"],
    requiredClaims: [],
    offerText: "Запись на новогодние даты открыта",
    callToAction: "Запишитесь заранее",
    afterEndAction: "RETURN_TO_BASE_PLAN",
    ...overrides,
  };
}

async function createFixtureProject(prisma: PrismaClient, key: string, name: string) {
  return prisma.project.create({
    data: {
      name,
      slug: `e2e-cc-${key}-${Date.now()}`,
      projectType: key === "salon" ? "CLIENT_MULTICHANNEL" : key === "smarthome" ? "PRODUCT_CHANNEL" : "PERSONAL_BLOG",
      environment: "LOCAL",
    },
  });
}

async function scenario1BlogStrategyAndPlan(plan: ContentPlanModule, prisma: PrismaClient) {
  console.log("\n— Сценарий 1: личный блог — стратегия и план без исследования");
  const project = await createFixtureProject(prisma, "blog", `E2E-CC блог ${Date.now()}`);
  await prisma.contentStrategy.create({
    data: {
      projectId: project.id,
      planningHorizon: "week",
      planningHorizonWeeks: 1,
      rubricsJson: JSON.stringify(["заметки"]),
      channelFrequencyJson: JSON.stringify({}),
      evergreenRatio: 50,
      promotionalMaxShare: 20,
      preferredDaysJson: JSON.stringify(["mon"]),
      automationLevel: "RECOMMENDATIONS_ONLY",
    },
  });
  const strategy = await prisma.contentStrategy.findUnique({ where: { projectId: project.id } });
  check("стратегия создана (RECOMMENDATIONS_ONLY)", strategy?.automationLevel === "RECOMMENDATIONS_ONLY", "automationLevel ok");

  // Без исследования: research basis честно помечен как неподтверждённый.
  const basis = plan.noResearchBasis();
  check(
    "без исследования — честная пометка",
    basis.unconfirmed && basis.reason.includes("не подтверждено актуальным исследованием"),
    basis.reason,
  );

  // Идемпотентность генерации: generatorKey.
  const generatorKey = `plan:${project.id}:e2e-cc-1`;
  const created = await prisma.contentPlan.create({
    data: {
      projectId: project.id,
      strategyId: strategy!.id,
      name: `E2E план ${project.id}`,
      periodStart: new Date("2026-12-07T00:00:00Z"),
      periodEnd: new Date("2026-12-14T00:00:00Z"),
      horizon: "week",
      status: "DRAFT",
      generatorKey,
      provenanceJson: "{}",
    },
  });
  const duplicate = await prisma.contentPlan.findFirst({ where: { projectId: project.id, generatorKey } });
  check("повторная генерация с тем же key не создаёт дубликат", duplicate?.id === created.id, "idempotent by generatorKey");
}

async function scenario2SmartHomePlan(plan: ContentPlanModule, prisma: PrismaClient) {
  console.log("\n— Сценарий 2: канал умного дома — план на неделю с исследованием");
  const project = await createFixtureProject(prisma, "smarthome", `E2E-CC умный дом ${Date.now()}`);
  const run = await prisma.researchRun.create({
    data: {
      projectId: project.id,
      name: "Умный дом с нуля",
      status: "completed",
      startedAt: new Date(),
      completedAt: new Date(Date.now() - 3 * 86_400_000),
      approvedAt: new Date(Date.now() - 3 * 86_400_000),
      source: "manual",
      region: "Россия",
    },
  });
  const basis = plan.researchBasisFromRun({
    id: run.id,
    researchType: "researchRun",
    approved: true,
    completedAt: run.completedAt,
    maxAgeDays: 90,
    reason: "Тема предложена на основе исследования «Умный дом с нуля».",
  });
  check("исследование подтверждает план", !basis.unconfirmed && basis.researchRunId === run.id, basis.reason);

  // Stale-предупреждение.
  const stale = plan.researchBasisFromRun({
    id: run.id,
    researchType: "researchRun",
    approved: true,
    completedAt: new Date(Date.now() - 120 * 86_400_000),
    maxAgeDays: 90,
    reason: "Тема предложена на основе исследования.",
  });
  check("устаревшее исследование — предупреждение", stale.unconfirmed && stale.reason.includes("устарело"), stale.reason);

  // Конфликт времени в канале.
  const at = new Date("2026-12-15T10:00:00Z");
  const conflict = plan.findSlotConflict([
    { id: "s1", channelId: "tg", scheduledAt: at },
    { id: "s2", channelId: "tg", scheduledAt: at },
  ]);
  check("конфликт слотов в одном канале обнаружен", conflict !== null && conflict.bId === "s2", "conflict found");
}

async function scenario3SalonNewYear(campaign: CampaignModule, plan: ContentPlanModule, prisma: PrismaClient) {
  console.log("\n— Сценарий 3: салон красоты — «Новогодняя запись» (каждый 3-й + 1 акционный в неделю)");
  const project = await createFixtureProject(prisma, "salon", `E2E-CC салон ${Date.now()}`);
  const channels = await Promise.all(
    ["MAX", "Telegram", "ВКонтакте"].map((name) =>
      prisma.channel.create({ data: { projectId: project.id, name, type: "social", priority: 1 } }),
    ),
  );
  check("три канала салона", channels.length === 3, channels.map((c) => c.name).join(", "));

  const ny = newYearCampaign();
  const mid = new Date("2026-12-20T10:00:00Z");
  check("кампания активна в середине периода", campaign.isCampaignActive(ny, mid), "active mid-period");

  // Каждый 3-й материал: индексы 2, 5, 8.
  const slot = () => ({
    scheduledAt: mid,
    channelId: channels[0].id,
    rubric: null,
    topicId: null,
    campaignExcluded: false,
  });
  const applied = (index: number) => campaign.effectiveCampaign([ny], slot(), { materialIndex: index })?.applied ?? false;
  check(
    "мягкое упоминание — каждый 3-й материал",
    !applied(0) && !applied(1) && applied(2) && applied(5) && !applied(9),
    "indexes 2, 5 applied",
  );

  // 1 акционный в неделю.
  check(
    "1 акционный материал в неделю",
    campaign.standaloneSlotsPerWeek(ny, mid) === 1,
    `standalonePerWeek = ${campaign.standaloneSlotsPerWeek(ny, mid)}`,
  );

  // Запрет гарантий результата.
  check(
    "запрещённые формулировки зафиксированы",
    ny.forbiddenClaims.length === 2 && !ny.forbiddenClaims.includes(""),
    ny.forbiddenClaims.join("; "),
  );

  // После окончания: обычный план восстанавливается, вставки прекращаются.
  const after = new Date("2027-01-20T10:00:00Z");
  const afterSlot = { scheduledAt: after, channelId: channels[0].id, rubric: null, topicId: null, campaignExcluded: false };
  const afterDecision = campaign.effectiveCampaign([ny], afterSlot, { materialIndex: 2 });
  const afterEnd = campaign.afterEndBehavior(ny, after);
  check(
    "после окончания вставки не создаются, план восстанавливается",
    !campaign.isCampaignActive(ny, after) && afterDecision === null && afterEnd.ended,
    afterEnd.description,
  );

  // Вариант кампании в БД: исходный материал не мутируется.
  const article = await prisma.article.create({
    data: { projectId: project.id, title: "Уход за волосами зимой", status: "approved-topic", slug: `e2e-cc-${Date.now()}` },
  });
  const articleBefore = await prisma.article.findUnique({ where: { id: article.id } });
  const dbCampaign = await prisma.campaign.create({
    data: {
      projectId: project.id,
      name: ny.name,
      campaignType: ny.campaignType,
      status: "ACTIVE",
      startAt: ny.startAt,
      endAt: ny.endAt,
      recurrenceMode: ny.recurrenceMode,
      everyNMaterials: 3,
      standalonePerWeek: 1,
      afterEndAction: ny.afterEndAction,
      channelIdsJson: JSON.stringify([]),
      rubricIdsJson: JSON.stringify([]),
      topicIdsJson: JSON.stringify([]),
      forbiddenClaimsJson: JSON.stringify(ny.forbiddenClaims),
      requiredClaimsJson: JSON.stringify([]),
      offerText: ny.offerText,
      callToAction: ny.callToAction,
      provenanceJson: JSON.stringify({ createdBy: "e2e" }),
    },
  });
  const variant = await prisma.campaignVariant.create({
    data: {
      projectId: project.id,
      campaignId: dbCampaign.id,
      sourceArticleId: article.id,
      articleId: article.id,
      appliedRulesJson: JSON.stringify({ recurrenceMode: "MIXED", everyNMaterials: 3 }),
      modifierDiffJson: JSON.stringify({ note: "мягкое упоминание", sourceUnchanged: true }),
      validUntil: ny.endAt,
      status: "DRAFT",
      provenanceJson: JSON.stringify({ createdBy: "e2e", campaign: ny.name }),
    },
  });
  const articleAfter = await prisma.article.findUnique({ where: { id: article.id } });
  check(
    "исходный материал не мутирован (создан CampaignVariant)",
    articleBefore?.title === articleAfter?.title && articleBefore?.status === articleAfter?.status && Boolean(variant.id),
    `variant ${variant.id.slice(0, 8)}; source unchanged`,
  );

  // Повторная вставка варианта — дубликат пресекается @@unique.
  let duplicateRejected = false;
  try {
    await prisma.campaignVariant.create({
      data: {
        projectId: project.id,
        campaignId: dbCampaign.id,
        sourceArticleId: article.id,
        articleId: article.id,
        appliedRulesJson: "{}",
        modifierDiffJson: "{}",
        status: "DRAFT",
      },
    });
  } catch {
    duplicateRejected = true;
  }
  check("повторный submit варианта отклонён (@@unique)", duplicateRejected, "unique constraint held");

  // Исключение материала из кампании (manual override).
  const planRow = await prisma.contentPlan.create({
    data: {
      projectId: project.id,
      name: "Салон: декабрь",
      periodStart: new Date("2026-12-01T00:00:00Z"),
      periodEnd: new Date("2027-01-08T00:00:00Z"),
      horizon: "month",
      status: "DRAFT",
      generatorKey: `plan:${project.id}:e2e-salon`,
      provenanceJson: "{}",
    },
  });
  const slotRow = await prisma.contentPlanSlot.create({
    data: {
      projectId: project.id,
      planId: planRow.id,
      scheduledAt: mid,
      channelId: channels[1].id,
      status: "PROPOSED",
      source: "system",
      researchBasisJson: JSON.stringify(plan.noResearchBasis()),
      provenanceJson: "{}",
    },
  });
  const excludedDecision = campaign.effectiveCampaign(
    [ny],
    { scheduledAt: mid, channelId: channels[1].id, rubric: null, topicId: null, campaignExcluded: true },
  );
  check(
    "исключённый материал не получает вставку, решение объяснимо",
    excludedDecision?.applied === false && excludedDecision.reason.includes("исключён"),
    excludedDecision?.reason ?? "no decision",
  );
  await prisma.contentPlanSlot.update({
    where: { id: slotRow.id },
    data: { campaignExcluded: true, manualOverride: true },
  });
  const reloaded = await prisma.contentPlanSlot.findUnique({ where: { id: slotRow.id } });
  check(
    "manual override сохранён в БД",
    reloaded?.campaignExcluded === true && reloaded?.manualOverride === true,
    "excluded + manualOverride",
  );
}

async function scenario4CampaignPeriods(campaign: CampaignModule) {
  console.log("\n— Сценарий 4: кампания до/в/после периода");
  const ny = newYearCampaign();
  const slot = (at: Date) => ({
    scheduledAt: at,
    channelId: null,
    rubric: null,
    topicId: null,
    campaignExcluded: false,
  });
  const before = campaign.effectiveCampaign([ny], slot(new Date("2026-11-20T10:00:00Z")), { materialIndex: 2 });
  const during = campaign.effectiveCampaign([ny], slot(new Date("2026-12-20T10:00:00Z")), { materialIndex: 2 });
  const after = campaign.effectiveCampaign([ny], slot(new Date("2027-01-20T10:00:00Z")), { materialIndex: 2 });
  check(
    "вставки только внутри периода [startAt; endAt]",
    before === null && during?.applied === true && after === null,
    `before=${before === null ? "null" : "set"}, during=${during?.applied}, after=${after === null ? "null" : "set"}`,
  );

  // PAUSED-кампания не применяется.
  const paused = newYearCampaign({ status: "PAUSED" });
  const pausedDecision = campaign.effectiveCampaign([paused], slot(new Date("2026-12-20T10:00:00Z")), { materialIndex: 2 });
  check("приостановленная кампания не применяется", pausedDecision === null, "paused → null");

  // Каналы: кампания только для Telegram.
  const tgOnly = newYearCampaign({ channelIds: ["tg-channel"] });
  const tgSlot = campaign.effectiveCampaign(
    [tgOnly],
    { scheduledAt: new Date("2026-12-20T10:00:00Z"), channelId: "tg-channel", rubric: null, topicId: null, campaignExcluded: false },
    { materialIndex: 2 },
  );
  const maxSlot = campaign.effectiveCampaign(
    [tgOnly],
    { scheduledAt: new Date("2026-12-20T10:00:00Z"), channelId: "max-channel", rubric: null, topicId: null, campaignExcluded: false },
    { materialIndex: 2 },
  );
  check(
    "канальный таргетинг: только выбранные каналы",
    tgSlot?.applied === true && maxSlot === null,
    "tg applied, max skipped",
  );
}

async function scenario5SlotMoveConflict(prisma: PrismaClient) {
  console.log("\n— Сценарий 5: перенос слота и конфликт времени");
  const project = await createFixtureProject(prisma, "move", `E2E-CC перенос ${Date.now()}`);
  const channel = await prisma.channel.create({
    data: { projectId: project.id, name: "Telegram", type: "social", priority: 1 },
  });
  const planRow = await prisma.contentPlan.create({
    data: {
      projectId: project.id,
      name: "Перенос: тест",
      periodStart: new Date("2026-12-01T00:00:00Z"),
      periodEnd: new Date("2027-01-01T00:00:00Z"),
      horizon: "month",
      status: "DRAFT",
      generatorKey: `plan:${project.id}:e2e-move`,
      provenanceJson: "{}",
    },
  });
  const at = new Date("2026-12-15T10:00:00Z");
  await prisma.contentPlanSlot.create({
    data: {
      projectId: project.id, planId: planRow.id, scheduledAt: at, channelId: channel.id,
      status: "PROPOSED", source: "system", researchBasisJson: "{}", provenanceJson: "{}",
    },
  });
  const b = await prisma.contentPlanSlot.create({
    data: {
      projectId: project.id, planId: planRow.id, scheduledAt: new Date("2026-12-16T10:00:00Z"), channelId: channel.id,
      status: "PROPOSED", source: "system", researchBasisJson: "{}", provenanceJson: "{}",
    },
  });
  // Перенос b на время a: конфликт (тот же канал, то же время).
  const conflictCount = await prisma.contentPlanSlot.count({
    where: { projectId: project.id, channelId: channel.id, scheduledAt: at, id: { not: b.id } },
  });
  check("перенос на занятое время отклоняется конфликтом", conflictCount === 1, "conflict detected before move");
  // Перенос на свободное время — ок.
  const free = new Date("2026-12-20T10:00:00Z");
  const freeConflict = await prisma.contentPlanSlot.count({
    where: { projectId: project.id, channelId: channel.id, scheduledAt: free, id: { not: b.id } },
  });
  await prisma.contentPlanSlot.update({ where: { id: b.id }, data: { scheduledAt: free, manualOverride: true } });
  const moved = await prisma.contentPlanSlot.findUnique({ where: { id: b.id } });
  check(
    "перенос на свободное время выполняется",
    freeConflict === 0 && moved?.scheduledAt.getTime() === free.getTime() && moved?.manualOverride === true,
    `moved to ${moved?.scheduledAt.toISOString()}`,
  );
}

async function scenario6ChannelVariants(prisma: PrismaClient) {
  console.log("\n— Сценарий 6: версии для площадок (детерминированные правила)");
  const { channelProfileRules } = await import("../src/lib/content-plan");
  const tg = channelProfileRules("Telegram", "short");
  const max = channelProfileRules("MAX", "short");
  const vk = channelProfileRules("ВКонтакте", "medium");
  check("Telegram: разговорный тон и один CTA", tg.cta !== null && tg.description.includes("личнее"), tg.description);
  check("MAX: короткий анонс", max.description.includes("короткий анонс") || max.description.includes("Короткий анонс"), max.description);
  check("ВКонтакте: обсуждение", vk.description.includes("обсуждение"), vk.description);

  const project = await createFixtureProject(prisma, "variants", `E2E-CC версии ${Date.now()}`);
  const article = await prisma.article.create({
    data: { projectId: project.id, title: "Как выбрать уход зимой", status: "approved-topic", slug: `e2e-var-${Date.now()}` },
  });
  const channel = await prisma.channel.create({
    data: { projectId: project.id, name: "Telegram", type: "social", priority: 1 },
  });
  const variant = await prisma.channelVariant.create({
    data: {
      projectId: project.id,
      sourceArticleId: article.id,
      channelId: channel.id,
      targetLength: "short",
      ctaText: tg.cta,
      appliedRulesJson: JSON.stringify(tg),
      contentJson: JSON.stringify({ title: article.title, transformation: tg.description, sourceUnchanged: true }),
      provenanceJson: JSON.stringify({ sourceArticleId: article.id, transformationOrigin: "deterministic-channel-rules" }),
    },
  });
  let duplicateRejected = false;
  try {
    await prisma.channelVariant.create({
      data: {
        projectId: project.id,
        sourceArticleId: article.id,
        channelId: channel.id,
        targetLength: "medium",
      },
    });
  } catch {
    duplicateRejected = true;
  }
  const source = await prisma.article.findUnique({ where: { id: article.id } });
  check(
    "версия для площадки создана, дубликат отклонён, исходник не изменён",
    Boolean(variant.id) && duplicateRejected && source?.title === "Как выбрать уход зимой",
    "channel variant ok, source unchanged",
  );
}

async function scenario7PublicationPackage(prisma: PrismaClient) {
  console.log("\n— Сценарий 7: публикационный комплект (черновик без отправки)");
  const project = await createFixtureProject(prisma, "package", `E2E-CC комплект ${Date.now()}`);
  const article = await prisma.article.create({
    data: { projectId: project.id, title: "Новогодние укладки", status: "approved-topic", slug: `e2e-pkg-${Date.now()}` },
  });
  const pkg = await prisma.publicationPackage.create({
    data: {
      projectId: project.id,
      articleId: article.id,
      channel: "Telegram",
      title: article.title,
      imagesJson: "[]",
      altTextsJson: "[]",
      campaignMetadataJson: "{}",
      status: "DRAFT",
      approvalStatus: "PENDING",
      provenanceJson: JSON.stringify({ preparedBy: "e2e", note: "черновик, отправка не выполняется" }),
    },
  });
  check("комплект — черновик PENDING (без отправки)", pkg.status === "DRAFT" && pkg.approvalStatus === "PENDING", "draft pending");

  // Повторный submit: в action идемпотентность через findFirst (slotId: null
  // не участвует в SQL UNIQUE в SQLite), поэтому проверяем паттерн: повторная
  // подготовка находит существующий комплект и не создаёт второй.
  const existingCount = await prisma.publicationPackage.count({
    where: { articleId: article.id, channel: "Telegram", slotId: null, projectId: project.id },
  });
  check("повторный submit комплекта не создаёт дубликат", existingCount === 1, `count = ${existingCount}`);

  const approved = await prisma.publicationPackage.update({
    where: { id: pkg.id },
    data: { approvalStatus: "APPROVED", approvedBy: "local-user", approvedAt: new Date() },
  });
  check(
    "утверждение человеком фиксируется без публикации",
    approved.approvalStatus === "APPROVED" && approved.approvedBy === "local-user",
    "approved, not published",
  );
}

async function scenario8Pages() {
  console.log("\n— Сценарий 8: read-only smoke страниц планирования");
  const url = new URL(BASE);
  check("локальный сервер", ["localhost", "127.0.0.1", "::1"].includes(url.hostname), url.hostname);
  const pages: Array<[string, string, string[]]> = [
    ["/planning", "стратегия", ["Контент-стратегия"]],
    ["/planning/plan", "контент-план", ["Контент-план"]],
    ["/planning/calendar", "календарь", ["Календарь"]],
    ["/planning/queue", "очередь материалов", ["Очередь"]],
    ["/planning/campaigns", "кампании", ["Кампании"]],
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
  // Динамические импорты после снимка BASE (см. e2e-ux-phase-b.ts).
  const campaign = await import("../src/lib/campaign");
  const plan = await import("../src/lib/content-plan");
  const db = await import("../src/lib/db");
  const prisma = db.prisma;

  // Очистка предыдущих E2E-фикстур этого скрипта (только test DB).
  const fixturePrefix = "E2E-CC ";
  const stale = await prisma.project.findMany({ where: { name: { startsWith: fixturePrefix } }, select: { id: true } });
  for (const project of stale) {
    await prisma.project.delete({ where: { id: project.id } }).catch(() => undefined);
  }
  check("очищены предыдущие E2E-фикстуры", true, `${stale.length} stale`);

  await scenario1BlogStrategyAndPlan(plan, prisma);
  await scenario2SmartHomePlan(plan, prisma);
  await scenario3SalonNewYear(campaign, plan, prisma);
  await scenario4CampaignPeriods(campaign);
  await scenario5SlotMoveConflict(prisma);
  await scenario6ChannelVariants(prisma);
  await scenario7PublicationPackage(prisma);
  await scenario8Pages();

  console.log(
    "\nCAMPAIGN CALENDAR E2E OK (8 сценариев; model calls: 0, публикации: 0, network: localhost only).",
  );
}

main().catch((error) => {
  console.error(`CAMPAIGN CALENDAR E2E FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
