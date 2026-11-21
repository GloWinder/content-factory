-- AlterTable
ALTER TABLE "Job" ADD COLUMN "preferenceContextHash" TEXT;
ALTER TABLE "Job" ADD COLUMN "preferenceContextJson" TEXT;
ALTER TABLE "Job" ADD COLUMN "preferenceProfileVersion" INTEGER;

-- CreateTable
CREATE TABLE "HumanPreferenceEvent" (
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
    "dedupeKey" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "HumanPreferenceEvent_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PreferenceArtifactSnapshot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "testRunId" TEXT,
    "articleId" TEXT,
    "articleVersionId" TEXT,
    "title" TEXT,
    "briefId" TEXT,
    "topicId" TEXT,
    "directionId" TEXT,
    "fullTextHash" TEXT NOT NULL,
    "structuredFeatures" TEXT NOT NULL,
    "sourceIds" TEXT,
    "expertDataKind" TEXT,
    "writerModelId" TEXT,
    "criticModelIds" TEXT,
    "editorModelId" TEXT,
    "selectedAt" DATETIME,
    "publishedAt" DATETIME,
    "publicationId" TEXT,
    "preferenceEventId" TEXT NOT NULL,
    "exampleStatus" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
    "editorComment" TEXT,
    "metadata" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PreferenceArtifactSnapshot_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PreferenceArtifactSnapshot_preferenceEventId_fkey" FOREIGN KEY ("preferenceEventId") REFERENCES "HumanPreferenceEvent" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PreferenceHypothesis" (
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
    "reviewedBy" TEXT,
    "reviewedAt" DATETIME,
    "expiresAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PreferenceHypothesis_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PreferenceProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "scope" TEXT NOT NULL DEFAULT 'PROJECT',
    "scopeValue" TEXT,
    "taskType" TEXT,
    "articleType" TEXT,
    "audience" TEXT,
    "intent" TEXT,
    "profile" TEXT NOT NULL,
    "positiveRules" TEXT NOT NULL,
    "negativeRules" TEXT NOT NULL,
    "examples" TEXT NOT NULL,
    "counterExamples" TEXT NOT NULL,
    "evidenceSummary" TEXT,
    "hypothesisIds" TEXT,
    "driftStatus" TEXT NOT NULL DEFAULT 'STABLE',
    "importKey" TEXT,
    "testRunId" TEXT,
    "rejectionReason" TEXT,
    "createdBy" TEXT NOT NULL DEFAULT 'local-user',
    "approvedBy" TEXT,
    "approvedAt" DATETIME,
    "supersededAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PreferenceProfile_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PreferenceEffectivenessTest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "testRunId" TEXT,
    "profileId" TEXT NOT NULL,
    "taskType" TEXT NOT NULL,
    "agentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "withoutProfileJson" TEXT,
    "withProfileJson" TEXT,
    "blindEvaluationJson" TEXT,
    "metricsJson" TEXT,
    "notes" TEXT,
    "createdBy" TEXT NOT NULL DEFAULT 'local-user',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PreferenceEffectivenessTest_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PreferenceAnalysisRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "testRunId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "eventCount" INTEGER NOT NULL DEFAULT 0,
    "hypothesisCount" INTEGER NOT NULL DEFAULT 0,
    "profileId" TEXT,
    "metadata" TEXT,
    "error" TEXT,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" DATETIME,
    "createdBy" TEXT NOT NULL DEFAULT 'local-user',
    CONSTRAINT "PreferenceAnalysisRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ModelRoleConfiguration" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "primaryModelConfigurationId" TEXT,
    "fallbackModelConfigurationId" TEXT,
    "budgetModelConfigurationId" TEXT,
    "reviewerModelConfigurationId" TEXT,
    "fallbackEnabled" BOOLEAN NOT NULL DEFAULT true,
    "budgetFallbackEnabled" BOOLEAN NOT NULL DEFAULT false,
    "requireDifferentReviewer" BOOLEAN NOT NULL DEFAULT false,
    "reasoningMode" TEXT NOT NULL DEFAULT 'STANDARD',
    "temperature" REAL,
    "topP" REAL,
    "maxOutputTokens" INTEGER,
    "timeoutSeconds" INTEGER NOT NULL DEFAULT 120,
    "maxRetries" INTEGER NOT NULL DEFAULT 0,
    "concurrency" INTEGER NOT NULL DEFAULT 1,
    "monthlyCallLimit" INTEGER,
    "monthlyTokenLimit" INTEGER,
    "monthlyCostLimit" REAL,
    "batchSize" INTEGER,
    "minimumEvidence" INTEGER,
    "autoAnalysisEnabled" BOOLEAN NOT NULL DEFAULT false,
    "humanApprovalRequired" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NOT_CONFIGURED',
    "version" INTEGER NOT NULL DEFAULT 1,
    "testRunId" TEXT,
    "createdBy" TEXT NOT NULL DEFAULT 'local-user',
    "updatedBy" TEXT NOT NULL DEFAULT 'local-user',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ModelRoleConfiguration_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_ModelRoleConfiguration" ("budgetFallbackEnabled", "budgetModelConfigurationId", "concurrency", "createdAt", "createdBy", "enabled", "environment", "fallbackEnabled", "fallbackModelConfigurationId", "id", "maxOutputTokens", "maxRetries", "monthlyCallLimit", "monthlyCostLimit", "monthlyTokenLimit", "notes", "primaryModelConfigurationId", "projectId", "reasoningMode", "requireDifferentReviewer", "reviewerModelConfigurationId", "role", "status", "temperature", "testRunId", "timeoutSeconds", "topP", "updatedAt", "updatedBy", "version") SELECT "budgetFallbackEnabled", "budgetModelConfigurationId", "concurrency", "createdAt", "createdBy", "enabled", "environment", "fallbackEnabled", "fallbackModelConfigurationId", "id", "maxOutputTokens", "maxRetries", "monthlyCallLimit", "monthlyCostLimit", "monthlyTokenLimit", "notes", "primaryModelConfigurationId", "projectId", "reasoningMode", "requireDifferentReviewer", "reviewerModelConfigurationId", "role", "status", "temperature", "testRunId", "timeoutSeconds", "topP", "updatedAt", "updatedBy", "version" FROM "ModelRoleConfiguration";
DROP TABLE "ModelRoleConfiguration";
ALTER TABLE "new_ModelRoleConfiguration" RENAME TO "ModelRoleConfiguration";
CREATE INDEX "ModelRoleConfiguration_projectId_environment_status_idx" ON "ModelRoleConfiguration"("projectId", "environment", "status");
CREATE INDEX "ModelRoleConfiguration_testRunId_idx" ON "ModelRoleConfiguration"("testRunId");
CREATE UNIQUE INDEX "ModelRoleConfiguration_projectId_environment_role_key" ON "ModelRoleConfiguration"("projectId", "environment", "role");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "HumanPreferenceEvent_projectId_environment_timestamp_idx" ON "HumanPreferenceEvent"("projectId", "environment", "timestamp");

-- CreateIndex
CREATE INDEX "HumanPreferenceEvent_projectId_taskType_eventType_idx" ON "HumanPreferenceEvent"("projectId", "taskType", "eventType");

-- CreateIndex
CREATE INDEX "HumanPreferenceEvent_projectId_comparisonGroupId_idx" ON "HumanPreferenceEvent"("projectId", "comparisonGroupId");

-- CreateIndex
CREATE INDEX "HumanPreferenceEvent_testRunId_idx" ON "HumanPreferenceEvent"("testRunId");

-- CreateIndex
CREATE UNIQUE INDEX "HumanPreferenceEvent_projectId_dedupeKey_key" ON "HumanPreferenceEvent"("projectId", "dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX "PreferenceArtifactSnapshot_preferenceEventId_key" ON "PreferenceArtifactSnapshot"("preferenceEventId");

-- CreateIndex
CREATE INDEX "PreferenceArtifactSnapshot_projectId_environment_exampleStatus_idx" ON "PreferenceArtifactSnapshot"("projectId", "environment", "exampleStatus");

-- CreateIndex
CREATE INDEX "PreferenceArtifactSnapshot_articleId_idx" ON "PreferenceArtifactSnapshot"("articleId");

-- CreateIndex
CREATE INDEX "PreferenceArtifactSnapshot_testRunId_idx" ON "PreferenceArtifactSnapshot"("testRunId");

-- CreateIndex
CREATE INDEX "PreferenceHypothesis_projectId_environment_status_idx" ON "PreferenceHypothesis"("projectId", "environment", "status");

-- CreateIndex
CREATE INDEX "PreferenceHypothesis_projectId_scope_taskType_idx" ON "PreferenceHypothesis"("projectId", "scope", "taskType");

-- CreateIndex
CREATE UNIQUE INDEX "PreferenceHypothesis_projectId_importKey_key" ON "PreferenceHypothesis"("projectId", "importKey");

-- CreateIndex
CREATE INDEX "PreferenceProfile_projectId_environment_status_idx" ON "PreferenceProfile"("projectId", "environment", "status");

-- CreateIndex
CREATE INDEX "PreferenceProfile_projectId_taskType_status_idx" ON "PreferenceProfile"("projectId", "taskType", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PreferenceProfile_projectId_environment_version_key" ON "PreferenceProfile"("projectId", "environment", "version");

-- CreateIndex
CREATE UNIQUE INDEX "PreferenceProfile_projectId_importKey_key" ON "PreferenceProfile"("projectId", "importKey");

-- CreateIndex
CREATE INDEX "PreferenceEffectivenessTest_projectId_environment_profileId_idx" ON "PreferenceEffectivenessTest"("projectId", "environment", "profileId");

-- CreateIndex
CREATE INDEX "PreferenceEffectivenessTest_testRunId_idx" ON "PreferenceEffectivenessTest"("testRunId");

-- CreateIndex
CREATE INDEX "PreferenceAnalysisRun_projectId_environment_startedAt_idx" ON "PreferenceAnalysisRun"("projectId", "environment", "startedAt");

-- CreateIndex
CREATE INDEX "PreferenceAnalysisRun_testRunId_idx" ON "PreferenceAnalysisRun"("testRunId");
