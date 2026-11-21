-- CreateTable
CREATE TABLE "ModelRoutingRule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "taskType" TEXT NOT NULL,
    "primaryModelId" TEXT,
    "primaryModelName" TEXT NOT NULL,
    "fallbackModelId" TEXT,
    "fallbackModelName" TEXT NOT NULL,
    "budgetFallbackModelId" TEXT,
    "budgetFallbackModelName" TEXT NOT NULL,
    "challengerModelId" TEXT,
    "challengerModelName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PROPOSED',
    "evidenceUrl" TEXT,
    "evidenceJson" TEXT,
    "humanEvaluationJson" TEXT,
    "rationale" TEXT,
    "approvedBy" TEXT,
    "approvedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ModelRoutingRule_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ModelRoutingRule_projectId_status_idx" ON "ModelRoutingRule"("projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ModelRoutingRule_projectId_taskType_key" ON "ModelRoutingRule"("projectId", "taskType");
