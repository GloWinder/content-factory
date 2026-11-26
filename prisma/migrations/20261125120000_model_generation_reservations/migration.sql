-- MODEL_BACKED GENERATION BUDGET GUARD: атомарные резервации вызовов.
CREATE TABLE "ModelGenerationReservation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "taskType" TEXT NOT NULL,
    "modelConfigurationId" TEXT,
    "estimatedInputTokens" INTEGER NOT NULL,
    "requestedOutputTokens" INTEGER NOT NULL,
    "actualInputTokens" INTEGER,
    "actualOutputTokens" INTEGER,
    "costStatus" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "decision" TEXT NOT NULL DEFAULT 'ALLOW',
    "blockersJson" TEXT NOT NULL DEFAULT '[]',
    "testRunId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" DATETIME
);

CREATE UNIQUE INDEX "ModelGenerationReservation_operationId_key" ON "ModelGenerationReservation"("operationId");
CREATE INDEX "ModelGenerationReservation_projectId_environment_status_createdAt_idx" ON "ModelGenerationReservation"("projectId", "environment", "status", "createdAt");
CREATE INDEX "ModelGenerationReservation_testRunId_idx" ON "ModelGenerationReservation"("testRunId");
