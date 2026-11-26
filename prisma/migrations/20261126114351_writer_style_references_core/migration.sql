-- CreateTable
CREATE TABLE "StyleReference" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "referenceType" TEXT NOT NULL DEFAULT 'TEXT',
    "polarity" TEXT NOT NULL DEFAULT 'POSITIVE',
    "sourceText" TEXT NOT NULL,
    "articleVersionId" TEXT,
    "ownershipStatus" TEXT NOT NULL DEFAULT 'USER_OWNED',
    "allowedUse" TEXT NOT NULL DEFAULT 'STYLE_ANALYSIS_ONLY',
    "notes" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "StyleReference_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StyleReference_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "WriterProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StyleReference_articleVersionId_fkey" FOREIGN KEY ("articleVersionId") REFERENCES "ArticleVersion" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StyleObservation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "referenceId" TEXT NOT NULL,
    "featureKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "polarity" TEXT NOT NULL DEFAULT 'POSITIVE',
    "valueJson" TEXT NOT NULL DEFAULT '{}',
    "confidence" TEXT NOT NULL DEFAULT 'MEDIUM',
    "extractionMethod" TEXT NOT NULL DEFAULT 'DETERMINISTIC',
    "selected" BOOLEAN NOT NULL DEFAULT false,
    "editedByUser" BOOLEAN NOT NULL DEFAULT false,
    "promptModifierId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "StyleObservation_referenceId_fkey" FOREIGN KEY ("referenceId") REFERENCES "StyleReference" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StyleObservation_promptModifierId_fkey" FOREIGN KEY ("promptModifierId") REFERENCES "PromptModifier" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "StyleReference_projectId_profileId_polarity_idx" ON "StyleReference"("projectId", "profileId", "polarity");

-- CreateIndex
CREATE INDEX "StyleObservation_referenceId_selected_idx" ON "StyleObservation"("referenceId", "selected");
