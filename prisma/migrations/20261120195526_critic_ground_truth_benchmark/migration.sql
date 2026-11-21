-- CreateTable
CREATE TABLE "ModelConfiguration" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'WRITER',
    "provider" TEXT NOT NULL DEFAULT 'none',
    "modelId" TEXT,
    "baseUrl" TEXT,
    "apiKeyEnv" TEXT,
    "temperature" REAL NOT NULL DEFAULT 0.7,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "isBuiltin" BOOLEAN NOT NULL DEFAULT false,
    "testRunId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ModelConfiguration_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BenchmarkRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "topicsRequested" INTEGER NOT NULL DEFAULT 10,
    "topicsSelected" INTEGER NOT NULL DEFAULT 5,
    "configuration" TEXT,
    "summary" TEXT,
    "errorMessage" TEXT,
    "createdBy" TEXT NOT NULL DEFAULT 'local-user',
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BenchmarkRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BenchmarkTopic" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "benchmarkRunId" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "audience" TEXT,
    "pain" TEXT,
    "need" TEXT,
    "primaryQuery" TEXT,
    "intent" TEXT,
    "reason" TEXT,
    "sourceType" TEXT NOT NULL DEFAULT 'SYNTHETIC',
    "researchCompleteness" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "sourceDataJson" TEXT,
    "inputPackageJson" TEXT,
    "selectionStatus" TEXT NOT NULL DEFAULT 'proposed',
    "selectionReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BenchmarkTopic_benchmarkRunId_fkey" FOREIGN KEY ("benchmarkRunId") REFERENCES "BenchmarkRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WriterArenaVariant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "benchmarkRunId" TEXT NOT NULL,
    "benchmarkTopicId" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "modelConfigurationId" TEXT,
    "modelNameSnapshot" TEXT NOT NULL,
    "modelSlotSnapshot" TEXT NOT NULL,
    "providerSnapshot" TEXT NOT NULL,
    "blindLabel" TEXT NOT NULL,
    "randomizedOrder" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "generatorMode" TEXT NOT NULL DEFAULT 'model',
    "inputPackageHash" TEXT,
    "articleId" TEXT,
    "articleVersionId" TEXT,
    "errorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "WriterArenaVariant_benchmarkRunId_fkey" FOREIGN KEY ("benchmarkRunId") REFERENCES "BenchmarkRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WriterArenaVariant_benchmarkTopicId_fkey" FOREIGN KEY ("benchmarkTopicId") REFERENCES "BenchmarkTopic" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WriterArenaVariant_modelConfigurationId_fkey" FOREIGN KEY ("modelConfigurationId") REFERENCES "ModelConfiguration" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WriterHumanEvaluation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "benchmarkRunId" TEXT NOT NULL,
    "writerVariantId" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "reviewer" TEXT NOT NULL DEFAULT 'local-user',
    "overallQuality" INTEGER NOT NULL DEFAULT 0,
    "usefulness" INTEGER NOT NULL DEFAULT 0,
    "naturalness" INTEGER NOT NULL DEFAULT 0,
    "specificity" INTEGER NOT NULL DEFAULT 0,
    "practicality" INTEGER NOT NULL DEFAULT 0,
    "water" INTEGER NOT NULL DEFAULT 0,
    "wouldRead" BOOLEAN NOT NULL DEFAULT false,
    "wouldPublishAfterEditing" BOOLEAN NOT NULL DEFAULT false,
    "rank" INTEGER,
    "comments" TEXT,
    "initialJson" TEXT,
    "revisedJson" TEXT,
    "revealedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "WriterHumanEvaluation_benchmarkRunId_fkey" FOREIGN KEY ("benchmarkRunId") REFERENCES "BenchmarkRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WriterHumanEvaluation_writerVariantId_fkey" FOREIGN KEY ("writerVariantId") REFERENCES "WriterArenaVariant" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "GoldArticle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "benchmarkRunId" TEXT NOT NULL,
    "benchmarkTopicId" TEXT NOT NULL,
    "writerVariantId" TEXT,
    "testRunId" TEXT NOT NULL,
    "articleId" TEXT NOT NULL,
    "articleVersionId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CANDIDATE',
    "approvedBy" TEXT,
    "approvedAt" DATETIME,
    "editNote" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "GoldArticle_benchmarkRunId_fkey" FOREIGN KEY ("benchmarkRunId") REFERENCES "BenchmarkRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GoldArticle_benchmarkTopicId_fkey" FOREIGN KEY ("benchmarkTopicId") REFERENCES "BenchmarkTopic" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GoldArticle_writerVariantId_fkey" FOREIGN KEY ("writerVariantId") REFERENCES "WriterArenaVariant" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BenchmarkMutation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "benchmarkRunId" TEXT NOT NULL,
    "benchmarkTopicId" TEXT NOT NULL,
    "goldArticleId" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "mutationType" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "articleId" TEXT,
    "articleVersionId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "negativeControlCategory" TEXT,
    "randomSeed" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BenchmarkMutation_benchmarkRunId_fkey" FOREIGN KEY ("benchmarkRunId") REFERENCES "BenchmarkRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BenchmarkMutation_benchmarkTopicId_fkey" FOREIGN KEY ("benchmarkTopicId") REFERENCES "BenchmarkTopic" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BenchmarkMutation_goldArticleId_fkey" FOREIGN KEY ("goldArticleId") REFERENCES "GoldArticle" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MachineKnownDefect" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "benchmarkRunId" TEXT NOT NULL,
    "mutationId" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "mutationType" TEXT NOT NULL,
    "articleVersionId" TEXT NOT NULL,
    "blockId" TEXT,
    "startOffset" INTEGER,
    "endOffset" INTEGER,
    "expectedCategory" TEXT NOT NULL,
    "expectedSeverityMin" TEXT NOT NULL,
    "expectedSeverityMax" TEXT NOT NULL,
    "injectedText" TEXT,
    "sourceFixtureId" TEXT,
    "explanation" TEXT,
    "negativeControl" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MachineKnownDefect_mutationId_fkey" FOREIGN KEY ("mutationId") REFERENCES "BenchmarkMutation" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BenchmarkCriticResult" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "benchmarkRunId" TEXT NOT NULL,
    "benchmarkTopicId" TEXT NOT NULL,
    "mutationId" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "criticModelConfigurationId" TEXT,
    "criticModelNameSnapshot" TEXT NOT NULL,
    "providerSnapshot" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "verdict" TEXT,
    "completeness" TEXT,
    "rawResponseJson" TEXT,
    "errorMessage" TEXT,
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BenchmarkCriticResult_benchmarkRunId_fkey" FOREIGN KEY ("benchmarkRunId") REFERENCES "BenchmarkRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BenchmarkCriticResult_benchmarkTopicId_fkey" FOREIGN KEY ("benchmarkTopicId") REFERENCES "BenchmarkTopic" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BenchmarkCriticResult_mutationId_fkey" FOREIGN KEY ("mutationId") REFERENCES "BenchmarkMutation" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BenchmarkCriticResult_criticModelConfigurationId_fkey" FOREIGN KEY ("criticModelConfigurationId") REFERENCES "ModelConfiguration" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BenchmarkCriticFinding" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "benchmarkRunId" TEXT NOT NULL,
    "criticResultId" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "sourceFindingId" TEXT,
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "evidence" TEXT,
    "blockId" TEXT,
    "startOffset" INTEGER,
    "endOffset" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BenchmarkCriticFinding_criticResultId_fkey" FOREIGN KEY ("criticResultId") REFERENCES "BenchmarkCriticResult" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BenchmarkMatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "benchmarkRunId" TEXT NOT NULL,
    "criticResultId" TEXT NOT NULL,
    "criticFindingId" TEXT,
    "machineDefectId" TEXT,
    "matchType" TEXT NOT NULL,
    "matchScore" REAL NOT NULL DEFAULT 0,
    "reason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BenchmarkMatch_benchmarkRunId_fkey" FOREIGN KEY ("benchmarkRunId") REFERENCES "BenchmarkRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BenchmarkMatch_criticResultId_fkey" FOREIGN KEY ("criticResultId") REFERENCES "BenchmarkCriticResult" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BenchmarkMatch_criticFindingId_fkey" FOREIGN KEY ("criticFindingId") REFERENCES "BenchmarkCriticFinding" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BenchmarkMatch_machineDefectId_fkey" FOREIGN KEY ("machineDefectId") REFERENCES "MachineKnownDefect" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BenchmarkHumanValidation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "benchmarkRunId" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "criticResultId" TEXT,
    "criticFindingId" TEXT,
    "machineDefectId" TEXT,
    "mutationId" TEXT,
    "reviewer" TEXT NOT NULL DEFAULT 'local-user',
    "validation" TEXT NOT NULL,
    "usefulness" TEXT,
    "severity" TEXT,
    "reason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BenchmarkHumanValidation_benchmarkRunId_fkey" FOREIGN KEY ("benchmarkRunId") REFERENCES "BenchmarkRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BenchmarkHumanValidation_criticResultId_fkey" FOREIGN KEY ("criticResultId") REFERENCES "BenchmarkCriticResult" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "BenchmarkHumanValidation_criticFindingId_fkey" FOREIGN KEY ("criticFindingId") REFERENCES "BenchmarkCriticFinding" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "BenchmarkHumanValidation_machineDefectId_fkey" FOREIGN KEY ("machineDefectId") REFERENCES "MachineKnownDefect" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BenchmarkRecommendation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "benchmarkRunId" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "rule" TEXT NOT NULL,
    "recommendation" TEXT NOT NULL,
    "evidenceJson" TEXT,
    "rationale" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PROPOSED',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BenchmarkRecommendation_benchmarkRunId_fkey" FOREIGN KEY ("benchmarkRunId") REFERENCES "BenchmarkRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ModelConfiguration_projectId_role_idx" ON "ModelConfiguration"("projectId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "ModelConfiguration_projectId_slot_key" ON "ModelConfiguration"("projectId", "slot");

