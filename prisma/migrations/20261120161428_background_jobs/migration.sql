-- CreateTable
CREATE TABLE "JobLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jobId" TEXT NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'info',
    "message" TEXT NOT NULL,
    "data" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "JobLog_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Job" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "title" TEXT NOT NULL,
    "payload" TEXT,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "currentStage" TEXT,
    "result" TEXT,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "dedupeKey" TEXT,
    "relatedType" TEXT,
    "relatedId" TEXT,
    "lockedBy" TEXT,
    "lockedAt" DATETIME,
    "heartbeatAt" DATETIME,
    "waitingFor" TEXT,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Job_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Job" ("createdAt", "error", "finishedAt", "id", "payload", "projectId", "result", "startedAt", "status", "title", "type", "updatedAt") SELECT "createdAt", "error", "finishedAt", "id", "payload", "projectId", "result", "startedAt", "status", "title", "type", "updatedAt" FROM "Job";
UPDATE "new_Job" SET "status" = 'completed' WHERE "status" = 'succeeded';
UPDATE "new_Job" SET "status" = 'waiting-user' WHERE "status" = 'blocked';
UPDATE "new_Job" SET "type" = 'wordstat-research' WHERE "type" = 'research.wordstat';
UPDATE "new_Job" SET "type" = 'brief-generation' WHERE "type" = 'editorial.brief';
UPDATE "new_Job" SET "type" = 'cms-publish' WHERE "type" = 'publish.cms';
UPDATE "new_Job" SET "type" = 'image-generation' WHERE "type" = 'image.generate';
UPDATE "new_Job" SET "type" = 'seo-review' WHERE "type" = 'seo.review';
DROP TABLE "Job";
ALTER TABLE "new_Job" RENAME TO "Job";
CREATE INDEX "Job_projectId_status_idx" ON "Job"("projectId", "status");
CREATE INDEX "Job_type_idx" ON "Job"("type");
CREATE INDEX "Job_relatedType_relatedId_idx" ON "Job"("relatedType", "relatedId");
CREATE UNIQUE INDEX "Job_projectId_dedupeKey_key" ON "Job"("projectId", "dedupeKey");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "JobLog_jobId_createdAt_idx" ON "JobLog"("jobId", "createdAt");
