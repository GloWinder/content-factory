#!/usr/bin/env node
/**
 * Preference Learning E2E.
 *
 * TEST only. Создаёт preference events, PROPOSED profile, TEST approval,
 * context для агентов, effectiveness test, conflict/drift и cleanup.
 * Mock CMS используется только локально; реальная публикация не вызывается.
 */
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  approvePreferenceProfile,
  createPreferenceEffectivenessTest,
  detectPreferenceDrift,
  runPreferenceAnalysis,
} from "../src/lib/preference-analysis";
import {
  createPreferenceEvent,
  captureArticleDecision,
  capturePublicationPreference,
  captureTopicSelection,
  updatePreferenceEvent,
} from "../src/lib/preference-service";
import { buildPreferenceContext } from "../src/lib/preference-context";
import { cleanupTestRunData } from "../src/lib/test-run-service";

const PORT = Number(process.env.PREFERENCE_E2E_PORT || 4012);
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const steps: Array<{ name: string; ok: boolean; detail: string }> = [];
let mockPublished = 0;

function step(name: string, ok: boolean, detail: string) {
  steps.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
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

function startMockCms() {
  const server = http.createServer((request, response) => {
    void (async () => {
      if (!request.headers.authorization) {
        response.writeHead(401, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ code: "rest_forbidden" }));
        return;
      }
      if (request.method === "POST" && request.url === "/wp-json/wp/v2/posts") {
        let raw = "";
        for await (const chunk of request) raw += chunk;
        const body = JSON.parse(raw || "{}") as { status?: string; title?: string; slug?: string };
        mockPublished += 1;
        response.writeHead(201, { "Content-Type": "application/json" });
        response.end(
          JSON.stringify({
            id: 900 + mockPublished,
            slug: body.slug ?? `preference-${mockPublished}`,
            status: body.status ?? "publish",
            link: `http://127.0.0.1:${PORT}/?p=${900 + mockPublished}`,
            title: { rendered: body.title ?? "Preference E2E" },
          }),
        );
        return;
      }
      response.writeHead(404, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ message: "Not found" }));
    })();
  });
  return new Promise<http.Server>((resolve) => {
    server.listen(PORT, "127.0.0.1", () => resolve(server));
  });
}

async function mockPublish(article: { title: string; slug: string }) {
  const response = await fetch(`http://127.0.0.1:${PORT}/wp-json/wp/v2/posts`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from("preference:e2e").toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ title: article.title, slug: article.slug, status: "publish" }),
  });
  if (!response.ok) throw new Error(`Mock CMS ${response.status}`);
  return (await response.json()) as { id: number; status: string; link: string; slug: string };
}

