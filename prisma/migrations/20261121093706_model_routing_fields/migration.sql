-- AlterTable
ALTER TABLE "Job" ADD COLUMN "actualResponseModel" TEXT;
ALTER TABLE "Job" ADD COLUMN "fallbackReason" TEXT;
ALTER TABLE "Job" ADD COLUMN "modelAttempt" INTEGER;
ALTER TABLE "Job" ADD COLUMN "requestedModelId" TEXT;
ALTER TABLE "Job" ADD COLUMN "routingSnapshotJson" TEXT;

-- AlterTable
ALTER TABLE "ModelConfiguration" ADD COLUMN "supportsTemperature" BOOLEAN;
