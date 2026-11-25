import { prisma } from "@/lib/db";
import { cleanupTestRunData } from "@/lib/test-run-service";

export const RETAIN_FOR_REVIEW_ENV = "CONTENT_FACTORY_MODEL_BACKED_RETAIN";

export type RetentionPolicy = {
  enabled: boolean;
  reason: string;
};

export function validateRetentionUsage(input: {
  e2eEnabled: boolean;
  retainEnabled: boolean;
  realEnabled: boolean;
}): { allowed: boolean; reason: string } {
  if (!input.retainEnabled) return { allowed: true, reason: "AUTO_CLEANUP" };
  if (!input.e2eEnabled) return { allowed: false, reason: "RETAIN_REQUIRES_E2E_FLAG" };
  return { allowed: true, reason: input.realEnabled ? "REAL_RETAIN" : "MOCK_RETAIN_E2E" };
}

/**
 * Retention — Always opt-in and only inside the dedicated model-backed E2E script.
 * Safe E2E and ordinary mock E2E never set this flag and therefore keep auto-cleanup.
 */
export function retentionPolicy(input: {
  env?: Record<string, string | undefined>;
  e2eEnabled: boolean;
}): RetentionPolicy {
  const env = input.env ?? process.env;
  if (env[RETAIN_FOR_REVIEW_ENV] !== "true") {
    return { enabled: false, reason: "AUTO_CLEANUP" };
  }
  if (!input.e2eEnabled) {
    return { enabled: false, reason: "RETAIN_REQUIRES_E2E_FLAG" };
  }
  return { enabled: true, reason: "RETAIN_FOR_MANUAL_REVIEW" };
}

export type RetainedArtifactSummary = {
  testRunId: string;
  testRunStatus: string;
  factoryRuns: number;
  topics: number;
  titleVariants: number;
  briefs: number;
  factoryVariants: number;
  articles: number;
  articleVersions: number;
  modelCallTraces: number;
  reservations: number;
  sources: number;
  claims: number;
  retainedForManualReview: boolean;
  retainedAt: string | null;
  reviewStatus: string | null;
  cleanupEligibleAt: string | null;
};

export async function retainedArtifactSummary(testRunId: string): Promise<RetainedArtifactSummary> {
  const testRun = await prisma.testRun.findUnique({ where: { id: testRunId } });
  if (!testRun) throw new Error(`TestRun ${testRunId} не найден.`);
  return {
    testRunId,
    testRunStatus: testRun.status,
    factoryRuns: await prisma.factoryRun.count({ where: { testRunId } }),
    topics: await prisma.topic.count({ where: { testRunId } }),
    titleVariants: await prisma.titleVariant.count({ where: { testRunId } }),
    briefs: await prisma.brief.count({ where: { testRunId } }),
    factoryVariants: await prisma.factoryVariant.count({ where: { factoryRun: { testRunId } } }),
    articles: await prisma.article.count({ where: { testRunId } }),
    articleVersions: await prisma.articleVersion.count({ where: { article: { testRunId } } }),
    modelCallTraces: await prisma.modelCallTrace.count({ where: { testRunId } }),
    reservations: await prisma.modelGenerationReservation.count({ where: { testRunId } }),
    sources: await prisma.source.count({ where: { testRunId } }),
    claims: await prisma.claim.count({ where: { testRunId } }),
    retainedForManualReview: testRun.retainedForManualReview,
    retainedAt: testRun.retainedAt?.toISOString() ?? null,
    reviewStatus: testRun.reviewStatus,
    cleanupEligibleAt: testRun.cleanupEligibleAt?.toISOString() ?? null,
  };
}

export async function markRunAwaitingManualReview(input: {
  testRunId: string;
  reviewStatus?: string;
}) {
  return prisma.testRun.update({
    where: { id: input.testRunId },
    data: {
      status: "AWAITING_MANUAL_REVIEW",
      retainedForManualReview: true,
      retainedAt: new Date(),
      reviewStatus: input.reviewStatus ?? "PENDING_MANUAL_REVIEW",
      cleanupEligibleAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      finishedAt: new Date(),
    },
  });
}

export async function cleanupRetainedRun(testRunId: string) {
  const run = await prisma.testRun.findUnique({ where: { id: testRunId } });
  if (!run) return { idempotent: true as const, message: `TestRun ${testRunId} не найден; удалять нечего.` };
  if (run.status === "cleaned") return { idempotent: true as const, message: `TestRun ${testRunId} уже очищен.` };
  if (run.retainedForManualReview !== true) {
    throw new Error(`TestRun ${testRunId} не помечен как retention-run; явная очистка запрещена.`);
  }
  const before = await retainedArtifactSummary(testRunId);
  await prisma.modelGenerationReservation.deleteMany({ where: { testRunId } });
  await cleanupTestRunData(run.projectId, testRunId);
  await prisma.testRun.update({
    where: { id: testRunId },
    data: {
      status: "cleaned",
      retainedForManualReview: false,
      reviewStatus: "CLEANED",
      cleanedAt: new Date(),
    },
  });
  return { idempotent: false as const, before };
}
