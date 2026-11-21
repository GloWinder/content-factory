#!/usr/bin/env node
/**
 * Безопасный E2E-тест контент-завода.
 *
 * Что проверяет:
 * - Environment=TEST и активный testRunId;
 * - создание направления, темы, ТЗ, статьи, изображения и публикации;
 * - article readiness и productionReady;
 * - создание draft в штатном mock CMS;
 * - сохранение preview-ссылки и remote status=draft;
 * - отсутствие публикации (publish не вызывается);
 * - очистку всех сущностей по testRunId.
 *
 * Запуск: npm run test:e2e:safe
 * Секреты не печатаются. Реальный CMS не вызывается.
 */
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { getCmsAdapter } from "../src/lib/cms/index";
import { evaluateArticleReadiness } from "../src/lib/readiness";

const MOCK_PORT = Number(process.env.MOCK_WORDPRESS_PORT || 3999);
const MOCK_BASE = `http://localhost:${MOCK_PORT}`;
const TEST_PASSWORD = "test-app-password";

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

async function waitForMock() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`${MOCK_BASE}/wp-json/wp/v2/users/me`, {
        headers: { Authorization: `Basic ${Buffer.from(`e2e:${TEST_PASSWORD}`).toString("base64")}` },
      });
      if (response.ok) return;
    } catch {
      // сервер ещё стартует
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Mock CMS не запустился за 10 секунд.");
}

