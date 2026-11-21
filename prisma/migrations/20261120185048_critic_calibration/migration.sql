-- CreateTable
CREATE TABLE "CalibrationRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "articleTypes" TEXT NOT NULL DEFAULT '[]',
    "topicsRequested" INTEGER NOT NULL DEFAULT 10,
    "topicsSelected" INTEGER NOT NULL DEFAULT 5,
    "variantsPerTopic" INTEGER NOT NULL DEFAULT 4,
    "includeSyntheticCompetitors" BOOLEAN NOT NULL DEFAULT true,
    "includeExpertVariants" BOOLEAN NOT NULL DEFAULT true,
    "includeWeakVariants" BOOLEAN NOT NULL DEFAULT true,
    "includeBorderlineVariants" BOOLEAN NOT NULL DEFAULT true,
    "runFullReview" BOOLEAN NOT NULL DEFAULT true,
    "requireAllFindings" BOOLEAN NOT NULL DEFAULT false,
    "maxFindingsPerArticle" INTEGER NOT NULL DEFAULT 30,
    "randomSeed" TEXT,
    "configuration" TEXT,
    "summary" TEXT,
    "errorMessage" TEXT,
    "createdBy" TEXT NOT NULL DEFAULT 'local-user',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CalibrationRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CalibrationTopic" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "calibrationRunId" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "topicId" TEXT,
    "title" TEXT NOT NULL,
    "articleType" TEXT NOT NULL,
    "audience" TEXT,
    "painPoint" TEXT,
    "audienceNeed" TEXT,
    "searchIntent" TEXT,
    "difficulty" TEXT NOT NULL DEFAULT 'medium',
    "sourceType" TEXT NOT NULL DEFAULT 'SYNTHETIC',
    "selectionStatus" TEXT NOT NULL DEFAULT 'proposed',
    "selectionReason" TEXT,
    "whyUseful" TEXT,
    "criticModes" TEXT,
    "preferredVariantId" TEXT,
    "secondBestVariantId" TEXT,
    "rejectedAll" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CalibrationTopic_calibrationRunId_fkey" FOREIGN KEY ("calibrationRunId") REFERENCES "CalibrationRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CalibrationTopic_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CalibrationArticle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "calibrationRunId" TEXT NOT NULL,
    "calibrationTopicId" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "articleId" TEXT NOT NULL,
    "articleVersionId" TEXT NOT NULL,
    "criticReportId" TEXT,
    "variantType" TEXT NOT NULL,
    "anonymousLabel" TEXT NOT NULL,
    "expectedProfile" TEXT,
    "expectedWeaknesses" TEXT,
    "expectedStrengths" TEXT,
    "generationSeed" TEXT,
    "generatorMode" TEXT NOT NULL DEFAULT 'template',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CalibrationArticle_calibrationRunId_fkey" FOREIGN KEY ("calibrationRunId") REFERENCES "CalibrationRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CalibrationArticle_calibrationTopicId_fkey" FOREIGN KEY ("calibrationTopicId") REFERENCES "CalibrationTopic" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CalibrationArticle_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CalibrationArticle_articleVersionId_fkey" FOREIGN KEY ("articleVersionId") REFERENCES "ArticleVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "HumanArticleEvaluation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "calibrationRunId" TEXT NOT NULL,
    "calibrationArticleId" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "reviewer" TEXT NOT NULL DEFAULT 'local-user',
    "overallQuality" INTEGER NOT NULL DEFAULT 0,
    "originality" INTEGER NOT NULL DEFAULT 0,
    "templateStyleRisk" INTEGER NOT NULL DEFAULT 0,
    "expertContribution" INTEGER NOT NULL DEFAULT 0,
    "practicalValue" INTEGER NOT NULL DEFAULT 0,
    "competitorAdvantage" INTEGER NOT NULL DEFAULT 0,
    "publishDecision" TEXT NOT NULL DEFAULT 'REVISE',
    "confidence" TEXT NOT NULL DEFAULT 'medium',
    "simplifiedVerdict" TEXT,
    "usefulSections" TEXT,
    "weakSections" TEXT,
    "comments" TEXT,
    "initialJson" TEXT,
    "revisedJson" TEXT,
    "revealedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "HumanArticleEvaluation_calibrationRunId_fkey" FOREIGN KEY ("calibrationRunId") REFERENCES "CalibrationRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HumanArticleEvaluation_calibrationArticleId_fkey" FOREIGN KEY ("calibrationArticleId") REFERENCES "CalibrationArticle" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "HumanFindingEvaluation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "calibrationRunId" TEXT NOT NULL,
    "criticFindingId" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "reviewer" TEXT NOT NULL DEFAULT 'local-user',
    "evaluation" TEXT NOT NULL DEFAULT 'NOT_SURE',
    "severityAssessment" TEXT NOT NULL DEFAULT 'CORRECT',
    "usefulness" TEXT NOT NULL DEFAULT 'NOT_USEFUL',
    "reason" TEXT,
    "suggestedSeverity" TEXT,
    "keepRule" BOOLEAN DEFAULT true,
    "changeRule" BOOLEAN DEFAULT false,
    "disableRule" BOOLEAN DEFAULT false,
    "articleTypeDependent" BOOLEAN DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "HumanFindingEvaluation_calibrationRunId_fkey" FOREIGN KEY ("calibrationRunId") REFERENCES "CalibrationRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CalibrationRecommendation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "calibrationRunId" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "recommendationType" TEXT NOT NULL,
    "targetRule" TEXT NOT NULL,
    "currentValue" TEXT,
    "suggestedValue" TEXT,
    "direction" TEXT,
    "evidenceCount" INTEGER NOT NULL DEFAULT 0,
    "confidence" TEXT NOT NULL DEFAULT 'low',
    "rationale" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PROPOSED',
    "affectedArticleTypes" TEXT,
    "expectedEffect" TEXT,
    "risk" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CalibrationRecommendation_calibrationRunId_fkey" FOREIGN KEY ("calibrationRunId") REFERENCES "CalibrationRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "CalibrationRun_projectId_status_idx" ON "CalibrationRun"("projectId", "status");

