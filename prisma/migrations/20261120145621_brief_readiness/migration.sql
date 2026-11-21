-- AlterTable
ALTER TABLE "Brief" ADD COLUMN "additionalQueries" TEXT;
ALTER TABLE "Brief" ADD COLUMN "competitorSolutions" TEXT;
ALTER TABLE "Brief" ADD COLUMN "competitorWeaknesses" TEXT;
ALTER TABLE "Brief" ADD COLUMN "cta" TEXT;
ALTER TABLE "Brief" ADD COLUMN "expectedResult" TEXT;
ALTER TABLE "Brief" ADD COLUMN "faq" TEXT;
ALTER TABLE "Brief" ADD COLUMN "forbiddenClaims" TEXT;
ALTER TABLE "Brief" ADD COLUMN "h1" TEXT;
ALTER TABLE "Brief" ADD COLUMN "imagePlan" TEXT;
ALTER TABLE "Brief" ADD COLUMN "informationGap" TEXT;
ALTER TABLE "Brief" ADD COLUMN "internalLinks" TEXT;
ALTER TABLE "Brief" ADD COLUMN "mainQuery" TEXT;
ALTER TABLE "Brief" ADD COLUMN "metaDescription" TEXT;
ALTER TABLE "Brief" ADD COLUMN "metaTitle" TEXT;
ALTER TABLE "Brief" ADD COLUMN "need" TEXT;
ALTER TABLE "Brief" ADD COLUMN "pain" TEXT;
ALTER TABLE "Brief" ADD COLUMN "practicalMaterials" TEXT;
ALTER TABLE "Brief" ADD COLUMN "readerSituation" TEXT;
ALTER TABLE "Brief" ADD COLUMN "readinessCriteria" TEXT;
ALTER TABLE "Brief" ADD COLUMN "readinessJson" TEXT;
ALTER TABLE "Brief" ADD COLUMN "readyAt" DATETIME;
ALTER TABLE "Brief" ADD COLUMN "requiredSources" TEXT;
ALTER TABLE "Brief" ADD COLUMN "searchIntent" TEXT;
ALTER TABLE "Brief" ADD COLUMN "segment" TEXT;
ALTER TABLE "Brief" ADD COLUMN "title" TEXT;
ALTER TABLE "Brief" ADD COLUMN "uniqueAngle" TEXT;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ExpertAnswer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "briefId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT,
    "expertName" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "answeredAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ExpertAnswer_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "Brief" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_ExpertAnswer" ("answer", "briefId", "createdAt", "expertName", "id", "question", "status", "updatedAt") SELECT "answer", "briefId", "createdAt", "expertName", "id", "question", "status", "updatedAt" FROM "ExpertAnswer";
DROP TABLE "ExpertAnswer";
ALTER TABLE "new_ExpertAnswer" RENAME TO "ExpertAnswer";
CREATE INDEX "ExpertAnswer_briefId_status_idx" ON "ExpertAnswer"("briefId", "status");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
