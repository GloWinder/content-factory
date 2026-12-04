-- CreateTable
CREATE TABLE "ContentStrategy" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "goal" TEXT,
    "planningHorizon" TEXT NOT NULL DEFAULT 'month',
    "planningHorizonWeeks" INTEGER NOT NULL DEFAULT 4,
    "rubricsJson" TEXT NOT NULL DEFAULT '[]',
    "formatsJson" TEXT NOT NULL DEFAULT '[]',
    "channelFrequencyJson" TEXT NOT NULL DEFAULT '{}',
    "audienceIdsJson" TEXT NOT NULL DEFAULT '[]',
    "rubricSharesJson" TEXT NOT NULL DEFAULT '{}',
    "evergreenRatio" INTEGER NOT NULL DEFAULT 50,
    "promotionalMaxShare" INTEGER NOT NULL DEFAULT 20,
    "preferredDaysJson" TEXT NOT NULL DEFAULT '[]',
    "preferredTimesJson" TEXT NOT NULL DEFAULT '[]',
    "minReviewLevel" TEXT NOT NULL DEFAULT 'human',
    "automationLevel" TEXT NOT NULL DEFAULT 'RECOMMENDATIONS_ONLY',
    "researchMaxAgeDays" INTEGER NOT NULL DEFAULT 90,
    "successMetricsJson" TEXT NOT NULL DEFAULT '[]',
    "version" INTEGER NOT NULL DEFAULT 1,
    "provenanceJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ContentStrategy_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ContentPlan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "strategyId" TEXT,
    "name" TEXT NOT NULL,
    "periodStart" DATETIME NOT NULL,
    "periodEnd" DATETIME NOT NULL,
    "horizon" TEXT NOT NULL DEFAULT 'month',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "generatorKey" TEXT,
    "provenanceJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ContentPlan_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ContentPlan_strategyId_fkey" FOREIGN KEY ("strategyId") REFERENCES "ContentStrategy" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ContentPlanSlot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "scheduledAt" DATETIME NOT NULL,
    "channelId" TEXT,
    "audienceId" TEXT,
    "rubric" TEXT,
    "topicId" TEXT,
    "format" TEXT,
    "goal" TEXT,
    "campaignId" TEXT,
    "articleId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'IDEA',
    "priority" INTEGER NOT NULL DEFAULT 3,
    "source" TEXT NOT NULL DEFAULT 'system',
    "manualOverride" BOOLEAN NOT NULL DEFAULT false,
    "researchBasisJson" TEXT NOT NULL DEFAULT '{}',
    "readinessJson" TEXT NOT NULL DEFAULT '{}',
    "provenanceJson" TEXT NOT NULL DEFAULT '{}',
    "campaignExcluded" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ContentPlanSlot_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ContentPlanSlot_planId_fkey" FOREIGN KEY ("planId") REFERENCES "ContentPlan" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ContentPlanSlot_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ContentPlanSlot_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ContentPlanSlot_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ContentPlanSlot_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Campaign" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "strategyId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "campaignType" TEXT NOT NULL DEFAULT 'PROMOTION',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "startAt" DATETIME NOT NULL,
    "endAt" DATETIME NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Europe/Moscow',
    "priority" INTEGER NOT NULL DEFAULT 3,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "offerText" TEXT,
    "mandatoryMessage" TEXT,
    "callToAction" TEXT,
    "promoCode" TEXT,
    "termsJson" TEXT NOT NULL DEFAULT '{}',
    "channelIdsJson" TEXT NOT NULL DEFAULT '[]',
    "audienceIdsJson" TEXT NOT NULL DEFAULT '[]',
    "topicIdsJson" TEXT NOT NULL DEFAULT '[]',
    "rubricIdsJson" TEXT NOT NULL DEFAULT '[]',
    "recurrenceMode" TEXT NOT NULL DEFAULT 'STANDALONE_ONLY',
    "everyNMaterials" INTEGER,
    "standalonePerWeek" INTEGER,
    "maxMentions" INTEGER,
    "contentModifierJson" TEXT NOT NULL DEFAULT '{}',
    "forbiddenClaimsJson" TEXT NOT NULL DEFAULT '[]',
    "requiredClaimsJson" TEXT NOT NULL DEFAULT '[]',
    "afterEndAction" TEXT NOT NULL DEFAULT 'STOP_INSERTIONS',
    "provenanceJson" TEXT NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Campaign_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Campaign_strategyId_fkey" FOREIGN KEY ("strategyId") REFERENCES "ContentStrategy" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CampaignVariant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "slotId" TEXT,
    "sourceArticleId" TEXT,
    "sourceVersionId" TEXT,
    "channelVariantId" TEXT,
    "articleId" TEXT NOT NULL,
    "appliedRulesJson" TEXT NOT NULL DEFAULT '{}',
    "modifierDiffJson" TEXT NOT NULL DEFAULT '{}',
    "validUntil" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "provenanceJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CampaignVariant_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CampaignVariant_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CampaignVariant_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "ContentPlanSlot" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CampaignVariant_sourceArticleId_fkey" FOREIGN KEY ("sourceArticleId") REFERENCES "Article" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CampaignVariant_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CampaignVariant_channelVariantId_fkey" FOREIGN KEY ("channelVariantId") REFERENCES "ChannelVariant" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ChannelVariant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "sourceArticleId" TEXT NOT NULL,
    "sourceVersionId" TEXT,
    "channelId" TEXT NOT NULL,
    "targetLength" TEXT,
    "ctaText" TEXT,
    "appliedRulesJson" TEXT NOT NULL DEFAULT '{}',
    "contentJson" TEXT NOT NULL DEFAULT '{}',
    "approvalStatus" TEXT NOT NULL DEFAULT 'DRAFT',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "provenanceJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ChannelVariant_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChannelVariant_sourceArticleId_fkey" FOREIGN KEY ("sourceArticleId") REFERENCES "Article" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChannelVariant_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PublicationPackage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "slotId" TEXT,
    "articleId" TEXT NOT NULL,
    "articleVersionId" TEXT,
    "channelVariantId" TEXT,
    "channel" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "excerpt" TEXT,
    "ctaText" TEXT,
    "imagesJson" TEXT NOT NULL DEFAULT '[]',
    "altTextsJson" TEXT NOT NULL DEFAULT '[]',
    "campaignMetadataJson" TEXT NOT NULL DEFAULT '{}',
    "scheduledAt" DATETIME,
    "approvalStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "approvedBy" TEXT,
    "approvedAt" DATETIME,
    "provenanceJson" TEXT NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PublicationPackage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PublicationPackage_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "ContentPlanSlot" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PublicationPackage_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PublicationPackage_channelVariantId_fkey" FOREIGN KEY ("channelVariantId") REFERENCES "ChannelVariant" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ContentStrategy_projectId_key" ON "ContentStrategy"("projectId");

