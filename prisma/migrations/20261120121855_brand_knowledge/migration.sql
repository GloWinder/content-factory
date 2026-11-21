-- CreateTable
CREATE TABLE "BrandProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "siteUrl" TEXT,
    "businessDescription" TEXT,
    "productsServices" TEXT,
    "targetAudience" TEXT,
    "decisionMakers" TEXT,
    "geography" TEXT,
    "clientProblems" TEXT,
    "clientNeeds" TEXT,
    "advantages" TEXT,
    "expertiseAreas" TEXT,
    "realCases" TEXT,
    "knownCompetitors" TEXT,
    "desiredTone" TEXT,
    "visualStyle" TEXT,
    "forbiddenTopics" TEXT,
    "primaryCta" TEXT,
    "cmsUsed" TEXT,
    "publicationFrequency" TEXT,
    "approvalWorkflow" TEXT,
    "completedSteps" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BrandProfile_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BrandVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "changeNote" TEXT,
    "actor" TEXT NOT NULL DEFAULT 'local-user',
    "snapshot" TEXT NOT NULL,
    "markdown" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BrandVersion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Channel" (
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
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Channel_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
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
    "publishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Article_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Article_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Article_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "Brief" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Article_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Article" ("author", "briefId", "canonicalUrl", "createdAt", "editor", "excerpt", "id", "language", "markdown", "projectId", "publishedAt", "readingTime", "seoDescription", "seoTitle", "slug", "status", "title", "topicId", "updatedAt") SELECT "author", "briefId", "canonicalUrl", "createdAt", "editor", "excerpt", "id", "language", "markdown", "projectId", "publishedAt", "readingTime", "seoDescription", "seoTitle", "slug", "status", "title", "topicId", "updatedAt" FROM "Article";
DROP TABLE "Article";
ALTER TABLE "new_Article" RENAME TO "Article";
CREATE INDEX "Article_projectId_status_idx" ON "Article"("projectId", "status");
CREATE INDEX "Article_topicId_idx" ON "Article"("topicId");
CREATE INDEX "Article_channelId_idx" ON "Article"("channelId");
CREATE UNIQUE INDEX "Article_projectId_slug_key" ON "Article"("projectId", "slug");
CREATE TABLE "new_Topic" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "directionId" TEXT,
    "channelId" TEXT,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "angle" TEXT,
    "targetQuery" TEXT,
    "intent" TEXT,
    "priority" INTEGER NOT NULL DEFAULT 3,
    "status" TEXT NOT NULL DEFAULT 'idea',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Topic_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Topic_directionId_fkey" FOREIGN KEY ("directionId") REFERENCES "Direction" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Topic_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Topic" ("angle", "createdAt", "directionId", "id", "intent", "priority", "projectId", "slug", "status", "targetQuery", "title", "updatedAt") SELECT "angle", "createdAt", "directionId", "id", "intent", "priority", "projectId", "slug", "status", "targetQuery", "title", "updatedAt" FROM "Topic";
DROP TABLE "Topic";
ALTER TABLE "new_Topic" RENAME TO "Topic";
CREATE INDEX "Topic_projectId_status_idx" ON "Topic"("projectId", "status");
CREATE INDEX "Topic_directionId_idx" ON "Topic"("directionId");
CREATE INDEX "Topic_channelId_idx" ON "Topic"("channelId");
CREATE UNIQUE INDEX "Topic_projectId_slug_key" ON "Topic"("projectId", "slug");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "BrandProfile_projectId_key" ON "BrandProfile"("projectId");

-- CreateIndex
CREATE INDEX "BrandVersion_projectId_createdAt_idx" ON "BrandVersion"("projectId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BrandVersion_projectId_version_key" ON "BrandVersion"("projectId", "version");

-- CreateIndex
CREATE INDEX "Channel_projectId_status_idx" ON "Channel"("projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Channel_projectId_name_key" ON "Channel"("projectId", "name");
