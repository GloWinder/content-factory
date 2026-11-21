-- AlterTable
ALTER TABLE "Job" ADD COLUMN "channelId" TEXT;
ALTER TABLE "Job" ADD COLUMN "snapshotJson" TEXT;
ALTER TABLE "Job" ADD COLUMN "variantId" TEXT;

-- AlterTable
ALTER TABLE "Publication" ADD COLUMN "articleVersionId" TEXT;
ALTER TABLE "Publication" ADD COLUMN "channelContentVariantId" TEXT;
ALTER TABLE "Publication" ADD COLUMN "channelId" TEXT;
ALTER TABLE "Publication" ADD COLUMN "deliveryAdapter" TEXT;
ALTER TABLE "Publication" ADD COLUMN "deliveryAdapterVersion" INTEGER;
ALTER TABLE "Publication" ADD COLUMN "failureCode" TEXT;
ALTER TABLE "Publication" ADD COLUMN "failureMessage" TEXT;
ALTER TABLE "Publication" ADD COLUMN "format" TEXT;
ALTER TABLE "Publication" ADD COLUMN "idempotencyKey" TEXT;
ALTER TABLE "Publication" ADD COLUMN "platform" TEXT;
ALTER TABLE "Publication" ADD COLUMN "requestFingerprint" TEXT;
ALTER TABLE "Publication" ADD COLUMN "transport" TEXT;

-- CreateTable
CREATE TABLE "ChannelContentVariant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "articleId" TEXT NOT NULL,
    "articleVersionId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'VK',
    "format" TEXT NOT NULL DEFAULT 'POST',
    "title" TEXT,
    "body" TEXT,
    "excerpt" TEXT,
    "cta" TEXT,
    "hashtagsJson" TEXT,
    "mediaManifestJson" TEXT,
    "inputFingerprint" TEXT,
    "adaptationVersion" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "approvedAt" DATETIME,
    "approvedBy" TEXT,
    "scheduledAt" DATETIME,
    "publishedAt" DATETIME,
    "remoteId" TEXT,
    "remoteUrl" TEXT,
    "failureCode" TEXT,
    "failureMessage" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "testRunId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ChannelContentVariant_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChannelContentVariant_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChannelContentVariant_articleVersionId_fkey" FOREIGN KEY ("articleVersionId") REFERENCES "ArticleVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChannelContentVariant_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ProjectPublicationPolicy" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "defaultMode" TEXT NOT NULL DEFAULT 'MANUAL',
    "autopublishAllowed" BOOLEAN NOT NULL DEFAULT false,
    "requireHumanApproval" BOOLEAN NOT NULL DEFAULT true,
    "requiredReviewProfile" TEXT,
    "requireFactCheck" BOOLEAN NOT NULL DEFAULT false,
    "requireContentCritic" BOOLEAN NOT NULL DEFAULT false,
    "requireImageRights" BOOLEAN NOT NULL DEFAULT true,
    "blockUnknownImageRights" BOOLEAN NOT NULL DEFAULT true,
    "blockHighRiskContent" BOOLEAN NOT NULL DEFAULT true,
    "maxPublicationsPerDay" INTEGER NOT NULL DEFAULT 10,
    "maxPublicationsPerChannelPerDay" INTEGER NOT NULL DEFAULT 3,
    "allowedTimeWindowsJson" TEXT,
    "minimumIntervalMinutes" INTEGER NOT NULL DEFAULT 60,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedBy" TEXT NOT NULL DEFAULT 'local-user',
    "testRunId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ProjectPublicationPolicy_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ImageRightsManifest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "imageAssetId" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "originalSourceUrl" TEXT,
    "sourceType" TEXT,
    "author" TEXT,
    "license" TEXT,
    "licenseUrl" TEXT,
    "commercialUseAllowed" BOOLEAN,
    "derivativesAllowed" BOOLEAN,
    "attributionRequired" BOOLEAN,
    "attributionText" TEXT,
    "watermarkDetected" BOOLEAN NOT NULL DEFAULT false,
    "logoDetected" BOOLEAN NOT NULL DEFAULT false,
    "personalDataRisk" BOOLEAN NOT NULL DEFAULT false,
    "rightsStatus" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "checkedAt" DATETIME,
    "checkedBy" TEXT,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "testRunId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ImageRightsManifest_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ImageRightsManifest_imageAssetId_fkey" FOREIGN KEY ("imageAssetId") REFERENCES "ImageAsset" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Channel" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'blog',
    "url" TEXT,
    "platform" TEXT,
    "description" TEXT,
    "audience" TEXT,
    "status" TEXT NOT NULL DEFAULT 'planned',
    "priority" INTEGER NOT NULL DEFAULT 3,
    "publicationModeOverride" TEXT,
    "autopublishAllowedOverride" BOOLEAN,
    "requireHumanApprovalOverride" BOOLEAN,
    "reviewProfileOverride" TEXT,
    "requireFactCheckOverride" BOOLEAN,
    "requireContentCriticOverride" BOOLEAN,
    "requireImageRightsOverride" BOOLEAN,
    "maxPublicationsPerDayOverride" INTEGER,
    "allowedTimeWindowsOverrideJson" TEXT,
    "minimumIntervalMinutesOverride" INTEGER,
    "policyVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Channel_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Channel" ("audience", "createdAt", "description", "id", "name", "platform", "priority", "projectId", "status", "type", "updatedAt", "url") SELECT "audience", "createdAt", "description", "id", "name", "platform", "priority", "projectId", "status", "type", "updatedAt", "url" FROM "Channel";
