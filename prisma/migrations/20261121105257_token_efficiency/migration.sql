-- AlterTable
ALTER TABLE "Job" ADD COLUMN "contextPackageId" TEXT;
ALTER TABLE "Job" ADD COLUMN "contextPackageVersion" INTEGER;

-- AlterTable
ALTER TABLE "ModelRoleConfiguration" ADD COLUMN "excludedTaskTypes" TEXT;
ALTER TABLE "ModelRoleConfiguration" ADD COLUMN "minimumCallsForAnalysis" INTEGER;
ALTER TABLE "ModelRoleConfiguration" ADD COLUMN "minimumTokensForAnalysis" INTEGER;
ALTER TABLE "ModelRoleConfiguration" ADD COLUMN "optimizationEnvironment" TEXT;
ALTER TABLE "ModelRoleConfiguration" ADD COLUMN "qualityTolerance" REAL;

-- CreateTable
CREATE TABLE "ModelCallTrace" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "testRunId" TEXT,
    "jobId" TEXT,
    "agentId" TEXT,
    "taskType" TEXT,
    "modelRole" TEXT,
    "requestedModelId" TEXT,
    "actualResponseModel" TEXT,
    "fallbackUsed" BOOLEAN NOT NULL DEFAULT false,
    "fallbackReason" TEXT,
    "contextPackageId" TEXT,
    "contextVersion" INTEGER,
    "promptHash" TEXT,
    "staticPrefixHash" TEXT,
    "dynamicContextHash" TEXT,
    "responseCacheKey" TEXT,
    "responseHash" TEXT,
    "cacheEligible" BOOLEAN NOT NULL DEFAULT false,
    "cacheReported" BOOLEAN NOT NULL DEFAULT false,
    "cacheHit" BOOLEAN NOT NULL DEFAULT false,
    "cacheWriteTokens" INTEGER,
    "inputTokens" INTEGER,
    "cachedInputTokens" INTEGER,
    "outputTokens" INTEGER,
    "reasoningTokens" INTEGER,
    "totalTokens" INTEGER,
    "estimatedCost" REAL,
    "providerReportedCost" REAL,
    "listCost" REAL,
    "goAllowanceCost" REAL,
    "billingSource" TEXT,
    "latencyMs" INTEGER,
    "timeToFirstTokenMs" INTEGER,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "finishReason" TEXT,
    "qualityEvaluationId" TEXT,
    "preferenceProfileVersion" INTEGER,
    "articleVersionId" TEXT,
    "sourceVersionHash" TEXT,
    "freshnessExpiresAt" DATETIME,
    "metadata" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" DATETIME,
    CONSTRAINT "ModelCallTrace_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ContextManifest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "modelCallTraceId" TEXT NOT NULL,
    "contextItemType" TEXT NOT NULL,
    "sourceEntityType" TEXT NOT NULL,
    "sourceEntityId" TEXT,
    "versionId" TEXT,
    "tokenEstimate" INTEGER,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "selectedReason" TEXT,
    "omittedReason" TEXT,
    "relevanceScore" REAL,
    "contentHash" TEXT,
    "orderIndex" INTEGER NOT NULL DEFAULT 0,
    "cacheable" BOOLEAN NOT NULL DEFAULT false,
    "testRunId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContextManifest_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ContextPackage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "taskType" TEXT NOT NULL,
    "agentId" TEXT,
    "modelRole" TEXT,
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "staticPrefix" TEXT NOT NULL,
    "dynamicContext" TEXT NOT NULL,
    "requiredItems" TEXT NOT NULL,
    "optionalItems" TEXT NOT NULL,
    "tokenBudget" INTEGER,
    "outputBudget" INTEGER,
    "qualityPolicy" TEXT,
    "cachePolicy" TEXT,
    "testRunId" TEXT,
    "createdBy" TEXT NOT NULL DEFAULT 'local-user',
    "approvedBy" TEXT,
    "approvedAt" DATETIME,
    "supersededAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ContextPackage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TokenOptimizationRecommendation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "testRunId" TEXT,
    "agentId" TEXT,
    "taskType" TEXT,
    "modelRole" TEXT,
    "recommendationType" TEXT NOT NULL,
    "baselinePeriod" TEXT,
    "sampleSize" INTEGER NOT NULL DEFAULT 0,
    "currentTokens" INTEGER,
    "expectedTokens" INTEGER,
    "actualTokensAfterTest" INTEGER,
    "currentCost" REAL,
    "expectedCost" REAL,
    "actualCostAfterTest" REAL,
    "qualityBaseline" REAL,
    "qualityAfterTest" REAL,
    "riskLevel" TEXT NOT NULL DEFAULT 'LOW',
    "confidence" REAL NOT NULL DEFAULT 0,
    "rationale" TEXT NOT NULL,
    "affectedContextItems" TEXT,
    "evidenceJson" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PROPOSED',
    "version" INTEGER NOT NULL DEFAULT 1,
    "contextPackageId" TEXT,
    "createdBy" TEXT NOT NULL DEFAULT 'local-user',
    "reviewedAt" DATETIME,
    "appliedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TokenOptimizationRecommendation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TokenOptimizationExperiment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "testRunId" TEXT,
    "recommendationId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "factorChanged" TEXT NOT NULL,
    "baselineJson" TEXT,
    "optimizedJson" TEXT,
    "metricsJson" TEXT,
    "qualityGatesJson" TEXT,
    "verdict" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "sampleSize" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdBy" TEXT NOT NULL DEFAULT 'local-user',
    "approvedBy" TEXT,
    "approvedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TokenOptimizationExperiment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TokenBudget" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "scopeType" TEXT NOT NULL,
    "scopeValue" TEXT,
    "periodType" TEXT NOT NULL,
    "limitType" TEXT NOT NULL,
    "limitValue" REAL NOT NULL,
    "warningThreshold" REAL NOT NULL DEFAULT 0.8,
    "action" TEXT NOT NULL DEFAULT 'WARN',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "testRunId" TEXT,
    "createdBy" TEXT NOT NULL DEFAULT 'local-user',
    "updatedBy" TEXT NOT NULL DEFAULT 'local-user',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TokenBudget_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TokenEfficiencyAnalysisRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "testRunId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "callCount" INTEGER NOT NULL DEFAULT 0,
    "totalTokens" INTEGER,
    "recommendationCount" INTEGER NOT NULL DEFAULT 0,
    "periodStart" DATETIME,
    "periodEnd" DATETIME,
    "metadata" TEXT,
    "error" TEXT,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" DATETIME,
    "createdBy" TEXT NOT NULL DEFAULT 'local-user',
    CONSTRAINT "TokenEfficiencyAnalysisRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ModelCallTrace_projectId_environment_createdAt_idx" ON "ModelCallTrace"("projectId", "environment", "createdAt");

