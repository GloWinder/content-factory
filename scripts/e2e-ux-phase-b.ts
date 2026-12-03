#!/usr/bin/env node
/**
 * Safe E2E для UX Phase B Content Factory.
 *
 * Пять сценариев + read-only smoke:
 * 1. Личный блог айтишника (PERSONAL_BLOG): коммерческие блоки свёрнуты,
 *    готовность не блокируется исследованием и каналами.
 * 2. Канал умного дома (manual тема + warning + принятый риск):
 *    тема «лампа накаливания» → оба предупреждения (абсолютное утверждение и
 *    слабое соответствие) с вариантами, не запрет.
 * 3. Салон красоты (CLIENT_MULTICHANNEL, MAX/TG/VK): тип проекта,
 *    готовность с несколькими каналами.
 * 4. Остальные типы проектов (BUSINESS_CONTENT, PRODUCT_CHANNEL,
 *    TOPICAL_MEDIA, OTHER): блоки по умолчанию, toggle, JSON round-trip.
 * 5. Пустая БД: страницы не падают, нет ошибки «Проект не найден».
 * 6. Read-only smoke локальных страниц (/setup, /project).
 *
 * Read-only по отношению к БД: ничего не создаёт и не меняет;
 * проверяет чистые функции и локальные страницы.
 * Реальные model calls: 0. Публикации: 0.
 *
 * ВАЖНО про BASE: адрес фиксируется в const до динамических импортов
 * lib-модулей. research-decision-context тянет @/lib/db (Prisma), который
 * подгружает .env, а CONTENT_FACTORY_BASE_URL из .env указывает на
 * dev-сервер другого worktree (localhost:3000). Статический импорт
 * подтянул бы .env до чтения переменной и уводил сценарий страниц на чужой сервер.
 */
import type { DeviationWarning } from "../src/lib/deviation-warning";
import type { ResearchDecisionContext } from "../src/lib/research-decision-context";

const BASE = process.env.CONTENT_FACTORY_BASE_URL?.trim() || "http://127.0.0.1:3187";

type ProjectTypesModule = typeof import("../src/lib/project-types");
type DeviationWarningModule = typeof import("../src/lib/deviation-warning");
type ResearchDecisionContextModule = typeof import("../src/lib/research-decision-context");

