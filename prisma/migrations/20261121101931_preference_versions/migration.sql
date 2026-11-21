-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_HumanPreferenceEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "testRunId" TEXT,
    "actorId" TEXT NOT NULL DEFAULT 'local-user',
    "eventType" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "entityVersionId" TEXT,
    "comparisonGroupId" TEXT,
    "selectedCandidateId" TEXT,
    "rejectedCandidateIds" TEXT,
    "modelConfigurationId" TEXT,
    "agentId" TEXT,
    "modelRole" TEXT,
    "taskType" TEXT,
    "timestamp" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT,
    "structuredReason" TEXT,
    "source" TEXT NOT NULL DEFAULT 'EXPLICIT_USER',
    "confidence" REAL NOT NULL DEFAULT 1,
    "metadata" TEXT,
    "learningExcluded" BOOLEAN NOT NULL DEFAULT false,
    "weight" REAL NOT NULL DEFAULT 1,
    "temporary" BOOLEAN NOT NULL DEFAULT false,
    "correctedReason" TEXT,
    "correctedAt" DATETIME,
    "version" INTEGER NOT NULL DEFAULT 1,
    "dedupeKey" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "HumanPreferenceEvent_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_HumanPreferenceEvent" ("actorId", "agentId", "comparisonGroupId", "confidence", "correctedAt", "correctedReason", "createdAt", "dedupeKey", "entityId", "entityType", "entityVersionId", "environment", "eventType", "id", "learningExcluded", "metadata", "modelConfigurationId", "modelRole", "projectId", "reason", "rejectedCandidateIds", "selectedCandidateId", "source", "structuredReason", "taskType", "temporary", "testRunId", "timestamp", "updatedAt", "weight") SELECT "actorId", "agentId", "comparisonGroupId", "confidence", "correctedAt", "correctedReason", "createdAt", "dedupeKey", "entityId", "entityType", "entityVersionId", "environment", "eventType", "id", "learningExcluded", "metadata", "modelConfigurationId", "modelRole", "projectId", "reason", "rejectedCandidateIds", "selectedCandidateId", "source", "structuredReason", "taskType", "temporary", "testRunId", "timestamp", "updatedAt", "weight" FROM "HumanPreferenceEvent";
DROP TABLE "HumanPreferenceEvent";
ALTER TABLE "new_HumanPreferenceEvent" RENAME TO "HumanPreferenceEvent";
CREATE INDEX "HumanPreferenceEvent_projectId_environment_timestamp_idx" ON "HumanPreferenceEvent"("projectId", "environment", "timestamp");
CREATE INDEX "HumanPreferenceEvent_projectId_taskType_eventType_idx" ON "HumanPreferenceEvent"("projectId", "taskType", "eventType");
CREATE INDEX "HumanPreferenceEvent_projectId_comparisonGroupId_idx" ON "HumanPreferenceEvent"("projectId", "comparisonGroupId");
CREATE INDEX "HumanPreferenceEvent_testRunId_idx" ON "HumanPreferenceEvent"("testRunId");
CREATE UNIQUE INDEX "HumanPreferenceEvent_projectId_dedupeKey_key" ON "HumanPreferenceEvent"("projectId", "dedupeKey");
CREATE TABLE "new_PreferenceHypothesis" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "scope" TEXT NOT NULL,
    "scopeValue" TEXT,
    "taskType" TEXT,
    "articleType" TEXT,
    "audience" TEXT,
    "intent" TEXT,
    "modelRole" TEXT,
    "agentId" TEXT,
    "hypothesis" TEXT NOT NULL,
    "feature" TEXT NOT NULL,
    "preferredValue" TEXT,
    "avoidedValue" TEXT,
    "confidence" REAL NOT NULL DEFAULT 0,
    "supportCount" INTEGER NOT NULL DEFAULT 0,
    "contradictionCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'OBSERVED_ONCE',
    "evidenceEventIds" TEXT NOT NULL,
    "metadata" TEXT,
    "importKey" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "reviewedBy" TEXT,
    "reviewedAt" DATETIME,
    "expiresAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PreferenceHypothesis_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_PreferenceHypothesis" ("agentId", "articleType", "audience", "avoidedValue", "confidence", "contradictionCount", "createdAt", "environment", "evidenceEventIds", "expiresAt", "feature", "hypothesis", "id", "importKey", "intent", "metadata", "modelRole", "preferredValue", "projectId", "reviewedAt", "reviewedBy", "scope", "scopeValue", "status", "supportCount", "taskType", "updatedAt") SELECT "agentId", "articleType", "audience", "avoidedValue", "confidence", "contradictionCount", "createdAt", "environment", "evidenceEventIds", "expiresAt", "feature", "hypothesis", "id", "importKey", "intent", "metadata", "modelRole", "preferredValue", "projectId", "reviewedAt", "reviewedBy", "scope", "scopeValue", "status", "supportCount", "taskType", "updatedAt" FROM "PreferenceHypothesis";
DROP TABLE "PreferenceHypothesis";
ALTER TABLE "new_PreferenceHypothesis" RENAME TO "PreferenceHypothesis";
CREATE INDEX "PreferenceHypothesis_projectId_environment_status_idx" ON "PreferenceHypothesis"("projectId", "environment", "status");
CREATE INDEX "PreferenceHypothesis_projectId_scope_taskType_idx" ON "PreferenceHypothesis"("projectId", "scope", "taskType");
CREATE UNIQUE INDEX "PreferenceHypothesis_projectId_importKey_key" ON "PreferenceHypothesis"("projectId", "importKey");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
