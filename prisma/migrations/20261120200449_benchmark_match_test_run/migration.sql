/*
  Warnings:

  - Added the required column `testRunId` to the `BenchmarkMatch` table without a default value. This is not possible if the table is not empty.

*/
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_BenchmarkMatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "benchmarkRunId" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "criticResultId" TEXT NOT NULL,
    "criticFindingId" TEXT,
    "machineDefectId" TEXT,
    "matchType" TEXT NOT NULL,
    "matchScore" REAL NOT NULL DEFAULT 0,
    "reason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BenchmarkMatch_benchmarkRunId_fkey" FOREIGN KEY ("benchmarkRunId") REFERENCES "BenchmarkRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BenchmarkMatch_criticResultId_fkey" FOREIGN KEY ("criticResultId") REFERENCES "BenchmarkCriticResult" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BenchmarkMatch_criticFindingId_fkey" FOREIGN KEY ("criticFindingId") REFERENCES "BenchmarkCriticFinding" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BenchmarkMatch_machineDefectId_fkey" FOREIGN KEY ("machineDefectId") REFERENCES "MachineKnownDefect" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_BenchmarkMatch" ("benchmarkRunId", "createdAt", "criticFindingId", "criticResultId", "id", "machineDefectId", "matchScore", "matchType", "reason") SELECT "benchmarkRunId", "createdAt", "criticFindingId", "criticResultId", "id", "machineDefectId", "matchScore", "matchType", "reason" FROM "BenchmarkMatch";
DROP TABLE "BenchmarkMatch";
ALTER TABLE "new_BenchmarkMatch" RENAME TO "BenchmarkMatch";
CREATE INDEX "BenchmarkMatch_benchmarkRunId_matchType_idx" ON "BenchmarkMatch"("benchmarkRunId", "matchType");
CREATE INDEX "BenchmarkMatch_criticResultId_idx" ON "BenchmarkMatch"("criticResultId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
