#!/usr/bin/env node
/**
 * Content Critic safe E2E.
 *
 * Проверяет full-review, четыре раздела, findings/evidence, verdict,
 * productionReady=false в TEST, автоисправление в новой версии,
 * superseded, повторную проверку и CMS draft без publish.
 *
 * Запуск: npm run test:e2e:critic
 */
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { getCmsAdapter } from "../src/lib/cms/index";
import { applySafeFindingFix } from "../src/lib/content-critic-fixes";
import {
  buildCriticInput,
  getCriticReadinessSnapshot,
  startCriticReview,
} from "../src/lib/content-critic-service";
import { getArticleReadiness } from "../src/lib/readiness-service";

const MOCK_PORT = Number(process.env.MOCK_WORDPRESS_PORT || 3998);
const MOCK_BASE = `http://localhost:${MOCK_PORT}`;
const PASSWORD = "test-app-password";
const steps: Array<{ name: string; ok: boolean; detail: string }> = [];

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

async function waitForMock() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`${MOCK_BASE}/wp-json/wp/v2/users/me`, {
        headers: {
          Authorization: `Basic ${Buffer.from(`e2e:${PASSWORD}`).toString("base64")}`,
        },
      });
      if (response.ok) return;
    } catch {
      // сервер стартует
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Mock CMS не запустился.");
}

