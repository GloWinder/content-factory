-- CreateTable
CREATE TABLE "ComprehensiveResearch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "productService" TEXT NOT NULL,
    "targetAudience" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "seedQueries" TEXT NOT NULL DEFAULT '',
    "competitors" TEXT NOT NULL DEFAULT '',
    "depth" TEXT NOT NULL DEFAULT 'standard',
    "maxResults" INTEGER NOT NULL DEFAULT 50,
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

-- CreateTable
CREATE TABLE "ComprehensiveBlock" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "researchId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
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

-- CreateTable
CREATE TABLE "ComprehensiveFinding" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "researchId" TEXT NOT NULL,
    "blockKey" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'general',
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "payload" TEXT NOT NULL DEFAULT '{}',
    "evidenceLevel" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "sourceUrl" TEXT,
    "confidence" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ComprehensiveFinding_researchId_fkey" FOREIGN KEY ("researchId") REFERENCES "ComprehensiveResearch" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ComprehensiveLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "researchId" TEXT NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'info',
    "message" TEXT NOT NULL,
    "details" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ComprehensiveLog_researchId_fkey" FOREIGN KEY ("researchId") REFERENCES "ComprehensiveResearch" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ComprehensiveResearch_projectId_status_idx" ON "ComprehensiveResearch"("projectId", "status");

-- CreateIndex
CREATE INDEX "ComprehensiveBlock_researchId_status_position_idx" ON "ComprehensiveBlock"("researchId", "status", "position");

-- CreateIndex
CREATE UNIQUE INDEX "ComprehensiveBlock_researchId_key_key" ON "ComprehensiveBlock"("researchId", "key");

-- CreateIndex
CREATE INDEX "ComprehensiveFinding_researchId_blockKey_idx" ON "ComprehensiveFinding"("researchId", "blockKey");

-- CreateIndex
CREATE INDEX "ComprehensiveFinding_researchId_evidenceLevel_idx" ON "ComprehensiveFinding"("researchId", "evidenceLevel");

-- CreateIndex
CREATE INDEX "ComprehensiveLog_researchId_createdAt_idx" ON "ComprehensiveLog"("researchId", "createdAt");
