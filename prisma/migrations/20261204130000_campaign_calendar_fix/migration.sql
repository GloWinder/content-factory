-- Campaign calendar fix: идемпотентность и полнота публикационного комплекта.

-- PublicationPackage: фактический body комплекта, channelId (изоляция проекта
-- на уровне связи, проверяется сервисом), operationId-идемпотентность, версия.
-- operationId @unique — надёжная защита от дублей, не зависящая от nullable slotId:
-- SQLite допускает несколько NULL, поэтому пакеты без operationId не конфликтуют,
-- а повторная операция с тем же operationId физически не может создать дубль.
ALTER TABLE "PublicationPackage" ADD COLUMN "body" TEXT NOT NULL DEFAULT '';
ALTER TABLE "PublicationPackage" ADD COLUMN "channelId" TEXT;
ALTER TABLE "PublicationPackage" ADD COLUMN "operationId" TEXT;
ALTER TABLE "PublicationPackage" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX "PublicationPackage_operationId_key" ON "PublicationPackage"("operationId");
CREATE INDEX "PublicationPackage_channelId_idx" ON "PublicationPackage"("channelId");

-- ContentPlan: жёсткая идемпотентность генерации плана по generatorKey
-- (уникальность на уровне БД, а не только findFirst в коде).
CREATE UNIQUE INDEX "ContentPlan_generatorKey_key" ON "ContentPlan"("generatorKey");
