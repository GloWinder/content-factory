import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import {
  approvePreferenceProfile,
  approvalConfirmation,
  createPreferenceEffectivenessTest,
  detectPreferenceDrift,
  rejectPreferenceProfile,
  rollbackPreferenceProfile,
  runPreferenceAnalysis,
} from "@/lib/preference-analysis";
import {
  captureArticleDecision,
  capturePublicationPreference,
  captureTopicSelection,
  createPreferenceEvent,
  updatePreferenceEvent,
} from "@/lib/preference-service";
import { buildPreferenceContext } from "@/lib/preference-context";
import { snapshotRoutingForJob } from "@/lib/model-routing-admin";
import { cleanupTestRunData } from "@/lib/test-run-service";
import { normalizeModelEnvironment } from "@/lib/model-routing-service";

let prisma: PrismaClient;
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const projectIds: string[] = [];

type Fixture = Awaited<ReturnType<typeof createFixture>>;

async function createFixture(label: string) {
  const project = await prisma.project.create({
    data: {
      name: `Preference ${label} ${suffix}`,
      slug: `preference-${label}-${suffix}-${Math.random().toString(16).slice(2, 6)}`,
      defaultLocale: "ru-RU",
      environment: "TEST",
    },
  });
  projectIds.push(project.id);
  const testRun = await prisma.testRun.create({
    data: { projectId: project.id, label: `preference-${label}`, status: "active" },
  });
  await prisma.project.update({ where: { id: project.id }, data: { activeTestRunId: testRun.id } });
  const direction = await prisma.direction.create({
    data: { projectId: project.id, name: `Direction ${label}`, slug: `dir-${label}-${suffix}`, status: "approved" },
  });
  const topic = await prisma.topic.create({
    data: {
      projectId: project.id,
      directionId: direction.id,
      title: "Операционная аналитика на производстве",
      slug: `topic-${label}-${suffix}`,
      status: "approved",
      targetQuery: "операционная аналитика",
      format: "HOW_TO",
      intent: "informational",
      gap: "Нет конкретных производственных сценариев",
      testRunId: testRun.id,
    },
  });
  const brief = await prisma.brief.create({
    data: {
      projectId: project.id,
      topicId: topic.id,
      title: topic.title,
      mainQuery: "операционная аналитика",
      pain: "Отклонения производства выявляются после закрытия смены",
      need: "Видеть отклонения по KPI до закрытия периода",
      targetAudience: "Операционные директора",
      informationGap: "Нет конкретных сценариев",
      requiredSources: "source:1\nsource:2\nsource:3",
      expertDataKind: "REAL",
      status: "ready",
      testRunId: testRun.id,
    },
  });
  const article = await prisma.article.create({
    data: {
      projectId: project.id,
      topicId: topic.id,
      briefId: brief.id,
      title: "Как видеть отклонения производства до закрытия смены",
      slug: `article-${label}-${suffix}`,
      status: "approved",
      markdown: `# Как видеть отклонения\n\n## Почему это важно\n\nКонкретная боль: отклонения выявляются поздно.\n\n## Шаги\n\n1. Соберите источники.\n2. Настройте порог.\n3. Проверьте ограничения.\n\n## Вывод\n\nЧек-лист и источники.\n`,
      testRunId: testRun.id,
    },
  });
  const version = await prisma.articleVersion.create({
    data: {
      articleId: article.id,
      version: 1,
      title: article.title,
      markdown: article.markdown,
      status: article.status,
      changeNote: "Initial",
    },
  });
  const publication = await prisma.publication.create({
    data: {
      projectId: project.id,
      articleId: article.id,
      provider: "wordpress",
      mode: "draft",
      status: "draft",
      externalId: `mock-${label}`,
      remoteStatus: "draft",
      testRunId: testRun.id,
    },
  });
  return { project, testRun, direction, topic, brief, article, version, publication };
}

