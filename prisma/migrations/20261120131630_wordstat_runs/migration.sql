-- CreateTable
CREATE TABLE "WordstatRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "directionId" TEXT,
    "name" TEXT NOT NULL,
    "region" TEXT NOT NULL DEFAULT 'Россия',
    "device" TEXT NOT NULL DEFAULT 'all',
    "includeDynamics" BOOLEAN NOT NULL DEFAULT true,
    "includeRegions" BOOLEAN NOT NULL DEFAULT false,
    "maxPhrases" INTEGER NOT NULL DEFAULT 50,
    "delayMs" INTEGER NOT NULL DEFAULT 3000,
    "mode" TEXT NOT NULL DEFAULT 'visible',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "currentQueryId" TEXT,
    "currentPhrase" TEXT,
    "processedCount" INTEGER NOT NULL DEFAULT 0,
    "totalCount" INTEGER NOT NULL DEFAULT 0,
    "foundCount" INTEGER NOT NULL DEFAULT 0,
    "errorCount" INTEGER NOT NULL DEFAULT 0,
    "stopRequested" BOOLEAN NOT NULL DEFAULT false,
    "manualReason" TEXT,
    "manualInstruction" TEXT,
    "manualRequestedAt" DATETIME,
    "lastClaimedAt" DATETIME,
    "lastFinishedAt" DATETIME,
    "lastHeartbeatAt" DATETIME,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "WordstatRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WordstatRun_directionId_fkey" FOREIGN KEY ("directionId") REFERENCES "Direction" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WordstatQuery" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "seedPhrase" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "frequency" INTEGER,
    "period" TEXT,
    "source" TEXT,
    "evidencePath" TEXT,
    "screenshotPath" TEXT,
    "error" TEXT,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "WordstatQuery_runId_fkey" FOREIGN KEY ("runId") REFERENCES "WordstatRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WordstatResult" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "queryId" TEXT NOT NULL,
    "seedPhrase" TEXT NOT NULL,
    "phrase" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "frequency" INTEGER,
    "resultType" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "device" TEXT NOT NULL,
    "period" TEXT,
    "collectedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" TEXT NOT NULL,
    "evidencePath" TEXT,
    "metadata" TEXT,
    "isJunk" BOOLEAN NOT NULL DEFAULT false,
    "junkReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WordstatResult_runId_fkey" FOREIGN KEY ("runId") REFERENCES "WordstatRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WordstatResult_queryId_fkey" FOREIGN KEY ("queryId") REFERENCES "WordstatQuery" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WordstatLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'info',
    "message" TEXT NOT NULL,
    "details" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WordstatLog_runId_fkey" FOREIGN KEY ("runId") REFERENCES "WordstatRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "WordstatRun_projectId_status_idx" ON "WordstatRun"("projectId", "status");

-- CreateIndex
CREATE INDEX "WordstatRun_directionId_idx" ON "WordstatRun"("directionId");

-- CreateIndex
CREATE INDEX "WordstatQuery_runId_status_position_idx" ON "WordstatQuery"("runId", "status", "position");

-- CreateIndex
CREATE UNIQUE INDEX "WordstatQuery_runId_seedPhrase_key" ON "WordstatQuery"("runId", "seedPhrase");

-- CreateIndex
CREATE INDEX "WordstatResult_runId_resultType_idx" ON "WordstatResult"("runId", "resultType");

-- CreateIndex
CREATE INDEX "WordstatResult_runId_isJunk_idx" ON "WordstatResult"("runId", "isJunk");

-- CreateIndex
CREATE INDEX "WordstatResult_queryId_idx" ON "WordstatResult"("queryId");

-- CreateIndex
CREATE INDEX "WordstatLog_runId_createdAt_idx" ON "WordstatLog"("runId", "createdAt");
