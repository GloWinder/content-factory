-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ImageAsset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "articleId" TEXT,
    "variantOfId" TEXT,
    "variantNumber" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'explanation',
    "imageType" TEXT NOT NULL DEFAULT 'illustration',
    "format" TEXT NOT NULL DEFAULT 'webp',
    "placement" TEXT,
    "aspectRatio" TEXT NOT NULL DEFAULT '16:9',
    "generationAllowed" BOOLEAN NOT NULL DEFAULT true,
    "useRealScreenshot" BOOLEAN NOT NULL DEFAULT false,
    "screenshotReason" TEXT,
    "prompt" TEXT,
    "negativePrompt" TEXT,
    "model" TEXT,
    "parameters" TEXT,
    "alt" TEXT,
    "caption" TEXT,
    "status" TEXT NOT NULL DEFAULT 'planned',
    "provider" TEXT NOT NULL DEFAULT 'manual',
    "filePath" TEXT,
    "webFile" TEXT,
    "previewUrl" TEXT,
    "sourceUrl" TEXT,
    "license" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "approvedAt" DATETIME,
    "approvedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ImageAsset_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ImageAsset_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ImageAsset_variantOfId_fkey" FOREIGN KEY ("variantOfId") REFERENCES "ImageAsset" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_ImageAsset" ("alt", "articleId", "createdAt", "filePath", "height", "id", "previewUrl", "projectId", "prompt", "provider", "status", "title", "updatedAt", "width") SELECT "alt", "articleId", "createdAt", "filePath", "height", "id", "previewUrl", "projectId", "prompt", "provider", "status", "title", "updatedAt", "width" FROM "ImageAsset";
DROP TABLE "ImageAsset";
ALTER TABLE "new_ImageAsset" RENAME TO "ImageAsset";
CREATE INDEX "ImageAsset_projectId_status_idx" ON "ImageAsset"("projectId", "status");
CREATE INDEX "ImageAsset_articleId_idx" ON "ImageAsset"("articleId");
CREATE INDEX "ImageAsset_variantOfId_idx" ON "ImageAsset"("variantOfId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
