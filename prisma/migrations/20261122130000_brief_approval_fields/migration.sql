-- Утверждение ТЗ человеком: снимок готовности + fingerprint для инвалидации
-- при изменении верхних сущностей (тема, заголовок, исследование).
ALTER TABLE "Brief" ADD COLUMN "approvalFingerprint" TEXT;
ALTER TABLE "Brief" ADD COLUMN "approvedAt" DATETIME;
ALTER TABLE "Brief" ADD COLUMN "approvedBy" TEXT;
ALTER TABLE "Brief" ADD COLUMN "approvalSnapshotJson" TEXT;
