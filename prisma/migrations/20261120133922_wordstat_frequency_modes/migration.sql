-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_WordstatQuery" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "seedPhrase" TEXT NOT NULL,
    "sourceExpression" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL DEFAULT 'broad',
    "frequencyType" TEXT NOT NULL DEFAULT 'broad',
    "operator" TEXT NOT NULL DEFAULT '',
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
INSERT INTO "new_WordstatQuery" ("attempts", "createdAt", "error", "evidencePath", "finishedAt", "frequency", "id", "period", "position", "runId", "screenshotPath", "seedPhrase", "source", "startedAt", "status", "updatedAt") SELECT "attempts", "createdAt", "error", "evidencePath", "finishedAt", "frequency", "id", "period", "position", "runId", "screenshotPath", "seedPhrase", "source", "startedAt", "status", "updatedAt" FROM "WordstatQuery";
DROP TABLE "WordstatQuery";
ALTER TABLE "new_WordstatQuery" RENAME TO "WordstatQuery";
CREATE INDEX "WordstatQuery_runId_status_position_idx" ON "WordstatQuery"("runId", "status", "position");
CREATE UNIQUE INDEX "WordstatQuery_runId_sourceExpression_key" ON "WordstatQuery"("runId", "sourceExpression");
CREATE TABLE "new_WordstatResult" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "queryId" TEXT NOT NULL,
    "seedPhrase" TEXT NOT NULL,
    "phrase" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "frequencyType" TEXT NOT NULL DEFAULT 'broad',
    "operator" TEXT NOT NULL DEFAULT '',
    "sourceExpression" TEXT NOT NULL DEFAULT '',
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
INSERT INTO "new_WordstatResult" ("collectedAt", "createdAt", "device", "evidencePath", "frequency", "id", "isJunk", "junkReason", "metadata", "normalized", "period", "phrase", "queryId", "region", "resultType", "runId", "seedPhrase", "source") SELECT "collectedAt", "createdAt", "device", "evidencePath", "frequency", "id", "isJunk", "junkReason", "metadata", "normalized", "period", "phrase", "queryId", "region", "resultType", "runId", "seedPhrase", "source" FROM "WordstatResult";
DROP TABLE "WordstatResult";
ALTER TABLE "new_WordstatResult" RENAME TO "WordstatResult";
CREATE INDEX "WordstatResult_runId_resultType_idx" ON "WordstatResult"("runId", "resultType");
CREATE INDEX "WordstatResult_runId_isJunk_idx" ON "WordstatResult"("runId", "isJunk");
CREATE INDEX "WordstatResult_queryId_idx" ON "WordstatResult"("queryId");
CREATE TABLE "new_WordstatRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "directionId" TEXT,
    "name" TEXT NOT NULL,
    "region" TEXT NOT NULL DEFAULT 'Россия',
    "device" TEXT NOT NULL DEFAULT 'all',
    "includeDynamics" BOOLEAN NOT NULL DEFAULT true,
    "includeRegions" BOOLEAN NOT NULL DEFAULT false,
    "collectPhrase" BOOLEAN NOT NULL DEFAULT true,
    "collectWordForms" BOOLEAN NOT NULL DEFAULT false,
    "collectExact" BOOLEAN NOT NULL DEFAULT false,
    "refineTop" INTEGER NOT NULL DEFAULT 10,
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
INSERT INTO "new_WordstatRun" ("createdAt", "currentPhrase", "currentQueryId", "delayMs", "device", "directionId", "errorCount", "finishedAt", "foundCount", "id", "includeDynamics", "includeRegions", "lastClaimedAt", "lastFinishedAt", "lastHeartbeatAt", "manualInstruction", "manualReason", "manualRequestedAt", "maxPhrases", "mode", "name", "processedCount", "projectId", "region", "startedAt", "status", "stopRequested", "totalCount", "updatedAt") SELECT "createdAt", "currentPhrase", "currentQueryId", "delayMs", "device", "directionId", "errorCount", "finishedAt", "foundCount", "id", "includeDynamics", "includeRegions", "lastClaimedAt", "lastFinishedAt", "lastHeartbeatAt", "manualInstruction", "manualReason", "manualRequestedAt", "maxPhrases", "mode", "name", "processedCount", "projectId", "region", "startedAt", "status", "stopRequested", "totalCount", "updatedAt" FROM "WordstatRun";
DROP TABLE "WordstatRun";
ALTER TABLE "new_WordstatRun" RENAME TO "WordstatRun";
CREATE INDEX "WordstatRun_projectId_status_idx" ON "WordstatRun"("projectId", "status");
CREATE INDEX "WordstatRun_directionId_idx" ON "WordstatRun"("directionId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
