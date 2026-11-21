-- DropIndex
DROP INDEX "ModelCallTrace_projectId_responseCacheKey_key";

-- CreateIndex
CREATE INDEX "ModelCallTrace_projectId_responseCacheKey_idx" ON "ModelCallTrace"("projectId", "responseCacheKey");
