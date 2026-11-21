import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type {
  HumanPreferenceEvent,
  PreferenceArtifactSnapshot,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { normalizeModelEnvironment } from "@/lib/model-routing-service";
import {
  PREFERENCE_ANALYSIS_THRESHOLD_KEY,
  PREFERENCE_DEFAULT_SETTINGS,
  PREFERENCE_INBOX_WAITING,
  PREFERENCE_REASON_LABELS,
  PREFERENCE_SOURCE_WEIGHTS,
  PREFERENCE_SOURCES,
  isPreferenceEventType,
  type PreferenceEventType,
  type PreferenceExampleStatus,
  type PreferenceReason,
  type PreferenceSource,
} from "@/lib/preference-types";
import {
  extractArticleFeatures,
  type PreferenceStructuredFeatures,
} from "@/lib/preference-features";

export class PreferenceError extends Error {
  constructor(
    message: string,
    public readonly statusCode = 400,
    public readonly code = "PREFERENCE_ERROR",
  ) {
    super(message);
    this.name = "PreferenceError";
  }
}

type JsonRecord = Record<string, unknown>;

export function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function json(value: unknown): string {
  return JSON.stringify(value);
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export type CreatePreferenceEventInput = {
  projectId: string;
  environment?: string;
  testRunId?: string | null;
  actorId?: string;
  eventType: PreferenceEventType;
  entityType: string;
  entityId?: string | null;
  entityVersionId?: string | null;
  comparisonGroupId?: string | null;
  selectedCandidateId?: string | null;
  rejectedCandidateIds?: string[];
  modelConfigurationId?: string | null;
  agentId?: string | null;
  modelRole?: string | null;
  taskType?: string | null;
  timestamp?: Date;
  reason?: string | null;
  structuredReason?: JsonRecord | null;
  source?: PreferenceSource;
  confidence?: number;
  metadata?: JsonRecord | null;
  articleId?: string | null;
  articleVersionId?: string | null;
  exampleStatus?: PreferenceExampleStatus;
  editorComment?: string | null;
  weight?: number;
  temporary?: boolean;
  dedupeKey?: string | null;
  createSnapshot?: boolean;
};

export type PreferenceEventView = {
  event: HumanPreferenceEvent;
  snapshot: PreferenceArtifactSnapshot | null;
  rejectedCandidateIds: string[];
  structuredReason: JsonRecord | null;
  metadata: JsonRecord | null;
};

function parseEvent(event: HumanPreferenceEvent, snapshot: PreferenceArtifactSnapshot | null): PreferenceEventView {
  return {
    event,
    snapshot,
    rejectedCandidateIds: parseJson<string[]>(event.rejectedCandidateIds, []),
    structuredReason: parseJson<JsonRecord | null>(event.structuredReason, null),
    metadata: parseJson<JsonRecord | null>(event.metadata, null),
  };
}

function sourceWeight(source: PreferenceSource): number {
  return PREFERENCE_SOURCE_WEIGHTS[source] ?? 0.5;
}

export async function createPreferenceEvent(
  input: CreatePreferenceEventInput,
): Promise<PreferenceEventView> {
  if (!isPreferenceEventType(input.eventType)) {
    throw new PreferenceError("Неизвестный тип preference-события.", 422, "UNKNOWN_EVENT_TYPE");
  }
  const environment = normalizeModelEnvironment(input.environment);
  const source = (input.source ?? "EXPLICIT_USER") as PreferenceSource;
  if (!PREFERENCE_SOURCES.includes(source)) {
    throw new PreferenceError("Неизвестный источник события.", 422, "UNKNOWN_SOURCE");
  }
  const confidence = Math.max(0, Math.min(1, input.confidence ?? 1));
  const weight = Number(
    (sourceWeight(source) * confidence * (input.weight ?? 1)).toFixed(4),
  );
  const metadata = input.metadata ?? {};
  const reasonRequired =
    ["ROUTING_ACCEPTED", "ROUTING_REJECTED"].includes(input.eventType) ||
    metadata.riskAccepted === true ||
    metadata.highFinding === true ||
    (input.eventType === "ARTICLE_REJECTED" &&
      !input.selectedCandidateId &&
      (input.rejectedCandidateIds?.length ?? 0) > 0);
  if (reasonRequired && !input.reason) {
    throw new PreferenceError(
      "Для этого выбора причина обязательна: risk acceptance, отклонение всех вариантов, HIGH finding или изменение routing.",
      422,
      "REASON_REQUIRED",
    );
  }
  if (input.dedupeKey) {
    const existing = await prisma.humanPreferenceEvent.findFirst({
      where: { projectId: input.projectId, dedupeKey: input.dedupeKey },
      include: { snapshot: true },
    });
    if (existing) return parseEvent(existing, existing.snapshot);
  }
  let created: HumanPreferenceEvent;
  try {
    created = await prisma.humanPreferenceEvent.create({
      data: {
        projectId: input.projectId,
        environment,
        testRunId: input.testRunId ?? null,
        actorId: input.actorId ?? "local-user",
        eventType: input.eventType,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        entityVersionId: input.entityVersionId ?? null,
        comparisonGroupId: input.comparisonGroupId ?? null,
        selectedCandidateId: input.selectedCandidateId ?? null,
        rejectedCandidateIds: json(input.rejectedCandidateIds ?? []),
        modelConfigurationId: input.modelConfigurationId ?? null,
        agentId: input.agentId ?? null,
        modelRole: input.modelRole ?? null,
        taskType: input.taskType ?? null,
        timestamp: input.timestamp ?? new Date(),
        reason: input.reason ?? null,
        structuredReason: input.structuredReason ? json(input.structuredReason) : null,
        source,
        confidence,
        metadata: input.metadata ? json(input.metadata) : null,
        weight,
        temporary: input.temporary ?? false,
        dedupeKey: input.dedupeKey ?? null,
      },
    });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002" && input.dedupeKey) {
      const existing = await prisma.humanPreferenceEvent.findFirstOrThrow({
        where: { projectId: input.projectId, dedupeKey: input.dedupeKey },
        include: { snapshot: true },
      });
      return parseEvent(existing, existing.snapshot);
    }
    throw error;
  }
  let snapshot: PreferenceArtifactSnapshot | null = null;
  if (input.articleId || input.articleVersionId) {
    snapshot = await createArtifactSnapshot({
      ...input,
      eventId: created.id,
      environment,
      exampleStatus: input.exampleStatus,
    }).catch(() => null);
  }
  await recordAudit(prisma as unknown as Prisma.TransactionClient, {
    projectId: input.projectId,
    action: "preference.event.create",
    entityType: "humanPreferenceEvent",
    entityId: created.id,
    summary: `Preference event ${created.eventType}.`,
    details: {
      source,
      taskType: created.taskType,
      entityType: created.entityType,
      entityId: created.entityId,
      selectedCandidateId: created.selectedCandidateId,
      rejectedCandidateIds: input.rejectedCandidateIds ?? [],
      reason: created.reason,
      weight,
      environment,
    },
    actor: input.actorId ?? "local-user",
  }).catch(() => null);
  await queuePreferenceEventsReady(input.projectId, environment, input.testRunId ?? null).catch(() => null);
  return parseEvent(created, snapshot);
}

async function createArtifactSnapshot(
  input: CreatePreferenceEventInput & { eventId: string; environment: string },
) {
  const article = input.articleId
    ? await prisma.article.findFirst({
        where: { id: input.articleId, projectId: input.projectId },
        include: {
          versions: { orderBy: { version: "desc" }, take: 1 },
          brief: {
            include: {
              topic: {
                include: { direction: true, pain: true, need: true },
              },
            },
          },
          publications: { orderBy: { publishedAt: "desc" }, take: 1 },
          criticReports: {
            where: { status: "completed" },
            orderBy: { createdAt: "desc" },
            take: 1,
            include: { sections: true, findings: true },
          },
        },
      })
    : null;
  const version = input.articleVersionId
    ? await prisma.articleVersion.findFirst({
        where: { id: input.articleVersionId, article: { projectId: input.projectId } },
      })
    : article?.versions[0] ?? null;
  if (!article && !version) {
    throw new PreferenceError("Для snapshot не найдена статья или версия.", 404, "ARTICLE_NOT_FOUND");
  }
  const markdown = version?.markdown ?? article?.markdown ?? "";
  const title = version?.title ?? article?.title ?? "Без названия";
  const metadata = input.metadata ?? {};
  const criticScores = Object.fromEntries(
    (article?.criticReports[0]?.sections ?? [])
      .filter((section) => typeof section.score === "number")
      .map((section) => [section.sectionType, section.score as number]),
  );
  const criticFindings = article?.criticReports[0]?.findings.length ?? 0;
  const sourceIds = Array.isArray(metadata.sourceIds)
    ? (metadata.sourceIds as string[])
    : typeof article?.brief?.requiredSources === "string"
      ? article.brief.requiredSources.split(/\n|,/).map((value) => value.trim()).filter(Boolean)
      : [];
  const features: PreferenceStructuredFeatures = extractArticleFeatures({
    title,
    markdown,
    articleType: article?.brief?.topic.format ?? (metadata.articleType as string | undefined) ?? null,
    topic: article?.brief?.topic.title ?? null,
    audience:
      article?.brief?.targetAudience ??
      article?.brief?.segment ??
      (metadata.audience as string | undefined) ??
      null,
    pain: article?.brief?.pain ?? article?.brief?.topic.pain?.title ?? null,
    need: article?.brief?.need ?? article?.brief?.topic.need?.title ?? null,
    intent: article?.brief?.searchIntent ?? article?.brief?.topic.intent ?? null,
    funnelStage: (metadata.funnelStage as string | undefined) ?? null,
    targetQuery: article?.brief?.topic.targetQuery ?? article?.brief?.mainQuery ?? null,
    sourceCount: sourceIds.length,
    criticScores,
    criticFindings,
    humanScores: (metadata.humanScores as Record<string, number> | undefined) ?? {},
    originalitySignals: (metadata.originalitySignals as string[] | undefined) ?? [],
    format: article?.brief?.topic.format ?? null,
    evidenceIds: sourceIds,
    hasCompetitiveGap: Boolean(article?.brief?.informationGap),
    hasExplicitMissingData: Array.isArray(metadata.missingData)
      ? (metadata.missingData as unknown[]).length > 0
      : false,
  });
  const publication = article?.publications[0] ?? null;
  return prisma.preferenceArtifactSnapshot.create({
    data: {
      projectId: input.projectId,
      environment: input.environment,
      testRunId: input.testRunId ?? null,
      articleId: article?.id ?? version?.articleId ?? null,
      articleVersionId: version?.id ?? null,
      title,
      briefId: article?.briefId ?? null,
      topicId: article?.brief?.topicId ?? article?.topicId ?? null,
      directionId: article?.brief?.topic.directionId ?? null,
      fullTextHash: sha256(markdown),
      structuredFeatures: json(features),
      sourceIds: json(sourceIds),
      expertDataKind: article?.brief?.expertDataKind ?? null,
      writerModelId:
        (metadata.writerModelId as string | undefined) ??
        input.modelConfigurationId ??
        null,
      criticModelIds: json((metadata.criticModelIds as string[] | undefined) ?? []),
      editorModelId: (metadata.editorModelId as string | undefined) ?? null,
      selectedAt: input.timestamp ?? new Date(),
      publishedAt: publication?.publishedAt ?? null,
      publicationId: publication?.id ?? null,
      preferenceEventId: input.eventId,
      exampleStatus: input.exampleStatus ?? "PENDING_REVIEW",
      editorComment: input.editorComment ?? null,
      metadata: json(metadata),
    },
  });
}

export async function updatePreferenceEvent(input: {
  projectId: string;
  eventId: string;
  environment?: string;
  expectedVersion?: number;
  actorId?: string;
  reason?: string | null;
  correctedReason?: string | null;
  structuredReason?: JsonRecord | null;
  learningExcluded?: boolean;
  weight?: number | null;
  temporary?: boolean;
  exampleStatus?: PreferenceExampleStatus;
  editorComment?: string | null;
}) {
  const event = await prisma.humanPreferenceEvent.findFirst({
    where: {
      id: input.eventId,
      projectId: input.projectId,
      ...(input.environment
        ? { environment: normalizeModelEnvironment(input.environment) }
        : {}),
    },
    include: { snapshot: true },
  });
  if (!event) throw new PreferenceError("Событие не найдено.", 404, "EVENT_NOT_FOUND");
  if (input.expectedVersion !== undefined && event.version !== input.expectedVersion) {
    throw new PreferenceError(
      `Stale state: ожидалась версия ${input.expectedVersion}, текущая ${event.version}.`,
      409,
      "STALE_VERSION",
    );
  }
  const before = {
    reason: event.reason,
    structuredReason: event.structuredReason,
    learningExcluded: event.learningExcluded,
    weight: event.weight,
    temporary: event.temporary,
    snapshotStatus: event.snapshot?.exampleStatus ?? null,
    snapshotComment: event.snapshot?.editorComment ?? null,
  };
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.humanPreferenceEvent.update({
      where: { id: event.id },
      data: {
        ...(input.reason !== undefined ? { reason: input.reason } : {}),
        ...(input.correctedReason !== undefined
          ? { correctedReason: input.correctedReason, correctedAt: new Date() }
          : {}),
        ...(input.structuredReason !== undefined
          ? { structuredReason: input.structuredReason ? json(input.structuredReason) : null }
          : {}),
        ...(input.learningExcluded !== undefined
          ? { learningExcluded: input.learningExcluded }
          : {}),
        ...(input.weight !== undefined
          ? { weight: input.weight === null ? 0 : Math.max(0, Math.min(5, input.weight)) }
          : {}),
        ...(input.temporary !== undefined ? { temporary: input.temporary } : {}),
        version: { increment: 1 },
      },
      include: { snapshot: true },
    });
    if (row.snapshot && (input.exampleStatus !== undefined || input.editorComment !== undefined)) {
      await tx.preferenceArtifactSnapshot.update({
        where: { id: row.snapshot.id },
        data: {
          ...(input.exampleStatus !== undefined ? { exampleStatus: input.exampleStatus } : {}),
          ...(input.editorComment !== undefined ? { editorComment: input.editorComment } : {}),
        },
      });
    }
    await recordAudit(tx, {
      projectId: input.projectId,
      action: "preference.event.update",
      entityType: "humanPreferenceEvent",
      entityId: row.id,
      summary: `Preference event ${row.eventType} обновлён.`,
      details: {
        before,
        after: {
          reason: row.reason,
          structuredReason: row.structuredReason,
          learningExcluded: row.learningExcluded,
          weight: row.weight,
          temporary: row.temporary,
          exampleStatus: input.exampleStatus ?? row.snapshot?.exampleStatus ?? null,
          editorComment: input.editorComment ?? row.snapshot?.editorComment ?? null,
        },
      },
      actor: input.actorId ?? "local-user",
    });
    return tx.humanPreferenceEvent.findUniqueOrThrow({
      where: { id: row.id },
      include: { snapshot: true },
    });
  });
  return parseEvent(updated, updated.snapshot);
}

