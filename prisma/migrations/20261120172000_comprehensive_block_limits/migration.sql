-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ComprehensiveBlock" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "researchId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "maxFindings" INTEGER NOT NULL DEFAULT 15,
    "limitReached" BOOLEAN NOT NULL DEFAULT false,
    "continuedCount" INTEGER NOT NULL DEFAULT 0,
    "summary" TEXT,
    "payload" TEXT,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ComprehensiveBlock_researchId_fkey" FOREIGN KEY ("researchId") REFERENCES "ComprehensiveResearch" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_ComprehensiveBlock" ("attempts", "completedAt", "createdAt", "error", "id", "key", "payload", "position", "researchId", "startedAt", "status", "summary", "title", "updatedAt") SELECT "attempts", "completedAt", "createdAt", "error", "id", "key", "payload", "position", "researchId", "startedAt", "status", "summary", "title", "updatedAt" FROM "ComprehensiveBlock";
DROP TABLE "ComprehensiveBlock";
ALTER TABLE "new_ComprehensiveBlock" RENAME TO "ComprehensiveBlock";
CREATE INDEX "ComprehensiveBlock_researchId_status_position_idx" ON "ComprehensiveBlock"("researchId", "status", "position");
CREATE UNIQUE INDEX "ComprehensiveBlock_researchId_key_key" ON "ComprehensiveBlock"("researchId", "key");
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
    "status" TEXT NOT NULL DEFAULT 'running',
    "manualReason" TEXT,
    "manualInstruction" TEXT,
    "manualRequestedAt" DATETIME,
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ComprehensiveResearch_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_ComprehensiveResearch" ("competitors", "completedAt", "createdAt", "depth", "id", "manualInstruction", "manualReason", "manualRequestedAt", "maxResults", "productService", "projectId", "region", "seedQueries", "startedAt", "status", "targetAudience", "updatedAt") SELECT "competitors", "completedAt", "createdAt", "depth", "id", "manualInstruction", "manualReason", "manualRequestedAt", "maxResults", "productService", "projectId", "region", "seedQueries", "startedAt", "status", "targetAudience", "updatedAt" FROM "ComprehensiveResearch";
DROP TABLE "ComprehensiveResearch";
ALTER TABLE "new_ComprehensiveResearch" RENAME TO "ComprehensiveResearch";
CREATE INDEX "ComprehensiveResearch_projectId_status_idx" ON "ComprehensiveResearch"("projectId", "status");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
