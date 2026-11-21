#!/usr/bin/env node
/**
 * Импорт уже существующих явных результатов в preference journal.
 * Не создаёт model calls, не утверждает профиль и не расширяет taskType.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { createPreferenceEvent } from "../src/lib/preference-service";

async function loadJson(file: string) {
  return JSON.parse(await readFile(path.join(process.cwd(), file), "utf8")) as Record<string, unknown>;
}

async function main() {
  process.loadEnvFile(path.join(process.cwd(), ".env"));
  const prisma = new PrismaClient();
  try {
    const project = await prisma.project.findFirst({ orderBy: { createdAt: "asc" } });
    if (!project) throw new Error("Проект не найден.");
    const result = await loadJson("docs/topic-discovery/smoke-test-result.json");
    const blind = await loadJson("docs/topic-discovery/smoke-test-blind.json");
    const testId = String(result.testId ?? "topic-smoke-2026-11-21T08-48-28-551Z");
    const packageHash = String(result.packageHash ?? "");
    const qwen = await prisma.modelConfiguration.findFirst({
      where: { projectId: project.id, slot: "writer-qwen4-max" },
    });
    if (!qwen) throw new Error("ModelConfiguration writer-qwen4-max не найдена.");
    const reveal = (result.reveal as Array<Record<string, unknown>>) ?? [];
    const scores = (result.scores as Record<string, Record<string, number>>) ?? {};
    const metrics = (result.metrics as Record<string, Record<string, unknown>>) ?? {};
    const selectedTopicTitles = ((blind.variants as Array<Record<string, unknown>>) ?? [])
      .find((variant) => variant.label === "A")
      ?.topics as Array<Record<string, unknown>> | undefined;
    const topicMetrics = selectedTopicTitles?.map((topic) => ({
      title: topic.title,
      evidenceCount: Array.isArray(topic.sourceEvidenceIds) ? topic.sourceEvidenceIds.length : 0,
      hasMissingData: Array.isArray(topic.missingData) && topic.missingData.length > 0,
      hasPain: Boolean(topic.pain),
      hasGap: Boolean(topic.reason),
    })) ?? [];

    const variantEvent = await createPreferenceEvent({
      projectId: project.id,
      environment: "TEST",
      eventType: "MODEL_VARIANT_SELECTED",
      entityType: "topicDiscoverySmokeTest",
      entityId: testId,
      comparisonGroupId: `topic-discovery-smoke:${testId}`,
      selectedCandidateId: "A",
      rejectedCandidateIds: ["B", "C", "D"],
      modelConfigurationId: qwen.id,
      modelRole: "STRATEGY_MODEL",
      taskType: "TOPIC_DISCOVERY",
      reason: "BETTER_SOURCE_USE",
      structuredReason: { ranking: result.ranking, best: result.best, comment: result.comment },
      source: "EXPLICIT_USER",
      confidence: 0.95,
      metadata: {
        testId,
        packageHash,
        reveal,
        scores,
        metrics,
        best: result.best,
        ranking: result.ranking,
        comment: result.comment,
        selectedTopicTitles: selectedTopicTitles?.map((topic) => topic.title) ?? [],
        taskScope: "TOPIC_DISCOVERY only",
      },
      dedupeKey: `import:topic-discovery-smoke:${testId}:variant-selected`,
      createSnapshot: false,
    });

    const routingEvent = await createPreferenceEvent({
      projectId: project.id,
      environment: "TEST",
      eventType: "ROUTING_ACCEPTED",
      entityType: "modelRoutingRule",
      entityId: "TOPIC_DISCOVERY",
      selectedCandidateId: qwen.id,
      rejectedCandidateIds: ["deepseek-v4.1-flash", "gpt-6-luna", "kimi-k3.1-pro"],
      modelConfigurationId: qwen.id,
      modelRole: "STRATEGY_MODEL",
      taskType: "TOPIC_DISCOVERY",
      reason: "BETTER_TASK_FIT",
      structuredReason: { best: "A", score: "38/40", average: 4.75 },
      source: "EXPLICIT_USER",
      confidence: 0.95,
      metadata: {
        testId,
        packageHash,
        approvedBy: "local-user",
        scope: "TOPIC_DISCOVERY only",
        note: "Qwen4 Max утверждён только для TOPIC_DISCOVERY; это не универсальное превосходство.",
      },
      dedupeKey: `import:topic-discovery-smoke:${testId}:routing-accepted`,
      createSnapshot: false,
    });

    const hypothesisText =
      "Для TOPIC_DISCOVERY пользователь предпочитает темы с конкретной болью, evidence IDs, конкурентным пробелом и явным missingData.";
    const hypothesis = await prisma.preferenceHypothesis.upsert({
      where: {
        projectId_importKey: {
          projectId: project.id,
          importKey: `topic-discovery-smoke:${testId}:criteria`,
        },
      },
      create: {
        projectId: project.id,
        environment: "TEST",
        scope: "TASK_TYPE",
        scopeValue: "TOPIC_DISCOVERY",
        taskType: "TOPIC_DISCOVERY",
        hypothesis: hypothesisText,
        feature: "topic_selection_criteria",
        preferredValue: "specific_pain+evidence_ids+competitive_gap+explicit_missing_data",
        avoidedValue: "generic_titles+unsourced_promises+duplicate_intents+unconfirmed_numbers",
        confidence: 0.6,
        supportCount: 1,
        contradictionCount: 0,
        status: "OBSERVED_ONCE",
        evidenceEventIds: JSON.stringify([variantEvent.event.id, routingEvent.event.id]),
        metadata: JSON.stringify({
          source: "topic-discovery-smoke",
          testId,
          packageHash,
          scores,
          sampleSize: 1,
          note: "Один input package; статус не повышается до CONSISTENT.",
          topicMetrics,
        }),
        importKey: `topic-discovery-smoke:${testId}:criteria`,
      },
      update: {
        evidenceEventIds: JSON.stringify([variantEvent.event.id, routingEvent.event.id]),
        status: "OBSERVED_ONCE",
        supportCount: 1,
        contradictionCount: 0,
      },
    });

    const maxVersion = await prisma.preferenceProfile.aggregate({
      where: { projectId: project.id, environment: "TEST" },
      _max: { version: true },
    });
    const version = (maxVersion._max.version ?? 0) + 1;
    const profile = await prisma.preferenceProfile.upsert({
      where: {
        projectId_importKey: {
          projectId: project.id,
          importKey: `topic-discovery-smoke:${testId}:proposed-profile`,
        },
      },
      create: {
        projectId: project.id,
        environment: "TEST",
        version,
        status: "PROPOSED",
        scope: "TASK_TYPE",
        scopeValue: "TOPIC_DISCOVERY",
        taskType: "TOPIC_DISCOVERY",
        profile: JSON.stringify([
          {
            feature: "topic_selection_criteria",
            preferredValue: "specific_pain+evidence_ids+competitive_gap+explicit_missing_data",
            avoidedValue: "generic_titles+unsourced_promises+duplicate_intents+unconfirmed_numbers",
            rule: hypothesisText,
            taskType: "TOPIC_DISCOVERY",
            scope: "TASK_TYPE",
            confidence: 0.6,
            hypothesisId: hypothesis.id,
          },
        ]),
        positiveRules: JSON.stringify([hypothesisText]),
        negativeRules: JSON.stringify([
          "Избегать общих заголовков без конкретной боли.",
          "Избегать обещаний без источников и неподтверждённых сроков/цифр.",
          "Избегать дублей близких интентов.",
          "Не скрывать missingData.",
        ]),
        examples: JSON.stringify([
          {
            eventId: variantEvent.event.id,
            title: "Variant A — Qwen4 Max, TOPIC_DISCOVERY smoke test",
            reason: "38/40; лучше использует evidence, конкретнее, сильнее уникальный угол.",
            taskType: "TOPIC_DISCOVERY",
          },
        ]),
        counterExamples: JSON.stringify([
          {
            eventId: variantEvent.event.id,
            title: "Variants B/C/D",
            reason: "Отклонены в том же слепом сравнении; B — больше воды, C — слабее практическая польза, D — дороже и менее точный.",
            taskType: "TOPIC_DISCOVERY",
          },
        ]),
        evidenceSummary: JSON.stringify({
          source: "topic-discovery-smoke",
          testId,
          packageHash,
          scores,
          ranking: result.ranking,
          best: result.best,
          metrics,
          sampleSize: 1,
          scopeWarning: "Только TOPIC_DISCOVERY; нельзя распространять на другие taskType.",
        }),
        hypothesisIds: JSON.stringify([hypothesis.id]),
        importKey: `topic-discovery-smoke:${testId}:proposed-profile`,
        createdBy: "preference-import",
      },
      update: {},
    });

    const existingJob = await prisma.job.findFirst({
      where: {
        projectId: project.id,
        type: "preference-learning-analysis",
        relatedType: "preferenceProfile",
        relatedId: profile.id,
        waitingFor: "PREFERENCE_PROFILE_APPROVAL",
        status: { in: ["queued", "waiting-user", "running"] },
      },
    });
    if (!existingJob) {
      await prisma.job.create({
        data: {
          projectId: project.id,
          type: "preference-learning-analysis",
          status: "waiting-user",
          title: "PreferenceProfile импортирован из Topic Discovery Smoke Test",
          waitingFor: "PREFERENCE_PROFILE_APPROVAL",
          relatedType: "preferenceProfile",
          relatedId: profile.id,
          payload: JSON.stringify({
            profileId: profile.id,
            version: profile.version,
            environment: "TEST",
            testId,
            scope: "TOPIC_DISCOVERY only",
          }),
          currentStage: "Preference profile proposed",
        },
      });
    }
    await prisma.auditLog.create({
      data: {
        projectId: project.id,
        action: "preference.import.topic_discovery_smoke",
        entityType: "preferenceProfile",
        entityId: profile.id,
        summary: `Импортированы явные результаты Topic Discovery Smoke Test ${testId}.`,
        details: JSON.stringify({
          testId,
          packageHash,
          variantEventId: variantEvent.event.id,
          routingEventId: routingEvent.event.id,
          hypothesisId: hypothesis.id,
          profileId: profile.id,
          profileStatus: profile.status,
          taskScope: "TOPIC_DISCOVERY only",
        }),
        actor: "preference-import",
      },
    });
    console.log(
      JSON.stringify(
        {
          ok: true,
          projectId: project.id,
          testId,
          events: { variant: variantEvent.event.id, routing: routingEvent.event.id },
          hypothesis: { id: hypothesis.id, status: "OBSERVED_ONCE" },
          profile: { id: profile.id, version: profile.version, status: profile.status },
          waitingFor: "PREFERENCE_PROFILE_APPROVAL",
          productionChanged: false,
        },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
