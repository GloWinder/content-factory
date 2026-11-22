-- CreateTable
CREATE TABLE "Niche" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "audience" TEXT,
    "region" TEXT,
    "language" TEXT NOT NULL DEFAULT 'ru-RU',
    "productId" TEXT,
    "contentGoal" TEXT,
    "seedKeywords" TEXT,
    "constraints" TEXT,
    "comment" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DISCOVERED',
    "source" TEXT NOT NULL DEFAULT 'USER_CREATED',
    "demandEvidence" TEXT,
    "freshnessEvidence" TEXT,
    "score" INTEGER,
    "explanation" TEXT,
    "discoveryBatchId" TEXT,
    "parentDiscoveryBatchId" TEXT,
    "generationReason" TEXT NOT NULL DEFAULT 'INITIAL',
    "filters" TEXT,
    "modelId" TEXT,
    "model" TEXT,
    "tokenUsage" TEXT,
    "latencyMs" INTEGER,
    "selectedAt" DATETIME,
    "archivedAt" DATETIME,
    "mergedIntoId" TEXT,
    "duplicateOfId" TEXT,
    "duplicateReason" TEXT,
    "testRunId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Niche_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Niche_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Niche_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "Niche" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Niche_duplicateOfId_fkey" FOREIGN KEY ("duplicateOfId") REFERENCES "Niche" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TitleVariant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "angle" TEXT,
    "rationale" TEXT,
    "score" INTEGER,
    "source" TEXT NOT NULL DEFAULT 'MODEL_HYPOTHESIS',
    "status" TEXT NOT NULL DEFAULT 'PROPOSED',
    "generationReason" TEXT NOT NULL DEFAULT 'INITIAL',
    "filters" TEXT,
    "modelId" TEXT,
    "model" TEXT,
    "tokenUsage" TEXT,
    "latencyMs" INTEGER,
    "testRunId" TEXT,
    "selectedAt" DATETIME,
    "rejectedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TitleVariant_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "TitleVariant_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Direction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "nicheId" TEXT,
    "productId" TEXT,
    "mainPainId" TEXT,
    "mainNeedId" TEXT,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "targetAudience" TEXT,
    "targetSegment" TEXT,
    "funnelStage" TEXT NOT NULL DEFAULT 'consideration',
    "goal" TEXT,
    "commercialLink" TEXT,
    "expertise" TEXT,
    "formats" TEXT,
    "recommendedMaterials" INTEGER NOT NULL DEFAULT 3,
    "evidence" TEXT,
    "assumptions" TEXT,
    "rejectionReason" TEXT,
    "researchRequestedAt" DATETIME,
    "approvedAt" DATETIME,
    "approvedBy" TEXT,
    "mergedIntoId" TEXT,
    "splitFromId" TEXT,
    "priority" INTEGER NOT NULL DEFAULT 3,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "testRunId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Direction_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Direction_nicheId_fkey" FOREIGN KEY ("nicheId") REFERENCES "Niche" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Direction_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Direction_mainPainId_fkey" FOREIGN KEY ("mainPainId") REFERENCES "PainPoint" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Direction_mainNeedId_fkey" FOREIGN KEY ("mainNeedId") REFERENCES "AudienceNeed" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Direction_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "Direction" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Direction_splitFromId_fkey" FOREIGN KEY ("splitFromId") REFERENCES "Direction" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Direction" ("approvedAt", "approvedBy", "assumptions", "commercialLink", "createdAt", "description", "evidence", "expertise", "formats", "funnelStage", "goal", "id", "mainNeedId", "mainPainId", "mergedIntoId", "name", "priority", "productId", "projectId", "recommendedMaterials", "rejectionReason", "researchRequestedAt", "slug", "splitFromId", "status", "targetAudience", "targetSegment", "testRunId", "updatedAt") SELECT "approvedAt", "approvedBy", "assumptions", "commercialLink", "createdAt", "description", "evidence", "expertise", "formats", "funnelStage", "goal", "id", "mainNeedId", "mainPainId", "mergedIntoId", "name", "priority", "productId", "projectId", "recommendedMaterials", "rejectionReason", "researchRequestedAt", "slug", "splitFromId", "status", "targetAudience", "targetSegment", "testRunId", "updatedAt" FROM "Direction";
DROP TABLE "Direction";
ALTER TABLE "new_Direction" RENAME TO "Direction";
CREATE INDEX "Direction_projectId_status_idx" ON "Direction"("projectId", "status");
CREATE INDEX "Direction_nicheId_idx" ON "Direction"("nicheId");
CREATE UNIQUE INDEX "Direction_projectId_slug_key" ON "Direction"("projectId", "slug");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "Niche_projectId_status_idx" ON "Niche"("projectId", "status");

-- CreateIndex
CREATE INDEX "Niche_projectId_discoveryBatchId_idx" ON "Niche"("projectId", "discoveryBatchId");

-- CreateIndex
CREATE INDEX "Niche_projectId_source_idx" ON "Niche"("projectId", "source");

-- CreateIndex
CREATE UNIQUE INDEX "Niche_projectId_slug_key" ON "Niche"("projectId", "slug");

-- CreateIndex
CREATE INDEX "TitleVariant_projectId_topicId_status_idx" ON "TitleVariant"("projectId", "topicId", "status");

-- CreateIndex
CREATE INDEX "TitleVariant_topicId_idx" ON "TitleVariant"("topicId");

-- CreateIndex
CREATE INDEX "TitleVariant_projectId_source_idx" ON "TitleVariant"("projectId", "source");