DROP TABLE "Channel";
ALTER TABLE "new_Channel" RENAME TO "Channel";
CREATE INDEX "Channel_projectId_status_idx" ON "Channel"("projectId", "status");
CREATE UNIQUE INDEX "Channel_projectId_name_key" ON "Channel"("projectId", "name");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "ChannelContentVariant_projectId_status_idx" ON "ChannelContentVariant"("projectId", "status");

-- CreateIndex
CREATE INDEX "ChannelContentVariant_articleId_idx" ON "ChannelContentVariant"("articleId");

-- CreateIndex
CREATE INDEX "ChannelContentVariant_articleVersionId_idx" ON "ChannelContentVariant"("articleVersionId");

-- CreateIndex
CREATE INDEX "ChannelContentVariant_channelId_idx" ON "ChannelContentVariant"("channelId");

-- CreateIndex
CREATE INDEX "ChannelContentVariant_testRunId_idx" ON "ChannelContentVariant"("testRunId");

-- CreateIndex
CREATE UNIQUE INDEX "ChannelContentVariant_channelId_articleVersionId_platform_format_key" ON "ChannelContentVariant"("channelId", "articleVersionId", "platform", "format");

-- CreateIndex
CREATE INDEX "ProjectPublicationPolicy_projectId_environment_idx" ON "ProjectPublicationPolicy"("projectId", "environment");

-- CreateIndex
CREATE INDEX "ProjectPublicationPolicy_testRunId_idx" ON "ProjectPublicationPolicy"("testRunId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectPublicationPolicy_projectId_environment_key" ON "ProjectPublicationPolicy"("projectId", "environment");

-- CreateIndex
CREATE UNIQUE INDEX "ImageRightsManifest_imageAssetId_key" ON "ImageRightsManifest"("imageAssetId");

-- CreateIndex
CREATE INDEX "ImageRightsManifest_projectId_idx" ON "ImageRightsManifest"("projectId");

-- CreateIndex
CREATE INDEX "ImageRightsManifest_rightsStatus_idx" ON "ImageRightsManifest"("rightsStatus");

-- CreateIndex
CREATE INDEX "ImageRightsManifest_testRunId_idx" ON "ImageRightsManifest"("testRunId");

-- CreateIndex
CREATE INDEX "Job_variantId_idx" ON "Job"("variantId");

-- CreateIndex
CREATE INDEX "Job_channelId_idx" ON "Job"("channelId");

-- CreateIndex
CREATE INDEX "Publication_channelContentVariantId_idx" ON "Publication"("channelContentVariantId");

-- CreateIndex
CREATE INDEX "Publication_articleVersionId_idx" ON "Publication"("articleVersionId");

-- CreateIndex
CREATE INDEX "Publication_channelId_idx" ON "Publication"("channelId");
