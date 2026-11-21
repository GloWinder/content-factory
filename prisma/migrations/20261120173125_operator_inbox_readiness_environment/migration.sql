-- AlterTable
ALTER TABLE "ComprehensiveResearch" ADD COLUMN "testRunId" TEXT;

-- AlterTable
ALTER TABLE "Direction" ADD COLUMN "testRunId" TEXT;

-- AlterTable
ALTER TABLE "Job" ADD COLUMN "testRunId" TEXT;

-- AlterTable
ALTER TABLE "ResearchRun" ADD COLUMN "testRunId" TEXT;

-- AlterTable
ALTER TABLE "Topic" ADD COLUMN "testRunId" TEXT;

-- AlterTable
ALTER TABLE "WordstatRun" ADD COLUMN "testRunId" TEXT;

-- CreateTable
CREATE TABLE "TestRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "label" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" DATETIME,
    "cleanedAt" DATETIME,
    "summaryJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TestRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Article" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "topicId" TEXT,
    "briefId" TEXT,
    "channelId" TEXT,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "excerpt" TEXT,
    "markdown" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'idea',
    "language" TEXT NOT NULL DEFAULT 'ru',
    "author" TEXT,
    "editor" TEXT,
    "seoTitle" TEXT,
    "seoDescription" TEXT,
    "canonicalUrl" TEXT,
    "readingTime" INTEGER,
    "workflowJson" TEXT,
    "readinessJson" TEXT,
    "productionReady" BOOLEAN NOT NULL DEFAULT false,
    "testRunId" TEXT,
    "autosavedAt" DATETIME,
    "publishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Article_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Article_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Article_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "Brief" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Article_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Article" ("author", "autosavedAt", "briefId", "canonicalUrl", "channelId", "createdAt", "editor", "excerpt", "id", "language", "markdown", "projectId", "publishedAt", "readingTime", "seoDescription", "seoTitle", "slug", "status", "title", "topicId", "updatedAt", "workflowJson") SELECT "author", "autosavedAt", "briefId", "canonicalUrl", "channelId", "createdAt", "editor", "excerpt", "id", "language", "markdown", "projectId", "publishedAt", "readingTime", "seoDescription", "seoTitle", "slug", "status", "title", "topicId", "updatedAt", "workflowJson" FROM "Article";
DROP TABLE "Article";
ALTER TABLE "new_Article" RENAME TO "Article";
CREATE INDEX "Article_projectId_status_idx" ON "Article"("projectId", "status");
CREATE INDEX "Article_topicId_idx" ON "Article"("topicId");
CREATE INDEX "Article_channelId_idx" ON "Article"("channelId");
CREATE UNIQUE INDEX "Article_projectId_slug_key" ON "Article"("projectId", "slug");
CREATE TABLE "new_Brief" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "title" TEXT,
    "segment" TEXT,
    "readerSituation" TEXT,
    "pain" TEXT,
    "need" TEXT,
    "searchIntent" TEXT,
    "expectedResult" TEXT,
    "mainQuery" TEXT,
    "additionalQueries" TEXT,
    "competitorSolutions" TEXT,
    "competitorWeaknesses" TEXT,
    "informationGap" TEXT,
    "uniqueAngle" TEXT,
    "metaTitle" TEXT,
    "metaDescription" TEXT,
    "h1" TEXT,
    "outline" TEXT,
    "faq" TEXT,
    "requiredSources" TEXT,
    "practicalMaterials" TEXT,
    "internalLinks" TEXT,
    "cta" TEXT,
    "imagePlan" TEXT,
    "readinessCriteria" TEXT,
    "forbiddenClaims" TEXT,
    "readinessJson" TEXT,
    "readyAt" DATETIME,
    "goal" TEXT,
    "targetAudience" TEXT,
    "keyPoints" TEXT,
    "seoNotes" TEXT,
    "expertQuestions" TEXT,
    "expertDataKind" TEXT NOT NULL DEFAULT 'NONE',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "testRunId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Brief_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Brief_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Brief" ("additionalQueries", "competitorSolutions", "competitorWeaknesses", "createdAt", "cta", "expectedResult", "expertQuestions", "faq", "forbiddenClaims", "goal", "h1", "id", "imagePlan", "informationGap", "internalLinks", "keyPoints", "mainQuery", "metaDescription", "metaTitle", "need", "outline", "pain", "practicalMaterials", "projectId", "readerSituation", "readinessCriteria", "readinessJson", "readyAt", "requiredSources", "searchIntent", "segment", "seoNotes", "status", "targetAudience", "title", "topicId", "uniqueAngle", "updatedAt") SELECT "additionalQueries", "competitorSolutions", "competitorWeaknesses", "createdAt", "cta", "expectedResult", "expertQuestions", "faq", "forbiddenClaims", "goal", "h1", "id", "imagePlan", "informationGap", "internalLinks", "keyPoints", "mainQuery", "metaDescription", "metaTitle", "need", "outline", "pain", "practicalMaterials", "projectId", "readerSituation", "readinessCriteria", "readinessJson", "readyAt", "requiredSources", "searchIntent", "segment", "seoNotes", "status", "targetAudience", "title", "topicId", "uniqueAngle", "updatedAt" FROM "Brief";
