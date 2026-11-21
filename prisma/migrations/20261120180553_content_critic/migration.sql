-- AlterTable
ALTER TABLE "Claim" ADD COLUMN "testRunId" TEXT;

-- AlterTable
ALTER TABLE "Competitor" ADD COLUMN "testRunId" TEXT;

-- AlterTable
ALTER TABLE "Job" ADD COLUMN "inputFingerprint" TEXT;
ALTER TABLE "Job" ADD COLUMN "mode" TEXT;
ALTER TABLE "Job" ADD COLUMN "reportId" TEXT;

-- AlterTable
ALTER TABLE "Source" ADD COLUMN "testRunId" TEXT;

-- CreateTable
CREATE TABLE "ContentCriticReport" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "articleId" TEXT NOT NULL,
    "articleVersionId" TEXT NOT NULL,
    "testRunId" TEXT,
    "mode" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "overallVerdict" TEXT,
    "completeness" TEXT NOT NULL DEFAULT 'INSUFFICIENT_DATA',
    "summary" TEXT,
    "missingInputs" TEXT,
    "errorMessage" TEXT,
    "inputFingerprint" TEXT NOT NULL,
    "reportVersion" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT NOT NULL DEFAULT 'local-user',
    "modelInfo" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "completedAt" DATETIME,
    CONSTRAINT "ContentCriticReport_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ContentCriticReport_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ContentCriticReport_articleVersionId_fkey" FOREIGN KEY ("articleVersionId") REFERENCES "ArticleVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CriticSection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reportId" TEXT NOT NULL,
    "sectionType" TEXT NOT NULL,
    "score" INTEGER,
    "riskLevel" TEXT NOT NULL DEFAULT 'GRAY',
    "completeness" TEXT NOT NULL DEFAULT 'INSUFFICIENT_DATA',
    "summary" TEXT,
    "metrics" TEXT,
    "evidence" TEXT,
    "recommendations" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CriticSection_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "ContentCriticReport" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CriticFinding" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reportId" TEXT NOT NULL,
    "sectionId" TEXT,
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'INFO',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "articleExcerpt" TEXT,
    "articleStart" INTEGER,
    "articleEnd" INTEGER,
    "comparisonExcerpt" TEXT,
    "sourceId" TEXT,
    "sourceUrl" TEXT,
    "competitorId" TEXT,
    "evidence" TEXT,
    "recommendation" TEXT,
    "resolutionNote" TEXT,
    "resolvedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CriticFinding_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "ContentCriticReport" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CriticFinding_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "CriticSection" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ContentCriticReport_projectId_articleId_status_idx" ON "ContentCriticReport"("projectId", "articleId", "status");

-- CreateIndex
CREATE INDEX "ContentCriticReport_projectId_articleId_mode_createdAt_idx" ON "ContentCriticReport"("projectId", "articleId", "mode", "createdAt");

-- CreateIndex
CREATE INDEX "ContentCriticReport_articleId_inputFingerprint_idx" ON "ContentCriticReport"("articleId", "inputFingerprint");

-- CreateIndex
CREATE INDEX "ContentCriticReport_articleVersionId_idx" ON "ContentCriticReport"("articleVersionId");

-- CreateIndex
CREATE INDEX "ContentCriticReport_testRunId_idx" ON "ContentCriticReport"("testRunId");

-- CreateIndex
CREATE INDEX "CriticSection_reportId_idx" ON "CriticSection"("reportId");

-- CreateIndex
CREATE UNIQUE INDEX "CriticSection_reportId_sectionType_key" ON "CriticSection"("reportId", "sectionType");

-- CreateIndex
CREATE INDEX "CriticFinding_reportId_severity_status_idx" ON "CriticFinding"("reportId", "severity", "status");

-- CreateIndex
CREATE INDEX "CriticFinding_sectionId_idx" ON "CriticFinding"("sectionId");
