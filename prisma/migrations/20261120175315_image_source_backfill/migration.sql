-- Исторические изображения: восстановить sourceType по провайдеру.
UPDATE "ImageAsset" SET "sourceType" = 'UPLOADED' WHERE "sourceType" = 'GENERATED' AND "provider" = 'upload';
UPDATE "ImageAsset" SET "sourceType" = 'STOCK' WHERE "sourceType" = 'GENERATED' AND "provider" = 'web-search';
UPDATE "ImageAsset" SET "sourceType" = 'SCREENSHOT' WHERE "sourceType" = 'GENERATED' AND "provider" = 'screenshot';
