import type {
  PreferenceProfile,
} from "@prisma/client";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { normalizeModelEnvironment } from "@/lib/model-routing-service";
import {
  PREFERENCE_INBOX_WAITING,
  type PreferenceHypothesisStatus,
  type PreferenceProfileStatus,
} from "@/lib/preference-types";
import {
  PreferenceError,
  getPreferenceSettings,
  json,
  parseJson,
  type PreferenceEventView,
} from "@/lib/preference-service";
import type { PreferenceStructuredFeatures } from "@/lib/preference-features";

type Observation = {
  eventId: string;
  taskType: string | null;
  articleType: string | null;
  audience: string | null;
  intent: string | null;
  feature: string;
  preferredValue: string;
  avoidedValue: string | null;
  confidence: number;
  topicId: string | null;
  source: string;
};

const BOOLEAN_FEATURES = [
  "hasSpecificPain",
  "hasEvidenceIds",
  "hasCompetitiveGap",
  "hasExplicitMissingData",
] as const;

const CATEGORICAL_FEATURES = [
  "articleType",
  "intent",
  "format",
  "tone",
  "titlePattern",
] as const;

function stringValue(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function observationsFromEvent(
  view: PreferenceEventView,
  features: PreferenceStructuredFeatures | null,
): Observation[] {
  const event = view.event;
  const metadata = view.metadata ?? {};
  const explicitFeatures =
    metadata.features && typeof metadata.features === "object"
      ? (metadata.features as Record<string, unknown>)
      : null;
  const avoidedFeatures =
    metadata.avoidedFeatures && typeof metadata.avoidedFeatures === "object"
      ? (metadata.avoidedFeatures as Record<string, unknown>)
      : null;
  const observations: Observation[] = [];
  const push = (feature: string, value: unknown, avoided: unknown) => {
    const preferredValue = stringValue(value);
    if (!preferredValue) return;
    observations.push({
      eventId: event.id,
      taskType: event.taskType,
      articleType:
        (metadata.articleType as string | undefined) ??
        features?.articleType ??
        null,
      audience:
        (metadata.audience as string | undefined) ??
        features?.audience ??
        null,
      intent:
        (metadata.intent as string | undefined) ??
        features?.intent ??
        null,
      feature,
      preferredValue,
      avoidedValue: stringValue(avoided),
      confidence: event.confidence * (event.weight > 0 ? Math.min(1, event.weight) : 1),
      topicId: view.snapshot?.topicId ?? null,
      source: event.source,
    });
  };
  if (explicitFeatures) {
    for (const [feature, value] of Object.entries(explicitFeatures)) {
      if (feature.startsWith("_")) continue;
      push(feature, value, avoidedFeatures?.[feature]);
    }
  }
  if (features) {
    const avoid = avoidedFeatures ?? {};
    for (const feature of BOOLEAN_FEATURES) {
      const value = features[feature];
      if (value) push(feature, "true", avoid[feature]);
    }
    for (const feature of CATEGORICAL_FEATURES) {
      const value = features[feature];
      if (value) push(feature, value, avoid[feature]);
    }
  }
  return observations;
}

function hypothesisText(input: {
  taskType: string | null;
  articleType: string | null;
  feature: string;
  preferredValue: string;
}) {
  const scope = input.taskType
    ? `Для ${input.taskType}`
    : input.articleType
      ? `Для ${input.articleType}`
      : "Для проекта";
  const featureLabels: Record<string, string> = {
    hasSpecificPain: "темы с конкретной болью",
    hasEvidenceIds: "темы с evidence IDs",
    hasCompetitiveGap: "темы с конкурентным пробелом",
    hasExplicitMissingData: "темы с явным missingData",
    articleType: "формат материала",
    intent: "поисковый интент",
    tone: "tone of voice",
    titlePattern: "паттерн заголовка",
    format: "формат",
    topic_selection_criteria: "критерии выбора темы",
  };
  const label = featureLabels[input.feature] ?? input.feature;
  return `${scope} пользователь предпочитает ${label} (${input.preferredValue}).`;
}

async function deriveHypotheses(input: {
  projectId: string;
  environment: string;
  events: PreferenceEventView[];
  settings: Awaited<ReturnType<typeof getPreferenceSettings>>;
}) {
  const observations: Observation[] = [];
  for (const view of input.events) {
    const features = view.snapshot
      ? parseJson<PreferenceStructuredFeatures | null>(view.snapshot.structuredFeatures, null)
      : null;
    observations.push(...observationsFromEvent(view, features));
  }
  const grouped = new Map<string, Observation[]>();
  for (const observation of observations) {
    const key = [
      observation.taskType ?? "",
      observation.articleType ?? "",
      observation.audience ?? "",
      observation.intent ?? "",
      observation.feature,
    ].join("|");
    grouped.set(key, [...(grouped.get(key) ?? []), observation]);
  }
  const derived: Array<{
    scope: string;
    taskType: string | null;
    articleType: string | null;
    audience: string | null;
    intent: string | null;
    feature: string;
    preferredValue: string;
    avoidedValue: string | null;
    confidence: number;
    supportCount: number;
    contradictionCount: number;
    status: PreferenceHypothesisStatus;
    evidenceEventIds: string[];
    topics: Set<string>;
    hypothesis: string;
  }> = [];
  for (const rows of grouped.values()) {
    const byValue = new Map<string, Observation[]>();
    for (const row of rows) {
      byValue.set(row.preferredValue, [...(byValue.get(row.preferredValue) ?? []), row]);
    }
    const total = rows.length;
    for (const [preferredValue, supportRows] of byValue) {
      const supportCount = new Set(supportRows.map((row) => row.eventId)).size;
      const contradictionCount = total - supportRows.length;
      const topics = new Set(
        supportRows.map((row) => row.topicId).filter((value): value is string => Boolean(value)),
      );
      let status: PreferenceHypothesisStatus;
      if (
        contradictionCount >= input.settings.conflictMinContradictions &&
        supportCount >= 1
      ) {
        status = "CONFLICTING";
      } else if (supportCount >= input.settings.consistentMinSupport && topics.size >= 2) {
        status = "CONSISTENT";
      } else if (supportCount >= input.settings.emergingMinSupport) {
        status = "EMERGING";
      } else {
        status = "OBSERVED_ONCE";
      }
      const first = supportRows[0];
      const confidence = Math.max(
        0.2,
        Math.min(
          0.95,
          (supportCount / Math.max(1, supportCount + contradictionCount)) *
            Math.min(1, supportRows.reduce((sum, row) => sum + row.confidence, 0) / supportCount),
        ),
      );
      derived.push({
        scope: first.taskType ? "TASK_TYPE" : first.articleType ? "ARTICLE_TYPE" : "PROJECT",
        taskType: first.taskType,
        articleType: first.articleType,
        audience: first.audience,
        intent: first.intent,
        feature: first.feature,
        preferredValue,
        avoidedValue: first.avoidedValue,
        confidence,
        supportCount,
        contradictionCount,
        status,
        evidenceEventIds: [...new Set(supportRows.map((row) => row.eventId))],
        topics,
        hypothesis: hypothesisText({
          taskType: first.taskType,
          articleType: first.articleType,
          feature: first.feature,
          preferredValue,
        }),
      });
    }
  }
  return derived;
}

export async function runPreferenceAnalysis(input: {
  projectId: string;
  environment: string;
  actorId?: string;
  testRunId?: string | null;
  force?: boolean;
}) {
  const environment = normalizeModelEnvironment(input.environment);
  const settings = await getPreferenceSettings(input.projectId);
  const analysis = await prisma.preferenceAnalysisRun.create({
    data: {
      projectId: input.projectId,
      environment,
      testRunId: input.testRunId ?? null,
      status: "RUNNING",
      createdBy: input.actorId ?? "local-user",
    },
  });
  try {
    const events = await prisma.humanPreferenceEvent.findMany({
      where: {
        projectId: input.projectId,
        environment,
        learningExcluded: false,
        timestamp: { lte: new Date() },
      },
      include: { snapshot: true },
      orderBy: { timestamp: "asc" },
      take: 1_000,
    });
    if (!events.length) {
      const completed = await prisma.preferenceAnalysisRun.update({
        where: { id: analysis.id },
        data: {
          status: "INSUFFICIENT_DATA",
          eventCount: 0,
          completedAt: new Date(),
          metadata: json({ reason: "Нет пригодных preference events." }),
        },
      });
      return { analysis: completed, hypotheses: [], profile: null, status: "INSUFFICIENT_DATA" as const };
    }
    const views = events.map((event) => ({
      event,
      snapshot: event.snapshot,
      rejectedCandidateIds: parseJson<string[]>(event.rejectedCandidateIds, []),
      structuredReason: parseJson<Record<string, unknown> | null>(event.structuredReason, null),
      metadata: parseJson<Record<string, unknown> | null>(event.metadata, null),
    }));
    const derived = await deriveHypotheses({
      projectId: input.projectId,
      environment,
      events: views,
      settings,
    });
    const savedHypotheses = [];
    for (const item of derived) {
      const existing = await prisma.preferenceHypothesis.findFirst({
        where: {
          projectId: input.projectId,
          environment,
          scope: item.scope,
          feature: item.feature,
          preferredValue: item.preferredValue,
          taskType: item.taskType,
          articleType: item.articleType,
          audience: item.audience,
          intent: item.intent,
        },
      });
      const data = {
        scope: item.scope,
        scopeValue: item.taskType ?? item.articleType ?? item.audience ?? item.intent ?? null,
        taskType: item.taskType,
        articleType: item.articleType,
        audience: item.audience,
        intent: item.intent,
        hypothesis: item.hypothesis,
        feature: item.feature,
        preferredValue: item.preferredValue,
        avoidedValue: item.avoidedValue,
        confidence: item.confidence,
        supportCount: item.supportCount,
        contradictionCount: item.contradictionCount,
        status: item.status,
        evidenceEventIds: json(item.evidenceEventIds),
        expiresAt: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
      };
      const saved = existing
        ? await prisma.preferenceHypothesis.update({
            where: { id: existing.id },
            data: { ...data, testRunId: input.testRunId ?? existing.testRunId, version: { increment: 1 } },
          })
        : await prisma.preferenceHypothesis.create({
            data: {
              projectId: input.projectId,
              environment,
              testRunId: input.testRunId ?? null,
              ...data,
            },
          });
      savedHypotheses.push(saved);
    }
    const usable = savedHypotheses.filter(
      (row) =>
        ["OBSERVED_ONCE", "EMERGING", "CONSISTENT"].includes(row.status) &&
        row.confidence >= 0.2,
    );
    const conflicts = savedHypotheses.filter((row) => row.status === "CONFLICTING");
    let profile: PreferenceProfile | null = null;
    if (usable.length) {
      const maxVersion = await prisma.preferenceProfile.aggregate({
        where: { projectId: input.projectId, environment },
        _max: { version: true },
      });
      const version = (maxVersion._max.version ?? 0) + 1;
      const commonTaskType =
        usable.length > 0 && usable.every((row) => row.taskType && row.taskType === usable[0].taskType)
          ? usable[0].taskType
          : null;
      const commonArticleType =
        usable.length > 0 &&
        usable.every((row) => row.articleType && row.articleType === usable[0].articleType)
          ? usable[0].articleType
          : null;
      const positiveEvents = views
        .filter((view) =>
          ["TOPIC_SELECTED", "ARTICLE_PREFERRED", "ARTICLE_APPROVED", "MODEL_VARIANT_SELECTED", "ROUTING_ACCEPTED"].includes(view.event.eventType),
        )
        .slice(-6);
      const negativeEvents = views
        .filter((view) =>
          ["TOPIC_REJECTED", "ARTICLE_REJECTED", "ARTICLE_RETURNED", "MODEL_VARIANT_REJECTED", "ROUTING_REJECTED"].includes(view.event.eventType),
        )
        .slice(-6);
      const positiveExamples = positiveEvents.map((view) => ({
        eventId: view.event.id,
        snapshotId: view.snapshot?.id,
        articleId: view.snapshot?.articleId ?? undefined,
        articleVersionId: view.snapshot?.articleVersionId ?? undefined,
        title:
          view.snapshot?.title ??
          ((view.metadata?.topicTitle as string | undefined) ?? null),
        reason: view.event.reason,
        taskType: view.event.taskType,
        articleType:
          (view.metadata?.articleType as string | undefined) ??
          parseJson<PreferenceStructuredFeatures | null>(view.snapshot?.structuredFeatures, null)?.articleType ??
          null,
      }));
      const counterExamples = negativeEvents.map((view) => ({
        eventId: view.event.id,
        snapshotId: view.snapshot?.id,
        articleId: view.snapshot?.articleId ?? undefined,
        articleVersionId: view.snapshot?.articleVersionId ?? undefined,
        title:
          view.snapshot?.title ??
          ((view.metadata?.topicTitle as string | undefined) ?? null),
        reason: view.event.reason,
        taskType: view.event.taskType,
        articleType:
          (view.metadata?.articleType as string | undefined) ??
          parseJson<PreferenceStructuredFeatures | null>(view.snapshot?.structuredFeatures, null)?.articleType ??
          null,
      }));
      const rules = usable.slice(0, 12).map((row) => ({
        feature: row.feature,
        preferredValue: row.preferredValue,
        avoidedValue: row.avoidedValue,
        rule: row.hypothesis,
        taskType: row.taskType,
        articleType: row.articleType,
        audience: row.audience,
        intent: row.intent,
        scope: row.scope,
        confidence: row.confidence,
        hypothesisId: row.id,
      }));
      profile = await prisma.preferenceProfile.create({
        data: {
          projectId: input.projectId,
          environment,
          version,
          status: "PROPOSED",
          scope: commonTaskType ? "TASK_TYPE" : commonArticleType ? "ARTICLE_TYPE" : "PROJECT",
          scopeValue: commonTaskType ?? commonArticleType ?? null,
          taskType: commonTaskType,
          articleType: commonArticleType,
          profile: json(rules),
          positiveRules: json(
            usable
              .filter((row) => row.status !== "CONFLICTING")
              .map((row) => row.hypothesis),
          ),
          negativeRules: json(
            usable
              .map((row) => row.avoidedValue)
              .filter((value): value is string => Boolean(value)),
          ),
          examples: json(positiveExamples),
          counterExamples: json(counterExamples),
          evidenceSummary: JSON.stringify({
            eventCount: events.length,
            hypothesisCount: savedHypotheses.length,
            supportCount: usable.reduce((sum, row) => sum + row.supportCount, 0),
            contradictionCount: savedHypotheses.reduce((sum, row) => sum + row.contradictionCount, 0),
            conflicts: conflicts.length,
            source: "preference-learning-analysis",
          }),
          hypothesisIds: json(usable.map((row) => row.id)),
          testRunId: input.testRunId ?? null,
          createdBy: input.actorId ?? "local-user",
        },
      });
      const roleConfig = await prisma.modelRoleConfiguration.findUnique({
        where: {
          projectId_environment_role: {
            projectId: input.projectId,
            environment,
            role: "PREFERENCE_MODEL",
          },
        },
      });
      const humanApprovalRequired = roleConfig?.humanApprovalRequired ?? true;
      await prisma.job.create({
        data: {
          projectId: input.projectId,
          type: "preference-learning-analysis",
          status: "waiting-user",
          title: "PreferenceProfile ожидает подтверждения",
          waitingFor: PREFERENCE_INBOX_WAITING.PROFILE_APPROVAL,
          relatedType: "preferenceProfile",
          relatedId: profile.id,
          payload: json({
            profileId: profile.id,
            version: profile.version,
            humanApprovalRequired,
            environment,
          }),
          currentStage: "Preference profile proposed",
          testRunId: input.testRunId ?? null,
        },
      });
    }
    if (conflicts.length) {
      await prisma.job.create({
        data: {
          projectId: input.projectId,
          type: "preference-learning-analysis",
          status: "waiting-user",
          title: "Preference conflicts требуют review",
          waitingFor: PREFERENCE_INBOX_WAITING.CONFLICT_REVIEW,
          payload: json({ hypothesisIds: conflicts.map((row) => row.id), environment }),
          currentStage: "Preference conflict review",
          testRunId: input.testRunId ?? null,
        },
      });
    }
    const completed = await prisma.preferenceAnalysisRun.update({
      where: { id: analysis.id },
      data: {
        status: usable.length || conflicts.length ? "COMPLETED" : "INSUFFICIENT_DATA",
        eventCount: events.length,
        hypothesisCount: savedHypotheses.length,
        profileId: profile?.id ?? null,
        completedAt: new Date(),
        metadata: json({
          usable: usable.length,
          conflicts: conflicts.length,
          eventCount: events.length,
        }),
      },
    });
    await prisma.job.updateMany({
      where: {
        projectId: input.projectId,
        type: "preference-learning-analysis",
        waitingFor: PREFERENCE_INBOX_WAITING.EVENTS_READY,
      },
      data: {
        status: "completed",
        progress: 100,
        waitingFor: null,
        finishedAt: new Date(),
      },
    });
    await recordAudit(prisma as unknown as Prisma.TransactionClient, {
      projectId: input.projectId,
      action: "preference.analyze",
      entityType: "preferenceAnalysisRun",
      entityId: completed.id,
      summary: `Preference analysis: events=${events.length}, hypotheses=${savedHypotheses.length}, profile=${profile?.id ?? "none"}.`,
      details: { environment, profileId: profile?.id ?? null, usable: usable.length, conflicts: conflicts.length },
      actor: input.actorId ?? "local-user",
    }).catch(() => null);
    return {
      analysis: completed,
      hypotheses: savedHypotheses,
      profile,
      status: completed.status,
      insufficientData: completed.status === "INSUFFICIENT_DATA",
    };
  } catch (error) {
    await prisma.preferenceAnalysisRun.update({
      where: { id: analysis.id },
      data: {
        status: "FAILED",
        completedAt: new Date(),
        error: error instanceof Error ? error.message : String(error),
      },
    }).catch(() => null);
    throw error;
  }
}

export function approvalConfirmation(profileId: string, version: number) {
  return `APPROVE PREFERENCE PROFILE: ${profileId}:${version}`;
}

export async function approvePreferenceProfile(input: {
  projectId: string;
  profileId: string;
  environment?: string;
  expectedStatus?: string;
  expectedVersion?: number;
  confirmation?: string | null;
  actorId?: string;
}) {
  const profile = await prisma.preferenceProfile.findFirst({
    where: { id: input.profileId, projectId: input.projectId },
  });
  if (!profile) throw new PreferenceError("PreferenceProfile не найден.", 404, "PROFILE_NOT_FOUND");
  const environment = normalizeModelEnvironment(input.environment ?? profile.environment);
  if (profile.environment !== environment) {
    throw new PreferenceError("Environment профиля не совпадает с запросом.", 409, "ENVIRONMENT_MISMATCH");
  }
  if (input.expectedStatus && profile.status !== input.expectedStatus) {
    throw new PreferenceError(
      `Stale state: ожидался статус ${input.expectedStatus}, текущий ${profile.status}.`,
      409,
      "STALE_STATUS",
    );
  }
  if (input.expectedVersion !== undefined && profile.version !== input.expectedVersion) {
    throw new PreferenceError(
      `Stale state: ожидалась версия ${input.expectedVersion}, текущая ${profile.version}.`,
      409,
      "STALE_VERSION",
    );
  }
  if (environment === "PRODUCTION") {
    const expected = approvalConfirmation(profile.id, profile.version);
    if ((input.confirmation ?? "").trim() !== expected) {
      throw new PreferenceError(
        `Для PRODUCTION требуется точное подтверждение: ${expected}`,
        403,
        "PRODUCTION_CONFIRMATION_REQUIRED",
      );
    }
  }
  if (!["PROPOSED", "DRAFT"].includes(profile.status)) {
    throw new PreferenceError(
      `Утвердить можно только PROPOSED/DRAFT профиль, текущий ${profile.status}.`,
      409,
      "INVALID_PROFILE_STATUS",
    );
  }
  const status = `APPROVED_${environment}` as PreferenceProfileStatus;
  const result = await prisma.$transaction(async (tx) => {
    const previous = await tx.preferenceProfile.findMany({
      where: {
        projectId: input.projectId,
        environment,
        status,
      },
    });
    for (const row of previous) {
      await tx.preferenceProfile.update({
        where: { id: row.id },
        data: { status: "SUPERSEDED", supersededAt: new Date() },
      });
    }
    const updated = await tx.preferenceProfile.update({
      where: { id: profile.id },
      data: {
        status,
        approvedBy: input.actorId ?? "local-user",
        approvedAt: new Date(),
      },
    });
    await tx.job.updateMany({
      where: {
        projectId: input.projectId,
        type: "preference-learning-analysis",
        relatedType: "preferenceProfile",
        relatedId: profile.id,
      },
      data: {
        status: "completed",
        waitingFor: null,
        progress: 100,
        finishedAt: new Date(),
      },
    });
    await tx.auditLog.create({
      data: {
        projectId: input.projectId,
        action: "preference.profile.approve",
        entityType: "preferenceProfile",
        entityId: profile.id,
        summary: `PreferenceProfile v${profile.version} утверждён: ${status}.`,
        details: json({ previousVersionIds: previous.map((row) => row.id), environment }),
        actor: input.actorId ?? "local-user",
      },
    });
    return updated;
  });
  return result;
}

export async function rejectPreferenceProfile(input: {
  projectId: string;
  profileId: string;
  environment?: string;
  reason?: string | null;
  actorId?: string;
}) {
  const profile = await prisma.preferenceProfile.findFirst({
    where: { id: input.profileId, projectId: input.projectId },
  });
  if (!profile) throw new PreferenceError("PreferenceProfile не найден.", 404, "PROFILE_NOT_FOUND");
  if (["APPROVED_TEST", "APPROVED_STAGING", "APPROVED_PRODUCTION"].includes(profile.status)) {
    throw new PreferenceError(
      "Утверждённый профиль нельзя отклонить; используйте rollback или новую версию.",
      409,
      "PROFILE_IN_USE",
    );
  }
  return prisma.$transaction(async (tx) => {
    const updated = await tx.preferenceProfile.update({
      where: { id: profile.id },
      data: {
        status: "REJECTED",
        rejectionReason: input.reason ?? null,
        approvedBy: input.actorId ?? "local-user",
      },
    });
    await tx.job.updateMany({
      where: {
        projectId: input.projectId,
        type: "preference-learning-analysis",
        relatedType: "preferenceProfile",
        relatedId: profile.id,
      },
      data: { status: "cancelled", waitingFor: null, finishedAt: new Date() },
    });
    await tx.auditLog.create({
      data: {
        projectId: input.projectId,
        action: "preference.profile.reject",
        entityType: "preferenceProfile",
        entityId: profile.id,
        summary: `PreferenceProfile v${profile.version} отклонён.`,
        details: json({ reason: input.reason ?? null, environment: profile.environment }),
        actor: input.actorId ?? "local-user",
      },
    });
    return updated;
  });
}

export async function rollbackPreferenceProfile(input: {
  projectId: string;
  profileId: string;
  environment?: string;
  confirmation?: string | null;
  reason?: string | null;
  actorId?: string;
}) {
  const source = await prisma.preferenceProfile.findFirst({
    where: { id: input.profileId, projectId: input.projectId },
  });
  if (!source) throw new PreferenceError("PreferenceProfile не найден.", 404, "PROFILE_NOT_FOUND");
  const environment = normalizeModelEnvironment(input.environment ?? source.environment);
  if (environment === "PRODUCTION") {
    const expected = approvalConfirmation(source.id, source.version);
    if ((input.confirmation ?? "").trim() !== expected) {
      throw new PreferenceError(
        `Для PRODUCTION rollback требуется точное подтверждение: ${expected}`,
        403,
        "PRODUCTION_CONFIRMATION_REQUIRED",
      );
    }
  }
  const maxVersion = await prisma.preferenceProfile.aggregate({
    where: { projectId: input.projectId, environment },
    _max: { version: true },
  });
  const version = (maxVersion._max.version ?? 0) + 1;
  const status = `APPROVED_${environment}` as PreferenceProfileStatus;
  const result = await prisma.$transaction(async (tx) => {
    await tx.preferenceProfile.updateMany({
      where: { projectId: input.projectId, environment, status },
      data: { status: "SUPERSEDED", supersededAt: new Date() },
    });
    const created = await tx.preferenceProfile.create({
      data: {
        projectId: input.projectId,
        environment,
        version,
        status,
        scope: source.scope,
        scopeValue: source.scopeValue,
        taskType: source.taskType,
        articleType: source.articleType,
        audience: source.audience,
        intent: source.intent,
        profile: source.profile,
        positiveRules: source.positiveRules,
        negativeRules: source.negativeRules,
        examples: source.examples,
        counterExamples: source.counterExamples,
        evidenceSummary: source.evidenceSummary,
        hypothesisIds: source.hypothesisIds,
        driftStatus: "STABLE",
        createdBy: input.actorId ?? "local-user",
        approvedBy: input.actorId ?? "local-user",
        approvedAt: new Date(),
      },
    });
    await tx.auditLog.create({
      data: {
        projectId: input.projectId,
        action: "preference.profile.rollback",
        entityType: "preferenceProfile",
        entityId: created.id,
        summary: `Rollback PreferenceProfile v${source.version} → новая версия v${version}.`,
        details: json({ sourceProfileId: source.id, sourceVersion: source.version, environment, reason: input.reason ?? null }),
        actor: input.actorId ?? "local-user",
      },
    });
    return created;
  });
  return result;
}

function metricValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function computeEffectivenessMetrics(blindEvaluationJson: string | null) {
  const parsed = parseJson<{
    without?: Record<string, unknown>;
    with?: Record<string, unknown>;
    sampleSize?: number;
  }>(blindEvaluationJson, {});
  const sampleSize = Number(parsed.sampleSize ?? 0);
  const fields = [
    ["humanScore", "humanScore"],
    ["edits", "edits"],
    ["rejectedVariants", "rejectedVariants"],
    ["falsePositiveFindings", "falsePositiveFindings"],
    ["timeToApproveMinutes", "timeToApproveMinutes"],
    ["costUsd", "costUsd"],
  ] as const;
  const deltas: Record<string, number | null> = {};
  for (const [, key] of fields) {
    const before = metricValue(parsed.without?.[key]);
    const after = metricValue(parsed.with?.[key]);
    deltas[`${key}Delta`] = before === null || after === null ? null : Number((after - before).toFixed(4));
  }
  return {
    sampleSize,
    verdict: sampleSize >= 5 ? "OBSERVED_DIFFERENCE" : "INSUFFICIENT_DATA",
    deltas,
    note:
      sampleSize >= 5
        ? "Разница наблюдалась; статистическая значимость не заявляется."
        : "Выборка меньше 5, улучшение не считается доказанным.",
    without: parsed.without ?? null,
    with: parsed.with ?? null,
  };
}

export async function createPreferenceEffectivenessTest(input: {
  projectId: string;
  environment: string;
  profileId: string;
  taskType: string;
  agentId?: string | null;
  testRunId?: string | null;
  withoutProfileJson?: unknown;
  withProfileJson?: unknown;
  blindEvaluationJson?: unknown;
  notes?: string | null;
  actorId?: string;
}) {
  const environment = normalizeModelEnvironment(input.environment);
  const profile = await prisma.preferenceProfile.findFirst({
    where: { id: input.profileId, projectId: input.projectId, environment },
  });
  if (!profile) throw new PreferenceError("PreferenceProfile не найден.", 404, "PROFILE_NOT_FOUND");
  if (!["APPROVED_TEST", "APPROVED_STAGING", "APPROVED_PRODUCTION"].includes(profile.status)) {
    throw new PreferenceError("Тест эффективности требует утверждённый профиль.", 409, "PROFILE_NOT_APPROVED");
  }
  const blind = input.blindEvaluationJson
    ? json(input.blindEvaluationJson)
    : null;
  const metrics = computeEffectivenessMetrics(blind);
  const test = await prisma.preferenceEffectivenessTest.create({
    data: {
      projectId: input.projectId,
      environment,
      testRunId: input.testRunId ?? null,
      profileId: profile.id,
      taskType: input.taskType,
      agentId: input.agentId ?? null,
      status: blind ? "REVIEWED" : "DRAFT",
      withoutProfileJson: input.withoutProfileJson ? json(input.withoutProfileJson) : null,
      withProfileJson: input.withProfileJson ? json(input.withProfileJson) : null,
      blindEvaluationJson: blind,
      metricsJson: json(metrics),
      notes: input.notes ?? null,
      createdBy: input.actorId ?? "local-user",
    },
  });
  await prisma.auditLog.create({
    data: {
      projectId: input.projectId,
      action: "preference.effectiveness.create",
      entityType: "preferenceEffectivenessTest",
      entityId: test.id,
      summary: `Effectiveness test ${test.status}: ${metrics.verdict}.`,
      details: json({ profileId: profile.id, taskType: input.taskType, metrics }),
      actor: input.actorId ?? "local-user",
    },
  });
  return test;
}

export async function detectPreferenceDrift(input: {
  projectId: string;
  environment: string;
  actorId?: string;
}) {
  const environment = normalizeModelEnvironment(input.environment);
  const profile = await prisma.preferenceProfile.findFirst({
    where: {
      projectId: input.projectId,
      environment,
      status: `APPROVED_${environment}` as PreferenceProfileStatus,
    },
    orderBy: { version: "desc" },
  });
  if (!profile) {
    return { status: "INSUFFICIENT_DATA" as const, profile: null, conflicts: 0 };
  }
  const settings = await getPreferenceSettings(input.projectId);
  const rules = parseJson<Array<{ feature?: string; preferredValue?: string; avoidedValue?: string }>>(
    profile.profile,
    [],
  );
  const events = await prisma.humanPreferenceEvent.findMany({
    where: {
      projectId: input.projectId,
      environment,
      learningExcluded: false,
      timestamp: { gte: profile.approvedAt ?? profile.createdAt },
    },
    include: { snapshot: true },
    orderBy: { timestamp: "desc" },
    take: 200,
  });
  let conflicts = 0;
  for (const rule of rules) {
    if (!rule.feature || !rule.preferredValue) continue;
    let support = 0;
    let contradiction = 0;
    for (const event of events) {
      const features = parseJson<Record<string, unknown> | null>(event.snapshot?.structuredFeatures, null);
      const metadataFeatures = parseJson<Record<string, unknown> | null>(event.metadata, null)?.features as
        | Record<string, unknown>
        | undefined;
      const value = metadataFeatures?.[rule.feature] ?? features?.[rule.feature];
      if (value === undefined || value === null) continue;
      if (String(value) === rule.preferredValue) support += 1;
      else contradiction += 1;
    }
    if (contradiction >= settings.conflictMinContradictions && contradiction > support) conflicts += 1;
  }
  const driftStatus =
    conflicts > 0
      ? "CONFLICTING"
      : events.length >= settings.analysisEventThreshold
        ? "STABLE"
        : "NEEDS_REVIEW";
  await prisma.preferenceProfile.update({
    where: { id: profile.id },
    data: { driftStatus },
  });
  if (conflicts > 0) {
    const existing = await prisma.job.findFirst({
      where: {
        projectId: input.projectId,
        type: "preference-learning-analysis",
        waitingFor: PREFERENCE_INBOX_WAITING.DRIFT_REVIEW,
        status: { in: ["queued", "waiting-user", "running"] },
      },
    });
    if (!existing) {
      await prisma.job.create({
        data: {
          projectId: input.projectId,
          type: "preference-learning-analysis",
          status: "waiting-user",
          title: "Preference drift требует review",
          waitingFor: PREFERENCE_INBOX_WAITING.DRIFT_REVIEW,
          relatedType: "preferenceProfile",
          relatedId: profile.id,
          payload: json({ profileId: profile.id, version: profile.version, conflicts, environment }),
          currentStage: "Preference drift review",
        },
      });
    }
  }
  await prisma.auditLog.create({
    data: {
      projectId: input.projectId,
      action: "preference.drift.check",
      entityType: "preferenceProfile",
      entityId: profile.id,
      summary: `Drift check: ${driftStatus}, conflicts=${conflicts}.`,
      details: json({ environment, conflicts, eventCount: events.length }),
      actor: input.actorId ?? "local-user",
    },
  });
  return { status: driftStatus, profile, conflicts };
}

export async function listPreferenceHypotheses(input: {
  projectId: string;
  environment?: string;
  status?: string;
  taskType?: string;
  limit?: number;
}) {
  return prisma.preferenceHypothesis.findMany({
    where: {
      projectId: input.projectId,
      ...(input.environment ? { environment: normalizeModelEnvironment(input.environment) } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.taskType ? { taskType: input.taskType } : {}),
    },
    orderBy: { updatedAt: "desc" },
    take: Math.min(500, input.limit ?? 100),
  });
}

export async function listPreferenceProfiles(input: {
  projectId: string;
  environment?: string;
  status?: string;
  limit?: number;
}) {
  return prisma.preferenceProfile.findMany({
    where: {
      projectId: input.projectId,
      ...(input.environment ? { environment: normalizeModelEnvironment(input.environment) } : {}),
      ...(input.status ? { status: input.status } : {}),
    },
    orderBy: { version: "desc" },
    take: Math.min(200, input.limit ?? 50),
  });
}

export async function listPreferenceArtifacts(input: {
  projectId: string;
  environment: string;
  exampleStatus?: string;
  publishedOnly?: boolean;
  limit?: number;
}) {
  return prisma.preferenceArtifactSnapshot.findMany({
    where: {
      projectId: input.projectId,
      environment: normalizeModelEnvironment(input.environment),
      ...(input.exampleStatus ? { exampleStatus: input.exampleStatus } : {}),
      ...(input.publishedOnly ? { publishedAt: { not: null } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(300, input.limit ?? 100),
  });
}

export async function listPreferenceEffectivenessTests(input: {
  projectId: string;
  environment: string;
  limit?: number;
}) {
  return prisma.preferenceEffectivenessTest.findMany({
    where: { projectId: input.projectId, environment: normalizeModelEnvironment(input.environment) },
    orderBy: { createdAt: "desc" },
    take: Math.min(100, input.limit ?? 30),
  });
}