async function createProfile(input: {
  fixture: Fixture;
  environment: string;
  status: string;
  version: number;
  taskType?: string | null;
  rules?: Array<Record<string, unknown>>;
  examples?: unknown[];
  counterExamples?: unknown[];
}) {
  const env = input.environment;
  return prisma.preferenceProfile.create({
    data: {
      projectId: input.fixture.project.id,
      environment: env,
      version: input.version,
      status: input.status,
      scope: input.taskType ? "TASK_TYPE" : "PROJECT",
      scopeValue: input.taskType ?? null,
      taskType: input.taskType ?? null,
      profile: JSON.stringify(
        input.rules ?? [
          {
            feature: "hasSpecificPain",
            preferredValue: "true",
            avoidedValue: "false",
            rule: "Для TOPIC_DISCOVERY пользователь предпочитает конкретную боль.",
            taskType: input.taskType ?? null,
            scope: "TASK_TYPE",
          },
        ],
      ),
      positiveRules: JSON.stringify(["Use concrete pain and evidence IDs."]),
      negativeRules: JSON.stringify(["Avoid generic titles."]),
      examples: JSON.stringify(input.examples ?? []),
      counterExamples: JSON.stringify(input.counterExamples ?? []),
      evidenceSummary: JSON.stringify({ sampleSize: 1 }),
      testRunId: input.fixture.testRun.id,
      approvedBy: input.status.startsWith("APPROVED") ? "test" : null,
      approvedAt: input.status.startsWith("APPROVED") ? new Date() : null,
    },
  });
}

beforeAll(async () => {
  process.loadEnvFile();
  const { PrismaClient: Client } = await import("@prisma/client");
  prisma = new Client();
});

afterAll(async () => {
  for (const id of projectIds) {
    await prisma.project.delete({ where: { id } }).catch(() => null);
  }
  await prisma.$disconnect();
});

