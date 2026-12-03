-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Project" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "mission" TEXT,
    "siteUrl" TEXT,
    "defaultLocale" TEXT NOT NULL DEFAULT 'ru-RU',
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "activeTestRunId" TEXT,
    "projectType" TEXT NOT NULL DEFAULT 'PERSONAL_BLOG',
    "enabledBlocksJson" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Project" ("activeTestRunId", "createdAt", "defaultLocale", "description", "environment", "id", "mission", "name", "siteUrl", "slug", "updatedAt") SELECT "activeTestRunId", "createdAt", "defaultLocale", "description", "environment", "id", "mission", "name", "siteUrl", "slug", "updatedAt" FROM "Project";
DROP TABLE "Project";
ALTER TABLE "new_Project" RENAME TO "Project";
CREATE UNIQUE INDEX "Project_slug_key" ON "Project"("slug");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