async function main() {
  await loadEnv();
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL не задан.");

  const prisma = new PrismaClient();
  const project = await prisma.project.findFirst({ orderBy: { createdAt: "asc" } });
  if (!project) throw new Error("Проект не найден.");

  const previous = {
    environment: project.environment,
    activeTestRunId: project.activeTestRunId,
    settings: await prisma.setting.findMany({
      where: {
        projectId: project.id,
        key: {
          in: [
            "cms.provider",
            "cms.wordpress.base_url",
            "cms.wordpress.username",
            "cms.wordpress.app_password_env",
            "cms.publish_confirmation_required",
          ],
        },
      },
      select: { key: true, value: true },
    }),
  };

  if (previous.activeTestRunId) {
    throw new Error(`Уже активен testRunId=${previous.activeTestRunId}. Завершите его перед E2E.`);
  }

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
    data: { projectId: project.id, label: "safe-e2e", status: "active" },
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
    process.env.WORDPRESS_APP_PASSWORD = TEST_PASSWORD;

    const direction = await prisma.direction.create({
      data: {
        projectId: project.id,
        name: `E2E направление ${testRun.id}`,
        slug: `e2e-direction-${testRun.id}`,
        status: "approved",
        testRunId: testRun.id,
      },
    });
    const topic = await prisma.topic.create({
      data: {
        projectId: project.id,
        directionId: direction.id,
        title: `E2E тема ${testRun.id}`,
        slug: `e2e-topic-${testRun.id}`,
        status: "approved",
        angle: "Проверка безопасного сквозного маршрута.",
        targetQuery: "e2e safe test",
        testRunId: testRun.id,
      },
    });
    const brief = await prisma.brief.create({
      data: {
        projectId: project.id,
        topicId: topic.id,
        title: topic.title,
        mainQuery: topic.targetQuery,
        h1: topic.title,
        outline: "1. Контекст\n2. Решение\n3. Проверка",
        expertDataKind: "TEST",
        status: "ready",
        testRunId: testRun.id,
      },
    });
    const article = await prisma.article.create({
      data: {
        projectId: project.id,
        topicId: topic.id,
        briefId: brief.id,
        title: `E2E статья ${testRun.id}`,
        slug: `e2e-article-${testRun.id}`,
        status: "approved",
        markdown: `# ${topic.title}\n\nЭто безопасный E2E-материал. Публикация не выполняется. Мы проверяем только создание черновика, readiness и очистку тестового прогона.\n\n## Проверка\n\nТекст достаточной длины для readiness и создания draft. Здесь нет вымышленных фактов о клиентах, нет обещаний результата и нет призывов к публикации. Материал существует только внутри тестового контура и будет удалён после завершения безопасного E2E-сценария.`,
        excerpt: "Безопасный E2E-материал",
        seoTitle: "E2E safe article",
        seoDescription: "Проверка контент-завода без публикации.",
        testRunId: testRun.id,
      },
    });
    const image = await prisma.imageAsset.create({
      data: {
        projectId: project.id,
        articleId: article.id,
        title: `E2E test placeholder ${testRun.id}`,
        purpose: "cover",
        status: "approved",
        sourceType: "TEST_PLACEHOLDER",
        productionReady: false,
        provider: "upload",
        filePath: "test/e2e-placeholder.png",
        previewUrl: "/test/e2e-placeholder.png",
        testRunId: testRun.id,
      },
    });
    step("Контент создан", true, `direction/topic/brief/article/image`);

    const articleReadiness = evaluateArticleReadiness({
      environment: "TEST",
      article,
      briefReady: true,
      hasBrief: true,
      expertDataKind: brief.expertDataKind,
      openComments: 0,
      images: [image],
    });
    step(
      "Article readiness рассчитан",
      articleReadiness.ok,
      `READY, productionReady=${articleReadiness.productionReady}`,
    );
    step(
      "Тестовые данные не productionReady",
      !articleReadiness.productionReady,
      "expert=TEST, image=TEST_PLACEHOLDER",
    );

    const context = await getCmsAdapter(project.id);
    if (!context.ok) throw new Error(context.error);
    const connection = await context.adapter.testConnection();
    step("CMS connection", connection.ok, connection.ok ? connection.data.name : connection.error);

    const draft = await context.adapter.createDraft({
      title: article.title,
      slug: article.slug,
      content: article.markdown,
      excerpt: article.excerpt,
      status: "draft",
    });
    if (!draft.ok) throw new Error(draft.error);
    step("Draft создан", true, `CMS ID ${draft.data.id}`);

    const publication = await prisma.publication.create({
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
    step(
      "Preview и remote status сохранены",
      Boolean(publication.previewUrl) && publication.remoteStatus === "draft",
      publication.previewUrl ?? "нет preview",
    );

    const stateResponse = await fetch(`${MOCK_BASE}/__state`, {
      headers: { Authorization: `Basic ${Buffer.from(`e2e:${TEST_PASSWORD}`).toString("base64")}` },
    });
    const state = (await stateResponse.json()) as {
      posts?: Array<{ id: number; status: string }>;
    };
    const remotePost = state.posts?.find((post) => String(post.id) === draft.data.id);
    step(
      "Публикация не выполнялась",
      remotePost?.status === "draft",
      `remote status=${remotePost?.status ?? "not found"}`,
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
        claims: (await tx.claim.deleteMany({ where })).count,
        briefs: (await tx.brief.deleteMany({ where })).count,
        topics: (await tx.topic.deleteMany({ where })).count,
        directions: (await tx.direction.deleteMany({ where })).count,
        competitors: (await tx.competitor.deleteMany({ where })).count,
      };
      await tx.testRun.update({
        where: { id: testRun.id },
        data: { status: "cleaned", cleanedAt: new Date(), summaryJson: JSON.stringify(result) },
      });
      await tx.project.update({
        where: { id: project.id },
        data: {
          environment: previous.environment,
          activeTestRunId: null,
        },
      });
      for (const setting of previous.settings) {
        await tx.setting.upsert({
          where: { projectId_key: { projectId: project.id, key: setting.key } },
          create: { projectId: project.id, key: setting.key, value: setting.value },
          update: { value: setting.value },
        });
      }
      const previousKeys = new Set(previous.settings.map((setting) => setting.key));
      const testCmsKeys = [
        "cms.provider",
        "cms.wordpress.base_url",
        "cms.wordpress.username",
        "cms.wordpress.app_password_env",
        "cms.publish_confirmation_required",
      ];
      for (const key of testCmsKeys) {
        if (!previousKeys.has(key)) {
          await tx.setting.deleteMany({ where: { projectId: project.id, key } });
        }
      }
      return result;
    });
    step(
      "E2E-run очищен",
      true,
      `публикации ${cleanup.publications}, изображения ${cleanup.images}, статьи ${cleanup.articles}, ТЗ ${cleanup.briefs}, темы ${cleanup.topics}, направления ${cleanup.directions}`,
    );
    mock.kill();
    await prisma.$disconnect().catch(() => null);
    if (mockError.trim()) console.error(mockError.trim().slice(0, 1000));
  }
}

main()
  .then(() => {
    const failed = steps.filter((item) => !item.ok);
    console.log(
      JSON.stringify(
        { ok: failed.length === 0, test: "safe-e2e", steps, at: new Date().toISOString() },
        null,
        2,
      ),
    );
    process.exitCode = failed.length === 0 ? 0 : 1;
  })
  .catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    console.log(
      JSON.stringify(
        { ok: false, test: "safe-e2e", steps, error: error instanceof Error ? error.message : String(error) },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  });