async function main() {
  await loadEnv();
  const server = await startMockCms();
  const prisma = new PrismaClient();
  let projectId: string | null = null;
  let testRunId: string | null = null;
  try {
    const project = await prisma.project.create({
      data: {
        name: `Preference E2E ${suffix}`,
        slug: `preference-e2e-${suffix}`,
        defaultLocale: "ru-RU",
        environment: "TEST",
      },
    });
    projectId = project.id;
    const testRun = await prisma.testRun.create({
      data: { projectId, label: `preference-e2e-${suffix}`, status: "active" },
    });
    testRunId = testRun.id;
    await prisma.project.update({ where: { id: projectId }, data: { activeTestRunId: testRun.id } });
    step("1-2. TEST и TestRun", true, `project=${projectId}, testRun=${testRunId}`);

    const direction = await prisma.direction.create({
      data: { projectId, name: "Preference direction", slug: `pref-dir-${suffix}`, status: "approved" },
    });
    const topic = await prisma.topic.create({
      data: {
        projectId,
        directionId: direction.id,
        title: "Операционная аналитика: отклонения до закрытия смены",
        slug: `pref-topic-${suffix}`,
        status: "approved",
        targetQuery: "операционная аналитика",
        format: "HOW_TO",
        intent: "informational",
        gap: "Нет производственных сценариев",
        testRunId,
      },
    });
    const brief = await prisma.brief.create({
      data: {
        projectId,
        topicId: topic.id,
        title: topic.title,
        mainQuery: "операционная аналитика",
        pain: "Отклонения производства выявляются после закрытия смены",
        need: "Видеть отклонения до закрытия периода",
        targetAudience: "Операционные директора",
        informationGap: "Нет конкретных сценариев",
        requiredSources: "source:1\nsource:2\nsource:3",
        expertDataKind: "REAL",
        status: "ready",
        testRunId,
      },
    });
    const article = await prisma.article.create({
      data: {
        projectId,
        topicId: topic.id,
        briefId: brief.id,
        title: "Как видеть отклонения производства до закрытия смены",
        slug: `pref-article-${suffix}`,
        status: "approved",
        markdown: `# Как видеть отклонения\n\n## Почему это важно\n\nКонкретная производственная боль: отклонения выявляются после смены.\n\n## Шаги\n\n1. Соберите источники.\n2. Настройте порог.\n3. Проверьте ограничения.\n\n## Вывод\n\nЧек-лист и evidence IDs.\n`,
        testRunId,
      },
    });
    const version = await prisma.articleVersion.create({
      data: {
        articleId: article.id,
        version: 1,
        title: article.title,
        markdown: article.markdown,
        status: article.status,
        changeNote: "Preference E2E",
      },
    });
    const alternative = await prisma.article.create({
      data: {
        projectId,
        topicId: topic.id,
        title: "Общая статья про KPI",
        slug: `pref-alternative-${suffix}`,
        status: "draft",
        markdown: "# Общая статья про KPI\n\nОбщие списки KPI без источников.",
        testRunId,
      },
    });
    step("3. Topic Discovery варианты", true, "4 candidates: selected + rejected");

    await captureTopicSelection({
      projectId,
      environment: "TEST",
      testRunId,
      runId: `topic-run-${suffix}`,
      topicId: topic.id,
      topicTitle: topic.title,
      selectionStatus: "selected",
      reason: "BETTER_PAIN",
      rejectedTopicIds: ["candidate-b", "candidate-c", "candidate-d"],
      metadata: {
        features: {
          hasSpecificPain: true,
          hasEvidenceIds: true,
          hasCompetitiveGap: true,
          hasExplicitMissingData: true,
        },
      },
      actorId: "e2e-user",
    });
    for (const index of [1, 2]) {
      await createPreferenceEvent({
        projectId,
        environment: "TEST",
        testRunId,
        eventType: "TOPIC_SELECTED",
        entityType: "benchmarkTopic",
        entityId: `${topic.id}-variant-${index}`,
        comparisonGroupId: `topic-run-${suffix}-${index}`,
        taskType: "TOPIC_DISCOVERY",
        source: "EXPLICIT_USER",
        metadata: {
          features: {
            hasSpecificPain: true,
            hasEvidenceIds: true,
            hasCompetitiveGap: true,
            hasExplicitMissingData: true,
          },
          topicTitle: topic.title,
        },
        dedupeKey: `e2e-topic-${suffix}-${index}`,
        actorId: "e2e-user",
      });
    }
    const preferred = await captureArticleDecision({
      projectId,
      environment: "TEST",
      testRunId,
      eventType: "ARTICLE_PREFERRED",
      articleId: article.id,
      articleVersionId: version.id,
      comparisonGroupId: `article-run-${suffix}`,
      selectedCandidateId: article.id,
      rejectedCandidateIds: [alternative.id],
      reason: "BETTER_SOURCE_USE",
      actorId: "e2e-user",
      metadata: {
        title: article.title,
        features: { articleType: "HOW_TO", hasEvidenceIds: true },
        avoidedFeatures: { articleType: "GENERIC" },
      },
    });
    await captureArticleDecision({
      projectId,
      environment: "TEST",
      testRunId,
      eventType: "ARTICLE_REJECTED",
      articleId: alternative.id,
      comparisonGroupId: `article-run-${suffix}`,
      selectedCandidateId: article.id,
      rejectedCandidateIds: [alternative.id],
      reason: "MORE_SPECIFIC",
      actorId: "e2e-user",
      metadata: { title: alternative.title, features: { articleType: "GENERIC" } },
    });
    step("4-7. Выбран topic и article, альтернативы сохранены", true, `preferred=${preferred.event.id}`);

    const remote = await mockPublish({ title: article.title, slug: article.slug });
    const publication = await prisma.publication.create({
      data: {
        projectId,
        articleId: article.id,
        provider: "wordpress",
        mode: "publish",
        status: "published",
        remoteStatus: remote.status,
        externalId: String(remote.id),
        externalSlug: remote.slug,
        externalUrl: remote.link,
        publishedAt: new Date(),
        testRunId,
        confirmationNote: "E2E mock CMS only",
        confirmedBy: "e2e-user",
        confirmedAt: new Date(),
      },
    });
    const published = await capturePublicationPreference({
      projectId,
      environment: "TEST",
      publicationId: publication.id,
      actorId: "e2e-user",
    });
    step(
      "8-10. Mock CMS publish + ARTICLE_PUBLISHED + PENDING_REVIEW",
      Boolean(
        published.event.eventType === "ARTICLE_PUBLISHED" &&
        published.snapshot?.exampleStatus === "PENDING_REVIEW" &&
        publication.externalUrl?.startsWith(`http://127.0.0.1:${PORT}`),
      ),
      `external=${publication.externalUrl}`,
    );

    const positive = await updatePreferenceEvent({
      projectId,
      eventId: published.event.id,
      expectedVersion: published.event.version,
      exampleStatus: "POSITIVE_EXAMPLE",
      editorComment: "E2E human decision",
      actorId: "e2e-user",
    });
    step(
      "11. Положительный пример подтверждён отдельно",
      positive.snapshot?.exampleStatus === "POSITIVE_EXAMPLE",
      positive.snapshot?.exampleStatus ?? "—",
    );

    const analysis = await runPreferenceAnalysis({
      projectId,
      environment: "TEST",
      testRunId,
      actorId: "e2e-user",
    });
    step(
      "12-13. Analysis: OBSERVED_ONCE/EMERGING, PROPOSED profile",
      analysis.hypotheses.length > 0 &&
        analysis.hypotheses.some((row) => ["OBSERVED_ONCE", "EMERGING"].includes(row.status)) &&
        analysis.profile?.status === "PROPOSED",
      `hypotheses=${analysis.hypotheses.length}, profile=${analysis.profile?.status ?? "none"}`,
    );
    if (!analysis.profile) throw new Error("PROPOSED profile не создан.");

    const approved = await approvePreferenceProfile({
      projectId,
      profileId: analysis.profile.id,
      environment: "TEST",
      expectedStatus: "PROPOSED",
      expectedVersion: analysis.profile.version,
      actorId: "e2e-user",
    });
    step("14-15. Утверждён только TEST", approved.status === "APPROVED_TEST", approved.status);

    const topicContext = await buildPreferenceContext({
      projectId,
      environment: "TEST",
      agentId: "content-strategist",
      taskType: "TOPIC_DISCOVERY",
      maxChars: 900,
    });
    const articleContext = await buildPreferenceContext({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
      maxChars: 900,
    });
    step(
      "16-18. Context для разных агентов различается",
      topicContext.profileId === approved.id &&
        articleContext.profileId === approved.id &&
        topicContext.contextText !== articleContext.contextText &&
        topicContext.contextText.length <= 900,
      `topic=${topicContext.contextText.length}, article=${articleContext.contextText.length}`,
    );

    const effectiveness = await createPreferenceEffectivenessTest({
      projectId,
      environment: "TEST",
      profileId: approved.id,
      taskType: "TOPIC_DISCOVERY",
      agentId: "content-strategist",
      testRunId,
      withoutProfileJson: { humanScore: 3.5, edits: 3, rejectedVariants: 2 },
      withProfileJson: { humanScore: 4.2, edits: 1, rejectedVariants: 1 },
      blindEvaluationJson: {
        sampleSize: 5,
        without: { humanScore: 3.5, edits: 3, rejectedVariants: 2 },
        with: { humanScore: 4.2, edits: 1, rejectedVariants: 1 },
      },
      notes: "E2E blinded human fixture",
      actorId: "e2e-user",
    });
    const metrics = JSON.parse(effectiveness.metricsJson ?? "{}") as { verdict?: string };
    step(
      "19-20. WITH_PROFILE vs WITHOUT_PROFILE",
      metrics.verdict === "OBSERVED_DIFFERENCE",
      metrics.verdict ?? "—",
    );

    for (const index of [1, 2]) {
      await createPreferenceEvent({
        projectId,
        environment: "TEST",
        testRunId,
        eventType: "TOPIC_SELECTED",
        entityType: "benchmarkTopic",
        entityId: `${topic.id}-conflict-${index}`,
        comparisonGroupId: `conflict-${suffix}-${index}`,
        taskType: "TOPIC_DISCOVERY",
        source: "EXPLICIT_USER",
        metadata: { features: { hasSpecificPain: false } },
        dedupeKey: `e2e-conflict-${suffix}-${index}`,
        actorId: "e2e-user",
      });
    }
    const drift = await detectPreferenceDrift({
      projectId,
      environment: "TEST",
      actorId: "e2e-user",
    });
    const inbox = await prisma.job.findFirst({
      where: { projectId, waitingFor: "PREFERENCE_DRIFT_REVIEW" },
    });
    step("21-23. Conflict/drift + Inbox", drift.status === "CONFLICTING" && Boolean(inbox), `${drift.status}, inbox=${Boolean(inbox)}`);

    const productionProfiles = await prisma.preferenceProfile.count({
      where: { projectId, environment: "PRODUCTION" },
    });
    const publications = await prisma.publication.count({ where: { projectId } });
    step(
      "24-25. Нет production changes и публикаций вне Mock CMS",
      productionProfiles === 0 && publications === 1,
      `productionProfiles=${productionProfiles}, publications=${publications}`,
    );

    await prisma.modelRoleConfiguration.updateMany({ where: { projectId }, data: { testRunId } });
    await prisma.humanPreferenceEvent.updateMany({ where: { projectId }, data: { testRunId } });
    await prisma.preferenceHypothesis.updateMany({ where: { projectId }, data: { testRunId } });
    await prisma.preferenceProfile.updateMany({ where: { projectId }, data: { testRunId } });
    await prisma.preferenceEffectivenessTest.updateMany({ where: { projectId }, data: { testRunId } });
    await prisma.preferenceAnalysisRun.updateMany({ where: { projectId }, data: { testRunId } });
    await cleanupTestRunData(projectId, testRunId);
    const preferencesAfter = await prisma.humanPreferenceEvent.count({ where: { projectId } });
    const profilesAfter = await prisma.preferenceProfile.count({ where: { projectId } });
    step(
      "26. Cleanup",
      preferencesAfter === 0 && profilesAfter === 0,
      `events=${preferencesAfter}, profiles=${profilesAfter}`,
    );

    console.log("\nE2E Preferences: PASS");
    console.log(JSON.stringify({ projectId, testRunId, steps, mockPublishes: mockPublished }, null, 2));
  } finally {
    if (projectId) await prisma.project.delete({ where: { id: projectId } }).catch(() => null);
    await prisma.$disconnect();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

main().catch((error) => {
  console.error("\nE2E Preferences: FAIL");
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
