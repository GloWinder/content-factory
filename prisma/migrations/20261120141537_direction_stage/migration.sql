-- CreateTable
CREATE TABLE "DirectionCluster" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "directionId" TEXT NOT NULL,
    "clusterId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DirectionCluster_directionId_fkey" FOREIGN KEY ("directionId") REFERENCES "Direction" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DirectionCluster_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "KeywordCluster" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Direction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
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
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Direction_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Direction_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Direction_mainPainId_fkey" FOREIGN KEY ("mainPainId") REFERENCES "PainPoint" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Direction_mainNeedId_fkey" FOREIGN KEY ("mainNeedId") REFERENCES "AudienceNeed" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Direction_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "Direction" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Direction_splitFromId_fkey" FOREIGN KEY ("splitFromId") REFERENCES "Direction" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Direction" ("createdAt", "description", "goal", "id", "name", "priority", "projectId", "slug", "status", "targetAudience", "updatedAt") SELECT "createdAt", "description", "goal", "id", "name", "priority", "projectId", "slug", "status", "targetAudience", "updatedAt" FROM "Direction";
DROP TABLE "Direction";
ALTER TABLE "new_Direction" RENAME TO "Direction";
CREATE INDEX "Direction_projectId_status_idx" ON "Direction"("projectId", "status");
CREATE UNIQUE INDEX "Direction_projectId_slug_key" ON "Direction"("projectId", "slug");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "DirectionCluster_clusterId_idx" ON "DirectionCluster"("clusterId");

-- CreateIndex
CREATE UNIQUE INDEX "DirectionCluster_directionId_clusterId_key" ON "DirectionCluster"("directionId", "clusterId");