async function main() {
  await loadEnv();
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL не задан.");
  const prisma = new PrismaClient();
  const project = await prisma.project.findFirst({ orderBy: { createdAt: "asc" } });
  if (!project) throw new Error("Проект не найден.");
  if (project.activeTestRunId) {
    throw new Error(`Уже активен testRunId=${project.activeTestRunId}. Завершите его перед Critic E2E.`);
  }

  const previous = {
    environment: project.environment,
    settings: await prisma.setting.findMany({
      where: { projectId: project.id },
      select: { key: true, value: true },
    }),
  };

  const mock = spawn(process.execPath, ["scripts/mock-wordpress.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, MOCK_WORDPRESS_PORT: String(MOCK_PORT) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let mockError = "";
  mock.stderr.on("data", (chunk) => {
    mockError += String(chunk);
  });

  const testRun = await prisma.testRun.create({
    data: { projectId: project.id, label: "critic-e2e", status: "active" },
  });

  try {
    await waitForMock();
    step("Mock CMS запущен", true, MOCK_BASE);

    await prisma.$transaction(async (tx) => {
      await tx.project.update({
        where: { id: project.id },
        data: { environment: "TEST", activeTestRunId: testRun.id },
      });
      const entries: Array<[string, string]> = [
        ["critic.enabled", "true"],
        ["critic.required_full_review", "true"],
        ["critic.auto_fix_enabled", "true"],
        ["cms.provider", "wordpress"],
        ["cms.wordpress.base_url", MOCK_BASE],
        ["cms.wordpress.username", "e2e"],
        ["cms.wordpress.app_password_env", "WORDPRESS_APP_PASSWORD"],
        ["cms.publish_confirmation_required", "true"],
      ];
      for (const [key, value] of entries) {
        await tx.setting.upsert({
          where: { projectId_key: { projectId: project.id, key } },
          create: { projectId: project.id, key, value, isSecret: false },
          update: { value, isSecret: false },
        });
      }
    });
    process.env.WORDPRESS_APP_PASSWORD = PASSWORD;

    const direction = await prisma.direction.create({
      data: {
        projectId: project.id,
        name: `Critic E2E направление ${testRun.id}`,
        slug: `critic-e2e-direction-${testRun.id}`,
        status: "approved",
        testRunId: testRun.id,
      },
    });
    const topic = await prisma.topic.create({
      data: {
        projectId: project.id,
        directionId: direction.id,
        title: `Critic E2E тема ${testRun.id}`,
        slug: `critic-e2e-topic-${testRun.id}`,
        status: "approved",
        angle: "Показать практический маршрут, а не общие советы.",
        targetQuery: "операционная аналитика производства",
        testRunId: testRun.id,
      },
    });
    const brief = await prisma.brief.create({
      data: {
        projectId: project.id,
        topicId: topic.id,
        title: topic.title,
        mainQuery: "операционная аналитика производства",
        searchIntent: "informational",
        expectedResult: "Читатель понимает, как построить отчётность без ручной сборки.",
        pain: "Отчёты собираются вручную к планёрке",
        need: "Получать отчёт без ручной сборки",
        uniqueAngle: "Маршрут из 5 шагов с владельцами метрик и проверкой качества данных.",
        practicalMaterials: "Чек-лист из 5 шагов: источник, владелец, период, проверка, действие.",
        informationGap: "Мало материалов про качество данных и владельцев метрик.",
        expertDataKind: "TEST",
        status: "ready",
        testRunId: testRun.id,
      },
    });
    const markdown = [
      `# ${topic.title}`,
      "",
      "**Короткий ответ.** Начните с одного владельца метрики и одного источника, затем добавьте проверку качества данных.",
      "",
      "## Контекст",
      "",
      "Важно отметить, что многие компании собирают отчёты вручную. Стоит отметить, что это создаёт задержку. Таким образом, руководитель видит отклонения поздно.",
      "",
      "## Практический маршрут",
      "",
      "1. Назначьте владельца метрики.",
      "2. Зафиксируйте источник и период.",
      "3. Добавьте проверку качества данных.",
      "4. Сверьте отклонение с причиной.",
      "5. Зафиксируйте действие на планёрке.",
      "",
      "## Ограничения",
      "",
      "Подход не работает без доступа к источнику и без ответственного за метрику.",
      "",
      "## Пример",
      "",
      "В проекте пилота отчёт собирали 4 часа; после фиксации владельца и источника сборка заняла 15 минут. Это тестовый пример, не реальный кейс.",
      "",
      "## Вывод",
      "",
      "Таким образом, главный шаг — не дашборд, а владелец метрики и проверка данных.",
    ].join("\n");
    const article = await prisma.article.create({
      data: {
        projectId: project.id,
        topicId: topic.id,
        briefId: brief.id,
        title: `Critic E2E статья ${testRun.id}`,
        slug: `critic-e2e-article-${testRun.id}`,
        status: "seo-review",
        markdown,
        excerpt: "Практический маршрут автоматизации отчётности.",
        seoTitle: "Операционная аналитика производства",
        seoDescription: "Как построить отчётность без ручной сборки: шаги, ограничения и проверка данных.",
        testRunId: testRun.id,
      },
    });
    await prisma.articleVersion.create({
      data: {
        articleId: article.id,
        version: 1,
        title: article.title,
        markdown,
        status: "seo-review",
        changeNote: "E2E draft",
      },
    });
    await prisma.source.create({
      data: {
        projectId: project.id,
        articleId: article.id,
        title: "Синтетический источник по операционной отчётности",
        url: "https://example.test/critic-source",
        type: "web",
        notes:
          "Операционная отчётность требует владельца метрики, источника данных, периода и проверки качества. Без этого отчётность собирается вручную и задерживает решения.",
        testRunId: testRun.id,
      },
    });
    const competitor = await prisma.competitor.create({
      data: {
        projectId: project.id,
        name: `Critic E2E конкурент ${testRun.id}`,
        url: "https://example.test/competitor",
        description:
          "Конкурент описывает дашборды, KPI и планёрки. В материале есть структура, но мало ограничений и проверки качества данных.",
        strengths: "Готовая структура и примеры дашбордов.",
        weaknesses: "Нет владельцев метрик и ограничений.",
        testRunId: testRun.id,
      },
    });
    await prisma.source.create({
      data: {
        projectId: project.id,
        title: `Синтетическая страница конкурента ${testRun.id}`,
        url: "https://example.test/competitor",
        type: "competitor",
        competitorId: competitor.id,
        notes: [
          "Дашборд для руководителя",
          "KPI и планёрки",
          "Сбор отчётности вручную",
          "Визуализация данных",
          "Примеры дашбордов",
        ].join("\n"),
        testRunId: testRun.id,
      },
    });
    step("Синтетические материалы созданы", true, "article, brief, source, competitor");

    const review = await startCriticReview({
      articleId: article.id,
      projectId: project.id,
      mode: "full-review",
      force: false,
      createdBy: "e2e",
    });
    const report = await prisma.contentCriticReport.findUniqueOrThrow({
      where: { id: review.reportId },
      include: { sections: true, findings: true },
    });
    step("Full-review отчёт создан", true, review.reportId);
    step("Четыре раздела", report.sections.length === 4, report.sections.map((section) => section.sectionType).join(", "));
    step(
      "Findings имеют evidence",
      report.findings.every((finding) => Boolean(finding.evidence)),
      `findings=${report.findings.length}`,
    );
    step(
      "Verdict определён",
      Boolean(report.overallVerdict),
      `${report.overallVerdict} / ${report.completeness}`,
    );
    step(
      "Отчёт не утверждает авторство ИИ",
      !/написан[а]? (ии|искусственным)|вероятность ии|процент.*ии/i.test(
        `${report.summary ?? ""} ${report.findings.map((finding) => finding.description).join(" ")}`,
      ),
      "формулировки проверены",
    );

    const readinessBefore = await getCriticReadinessSnapshot(article.id, project.id);
    const articleReadiness = await getArticleReadiness(article.id, project.id);
    step(
      "productionReady false в TEST с TEST expertDataKind",
      articleReadiness?.readiness.productionReady === false,
      `productionReady=${articleReadiness?.readiness.productionReady ?? "none"}, verdict=${readinessBefore.report?.overallVerdict ?? "none"}`,
    );

    const repeat = await startCriticReview({
      articleId: article.id,
      projectId: project.id,
      mode: "full-review",
      force: false,
      createdBy: "e2e",
    });
    step("Повторный запуск идемпотентен", repeat.existing === true && repeat.reportId === review.reportId, repeat.reportId);

    const fixTarget = report.findings.find(
      (finding) =>
        finding.status === "OPEN" &&
        ["TEMPLATE_TRANSITION", "TEMPLATE_INTRO", "TEMPLATE_CONCLUSION"].includes(finding.category) &&
        finding.articleExcerpt,
    );
    if (!fixTarget) throw new Error("Не найдено finding для безопасного автоисправления.");
    const fix = applySafeFindingFix(article.markdown, fixTarget);
    if (!fix.ok) throw new Error(fix.reason);
    const latestVersion = await prisma.articleVersion.findFirst({
      where: { articleId: article.id },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    await prisma.$transaction(async (tx) => {
      await tx.articleVersion.create({
        data: {
          articleId: article.id,
          version: (latestVersion?.version ?? 0) + 1,
          title: article.title,
          markdown: fix.markdown,
          status: article.status,
          changeNote: "Content Critic E2E auto-fix",
        },
      });
      await tx.article.update({
        where: { id: article.id },
        data: { markdown: fix.markdown, autosavedAt: new Date() },
      });
      await tx.contentCriticReport.update({
        where: { id: report.id },
        data: { status: "superseded" },
      });
    });
    const oldReport = await prisma.contentCriticReport.findUniqueOrThrow({ where: { id: report.id } });
    step("Автоисправление создало новую версию", true, fix.note);
    step("Предыдущий отчёт помечен superseded", oldReport.status === "superseded", oldReport.status);

    const rerun = await startCriticReview({
      articleId: article.id,
      projectId: project.id,
      mode: "full-review",
      force: false,
      createdBy: "e2e",
    });
    step("Повторная проверка создала новый отчёт", !rerun.existing && rerun.reportId !== report.id, rerun.reportId);

    const context = await getCmsAdapter(project.id);
    if (!context.ok) throw new Error(context.error);
    const draft = await context.adapter.createDraft({
      title: article.title,
      slug: article.slug,
      content: fix.markdown,
      excerpt: article.excerpt,
      status: "draft",
    });
    if (!draft.ok) throw new Error(draft.error);
    await prisma.publication.create({
      data: {
        projectId: project.id,
        articleId: article.id,
        provider: "wordpress",
        channel: "wordpress",
        mode: "draft",
        status: "draft",
        externalId: draft.data.id,
        externalSlug: draft.data.slug,
        externalUrl: draft.data.link,
        previewUrl: draft.data.previewUrl,
        remoteStatus: draft.data.status,
        testRunId: testRun.id,
      },
    });
    step("CMS draft создан", true, `CMS ID ${draft.data.id}`);
    step("Preview сохранён", Boolean(draft.data.previewUrl), draft.data.previewUrl ?? "нет");
    const stateResponse = await fetch(`${MOCK_BASE}/__state`, {
      headers: { Authorization: `Basic ${Buffer.from(`e2e:${PASSWORD}`).toString("base64")}` },
    });
    const state = (await stateResponse.json()) as { posts?: Array<{ id: number; status: string }> };
    step(
      "Publish не выполнялся",
      state.posts?.find((post) => String(post.id) === draft.data.id)?.status === "draft",
      "remote status=draft",
    );

    const currentBundle = await buildCriticInput(article.id, project.id, "full-review");
    step(
      "Fingerprint изменился после правки",
      Boolean(currentBundle && currentBundle.fingerprint !== report.inputFingerprint),
      currentBundle?.fingerprint.slice(0, 16) ?? "none",
    );
  } finally {
    const where = { testRunId: testRun.id };
    const cleanup = await prisma.$transaction(async (tx) => {
      const result = {
        criticReports: (await tx.contentCriticReport.deleteMany({ where })).count,
        publications: (await tx.publication.deleteMany({ where })).count,
        images: (await tx.imageAsset.deleteMany({ where })).count,
        articles: (await tx.article.deleteMany({ where })).count,
        sources: (await tx.source.deleteMany({ where })).count,
        briefs: (await tx.brief.deleteMany({ where })).count,
        topics: (await tx.topic.deleteMany({ where })).count,
        jobs: (await tx.job.deleteMany({ where })).count,
        directions: (await tx.direction.deleteMany({ where })).count,
        competitors: (await tx.competitor.deleteMany({ where })).count,
      };
      await tx.testRun.update({
        where: { id: testRun.id },
        data: { status: "cleaned", cleanedAt: new Date(), summaryJson: JSON.stringify(result) },
      });
      await tx.project.update({
        where: { id: project.id },
        data: { environment: previous.environment, activeTestRunId: null },
      });
      for (const setting of previous.settings) {
        await tx.setting.upsert({
          where: { projectId_key: { projectId: project.id, key: setting.key } },
          create: { projectId: project.id, key: setting.key, value: setting.value },
          update: { value: setting.value },
        });
      }
      const previousKeys = new Set(previous.settings.map((setting) => setting.key));
      for (const key of [
        "critic.enabled",
        "critic.required_full_review",
        "critic.auto_fix_enabled",
        "cms.provider",
        "cms.wordpress.base_url",
        "cms.wordpress.username",
        "cms.wordpress.app_password_env",
        "cms.publish_confirmation_required",
      ]) {
        if (!previousKeys.has(key)) {
          await tx.setting.deleteMany({ where: { projectId: project.id, key } });
        }
      }
      return result;
    });
    step(
      "Critic E2E очищен",
      true,
      `critic ${cleanup.criticReports}, публикации ${cleanup.publications}, статьи ${cleanup.articles}`,
    );
    mock.kill();
    await prisma.$disconnect().catch(() => null);
    if (mockError.trim()) console.error(mockError.trim().slice(0, 1000));
  }
}

main()
  .then(() => {
    console.log(JSON.stringify({ ok: steps.every((item) => item.ok), test: "critic-e2e", steps }, null, 2));
    process.exitCode = steps.every((item) => item.ok) ? 0 : 1;
  })
  .catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    console.log(
      JSON.stringify(
        {
          ok: false,
          test: "critic-e2e",
          steps,
          error: error instanceof Error ? error.message : String(error),
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  });
