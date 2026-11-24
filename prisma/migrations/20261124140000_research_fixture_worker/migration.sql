ALTER TABLE "ComprehensiveResearch" ADD COLUMN "workerState" TEXT NOT NULL DEFAULT 'NOT_STARTED';
ALTER TABLE "ComprehensiveResearch" ADD COLUMN "currentBlockKey" TEXT;
ALTER TABLE "ComprehensiveResearch" ADD COLUMN "workerStartedAt" DATETIME;
ALTER TABLE "ComprehensiveResearch" ADD COLUMN "lastHeartbeatAt" DATETIME;
ALTER TABLE "ComprehensiveResearch" ADD COLUMN "lastOperation" TEXT;
ALTER TABLE "ComprehensiveResearch" ADD COLUMN "workerError" TEXT;

UPDATE "ComprehensiveResearch"
SET "status" = 'waiting_for_agent'
WHERE "status" = 'running' AND "lastHeartbeatAt" IS NULL;