-- CreateIndex
CREATE INDEX "ContentStrategy_projectId_idx" ON "ContentStrategy"("projectId");

-- CreateIndex
CREATE INDEX "ContentPlan_projectId_periodStart_idx" ON "ContentPlan"("projectId", "periodStart");

-- CreateIndex
CREATE INDEX "ContentPlan_projectId_status_idx" ON "ContentPlan"("projectId", "status");

-- CreateIndex
CREATE INDEX "ContentPlanSlot_projectId_scheduledAt_idx" ON "ContentPlanSlot"("projectId", "scheduledAt");

-- CreateIndex
CREATE INDEX "ContentPlanSlot_planId_scheduledAt_idx" ON "ContentPlanSlot"("planId", "scheduledAt");

-- CreateIndex
CREATE INDEX "ContentPlanSlot_projectId_status_idx" ON "ContentPlanSlot"("projectId", "status");

-- CreateIndex
CREATE INDEX "Campaign_projectId_status_idx" ON "Campaign"("projectId", "status");

-- CreateIndex
CREATE INDEX "Campaign_projectId_startAt_endAt_idx" ON "Campaign"("projectId", "startAt", "endAt");

-- CreateIndex
CREATE INDEX "CampaignVariant_projectId_campaignId_idx" ON "CampaignVariant"("projectId", "campaignId");

-- CreateIndex
CREATE UNIQUE INDEX "CampaignVariant_campaignId_articleId_key" ON "CampaignVariant"("campaignId", "articleId");

-- CreateIndex
CREATE INDEX "ChannelVariant_projectId_channelId_idx" ON "ChannelVariant"("projectId", "channelId");

-- CreateIndex
CREATE UNIQUE INDEX "ChannelVariant_sourceArticleId_channelId_key" ON "ChannelVariant"("sourceArticleId", "channelId");

-- CreateIndex
CREATE INDEX "PublicationPackage_projectId_status_idx" ON "PublicationPackage"("projectId", "status");

-- CreateIndex
CREATE INDEX "PublicationPackage_projectId_channel_idx" ON "PublicationPackage"("projectId", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "PublicationPackage_slotId_channel_key" ON "PublicationPackage"("slotId", "channel");

