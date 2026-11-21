-- CreateTable
CREATE TABLE "CmsCache" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "fetchedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CmsCache_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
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
    "confirmationNote" TEXT,
    "confirmedBy" TEXT,
    "confirmedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Publication_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Publication_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Publication" ("articleId", "channel", "confirmationNote", "confirmedAt", "confirmedBy", "createdAt", "externalId", "externalUrl", "id", "mode", "projectId", "publishedAt", "scheduledAt", "status", "updatedAt") SELECT "articleId", "channel", "confirmationNote", "confirmedAt", "confirmedBy", "createdAt", "externalId", "externalUrl", "id", "mode", "projectId", "publishedAt", "scheduledAt", "status", "updatedAt" FROM "Publication";
DROP TABLE "Publication";
ALTER TABLE "new_Publication" RENAME TO "Publication";
CREATE INDEX "Publication_projectId_status_idx" ON "Publication"("projectId", "status");
CREATE INDEX "Publication_articleId_idx" ON "Publication"("articleId");
CREATE INDEX "Publication_provider_externalId_idx" ON "Publication"("provider", "externalId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "CmsCache_projectId_kind_idx" ON "CmsCache"("projectId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "CmsCache_projectId_provider_kind_key" ON "CmsCache"("projectId", "provider", "kind");