-- CreateIndex
CREATE INDEX "CalibrationRun_testRunId_idx" ON "CalibrationRun"("testRunId");

-- CreateIndex
CREATE INDEX "CalibrationTopic_calibrationRunId_selectionStatus_idx" ON "CalibrationTopic"("calibrationRunId", "selectionStatus");

-- CreateIndex
CREATE INDEX "CalibrationTopic_testRunId_idx" ON "CalibrationTopic"("testRunId");

-- CreateIndex
CREATE INDEX "CalibrationArticle_calibrationRunId_variantType_idx" ON "CalibrationArticle"("calibrationRunId", "variantType");

-- CreateIndex
CREATE INDEX "CalibrationArticle_testRunId_idx" ON "CalibrationArticle"("testRunId");

-- CreateIndex
CREATE INDEX "HumanArticleEvaluation_calibrationRunId_idx" ON "HumanArticleEvaluation"("calibrationRunId");

-- CreateIndex
CREATE INDEX "HumanArticleEvaluation_testRunId_idx" ON "HumanArticleEvaluation"("testRunId");

-- CreateIndex
CREATE UNIQUE INDEX "HumanArticleEvaluation_calibrationArticleId_reviewer_key" ON "HumanArticleEvaluation"("calibrationArticleId", "reviewer");

-- CreateIndex
CREATE INDEX "HumanFindingEvaluation_calibrationRunId_evaluation_idx" ON "HumanFindingEvaluation"("calibrationRunId", "evaluation");

-- CreateIndex
CREATE INDEX "HumanFindingEvaluation_testRunId_idx" ON "HumanFindingEvaluation"("testRunId");

-- CreateIndex
CREATE UNIQUE INDEX "HumanFindingEvaluation_criticFindingId_reviewer_key" ON "HumanFindingEvaluation"("criticFindingId", "reviewer");

-- CreateIndex
CREATE INDEX "CalibrationRecommendation_calibrationRunId_status_idx" ON "CalibrationRecommendation"("calibrationRunId", "status");

-- CreateIndex
CREATE INDEX "CalibrationRecommendation_testRunId_idx" ON "CalibrationRecommendation"("testRunId");