DROP TABLE "Brief";
ALTER TABLE "new_Brief" RENAME TO "Brief";
CREATE UNIQUE INDEX "Brief_topicId_key" ON "Brief"("topicId");
CREATE INDEX "Brief_projectId_status_idx" ON "Brief"("projectId", "status");
CREATE TABLE "new_ImageAsset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "articleId" TEXT,
    "variantOfId" TEXT,
    "variantNumber" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'explanation',
    "imageType" TEXT NOT NULL DEFAULT 'illustration',
    "format" TEXT NOT NULL DEFAULT 'webp',
    "placement" TEXT,
    "aspectRatio" TEXT NOT NULL DEFAULT '16:9',
    "generationAllowed" BOOLEAN NOT NULL DEFAULT true,
    "useRealScreenshot" BOOLEAN NOT NULL DEFAULT false,
    "screenshotReason" TEXT,
    "prompt" TEXT,
    "negativePrompt" TEXT,
    "model" TEXT,
    "parameters" TEXT,
    "alt" TEXT,
    "caption" TEXT,
    "status" TEXT NOT NULL DEFAULT 'planned',
    "provider" TEXT NOT NULL DEFAULT 'manual',
    "sourceType" TEXT NOT NULL DEFAULT 'GENERATED',
    "productionReady" BOOLEAN NOT NULL DEFAULT false,
    "testRunId" TEXT,
    "filePath" TEXT,
    "webFile" TEXT,
    "previewUrl" TEXT,
    "sourceUrl" TEXT,
    "license" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "approvedAt" DATETIME,
    "approvedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ImageAsset_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ImageAsset_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ImageAsset_variantOfId_fkey" FOREIGN KEY ("variantOfId") REFERENCES "ImageAsset" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_ImageAsset" ("alt", "approvedAt", "approvedBy", "articleId", "aspectRatio", "caption", "createdAt", "filePath", "format", "generationAllowed", "height", "id", "imageType", "license", "model", "negativePrompt", "parameters", "placement", "previewUrl", "projectId", "prompt", "provider", "purpose", "screenshotReason", "sourceUrl", "status", "title", "updatedAt", "useRealScreenshot", "variantNumber", "variantOfId", "webFile", "width") SELECT "alt", "approvedAt", "approvedBy", "articleId", "aspectRatio", "caption", "createdAt", "filePath", "format", "generationAllowed", "height", "id", "imageType", "license", "model", "negativePrompt", "parameters", "placement", "previewUrl", "projectId", "prompt", "provider", "purpose", "screenshotReason", "sourceUrl", "status", "title", "updatedAt", "useRealScreenshot", "variantNumber", "variantOfId", "webFile", "width" FROM "ImageAsset";
DROP TABLE "ImageAsset";
ALTER TABLE "new_ImageAsset" RENAME TO "ImageAsset";
CREATE INDEX "ImageAsset_projectId_status_idx" ON "ImageAsset"("projectId", "status");
CREATE INDEX "ImageAsset_articleId_idx" ON "ImageAsset"("articleId");
CREATE INDEX "ImageAsset_variantOfId_idx" ON "ImageAsset"("variantOfId");
CREATE TABLE "new_Project" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "mission" TEXT,
    "siteUrl" TEXT,
    "defaultLocale" TEXT NOT NULL DEFAULT 'ru-RU',
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "activeTestRunId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Project" ("createdAt", "defaultLocale", "description", "id", "mission", "name", "siteUrl", "slug", "updatedAt") SELECT "createdAt", "defaultLocale", "description", "id", "mission", "name", "siteUrl", "slug", "updatedAt" FROM "Project";
DROP TABLE "Project";
ALTER TABLE "new_Project" RENAME TO "Project";
CREATE UNIQUE INDEX "Project_slug_key" ON "Project"("slug");
CREATE TABLE "new_Publication" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "articleId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'wordpress',
    "channel" TEXT NOT NULL DEFAULT 'cms',
    "mode" TEXT NOT NULL DEFAULT 'draft',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "scheduledAt" DATETIME,
    "publishedAt" DATETIME,
    "externalId" TEXT,
    "externalSlug" TEXT,
    "externalUrl" TEXT,
    "previewUrl" TEXT,
    "remoteStatus" TEXT,
    "featuredMediaId" TEXT,
    "responseJson" TEXT,
    "lastCheckedAt" DATETIME,
    "readinessJson" TEXT,
    "productionReady" BOOLEAN NOT NULL DEFAULT false,
    "testRunId" TEXT,
    "confirmationNote" TEXT,
    "confirmedBy" TEXT,
    "confirmedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Publication_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Publication_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Publication" ("articleId", "channel", "confirmationNote", "confirmedAt", "confirmedBy", "createdAt", "externalId", "externalSlug", "externalUrl", "featuredMediaId", "id", "lastCheckedAt", "mode", "previewUrl", "projectId", "provider", "publishedAt", "remoteStatus", "responseJson", "scheduledAt", "status", "updatedAt") SELECT "articleId", "channel", "confirmationNote", "confirmedAt", "confirmedBy", "createdAt", "externalId", "externalSlug", "externalUrl", "featuredMediaId", "id", "lastCheckedAt", "mode", "previewUrl", "projectId", "provider", "publishedAt", "remoteStatus", "responseJson", "scheduledAt", "status", "updatedAt" FROM "Publication";
DROP TABLE "Publication";
ALTER TABLE "new_Publication" RENAME TO "Publication";
CREATE INDEX "Publication_projectId_status_idx" ON "Publication"("projectId", "status");
CREATE INDEX "Publication_articleId_idx" ON "Publication"("articleId");
CREATE INDEX "Publication_provider_externalId_idx" ON "Publication"("provider", "externalId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "TestRun_projectId_status_idx" ON "TestRun"("projectId", "status");

-- CreateIndex
CREATE INDEX "TestRun_projectId_startedAt_idx" ON "TestRun"("projectId", "startedAt");