describe("preference learning integration", () => {
  it("1-3. TOPIC_SELECTED и сравнительный ARTICLE_PREFERRED сохраняют выбранное и отклонённые", async () => {
    const fixture = await createFixture("events");
    const topicEvent = await captureTopicSelection({
      projectId: fixture.project.id,
      environment: "TEST",
      testRunId: fixture.testRun.id,
      runId: "run-1",
      topicId: fixture.topic.id,
      topicTitle: fixture.topic.title,
      selectionStatus: "selected",
      rejectedTopicIds: ["other-1", "other-2"],
      metadata: { features: { hasSpecificPain: true } },
    });
    expect(topicEvent.event.eventType).toBe("TOPIC_SELECTED");
    expect(topicEvent.rejectedCandidateIds).toEqual(["other-1", "other-2"]);
    const preferred = await captureArticleDecision({
      projectId: fixture.project.id,
      environment: "TEST",
      testRunId: fixture.testRun.id,
      eventType: "ARTICLE_PREFERRED",
      articleId: fixture.article.id,
      articleVersionId: fixture.version.id,
      comparisonGroupId: "comparison-1",
      selectedCandidateId: "A",
      rejectedCandidateIds: ["B", "C"],
      reason: "BETTER_SOURCE_USE",
      metadata: { features: { hasEvidenceIds: true }, avoidedFeatures: { hasEvidenceIds: false } },
    });
    expect(preferred.snapshot?.fullTextHash).toHaveLength(64);
    expect(preferred.snapshot?.articleVersionId).toBe(fixture.version.id);
    expect(preferred.rejectedCandidateIds).toEqual(["B", "C"]);
  });

  it("4-5. публикация создаёт ARTICLE_PUBLISHED, но пример остаётся PENDING_REVIEW до отдельного решения", async () => {
    const fixture = await createFixture("published");
    const event = await capturePublicationPreference({
      projectId: fixture.project.id,
      environment: "TEST",
      publicationId: fixture.publication.id,
    });
    expect(event.event.eventType).toBe("ARTICLE_PUBLISHED");
    expect(event.snapshot?.exampleStatus).toBe("PENDING_REVIEW");
    const positive = await updatePreferenceEvent({
      projectId: fixture.project.id,
      eventId: event.event.id,
      expectedVersion: event.event.version,
      exampleStatus: "POSITIVE_EXAMPLE",
      actorId: "test",
    });
    expect(positive.snapshot?.exampleStatus).toBe("POSITIVE_EXAMPLE");
  });

  it("6. одно событие даёт OBSERVED_ONCE, а не CONSISTENT", async () => {
    const fixture = await createFixture("one-event");
    await createPreferenceEvent({
      projectId: fixture.project.id,
      environment: "TEST",
      testRunId: fixture.testRun.id,
      eventType: "TOPIC_SELECTED",
      entityType: "benchmarkTopic",
      entityId: fixture.topic.id,
      taskType: "TOPIC_DISCOVERY",
      metadata: { features: { hasSpecificPain: true } },
      source: "EXPLICIT_USER",
      dedupeKey: `one-event-${suffix}`,
    });
    const result = await runPreferenceAnalysis({
      projectId: fixture.project.id,
      environment: "TEST",
      testRunId: fixture.testRun.id,
    });
    expect(result.hypotheses.length).toBeGreaterThan(0);
    expect(result.hypotheses.every((row) => row.status === "OBSERVED_ONCE")).toBe(true);
    expect(result.hypotheses.some((row) => row.status === "CONSISTENT")).toBe(false);
    expect(result.profile?.status).toBe("PROPOSED");
  });

  it("7. противоречивые события создают CONFLICTING", async () => {
    const fixture = await createFixture("conflict");
    for (const [index, value] of [true, false, false].entries()) {
      await createPreferenceEvent({
        projectId: fixture.project.id,
        environment: "TEST",
        testRunId: fixture.testRun.id,
        eventType: "TOPIC_SELECTED",
        entityType: "benchmarkTopic",
        entityId: `${fixture.topic.id}-${index}`,
        taskType: "TOPIC_DISCOVERY",
        metadata: { features: { hasSpecificPain: value } },
        source: "EXPLICIT_USER",
        dedupeKey: `conflict-${suffix}-${index}`,
      });
    }
    const result = await runPreferenceAnalysis({
      projectId: fixture.project.id,
      environment: "TEST",
      testRunId: fixture.testRun.id,
    });
    expect(result.hypotheses.some((row) => row.status === "CONFLICTING")).toBe(true);
    const inbox = await prisma.job.findFirst({
      where: { projectId: fixture.project.id, waitingFor: "PREFERENCE_CONFLICT_REVIEW" },
    });
    expect(inbox).toBeTruthy();
  });

  it("8-9. утверждённый профиль версионируется, новая версия supersedes старую", async () => {
    const fixture = await createFixture("approve");
    const profile = await createProfile({
      fixture,
      environment: "TEST",
      status: "PROPOSED",
      version: 1,
      taskType: "TOPIC_DISCOVERY",
    });
    const approved = await approvePreferenceProfile({
      projectId: fixture.project.id,
      profileId: profile.id,
      environment: "TEST",
      expectedStatus: "PROPOSED",
      expectedVersion: 1,
      actorId: "test",
    });
    expect(approved.status).toBe("APPROVED_TEST");
    const next = await createProfile({
      fixture,
      environment: "TEST",
      status: "PROPOSED",
      version: 2,
      taskType: "TOPIC_DISCOVERY",
    });
    await approvePreferenceProfile({
      projectId: fixture.project.id,
      profileId: next.id,
      environment: "TEST",
      expectedStatus: "PROPOSED",
      actorId: "test",
    });
    const previous = await prisma.preferenceProfile.findUniqueOrThrow({ where: { id: profile.id } });
    expect(previous.status).toBe("SUPERSEDED");
  });

  it("10. PRODUCTION требует confirmation phrase", async () => {
    const fixture = await createFixture("production");
    const profile = await createProfile({
      fixture,
      environment: "PRODUCTION",
      status: "PROPOSED",
      version: 1,
      taskType: "TOPIC_DISCOVERY",
    });
    await expect(
      approvePreferenceProfile({
        projectId: fixture.project.id,
        profileId: profile.id,
        environment: "PRODUCTION",
        confirmation: "APPROVE PREFERENCE PROFILE",
      }),
    ).rejects.toMatchObject({ code: "PRODUCTION_CONFIRMATION_REQUIRED" });
    const approved = await approvePreferenceProfile({
      projectId: fixture.project.id,
      profileId: profile.id,
      environment: "PRODUCTION",
      confirmation: approvalConfirmation(profile.id, profile.version),
      actorId: "test",
    });
    expect(approved.status).toBe("APPROVED_PRODUCTION");
  });

  it("11-12, 17. context релевантен, ограничен и передаёт counterexamples", async () => {
    const fixture = await createFixture("context");
    await createProfile({
      fixture,
      environment: "TEST",
      status: "APPROVED_TEST",
      version: 1,
      taskType: "TOPIC_DISCOVERY",
      rules: [
        {
          feature: "hasSpecificPain",
          preferredValue: "true",
          avoidedValue: "false",
          rule: "Для TOPIC_DISCOVERY использовать конкретную боль и evidence IDs.",
          taskType: "TOPIC_DISCOVERY",
        },
        {
          feature: "articleType",
          preferredValue: "HOW_TO",
          avoidedValue: "GENERIC",
          rule: "Для ARTICLE_WRITING использовать пошаговую структуру.",
          taskType: "ARTICLE_WRITING",
        },
      ],
      examples: [{ title: "Positive", reason: "BETTER_SOURCE_USE" }],
      counterExamples: [{ title: "Negative", reason: "MORE_FLUFF" }],
    });
    const topicContext = await buildPreferenceContext({
      projectId: fixture.project.id,
      environment: "TEST",
      agentId: "content-strategist",
      taskType: "TOPIC_DISCOVERY",
      maxChars: 700,
    });
    const articleContext = await buildPreferenceContext({
      projectId: fixture.project.id,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
      maxChars: 700,
    });
    expect(topicContext.contextText).toContain("конкретную боль");
    expect(topicContext.contextText).not.toContain("пошаговую структуру");
    expect(articleContext.contextText).toContain("пошаговую структуру");
    expect(topicContext.contextText.length).toBeLessThanOrEqual(700);
    expect(topicContext.counterExamples.length).toBe(1);
    expect(topicContext.constraints.join(" ")).toContain("fact-check");
    expect(topicContext.constraints.join(" ")).toContain("severity");
  });

  it("13-14. Job сохраняет profile version и context hash; изменение профиля не меняет Job", async () => {
    const fixture = await createFixture("job-snapshot");
    const profile = await createProfile({
      fixture,
      environment: "TEST",
      status: "APPROVED_TEST",
      version: 1,
      taskType: "ARTICLE_WRITING",
      rules: [
        { feature: "articleType", preferredValue: "HOW_TO", rule: "Использовать пошаговую структуру.", taskType: "ARTICLE_WRITING" },
      ],
    });
    const { job } = await snapshotRoutingForJob({
      projectId: fixture.project.id,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
      type: "preference-e2e",
      title: "Preference snapshot",
      testRunId: fixture.testRun.id,
    });
    expect(job.preferenceProfileVersion).toBe(1);
    expect(job.preferenceContextHash).toBeTruthy();
    const snapshot = job.routingSnapshotJson;
    const next = await createProfile({
      fixture,
      environment: "TEST",
      status: "PROPOSED",
      version: 2,
      taskType: "ARTICLE_WRITING",
    });
    await approvePreferenceProfile({
      projectId: fixture.project.id,
      profileId: next.id,
      environment: "TEST",
      expectedStatus: "PROPOSED",
      actorId: "test",
    });
    const unchanged = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(unchanged.routingSnapshotJson).toBe(snapshot);
    expect(profile.id).not.toBe(next.id);
  });

  it("18. исключённое событие не участвует в анализе", async () => {
    const fixture = await createFixture("excluded");
    const event = await createPreferenceEvent({
      projectId: fixture.project.id,
      environment: "TEST",
      testRunId: fixture.testRun.id,
      eventType: "TOPIC_SELECTED",
      entityType: "benchmarkTopic",
      entityId: fixture.topic.id,
      taskType: "TOPIC_DISCOVERY",
      metadata: { features: { hasSpecificPain: true } },
      source: "EXPLICIT_USER",
      dedupeKey: `excluded-${suffix}`,
    });
    await updatePreferenceEvent({
      projectId: fixture.project.id,
      eventId: event.event.id,
      expectedVersion: event.event.version,
      learningExcluded: true,
      actorId: "test",
    });
    const result = await runPreferenceAnalysis({
      projectId: fixture.project.id,
      environment: "TEST",
      testRunId: fixture.testRun.id,
    });
    expect(result.status).toBe("INSUFFICIENT_DATA");
    expect(result.hypotheses).toHaveLength(0);
  });

  it("19. TEST и PRODUCTION профили разделены", async () => {
    const fixture = await createFixture("env-separation");
    await createProfile({
      fixture,
      environment: "PRODUCTION",
      status: "APPROVED_PRODUCTION",
      version: 1,
      taskType: "TOPIC_DISCOVERY",
    });
    const context = await buildPreferenceContext({
      projectId: fixture.project.id,
      environment: "TEST",
      agentId: "content-strategist",
      taskType: "TOPIC_DISCOVERY",
    });
    expect(context.profileId).toBeNull();
    expect(normalizeModelEnvironment("PRODUCTION")).toBe("PRODUCTION");
  });

  it("20. TestRun cleanup удаляет только тестовые preference-события", async () => {
    const fixture = await createFixture("cleanup");
    const permanent = await createPreferenceEvent({
      projectId: fixture.project.id,
      environment: "TEST",
      eventType: "ROUTING_ACCEPTED",
      entityType: "modelRoutingRule",
      entityId: fixture.topic.id,
      taskType: "TOPIC_DISCOVERY",
      source: "EXPLICIT_USER",
      reason: "BETTER_TASK_FIT",
      dedupeKey: `permanent-${suffix}`,
      createSnapshot: false,
    });
    const testEvent = await createPreferenceEvent({
      projectId: fixture.project.id,
      environment: "TEST",
      testRunId: fixture.testRun.id,
      eventType: "TOPIC_SELECTED",
      entityType: "benchmarkTopic",
      entityId: fixture.topic.id,
      taskType: "TOPIC_DISCOVERY",
      source: "EXPLICIT_USER",
      dedupeKey: `test-${suffix}`,
      createSnapshot: false,
    });
    await cleanupTestRunData(fixture.project.id, fixture.testRun.id);
    expect(await prisma.humanPreferenceEvent.findUnique({ where: { id: permanent.event.id } })).toBeTruthy();
    expect(await prisma.humanPreferenceEvent.findUnique({ where: { id: testEvent.event.id } })).toBeNull();
  });

  it("21. drift создаёт Inbox item и не переписывает профиль", async () => {
    const fixture = await createFixture("drift");
    const profile = await createProfile({
      fixture,
      environment: "TEST",
      status: "APPROVED_TEST",
      version: 1,
      taskType: "TOPIC_DISCOVERY",
      rules: [
        {
          feature: "hasSpecificPain",
          preferredValue: "true",
          avoidedValue: "false",
          rule: "Для TOPIC_DISCOVERY использовать конкретную боль.",
          taskType: "TOPIC_DISCOVERY",
        },
      ],
    });
    for (const [index, value] of [false, false].entries()) {
      await createPreferenceEvent({
        projectId: fixture.project.id,
        environment: "TEST",
        testRunId: fixture.testRun.id,
        eventType: "TOPIC_SELECTED",
        entityType: "benchmarkTopic",
        entityId: `${fixture.topic.id}-drift-${index}`,
        taskType: "TOPIC_DISCOVERY",
        metadata: { features: { hasSpecificPain: value } },
        source: "EXPLICIT_USER",
        dedupeKey: `drift-${suffix}-${index}`,
      });
    }
    const drift = await detectPreferenceDrift({
      projectId: fixture.project.id,
      environment: "TEST",
      actorId: "test",
    });
    expect(drift.status).toBe("CONFLICTING");
    const updated = await prisma.preferenceProfile.findUniqueOrThrow({ where: { id: profile.id } });
    expect(updated.status).toBe("APPROVED_TEST");
    expect(updated.driftStatus).toBe("CONFLICTING");
    const inbox = await prisma.job.findFirst({
      where: { projectId: fixture.project.id, waitingFor: "PREFERENCE_DRIFT_REVIEW" },
    });
    expect(inbox).toBeTruthy();
  });

  it("22. WITHOUT_PROFILE и WITH_PROFILE сравниваются, малая выборка — INSUFFICIENT_DATA", async () => {
    const fixture = await createFixture("effectiveness");
    const profile = await createProfile({
      fixture,
      environment: "TEST",
      status: "APPROVED_TEST",
      version: 1,
      taskType: "TOPIC_DISCOVERY",
    });
    const small = await createPreferenceEffectivenessTest({
      projectId: fixture.project.id,
      environment: "TEST",
      profileId: profile.id,
      taskType: "TOPIC_DISCOVERY",
      testRunId: fixture.testRun.id,
      blindEvaluationJson: {
        sampleSize: 2,
        without: { humanScore: 3.5 },
        with: { humanScore: 4.2 },
      },
    });
    expect(JSON.parse(small.metricsJson ?? "{}").verdict).toBe("INSUFFICIENT_DATA");
    const enough = await createPreferenceEffectivenessTest({
      projectId: fixture.project.id,
      environment: "TEST",
      profileId: profile.id,
      taskType: "TOPIC_DISCOVERY",
      testRunId: fixture.testRun.id,
      blindEvaluationJson: {
        sampleSize: 5,
        without: { humanScore: 3.5, edits: 3 },
        with: { humanScore: 4.2, edits: 1 },
      },
    });
    expect(JSON.parse(enough.metricsJson ?? "{}").verdict).toBe("OBSERVED_DIFFERENCE");
  });

  it("23-24. утверждённый профиль нельзя отклонить; rollback создаёт новую версию", async () => {
    const fixture = await createFixture("rollback");
    const profile = await createProfile({
      fixture,
      environment: "TEST",
      status: "APPROVED_TEST",
      version: 1,
      taskType: "TOPIC_DISCOVERY",
    });
    await expect(
      rejectPreferenceProfile({
        projectId: fixture.project.id,
        profileId: profile.id,
        environment: "TEST",
      }),
    ).rejects.toMatchObject({ code: "PROFILE_IN_USE" });
    const rolledBack = await rollbackPreferenceProfile({
      projectId: fixture.project.id,
      profileId: profile.id,
      environment: "TEST",
      actorId: "test",
    });
    expect(rolledBack.version).toBe(2);
    expect(rolledBack.status).toBe("APPROVED_TEST");
    const old = await prisma.preferenceProfile.findUniqueOrThrow({ where: { id: profile.id } });
    expect(old.status).toBe("SUPERSEDED");
  });

  it("25. агент и skill явно отрицают fine-tuning", async () => {
    const agent = await readFile(
      path.join(process.cwd(), ".opencode", "agents", "preference-learning-analyst.md"),
      "utf8",
    );
    const skill = await readFile(
      path.join(process.cwd(), ".opencode", "skills", "preference-learning", "SKILL.md"),
      "utf8",
    );
    expect(agent).toContain("Не выполняешь fine-tuning");
    expect(skill).toContain("не fine-tuning");
  });

  it("reason обязательна для routing, risk acceptance и отклонения всех вариантов", async () => {
    const fixture = await createFixture("reason-required");
    await expect(
      createPreferenceEvent({
        projectId: fixture.project.id,
        environment: "TEST",
        testRunId: fixture.testRun.id,
        eventType: "ROUTING_ACCEPTED",
        entityType: "modelRoutingRule",
        entityId: "TOPIC_DISCOVERY",
        taskType: "TOPIC_DISCOVERY",
        source: "EXPLICIT_USER",
        dedupeKey: `routing-no-reason-${suffix}`,
        createSnapshot: false,
      }),
    ).rejects.toMatchObject({ code: "REASON_REQUIRED" });
    await expect(
      createPreferenceEvent({
        projectId: fixture.project.id,
        environment: "TEST",
        testRunId: fixture.testRun.id,
        eventType: "ARTICLE_REJECTED",
        entityType: "article",
        entityId: fixture.article.id,
        rejectedCandidateIds: ["a", "b"],
        source: "EXPLICIT_USER",
        dedupeKey: `reject-all-no-reason-${suffix}`,
        createSnapshot: false,
      }),
    ).rejects.toMatchObject({ code: "REASON_REQUIRED" });
  });
});
