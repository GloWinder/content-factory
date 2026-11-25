-- CreateTable
CREATE TABLE "WriterProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "language" TEXT NOT NULL DEFAULT 'ru-RU',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "WriterProfile_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PromptModifier" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "profileId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "instruction" TEXT NOT NULL,
    "strength" TEXT NOT NULL DEFAULT 'PREFERRED',
    "priority" INTEGER NOT NULL DEFAULT 100,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "scope" TEXT NOT NULL DEFAULT 'PROJECT',
    "source" TEXT NOT NULL DEFAULT 'USER_CREATED',
    "provenanceJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PromptModifier_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "WriterProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Article" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "writerProfileId" TEXT,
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
    "factoryVariantId" TEXT,
    "autosavedAt" DATETIME,
    "publishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Article_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Article_writerProfileId_fkey" FOREIGN KEY ("writerProfileId") REFERENCES "WriterProfile" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Article_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Article_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "Brief" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Article_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Article_factoryVariantId_fkey" FOREIGN KEY ("factoryVariantId") REFERENCES "FactoryVariant" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Article" ("author", "autosavedAt", "briefId", "canonicalUrl", "channelId", "createdAt", "editor", "excerpt", "factoryVariantId", "id", "language", "markdown", "productionReady", "projectId", "publishedAt", "readinessJson", "readingTime", "seoDescription", "seoTitle", "slug", "status", "testRunId", "title", "topicId", "updatedAt", "workflowJson") SELECT "author", "autosavedAt", "briefId", "canonicalUrl", "channelId", "createdAt", "editor", "excerpt", "factoryVariantId", "id", "language", "markdown", "productionReady", "projectId", "publishedAt", "readinessJson", "readingTime", "seoDescription", "seoTitle", "slug", "status", "testRunId", "title", "topicId", "updatedAt", "workflowJson" FROM "Article";
DROP TABLE "Article";
ALTER TABLE "new_Article" RENAME TO "Article";
CREATE INDEX "Article_projectId_status_idx" ON "Article"("projectId", "status");
CREATE INDEX "Article_topicId_idx" ON "Article"("topicId");
CREATE INDEX "Article_channelId_idx" ON "Article"("channelId");
CREATE INDEX "Article_factoryVariantId_idx" ON "Article"("factoryVariantId");
CREATE UNIQUE INDEX "Article_projectId_slug_key" ON "Article"("projectId", "slug");
CREATE TABLE "new_ComprehensiveResearch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "productService" TEXT NOT NULL,
    "targetAudience" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "seedQueries" TEXT NOT NULL DEFAULT '',
    "competitors" TEXT NOT NULL DEFAULT '',
    "depth" TEXT NOT NULL DEFAULT 'standard',
    "maxResults" INTEGER NOT NULL DEFAULT 120,
    "researchCompleteness" TEXT NOT NULL DEFAULT 'COMPLETE',
    "status" TEXT NOT NULL DEFAULT 'queued',
    "sourceFactoryRunId" TEXT,
    "channel" TEXT,
    "contentGoal" TEXT,
    "dataOrigin" TEXT NOT NULL DEFAULT 'REAL_SOURCE',
    "marketCompleteness" TEXT NOT NULL DEFAULT 'NOT_EVALUATED',
    "workerState" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "currentBlockKey" TEXT,
    "workerStartedAt" DATETIME,
    "lastHeartbeatAt" DATETIME,
    "lastOperation" TEXT,
    "workerError" TEXT,
    "manualReason" TEXT,
    "manualInstruction" TEXT,
    "manualRequestedAt" DATETIME,
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    "testRunId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ComprehensiveResearch_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_ComprehensiveResearch" ("channel", "competitors", "completedAt", "contentGoal", "createdAt", "currentBlockKey", "dataOrigin", "depth", "id", "lastHeartbeatAt", "lastOperation", "manualInstruction", "manualReason", "manualRequestedAt", "marketCompleteness", "maxResults", "productService", "projectId", "region", "researchCompleteness", "seedQueries", "sourceFactoryRunId", "startedAt", "status", "targetAudience", "testRunId", "updatedAt", "workerError", "workerStartedAt", "workerState") SELECT "channel", "competitors", "completedAt", "contentGoal", "createdAt", "currentBlockKey", "dataOrigin", "depth", "id", "lastHeartbeatAt", "lastOperation", "manualInstruction", "manualReason", "manualRequestedAt", "marketCompleteness", "maxResults", "productService", "projectId", "region", "researchCompleteness", "seedQueries", "sourceFactoryRunId", "startedAt", "status", "targetAudience", "testRunId", "updatedAt", "workerError", "workerStartedAt", "workerState" FROM "ComprehensiveResearch";
DROP TABLE "ComprehensiveResearch";
ALTER TABLE "new_ComprehensiveResearch" RENAME TO "ComprehensiveResearch";
CREATE INDEX "ComprehensiveResearch_projectId_status_idx" ON "ComprehensiveResearch"("projectId", "status");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "WriterProfile_projectId_active_idx" ON "WriterProfile"("projectId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "WriterProfile_projectId_name_key" ON "WriterProfile"("projectId", "name");

-- CreateIndex
CREATE INDEX "PromptModifier_profileId_enabled_priority_idx" ON "PromptModifier"("profileId", "enabled", "priority");