export async function listPreferenceEvents(input: {
  projectId: string;
  environment?: string;
  eventType?: string;
  source?: string;
  taskType?: string;
  agentId?: string;
  comparisonGroupId?: string;
  includeExcluded?: boolean;
  limit?: number;
}) {
  const rows = await prisma.humanPreferenceEvent.findMany({
    where: {
      projectId: input.projectId,
      ...(input.environment ? { environment: normalizeModelEnvironment(input.environment) } : {}),
      ...(input.eventType ? { eventType: input.eventType } : {}),
      ...(input.source ? { source: input.source } : {}),
      ...(input.taskType ? { taskType: input.taskType } : {}),
      ...(input.agentId ? { agentId: input.agentId } : {}),
      ...(input.comparisonGroupId ? { comparisonGroupId: input.comparisonGroupId } : {}),
      ...(input.includeExcluded ? {} : { learningExcluded: false }),
    },
    include: { snapshot: true },
    orderBy: { timestamp: "desc" },
    take: Math.min(500, input.limit ?? 100),
  });
  return rows.map((row) => parseEvent(row, row.snapshot));
}

export async function getPreferenceSettings(projectId: string) {
  const rows = await prisma.setting.findMany({
    where: {
      projectId,
      key: {
        in: [
          PREFERENCE_ANALYSIS_THRESHOLD_KEY,
          "preferences.context_max_chars",
          "preferences.emerging_min_support",
          "preferences.consistent_min_support",
          "preferences.conflict_min_contradictions",
        ],
      },
    },
  });
  const values = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  return {
    contextMaxChars: Number(values["preferences.context_max_chars"]) || PREFERENCE_DEFAULT_SETTINGS.contextMaxChars,
    analysisEventThreshold:
      Number(values[PREFERENCE_ANALYSIS_THRESHOLD_KEY]) || PREFERENCE_DEFAULT_SETTINGS.analysisEventThreshold,
    emergingMinSupport:
      Number(values["preferences.emerging_min_support"]) || PREFERENCE_DEFAULT_SETTINGS.emergingMinSupport,
    consistentMinSupport:
      Number(values["preferences.consistent_min_support"]) || PREFERENCE_DEFAULT_SETTINGS.consistentMinSupport,
    conflictMinContradictions:
      Number(values["preferences.conflict_min_contradictions"]) ||
      PREFERENCE_DEFAULT_SETTINGS.conflictMinContradictions,
  };
}

