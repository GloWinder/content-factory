-- MODEL_BACKED Content Factory: режим генерации и телеметрия вызовов.
ALTER TABLE "FactoryRun" ADD COLUMN "generationMode" TEXT NOT NULL DEFAULT 'FIXTURE';
ALTER TABLE "FactoryRun" ADD COLUMN "modelGenerationJson" TEXT NOT NULL DEFAULT '{}';
ALTER TABLE "FactoryVariant" ADD COLUMN "modelGenerationJson" TEXT NOT NULL DEFAULT '{}';
