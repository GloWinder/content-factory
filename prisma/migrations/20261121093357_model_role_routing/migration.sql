-- AlterTable
ALTER TABLE "ModelConfiguration" ADD COLUMN "contextMetadataJson" TEXT;
ALTER TABLE "ModelConfiguration" ADD COLUMN "lastActualResponseModel" TEXT;
ALTER TABLE "ModelConfiguration" ADD COLUMN "lastDiagnosticAt" DATETIME;
ALTER TABLE "ModelConfiguration" ADD COLUMN "lastDiagnosticStatus" TEXT;
ALTER TABLE "ModelConfiguration" ADD COLUMN "lastError" TEXT;
ALTER TABLE "ModelConfiguration" ADD COLUMN "lastLatencyMs" INTEGER;
ALTER TABLE "ModelConfiguration" ADD COLUMN "lastMaxContext" INTEGER;
ALTER TABLE "ModelConfiguration" ADD COLUMN "notes" TEXT;
ALTER TABLE "ModelConfiguration" ADD COLUMN "supportsReasoning" BOOLEAN;
ALTER TABLE "ModelConfiguration" ADD COLUMN "supportsStructuredOutput" BOOLEAN;

-- CreateTable
CREATE TABLE "ModelRoleConfiguration" (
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

-- CreateTable
CREATE TABLE "ModelAgentOverride" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "modelConfigurationId" TEXT,
    "reviewerModelConfigurationId" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "testRunId" TEXT,
    "createdBy" TEXT NOT NULL DEFAULT 'local-user',
    "updatedBy" TEXT NOT NULL DEFAULT 'local-user',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ModelAgentOverride_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ModelDiagnosticRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "role" TEXT,
    "agentId" TEXT,
    "modelConfigurationId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "httpStatus" INTEGER,
    "configuredModelId" TEXT,
    "actualResponseModel" TEXT,
    "fallbackDetected" BOOLEAN NOT NULL DEFAULT false,
    "structuredOutput" BOOLEAN NOT NULL DEFAULT false,
    "languageRu" BOOLEAN NOT NULL DEFAULT false,
    "tokenUsageJson" TEXT,
    "latencyMs" INTEGER,
    "finishReason" TEXT,
    "error" TEXT,
    "rawJson" TEXT,
    "testRunId" TEXT,
    "createdBy" TEXT NOT NULL DEFAULT 'local-user',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ModelDiagnosticRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ModelRoutingHistory" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "role" TEXT,
    "agentId" TEXT,
    "action" TEXT NOT NULL,
    "beforeJson" TEXT,
    "afterJson" TEXT,
    "reason" TEXT,
    "evidenceJson" TEXT,
    "entityVersion" INTEGER,
    "testRunId" TEXT,
    "createdBy" TEXT NOT NULL DEFAULT 'local-user',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ModelRoutingHistory_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ModelUsageEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "role" TEXT,
    "agentId" TEXT,
    "taskType" TEXT,
    "jobId" TEXT,
    "modelConfigurationId" TEXT,
    "requestedModelId" TEXT,
    "actualResponseModel" TEXT,
    "fallbackReason" TEXT,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "latencyMs" INTEGER,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "costUsd" REAL,
    "testRunId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ModelUsageEvent_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ModelRoleConfiguration_projectId_environment_status_idx" ON "ModelRoleConfiguration"("projectId", "environment", "status");

-- CreateIndex
CREATE INDEX "ModelRoleConfiguration_testRunId_idx" ON "ModelRoleConfiguration"("testRunId");

-- CreateIndex
CREATE UNIQUE INDEX "ModelRoleConfiguration_projectId_environment_role_key" ON "ModelRoleConfiguration"("projectId", "environment", "role");

-- CreateIndex
CREATE INDEX "ModelAgentOverride_projectId_environment_role_idx" ON "ModelAgentOverride"("projectId", "environment", "role");

-- CreateIndex
CREATE INDEX "ModelAgentOverride_testRunId_idx" ON "ModelAgentOverride"("testRunId");

-- CreateIndex
CREATE UNIQUE INDEX "ModelAgentOverride_projectId_environment_agentId_key" ON "ModelAgentOverride"("projectId", "environment", "agentId");

-- CreateIndex
CREATE INDEX "ModelDiagnosticRun_projectId_environment_createdAt_idx" ON "ModelDiagnosticRun"("projectId", "environment", "createdAt");

-- CreateIndex
CREATE INDEX "ModelDiagnosticRun_projectId_modelConfigurationId_idx" ON "ModelDiagnosticRun"("projectId", "modelConfigurationId");

-- CreateIndex
CREATE INDEX "ModelDiagnosticRun_testRunId_idx" ON "ModelDiagnosticRun"("testRunId");

-- CreateIndex
CREATE INDEX "ModelRoutingHistory_projectId_environment_createdAt_idx" ON "ModelRoutingHistory"("projectId", "environment", "createdAt");

-- CreateIndex
CREATE INDEX "ModelRoutingHistory_entityType_entityId_idx" ON "ModelRoutingHistory"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "ModelRoutingHistory_testRunId_idx" ON "ModelRoutingHistory"("testRunId");

-- CreateIndex
CREATE INDEX "ModelUsageEvent_projectId_environment_createdAt_idx" ON "ModelUsageEvent"("projectId", "environment", "createdAt");

-- CreateIndex
CREATE INDEX "ModelUsageEvent_projectId_role_createdAt_idx" ON "ModelUsageEvent"("projectId", "role", "createdAt");

-- CreateIndex
CREATE INDEX "ModelUsageEvent_testRunId_idx" ON "ModelUsageEvent"("testRunId");
