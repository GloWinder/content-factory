# CORE CONTENT Simple UX — отчёт реализации

## Статус

- Ветка: `feature/core-content-simple-ux`
- База: `52071a0caf948910ef962137499ba486a05baa42`
- Final HEAD: latest local commit on `feature/core-content-simple-ux` (no push/merge).
- Worktree: `C:\Users\ADMIN\Desktop\content-factory-core-content-ux`
- Режим завершения: `waitingFor = SIMPLE_UX_MANUAL_REVIEW`
- `AUTOMATION MATURITY = DEFERRED`

## Что изменено

| Область | Статус | Реализация |
| --- | --- | --- |
| SIMPLE workspace entry | IMPLEMENTED | Один понятный вход «Создать статью», карточка продолжения и пять пользовательских стадий |
| Управление режимом интерфейса | IMPLEMENTED | `SIMPLE / MANAGED / EXPERT`, default `SIMPLE`, browser `localStorage`; это только presentation state |
| Provenance и evidence confidence | IMPLEMENTED | Гипотеза, данные проекта, USER_CREATED, источники и `UNKNOWN/INSUFFICIENT_DATA` не смешиваются с подтверждением спроса |
| Topic → Research → Title → Brief → Article | IMPLEMENTED | Оболочка использует существующие actions, jobs, readiness и отдельные approval checkpoints |
| Research approval | PRESERVED | Серверный `approveResearchAction` остаётся единственным gate; stale fingerprint показывается как требующий повторной проверки |
| Brief approval | PRESERVED | Серверный `approveBriefAction` остаётся отдельным ручным gate |
| Final approval | PRESERVED | Workspace ведёт на существующую страницу статьи; финальное принятие не вызывается автоматически |
| Publication | NOT IMPLEMENTED | В новой оболочке нет CTA публикации |
| Automation maturity | DEFERRED | Автоматизация не вычисляется и не включается режимом интерфейса |

## Safety boundaries

- Новых Prisma-полей, таблиц и миграций нет.
- Новых server actions для оркестрации нескольких опасных операций нет.
- UI mode не связан с `content.workflow_mode` и не изменяет workflow settings.
- Resolver `src/lib/core-content-ux.ts` чистый: без DB, actions и mutations.
- Provenance/evidence отображаются консервативно: тестовые данные, гипотезы и неизвестная частотность явно помечаются.
- UX E2E выполняет только локальные GET к `/api/health` и `/content/workspace`; формы не отправляются, model calls и публикация не вызываются.
- Исследование после постановки job инвалидирует workspace; фактическое завершение job по-прежнему выполняется существующим контуром.

## Проверки

Проверки выполнялись на отдельной локальной SQLite-базе worktree (`DATABASE_URL=file:./dev.db`):

- `npm run db:generate` — PASS.
- `npm run typecheck` — PASS.
- `npm run lint` — PASS, один существующий warning в `.github/scripts/build-mirror.mjs:276`.
- `npm test` — PASS, 36 test files / 292 tests.
- `npm run build` — PASS.
- `npm run test:e2e:safe` — PASS; mock CMS, публикация не выполнялась, test data очищены.
- `npm run test:e2e:model-routing` — PASS; 25 проверок, model calls только в существующем mock E2E.
- `npm run test:e2e:core-content-mvp` — PASS; 20/20 шагов.
- `npm run test:e2e:core-content-ux` — PASS; local read-only smoke, формы не отправлялись.
- `git diff --check` — PASS.

Без заданного `DATABASE_URL` существующие integration suites закономерно останавливаются на `process.loadEnvFile()`/Prisma. `.env` в worktree использовался только временно для локальной проверки и удалён перед ручной приёмкой.

## Manual review

Открыть `http://localhost:3100/content/workspace` в worktree `content-factory-core-content-ux`.

Проверить:

1. DEMO/test-data banner и default `Простой`.
2. «Создать статью» → выбор темы → подготовку исследования.
3. Отдельные ручные checkpoints Research, Title, Brief и Final Approval.
4. Блокирующие состояния, stale/UNKNOWN и раскрытие «Почему предложено?».
5. Переключение `SIMPLE / MANAGED / EXPERT` без изменения workflow.
6. Отсутствие публикационного действия.

После ручной проверки остановиться на `waitingFor = SIMPLE_UX_MANUAL_REVIEW`. Push и merge не выполнялись.
