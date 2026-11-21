-- CreateTable
CREATE TABLE "PainKeyword" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "painId" TEXT NOT NULL,
    "keywordId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PainKeyword_painId_fkey" FOREIGN KEY ("painId") REFERENCES "PainPoint" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PainKeyword_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "Keyword" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_PainPoint" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "audienceId" TEXT,
    "researchRunId" TEXT,
    "needId" TEXT,
    "productId" TEXT,
    "directionId" TEXT,
    "topicId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "segment" TEXT,
    "context" TEXT,
    "cause" TEXT,
    "consequences" TEXT,
    "searchIntent" TEXT,
    "expertise" TEXT,
    "possibleMaterial" TEXT,
    "possibleOffer" TEXT,
    "openQuestions" TEXT,
    "solutionStrengths" TEXT,
    "solutionWeaknesses" TEXT,
    "evidenceLevel" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "severity" INTEGER NOT NULL DEFAULT 3,
    "priority" INTEGER NOT NULL DEFAULT 3,
    "frequency" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'confirmed',
    "excluded" BOOLEAN NOT NULL DEFAULT false,
    "exclusionReason" TEXT,
    "expertComment" TEXT,
    "mergedIntoId" TEXT,
    "splitFromId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PainPoint_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PainPoint_audienceId_fkey" FOREIGN KEY ("audienceId") REFERENCES "Audience" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PainPoint_researchRunId_fkey" FOREIGN KEY ("researchRunId") REFERENCES "ResearchRun" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PainPoint_needId_fkey" FOREIGN KEY ("needId") REFERENCES "AudienceNeed" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PainPoint_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PainPoint_directionId_fkey" FOREIGN KEY ("directionId") REFERENCES "Direction" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PainPoint_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PainPoint_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "PainPoint" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PainPoint_splitFromId_fkey" FOREIGN KEY ("splitFromId") REFERENCES "PainPoint" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_PainPoint" ("audienceId", "createdAt", "description", "frequency", "id", "projectId", "researchRunId", "severity", "status", "title", "updatedAt") SELECT "audienceId", "createdAt", "description", "frequency", "id", "projectId", "researchRunId", "severity", "status", "title", "updatedAt" FROM "PainPoint";
DROP TABLE "PainPoint";
ALTER TABLE "new_PainPoint" RENAME TO "PainPoint";
CREATE INDEX "PainPoint_projectId_audienceId_idx" ON "PainPoint"("projectId", "audienceId");
CREATE INDEX "PainPoint_projectId_excluded_idx" ON "PainPoint"("projectId", "excluded");
CREATE INDEX "PainPoint_directionId_idx" ON "PainPoint"("directionId");
CREATE INDEX "PainPoint_priority_idx" ON "PainPoint"("priority");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "PainKeyword_keywordId_idx" ON "PainKeyword"("keywordId");

-- CreateIndex
CREATE UNIQUE INDEX "PainKeyword_painId_keywordId_key" ON "PainKeyword"("painId", "keywordId");
