-- Утверждение исследования человеком: не статус (статусная модель не содержит approved),
-- а минимальные nullable-поля + снимок готовности в AuditLog.
ALTER TABLE "ResearchRun" ADD COLUMN "approvalFingerprint" TEXT;
ALTER TABLE "ResearchRun" ADD COLUMN "approvedAt" DATETIME;
ALTER TABLE "ResearchRun" ADD COLUMN "approvedBy" TEXT;
ALTER TABLE "ResearchRun" ADD COLUMN "readinessSnapshotJson" TEXT;
