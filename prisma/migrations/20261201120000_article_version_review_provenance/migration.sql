-- Редакторский контур MODEL_BACKED: снимок quality review, provenance и diff
-- для конкретной версии статьи. Поля nullable — существующие версии не меняются.
ALTER TABLE "ArticleVersion" ADD COLUMN "reviewJson" TEXT;
ALTER TABLE "ArticleVersion" ADD COLUMN "provenanceJson" TEXT;
ALTER TABLE "ArticleVersion" ADD COLUMN "diffJson" TEXT;
