-- Notification & Decision Inbox: версия плана для защиты от устаревшего
-- решения (§7). ContentPlan раньше не имел версии — stale-проверка для
-- contentPlan-запросов согласования (как уже есть у PublicationPackage)
-- требует детерминированного номера версии, который растёт при изменении
-- состава плана (move/update/delete слота). Additive: без DROP/ALTER/UPDATE.
ALTER TABLE "ContentPlan" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;
