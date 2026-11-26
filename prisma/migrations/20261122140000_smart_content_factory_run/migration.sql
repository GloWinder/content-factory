CREATE TABLE "FactoryRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'TOPICS_READY',
    "channel" TEXT NOT NULL,
    "primaryGoal" TEXT NOT NULL,
    "secondaryGoalsJson" TEXT NOT NULL DEFAULT '[]',
    "targetAction" TEXT,
    "targetAudienceOverride" TEXT,
    "additionalInstructions" TEXT,
    "region" TEXT NOT NULL DEFAULT 'Россия',
    "language" TEXT NOT NULL DEFAULT 'ru-RU',
    "selectedTopicId" TEXT,
    "topicOpportunitiesJson" TEXT NOT NULL DEFAULT '[]',
    "competitorMapJson" TEXT NOT NULL DEFAULT '{}',
    "conceptsJson" TEXT NOT NULL DEFAULT '[]',
    "selectedConceptIdsJson" TEXT NOT NULL DEFAULT '[]',
    "variantsJson" TEXT NOT NULL DEFAULT '[]',
    "reviewJson" TEXT NOT NULL DEFAULT '{}',
    "opportunityOverridesJson" TEXT NOT NULL DEFAULT '{}',
    "selectedOpportunityJson" TEXT,
    "titlesJson" TEXT NOT NULL DEFAULT '[]',
    "selectedTitleJson" TEXT,
    "costJson" TEXT NOT NULL DEFAULT '{}',
    "comparisonJson" TEXT NOT NULL DEFAULT '[]',
    "primaryArticleId" TEXT,
    "testRunId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "FactoryRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "FactoryRun_projectId_status_createdAt_idx" ON "FactoryRun"("projectId", "status", "createdAt");
CREATE INDEX "FactoryRun_testRunId_idx" ON "FactoryRun"("testRunId");

CREATE TABLE "FactoryVariant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "factoryRunId" TEXT NOT NULL,
    "sourceTopicId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "briefId" TEXT,
    "conceptId" TEXT NOT NULL,
    "conceptSnapshot" TEXT NOT NULL,
    "briefSnapshot" TEXT NOT NULL,
    "titleSnapshot" TEXT,
    "reviewJson" TEXT NOT NULL DEFAULT '{}',
    "costJson" TEXT NOT NULL DEFAULT '{}',
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "rejected" BOOLEAN NOT NULL DEFAULT false,
    "rejectionReason" TEXT,
    "channelProfileVersion" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'TOPIC_APPROVAL_REQUIRED',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "FactoryVariant_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FactoryVariant_factoryRunId_fkey" FOREIGN KEY ("factoryRunId") REFERENCES "FactoryRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FactoryVariant_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FactoryVariant_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "Brief" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "FactoryVariant_topicId_key" ON "FactoryVariant"("topicId");
CREATE UNIQUE INDEX "FactoryVariant_briefId_key" ON "FactoryVariant"("briefId");
CREATE UNIQUE INDEX "FactoryVariant_factoryRunId_conceptId_key" ON "FactoryVariant"("factoryRunId", "conceptId");
CREATE INDEX "FactoryVariant_projectId_status_createdAt_idx" ON "FactoryVariant"("projectId", "status", "createdAt");
CREATE INDEX "FactoryVariant_sourceTopicId_idx" ON "FactoryVariant"("sourceTopicId");

ALTER TABLE "Article" ADD COLUMN "factoryVariantId" TEXT REFERENCES "FactoryVariant" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Article_factoryVariantId_idx" ON "Article"("factoryVariantId");