function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? "✓" : "✗"} ${name}: ${detail}`);
  if (!ok) throw new Error(`${name}: ${detail}`);
}

const smartHomeContext: ResearchDecisionContext = {
  researchId: "e2e-run-smart-home",
  researchType: "researchRun",
  audience: "владельцы умного дома",
  channel: null,
  contentGoal: null,
  region: "Россия",
  completedAt: new Date().toISOString(),
  evidenceStatus: "REAL_SOURCE",
  limitations: [],
  queries: [
    { id: "q1", title: "умный дом с нуля", summary: null, blockKey: "wordstat", evidenceLevel: "FOUND", dataOrigin: "REAL_SOURCE", usefulFor: null, sourceUrl: null },
  ],
  pains: [
    { id: "p1", title: "устройства несовместимы между собой", summary: null, blockKey: "pains", evidenceLevel: "EXPERT", dataOrigin: "REAL_SOURCE", usefulFor: null, sourceUrl: null },
  ],
  needs: [
    { id: "n1", title: "простая совместимая система", summary: null, blockKey: "needs", evidenceLevel: "EXPERT", dataOrigin: "REAL_SOURCE", usefulFor: null, sourceUrl: null },
  ],
  gaps: [
    { id: "g1", title: "мало сравнений по совместимости", summary: null, blockKey: "gaps", evidenceLevel: "INFERRED", dataOrigin: "REAL_SOURCE", usefulFor: null, sourceUrl: null },
  ],
  seasonality: [],
  questions: [],
  recommendations: [],
};

function scenarioPersonalBlog(pt: ProjectTypesModule) {
  console.log("\n— Сценарий 1: личный блог айтишника (PERSONAL_BLOG)");
  const type = pt.normalizeProjectType("PERSONAL_BLOG");
  check("тип проекта", type === "PERSONAL_BLOG", pt.PROJECT_TYPE_LABELS[type]);

  check(
    "коммерческие блоки свёрнуты",
    pt.isCommercialCollapsed(type, null),
    "commercial block collapsed by default",
  );
  const blocks = pt.resolveBlocks(type, null);
  check(
    "commercial не в базовых блоках",
    !blocks.includes("commercial"),
    blocks.join(","),
  );

  const readiness = pt.evaluateProjectReadiness({
    project: {
      projectType: type,
      brandProfileFilledCount: 10,
      brandProfileTotal: 20,
      hasAuthorProfile: true,
      channelsCount: 0,
      hasApprovedResearch: false,
      hasResearch: false,
      hasStrategy: false,
      publicationConfigured: false,
    },
  });
  check(
    "готовность без исследования и каналов не DO_NOT",
    readiness.every((item) => item.status !== "blocks_launch" || item.key === "content_base"),
    "только незаполненная основа может блокировать запуск",
  );
  const research = readiness.find((item) => item.key === "research");
  check(
    "исследование — improvable, не блок",
    research?.status === "improvable",
    research?.status ?? "?",
  );
}

function scenarioSmartHomeManualTopic(
  dw: DeviationWarningModule,
  rdc: ResearchDecisionContextModule,
) {
  console.log("\n— Сценарий 2: канал умного дома (ручная тема, предупреждение, риск принят)");
  // 2а. Ручная тема без исследования вовсе
  const noResearch = dw.evaluateTopicResearchFit({
    title: "Лампа накаливания в умном доме",
    angle: null,
    targetQuery: null,
    context: null,
  });
  check(
    "нет исследования = предупреждение, не запрет",
    noResearch.verdict === "NO_RESEARCH" && noResearch.warnings.length > 0,
    noResearch.verdict,
  );
  const noResearchOptions = dw.researchFitOptions(null);
  check(
    "минимум 3 варианта продолжения",
    noResearchOptions.length >= 3,
    `${noResearchOptions.length} вариантов`,
  );

  // 2б. Ручная тема «лампа накаливания» одновременно абсолютна и слабо
  // соответствует исследованию: оба предупреждения, не одно.
  const lamp = dw.evaluateTopicResearchFit({
    title: "Почему лампа накаливания — лучший выбор для умного дома",
    angle: null,
    targetQuery: "лампа накаливания умный дом",
    context: smartHomeContext,
  });
  const lampCodes = lamp.warnings.map((warning) => warning.code);
  check(
    "лампа: WEAK с обоими предупреждениями",
    lamp.verdict === "WEAK" &&
      lampCodes.includes("ABSOLUTE_CLAIM_NEEDS_PROOF") &&
      lampCodes.includes("TOPIC_WEAKLY_MATCHES_RESEARCH"),
    lampCodes.join(","),
  );
  const weakOptions = lamp.warnings.flatMap((warning) => warning.options);
  check(
    "лампа: варианты включают продолжение после принятия риска",
    weakOptions.some((option) => option.includes("принятия риска")),
    `${weakOptions.length} вариантов`,
  );

  // Данные исследования дают пути: сравнение совместимости и практический разбор.
  const contextOptions = dw.researchFitOptions(smartHomeContext);
  check(
    "варианты из данных исследования",
    contextOptions.some((option) => option.includes("мало сравнений по совместимости")),
    contextOptions.join(" | "),
  );

  // Ссылка на weak для последующих проверок паттерна предупреждения.
  const weak = lamp;
  const warningText = dw.formatDeviationWarnings(weak.warnings, smartHomeContext);
  check(
    "паттерн предупреждения: основания и варианты",
    warningText.includes("Основания:") && warningText.includes("Варианты:"),
    "warning pattern rendered",
  );
  check(
    "формулировки осторожные",
    !/отпис|охват упад|потеряете подписчик/i.test(warningText),
    "no categorical claims",
  );

  // 2в. Продолжение с обязательной причиной принятия риска
  const warning: DeviationWarning = weak.warnings[0];
  const acceptance = dw.buildRiskAcceptance({
    reason: "Тема нужна к выходу канала; ограничение принято осознанно",
    warnings: [warning],
    context: smartHomeContext,
  });
  check(
    "риск зафиксирован с причиной и provenance",
    acceptance.reason.includes("осознанно") &&
      acceptance.warningCodes.includes(warning.code) &&
      acceptance.provenance.researchId === "e2e-run-smart-home",
    acceptance.warningCodes.join(","),
  );

  // 2г. Compact research context передаётся в генерацию
  const rendered = rdc.renderResearchDecisionContext(smartHomeContext);
  check(
    "research decision context компактный с provenance",
    rendered.includes("Аудитория: владельцы умного дома") &&
      rendered.includes("Evidence status: REAL_SOURCE"),
    `${rendered.split("\n").length} строк`,
  );
}

function scenarioBeautySalon(pt: ProjectTypesModule) {
  console.log("\n— Сценарий 3: салон красоты (CLIENT_MULTICHANNEL, MAX/TG/VK)");
  const type = pt.normalizeProjectType("CLIENT_MULTICHANNEL");
  check("тип проекта", type === "CLIENT_MULTICHANNEL", pt.PROJECT_TYPE_LABELS[type]);
  const blocks = pt.resolveBlocks(type, null);
  check(
    "коммерческий блок включён по умолчанию",
    blocks.includes("commercial"),
    blocks.join(","),
  );
  const readiness = pt.evaluateProjectReadiness({
    project: {
      projectType: type,
      brandProfileFilledCount: 20,
      brandProfileTotal: 20,
      hasAuthorProfile: true,
      channelsCount: 3,
      hasApprovedResearch: true,
      hasResearch: true,
      hasStrategy: true,
      publicationConfigured: false,
    },
  });
  check(
    "три канала — готово",
    readiness.find((item) => item.key === "channels")?.status === "done",
    "channels done",
  );
  check(
    "без публикации — needs_decision, не блок",
    readiness.find((item) => item.key === "publication")?.status === "needs_decision",
    "publication needs_decision",
  );
  check(
    "нет blocks_launch",
    readiness.every((item) => item.status !== "blocks_launch"),
    "nothing blocks launch",
  );
}


function scenarioOtherProjectTypes(pt: ProjectTypesModule) {
  console.log("\n— Сценарий 4: остальные типы проектов (BUSINESS_CONTENT, PRODUCT_CHANNEL, TOPICAL_MEDIA, OTHER)");
  const cases: Array<{ type: string; commercial: boolean; label: string }> = [
    { type: "BUSINESS_CONTENT", commercial: true, label: "бизнес-контент" },
    { type: "PRODUCT_CHANNEL", commercial: true, label: "канал продукта" },
    { type: "TOPICAL_MEDIA", commercial: false, label: "тематическое медиа" },
    { type: "OTHER", commercial: false, label: "другое" },
  ];
  for (const item of cases) {
    const type = pt.normalizeProjectType(item.type);
    check(`тип ${item.label} нормализуется`, type === item.type, pt.PROJECT_TYPE_LABELS[type]);
    const blocks = pt.resolveBlocks(type, null);
    check(
      `коммерческий блок ${item.commercial ? "включён" : "свёрнут"} по умолчанию (${item.label})`,
      blocks.includes("commercial") === item.commercial,
      blocks.join(","),
    );
    // Toggle блока: подключение блока сверх базового набора сохраняется
    // (JSON round-trip = сохранение и повторное открытие карточки проекта).
    const toggled = pt.resolveBlocks(type, JSON.stringify(["commercial", "community"]));
    check(
      `подключённые блоки поверх типа (${item.label})`,
      toggled.length >= blocks.length &&
        toggled.includes("commercial") &&
        toggled.includes("community"),
      toggled.join(","),
    );
    const serialized = JSON.stringify(toggled);
    const reparsed = pt.parseEnabledBlocks(serialized);
    check(
      `JSON round-trip блоков (${item.label})`,
      JSON.stringify(reparsed) === serialized,
      serialized,
    );
  }
}

async function scenarioEmptyDatabase() {
  console.log("\n— Сценарий 5: пустая БД (empty state вместо «Проект не найден»)");
  // Страницы открываются на сервере с проектами в БД; empty state проверяется
  // браузерной верификацией на пустой БД. Здесь — что страницы не падают
  // и не содержат текст старой ошибки на любой БД.
  const url = new URL(BASE);
  const response = await fetch(new URL("/", url));
  check("главная открывается", response.ok, `HTTP ${response.status}`);
  const html = await response.text();
  check(
    "главная без ошибки «Проект не найден»",
    !html.includes("Проект не найден"),
    "no crash page",
  );
}
async function scenarioPages() {
  console.log("\n— Сценарий 6: локальные страницы (read-only smoke)");
  const url = new URL(BASE);
  check(
    "локальный сервер",
    ["localhost", "127.0.0.1", "::1"].includes(url.hostname),
    url.hostname,
  );
  const pages: Array<[string, string]> = [
    ["/setup", "мастер настройки"],
    ["/project", "страница проекта"],
  ];
  for (const [path, label] of pages) {
    const response = await fetch(new URL(path, url));
    check(`${label} открывается`, response.ok, `HTTP ${response.status}`);
    const html = await response.text();
    if (path === "/project") {
      // Пустая БД: страница показывает empty state онбординга; с проектом —
      // полную карточку. Оба варианта валидны, падение — только ошибка.
      const emptyDb = html.includes("Проектов пока нет");
      check(
        "на /project либо empty state, либо карточка проекта",
        emptyDb || html.includes("Что мы знаем об аудитории и теме"),
        emptyDb ? "empty state" : "research profile section",
      );
      check(
        "готовность «Что уже настроено» (с проектом)",
        emptyDb || html.includes("Что уже настроено"),
        emptyDb ? "empty state" : "readiness section",
      );
      check(
        "переименование проекта (с проектом)",
        emptyDb || html.includes("Переименовать проект"),
        emptyDb ? "empty state" : "rename section",
      );
      check(
        "тип проекта на странице (с проектом)",
        emptyDb || html.includes("Тип проекта"),
        emptyDb ? "empty state" : "project type section",
      );
    }
  }
}

async function main() {
  // Динамические импорты здесь (после снимка BASE): см. комментарий в шапке.
  const pt = await import("../src/lib/project-types");
  const dw = await import("../src/lib/deviation-warning");
  const rdc = await import("../src/lib/research-decision-context");
  scenarioPersonalBlog(pt);
  scenarioSmartHomeManualTopic(dw, rdc);
  scenarioBeautySalon(pt);
  scenarioOtherProjectTypes(pt);
  await scenarioPages();
  await scenarioEmptyDatabase();
  console.log("\nUX PHASE B E2E OK (5 сценариев + read-only smoke; model calls: 0, публикации: 0).");
}

main().catch((error) => {
  console.error(`UX PHASE B E2E FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