export async function getPreferenceOverview(projectId: string, environment: string) {
  const env = normalizeModelEnvironment(environment);
  const settings = await getPreferenceSettings(projectId);
  const [
    totalEvents,
    explicitEvents,
    comparativeEvents,
    publishedSnapshots,
    rejectedAggregate,
    hypotheses,
    profiles,
    lastAnalysis,
    effectiveness,
    recentEvents,
  ] = await Promise.all([
    prisma.humanPreferenceEvent.count({ where: { projectId, environment: env, learningExcluded: false } }),
    prisma.humanPreferenceEvent.count({
      where: { projectId, environment: env, source: "EXPLICIT_USER", learningExcluded: false },
    }),
    prisma.humanPreferenceEvent.count({
      where: { projectId, environment: env, comparisonGroupId: { not: null }, learningExcluded: false },
    }),
    prisma.preferenceArtifactSnapshot.count({
      where: { projectId, environment: env, publishedAt: { not: null } },
    }),
    prisma.humanPreferenceEvent.findMany({
      where: { projectId, environment: env, learningExcluded: false },
      select: { rejectedCandidateIds: true },
    }),
    prisma.preferenceHypothesis.findMany({
      where: { projectId, environment: env },
      orderBy: { updatedAt: "desc" },
      take: 100,
    }),
    prisma.preferenceProfile.findMany({
      where: { projectId, environment: env },
      orderBy: { version: "desc" },
      take: 30,
    }),
    prisma.preferenceAnalysisRun.findFirst({
      where: { projectId, environment: env },
      orderBy: { startedAt: "desc" },
    }),
    prisma.preferenceEffectivenessTest.findMany({
      where: { projectId, environment: env },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    prisma.humanPreferenceEvent.findMany({
      where: { projectId, environment: env },
      include: { snapshot: true },
      orderBy: { timestamp: "desc" },
      take: 20,
    }),
  ]);
  const rejectedCandidates = rejectedAggregate.reduce(
    (sum, row) => sum + parseJson<string[]>(row.rejectedCandidateIds, []).length,
    0,
  );
  const currentProfile =
    profiles.find((profile) =>
      ["APPROVED_TEST", "APPROVED_STAGING", "APPROVED_PRODUCTION"].includes(profile.status),
    ) ?? null;
  const activeHypotheses = hypotheses.filter((row) =>
    ["OBSERVED_ONCE", "EMERGING", "CONSISTENT"].includes(row.status),
  );
  const conflicting = hypotheses.filter((row) => row.status === "CONFLICTING");
  const insufficientData =
    explicitEvents < 2 || totalEvents < Math.min(settings.analysisEventThreshold, 4);
  return {
    environment: env,
    totalEvents,
    explicitEvents,
    comparativeEvents,
    publishedSnapshots,
    rejectedCandidates,
    activeHypotheses,
    conflictingHypotheses: conflicting,
    hypotheses,
    profiles,
    currentProfile,
    agentsUsingProfile: [
      "audience-researcher",
      "competitor-analyst",
      "serp-researcher",
      "pain-need-analyst",
      "content-strategist",
      "content-director",
      "brief-writer",
      "expert-interviewer",
      "article-writer",
      "content-critic",
      "fact-checker",
      "seo-reviewer",
      "human-editor",
      "visual-director",
    ],
    lastAnalysis,
    effectiveness,
    recentEvents: recentEvents.map((row) => parseEvent(row, row.snapshot)),
    insufficientData,
    analysisThreshold: settings.analysisEventThreshold,
    settings,
  };
}

async function queuePreferenceEventsReady(
  projectId: string,
  environment: string,
  testRunId: string | null = null,
) {
  const settings = await getPreferenceSettings(projectId);
  const [eventsSinceAnalysis, openJob] = await Promise.all([
    prisma.humanPreferenceEvent.count({
      where: {
        projectId,
        environment,
        learningExcluded: false,
        createdAt: {
          gte: (
            await prisma.preferenceAnalysisRun.findFirst({
              where: { projectId, environment },
              orderBy: { startedAt: "desc" },
              select: { startedAt: true },
            })
          )?.startedAt ?? new Date(0),
        },
      },
    }),
    prisma.job.findFirst({
      where: {
        projectId,
        type: "preference-learning-analysis",
        status: { in: ["queued", "waiting-user", "running"] },
      },
      select: { id: true },
    }),
  ]);
  if (openJob || eventsSinceAnalysis < settings.analysisEventThreshold) return null;
  const job = await prisma.job.create({
    data: {
      projectId,
      type: "preference-learning-analysis",
      status: "waiting-user",
      title: "Preference events готовы к анализу",
      waitingFor: PREFERENCE_INBOX_WAITING.EVENTS_READY,
      payload: json({ eventCount: eventsSinceAnalysis, environment }),
      currentStage: "Ожидает запуска анализа предпочтений",
      dedupeKey: `preference-events-ready:${environment}:${eventsSinceAnalysis}`,
      testRunId,
    },
  });
  const preferenceRole = await prisma.modelRoleConfiguration.findUnique({
    where: {
      projectId_environment_role: {
        projectId,
        environment,
        role: "PREFERENCE_MODEL",
      },
    },
  });
  if (preferenceRole?.autoAnalysisEnabled) {
    const { runPreferenceAnalysis } = await import("@/lib/preference-analysis");
    await runPreferenceAnalysis({
      projectId,
      environment,
      actorId: "preference-auto-analysis",
      testRunId,
    }).catch(() => null);
  }
  return job;
}

export async function requestPreferenceAnalysis(input: {
  projectId: string;
  environment: string;
  testRunId?: string | null;
}) {
  return queuePreferenceEventsReady(
    input.projectId,
    normalizeModelEnvironment(input.environment),
    input.testRunId ?? null,
  );
}

export function reasonLabel(reason: string | null | undefined): string | null {
  if (!reason) return null;
  return PREFERENCE_REASON_LABELS[reason as PreferenceReason] ?? reason;
}

export async function captureTopicSelection(input: {
  projectId: string;
  environment: string;
  testRunId?: string | null;
  runId: string;
  topicId: string;
  topicTitle: string;
  selectionStatus: "selected" | "rejected";
  actorId?: string;
  reason?: string | null;
  taskType?: string;
  rejectedTopicIds?: string[];
  metadata?: JsonRecord;
}) {
  return createPreferenceEvent({
    projectId: input.projectId,
    environment: input.environment,
    testRunId: input.testRunId,
    actorId: input.actorId,
    eventType: input.selectionStatus === "selected" ? "TOPIC_SELECTED" : "TOPIC_REJECTED",
    entityType: "benchmarkTopic",
    entityId: input.topicId,
    comparisonGroupId: input.runId,
    selectedCandidateId: input.selectionStatus === "selected" ? input.topicId : null,
    rejectedCandidateIds: input.selectionStatus === "selected" ? input.rejectedTopicIds ?? [] : [],
    taskType: input.taskType ?? "TOPIC_DISCOVERY",
    reason: input.reason ?? null,
    source: "EXPLICIT_USER",
    metadata: {
      topicTitle: input.topicTitle,
      ...input.metadata,
    },
    dedupeKey: `benchmark-topic:${input.runId}:${input.topicId}:${input.selectionStatus}`,
  });
}

export async function captureArticleDecision(input: {
  projectId: string;
  environment: string;
  testRunId?: string | null;
  eventType: "ARTICLE_APPROVED" | "ARTICLE_RETURNED" | "ARTICLE_PREFERRED" | "ARTICLE_SECOND_PLACE" | "ARTICLE_REJECTED";
  articleId: string;
  articleVersionId?: string | null;
  actorId?: string;
  reason?: string | null;
  comparisonGroupId?: string | null;
  selectedCandidateId?: string | null;
  rejectedCandidateIds?: string[];
  modelConfigurationId?: string | null;
  metadata?: JsonRecord;
  dedupeKey?: string | null;
}) {
  return createPreferenceEvent({
    projectId: input.projectId,
    environment: input.environment,
    testRunId: input.testRunId,
    actorId: input.actorId,
    eventType: input.eventType,
    entityType: "article",
    entityId: input.articleId,
    entityVersionId: input.articleVersionId ?? null,
    comparisonGroupId: input.comparisonGroupId ?? null,
    selectedCandidateId: input.selectedCandidateId ?? input.articleId,
    rejectedCandidateIds: input.rejectedCandidateIds ?? [],
    modelConfigurationId: input.modelConfigurationId ?? null,
    taskType: "ARTICLE_WRITING",
    reason: input.reason ?? null,
    source: input.eventType === "ARTICLE_PREFERRED" ? "EXPLICIT_USER" : "WORKFLOW",
    articleId: input.articleId,
    articleVersionId: input.articleVersionId ?? null,
    metadata: {
      title: input.metadata?.title ?? null,
      ...input.metadata,
    },
    dedupeKey: input.dedupeKey ?? `article:${input.articleId}:${input.eventType}:${input.articleVersionId ?? "latest"}`,
  });
}

export async function capturePublicationPreference(input: {
  projectId: string;
  environment: string;
  publicationId: string;
  actorId?: string;
}) {
  const publication = await prisma.publication.findFirst({
    where: { id: input.publicationId, projectId: input.projectId },
    include: {
      article: {
        include: {
          versions: { orderBy: { version: "desc" }, take: 1 },
        },
      },
    },
  });
  if (!publication) {
    throw new PreferenceError("Публикация не найдена.", 404, "PUBLICATION_NOT_FOUND");
  }
  return createPreferenceEvent({
    projectId: input.projectId,
    environment: input.environment,
    testRunId: publication.testRunId,
    actorId: input.actorId,
    eventType: "ARTICLE_PUBLISHED",
    entityType: "publication",
    entityId: publication.id,
    comparisonGroupId: null,
    selectedCandidateId: publication.articleId,
    modelConfigurationId: null,
    taskType: "ARTICLE_WRITING",
    source: "PUBLICATION",
    articleId: publication.articleId,
    articleVersionId: publication.article.versions[0]?.id ?? null,
    exampleStatus: "PENDING_REVIEW",
    metadata: {
      publicationProvider: publication.provider,
      remoteStatus: publication.remoteStatus,
      externalId: publication.externalId,
      externalUrl: publication.externalUrl,
      publishedAt: publication.publishedAt?.toISOString() ?? null,
      exampleDecision: "PENDING_REVIEW",
      title: publication.article.title,
    },
    dedupeKey: `publication:${publication.id}:published`,
  });
}

export async function listPreferenceHistory(input: {
  projectId: string;
  environment: string;
  limit?: number;
}) {
  const env = normalizeModelEnvironment(input.environment);
  const [audit, profiles] = await Promise.all([
    prisma.auditLog.findMany({
      where: {
        projectId: input.projectId,
        action: { startsWith: "preference." },
      },
      orderBy: { createdAt: "desc" },
      take: Math.min(300, input.limit ?? 100),
    }),
    prisma.preferenceProfile.findMany({
      where: { projectId: input.projectId, environment: env },
      orderBy: { version: "desc" },
      take: 30,
    }),
  ]);
  return {
    audit: audit.map((row) => ({
      id: row.id,
      action: row.action,
      summary: row.summary,
      actor: row.actor,
      entityType: row.entityType,
      entityId: row.entityId,
      details: parseJson<JsonRecord | null>(row.details, null),
      createdAt: row.createdAt.toISOString(),
    })),
    profiles: profiles.map((profile) => ({
      id: profile.id,
      version: profile.version,
      status: profile.status,
      taskType: profile.taskType,
      approvedBy: profile.approvedBy,
      approvedAt: profile.approvedAt?.toISOString() ?? null,
      supersededAt: profile.supersededAt?.toISOString() ?? null,
      createdAt: profile.createdAt.toISOString(),
    })),
  };
}

export type { PreferenceStructuredFeatures };
export { PREFERENCE_REASON_LABELS };