-- CreateIndex
CREATE INDEX "BenchmarkRun_projectId_status_idx" ON "BenchmarkRun"("projectId", "status");

-- CreateIndex
CREATE INDEX "BenchmarkRun_testRunId_idx" ON "BenchmarkRun"("testRunId");

-- CreateIndex
CREATE INDEX "BenchmarkTopic_benchmarkRunId_selectionStatus_idx" ON "BenchmarkTopic"("benchmarkRunId", "selectionStatus");

-- CreateIndex
CREATE INDEX "BenchmarkTopic_testRunId_idx" ON "BenchmarkTopic"("testRunId");

-- CreateIndex
CREATE INDEX "WriterArenaVariant_benchmarkRunId_benchmarkTopicId_randomizedOrder_idx" ON "WriterArenaVariant"("benchmarkRunId", "benchmarkTopicId", "randomizedOrder");

-- CreateIndex
CREATE INDEX "WriterArenaVariant_testRunId_idx" ON "WriterArenaVariant"("testRunId");

-- CreateIndex
CREATE INDEX "WriterHumanEvaluation_benchmarkRunId_writerVariantId_idx" ON "WriterHumanEvaluation"("benchmarkRunId", "writerVariantId");

-- CreateIndex
CREATE UNIQUE INDEX "WriterHumanEvaluation_writerVariantId_reviewer_key" ON "WriterHumanEvaluation"("writerVariantId", "reviewer");

