-- MODEL_BACKED artifact retention for manual review.
ALTER TABLE "TestRun" ADD COLUMN "retainedForManualReview" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "TestRun" ADD COLUMN "retainedAt" DATETIME;
ALTER TABLE "TestRun" ADD COLUMN "reviewStatus" TEXT;
ALTER TABLE "TestRun" ADD COLUMN "cleanupEligibleAt" DATETIME;
