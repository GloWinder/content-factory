-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Topic" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "directionId" TEXT,
    "channelId" TEXT,
    "keywordClusterId" TEXT,
    "painId" TEXT,
    "needId" TEXT,
    "productId" TEXT,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "angle" TEXT,
    "targetQuery" TEXT,
    "additionalQueries" TEXT,
    "frequency" INTEGER,
    "dynamics" TEXT,
    "region" TEXT,
    "segment" TEXT,
    "competitorSolutions" TEXT,
    "gap" TEXT,
    "format" TEXT NOT NULL DEFAULT 'article',
    "expertInfo" TEXT,
    "complexity" INTEGER NOT NULL DEFAULT 3,
    "cannibalizationNote" TEXT,
    "existingMaterialNote" TEXT,
    "serpSummary" TEXT,
    "intent" TEXT,
    "scoreDemand" INTEGER NOT NULL DEFAULT 3,
    "scorePain" INTEGER NOT NULL DEFAULT 3,
    "scoreNeed" INTEGER NOT NULL DEFAULT 3,
    "scoreProduct" INTEGER NOT NULL DEFAULT 3,
    "scoreExpertise" INTEGER NOT NULL DEFAULT 3,
    "scoreCompetitorWeakness" INTEGER NOT NULL DEFAULT 3,
    "scoreGap" INTEGER NOT NULL DEFAULT 3,
    "scoreCommercial" INTEGER NOT NULL DEFAULT 3,
    "scoreUniqueness" INTEGER NOT NULL DEFAULT 3,
    "priority" INTEGER NOT NULL DEFAULT 3,
    "status" TEXT NOT NULL DEFAULT 'idea',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Topic_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Topic_directionId_fkey" FOREIGN KEY ("directionId") REFERENCES "Direction" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Topic_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Topic_keywordClusterId_fkey" FOREIGN KEY ("keywordClusterId") REFERENCES "KeywordCluster" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Topic_painId_fkey" FOREIGN KEY ("painId") REFERENCES "PainPoint" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Topic_needId_fkey" FOREIGN KEY ("needId") REFERENCES "AudienceNeed" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Topic_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Topic" ("additionalQueries", "angle", "cannibalizationNote", "channelId", "competitorSolutions", "complexity", "createdAt", "directionId", "dynamics", "existingMaterialNote", "expertInfo", "format", "frequency", "gap", "id", "intent", "keywordClusterId", "needId", "painId", "priority", "productId", "projectId", "region", "segment", "serpSummary", "slug", "status", "targetQuery", "title", "updatedAt") SELECT "additionalQueries", "angle", "cannibalizationNote", "channelId", "competitorSolutions", "complexity", "createdAt", "directionId", "dynamics", "existingMaterialNote", "expertInfo", "format", "frequency", "gap", "id", "intent", "keywordClusterId", "needId", "painId", "priority", "productId", "projectId", "region", "segment", "serpSummary", "slug", "status", "targetQuery", "title", "updatedAt" FROM "Topic";
DROP TABLE "Topic";
ALTER TABLE "new_Topic" RENAME TO "Topic";
CREATE INDEX "Topic_projectId_status_idx" ON "Topic"("projectId", "status");
CREATE INDEX "Topic_directionId_idx" ON "Topic"("directionId");
CREATE INDEX "Topic_channelId_idx" ON "Topic"("channelId");
CREATE INDEX "Topic_format_idx" ON "Topic"("format");
CREATE INDEX "Topic_painId_idx" ON "Topic"("painId");
CREATE INDEX "Topic_needId_idx" ON "Topic"("needId");
CREATE UNIQUE INDEX "Topic_projectId_slug_key" ON "Topic"("projectId", "slug");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