-- CreateIndex
CREATE INDEX "GoldArticle_benchmarkRunId_benchmarkTopicId_status_idx" ON "GoldArticle"("benchmarkRunId", "benchmarkTopicId", "status");

-- CreateIndex
CREATE INDEX "GoldArticle_testRunId_idx" ON "GoldArticle"("testRunId");

-- CreateIndex
CREATE INDEX "BenchmarkMutation_benchmarkRunId_mutationType_idx" ON "BenchmarkMutation"("benchmarkRunId", "mutationType");

-- CreateIndex
CREATE INDEX "BenchmarkMutation_testRunId_idx" ON "BenchmarkMutation"("testRunId");

-- CreateIndex
CREATE UNIQUE INDEX "BenchmarkMutation_goldArticleId_mutationType_key" ON "BenchmarkMutation"("goldArticleId", "mutationType");

-- CreateIndex
CREATE INDEX "MachineKnownDefect_benchmarkRunId_mutationId_idx" ON "MachineKnownDefect"("benchmarkRunId", "mutationId");

-- CreateIndex
CREATE INDEX "MachineKnownDefect_testRunId_idx" ON "MachineKnownDefect"("testRunId");

-- CreateIndex
CREATE INDEX "BenchmarkCriticResult_benchmarkRunId_mutationId_idx" ON "BenchmarkCriticResult"("benchmarkRunId", "mutationId");

-- CreateIndex
CREATE INDEX "BenchmarkCriticResult_testRunId_idx" ON "BenchmarkCriticResult"("testRunId");

-- CreateIndex
CREATE INDEX "BenchmarkCriticFinding_benchmarkRunId_category_idx" ON "BenchmarkCriticFinding"("benchmarkRunId", "category");

-- CreateIndex
CREATE INDEX "BenchmarkCriticFinding_criticResultId_idx" ON "BenchmarkCriticFinding"("criticResultId");

-- CreateIndex
CREATE INDEX "BenchmarkMatch_benchmarkRunId_matchType_idx" ON "BenchmarkMatch"("benchmarkRunId", "matchType");

-- CreateIndex
CREATE INDEX "BenchmarkMatch_criticResultId_idx" ON "BenchmarkMatch"("criticResultId");

-- CreateIndex
CREATE INDEX "BenchmarkHumanValidation_benchmarkRunId_reviewer_idx" ON "BenchmarkHumanValidation"("benchmarkRunId", "reviewer");

-- CreateIndex
CREATE INDEX "BenchmarkHumanValidation_testRunId_idx" ON "BenchmarkHumanValidation"("testRunId");

-- CreateIndex
CREATE INDEX "BenchmarkRecommendation_benchmarkRunId_rule_idx" ON "BenchmarkRecommendation"("benchmarkRunId", "rule");

-- CreateIndex
CREATE INDEX "BenchmarkRecommendation_testRunId_idx" ON "BenchmarkRecommendation"("testRunId");