-- CreateIndex
CREATE INDEX "ModelCallTrace_projectId_taskType_status_idx" ON "ModelCallTrace"("projectId", "taskType", "status");

-- CreateIndex
CREATE INDEX "ModelCallTrace_projectId_agentId_createdAt_idx" ON "ModelCallTrace"("projectId", "agentId", "createdAt");

-- CreateIndex
CREATE INDEX "ModelCallTrace_projectId_promptHash_idx" ON "ModelCallTrace"("projectId", "promptHash");

-- CreateIndex
CREATE INDEX "ModelCallTrace_projectId_staticPrefixHash_idx" ON "ModelCallTrace"("projectId", "staticPrefixHash");

-- CreateIndex
CREATE INDEX "ModelCallTrace_testRunId_idx" ON "ModelCallTrace"("testRunId");

-- CreateIndex
CREATE INDEX "ModelCallTrace_jobId_idx" ON "ModelCallTrace"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "ModelCallTrace_projectId_responseCacheKey_key" ON "ModelCallTrace"("projectId", "responseCacheKey");

-- CreateIndex
CREATE INDEX "ContextManifest_projectId_modelCallTraceId_idx" ON "ContextManifest"("projectId", "modelCallTraceId");

-- CreateIndex
CREATE INDEX "ContextManifest_projectId_contextItemType_idx" ON "ContextManifest"("projectId", "contextItemType");

-- CreateIndex
CREATE INDEX "ContextManifest_testRunId_idx" ON "ContextManifest"("testRunId");

-- CreateIndex
CREATE INDEX "ContextPackage_projectId_environment_status_idx" ON "ContextPackage"("projectId", "environment", "status");

-- CreateIndex
CREATE INDEX "ContextPackage_projectId_taskType_status_idx" ON "ContextPackage"("projectId", "taskType", "status");

-- CreateIndex
CREATE INDEX "ContextPackage_testRunId_idx" ON "ContextPackage"("testRunId");

-- CreateIndex
CREATE UNIQUE INDEX "ContextPackage_projectId_environment_taskType_agentId_modelRole_version_key" ON "ContextPackage"("projectId", "environment", "taskType", "agentId", "modelRole", "version");

-- CreateIndex
CREATE INDEX "TokenOptimizationRecommendation_projectId_environment_status_idx" ON "TokenOptimizationRecommendation"("projectId", "environment", "status");

-- CreateIndex
CREATE INDEX "TokenOptimizationRecommendation_projectId_taskType_recommendationType_idx" ON "TokenOptimizationRecommendation"("projectId", "taskType", "recommendationType");

-- CreateIndex
CREATE INDEX "TokenOptimizationRecommendation_testRunId_idx" ON "TokenOptimizationRecommendation"("testRunId");

-- CreateIndex
CREATE INDEX "TokenOptimizationExperiment_projectId_environment_status_idx" ON "TokenOptimizationExperiment"("projectId", "environment", "status");

-- CreateIndex
CREATE INDEX "TokenOptimizationExperiment_projectId_recommendationId_idx" ON "TokenOptimizationExperiment"("projectId", "recommendationId");

-- CreateIndex
CREATE INDEX "TokenOptimizationExperiment_testRunId_idx" ON "TokenOptimizationExperiment"("testRunId");

-- CreateIndex
CREATE INDEX "TokenBudget_projectId_environment_enabled_idx" ON "TokenBudget"("projectId", "environment", "enabled");

-- CreateIndex
CREATE INDEX "TokenBudget_testRunId_idx" ON "TokenBudget"("testRunId");

-- CreateIndex
CREATE UNIQUE INDEX "TokenBudget_projectId_environment_scopeType_scopeValue_periodType_limitType_key" ON "TokenBudget"("projectId", "environment", "scopeType", "scopeValue", "periodType", "limitType");

-- CreateIndex
CREATE INDEX "TokenEfficiencyAnalysisRun_projectId_environment_startedAt_idx" ON "TokenEfficiencyAnalysisRun"("projectId", "environment", "startedAt");

-- CreateIndex
CREATE INDEX "TokenEfficiencyAnalysisRun_testRunId_idx" ON "TokenEfficiencyAnalysisRun"("testRunId");
