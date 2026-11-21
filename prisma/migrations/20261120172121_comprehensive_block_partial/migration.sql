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
    "partial" BOOLEAN NOT NULL DEFAULT false,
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
INSERT INTO "new_ComprehensiveBlock" ("attempts", "completedAt", "continuedCount", "createdAt", "error", "id", "key", "limitReached", "maxFindings", "payload", "position", "researchId", "startedAt", "status", "summary", "title", "updatedAt") SELECT "attempts", "completedAt", "continuedCount", "createdAt", "error", "id", "key", "limitReached", "maxFindings", "payload", "position", "researchId", "startedAt", "status", "summary", "title", "updatedAt" FROM "ComprehensiveBlock";
DROP TABLE "ComprehensiveBlock";
ALTER TABLE "new_ComprehensiveBlock" RENAME TO "ComprehensiveBlock";
CREATE INDEX "ComprehensiveBlock_researchId_status_position_idx" ON "ComprehensiveBlock"("researchId", "status", "position");
CREATE UNIQUE INDEX "ComprehensiveBlock_researchId_key_key" ON "ComprehensiveBlock"("researchId", "key");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
