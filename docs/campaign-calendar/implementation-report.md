# CAMPAIGN CALENDAR — отчёт о реализации

**Ветка:** `feature/content-factory-campaign-calendar` (base: `main` @ `5b21d56`)
**Worktree:** `C:\Users\ADMIN\Desktop\Контент\worktrees\campaign-calendar`
**Дата:** 2026-12-04
**Статус:** READY_FOR_FINAL_VERIFICATION

---

## 1. Контур реализации

### 1.1. Производственный слой (главное изменение fix-pass)

`src/lib/planning-service.ts` — ЕДИНСТВЕННЫЙ путь изменения данных планирования:

- вызывается server actions (UI) и E2E (production path);
- прямая запись в таблицы планирования через prisma минуя слой запрещена
  (E2E использует prisma только для fixture setup/cleanup);
- транзакции: план+слоты, стратегия+пометки NEEDS_UPDATE, комплект — атомарны;
- идемпотентность: `generatorKey` / `operationId` + unique-констрейнты в БД;
- изоляция проектов: каждая сущность проверяется на принадлежность projectId,
  канал ищется по `id + projectId` (не по name);
- version checks: optimistic concurrency для стратегии (code=stale);
- bounded limits: PLAN_LIMITS (maxSlots 400 / maxChannels 20 / maxStandaloneSlots 50)
  с validation error вместо бесконтрольной генерации.

Сервисы: `saveContentStrategyService`, `strategyImpactPreviewService`,
`generateContentPlanService`, `approveContentPlanService`, `moveSlotService`,
`transitionSlotService`, `updateSlotService`, `deleteSlotService`,
`applyCampaignToArticleService`, `excludeSlotFromCampaignService`,
`previewCampaignApplicationService`, `createChannelVariantService`,
`preparePublicationPackageService`, `approvePublicationPackageService`,
`rejectPublicationPackageService`, `updatePublicationPackageService`.

Все actions (`src/actions/{content-plan,campaigns,publication-packages}.ts`)
переписаны как тонкие обёртки над сервисами. Функции, вызываемые только
unit-тестами или preview-компонентами, считаются нереализованными — все
пользовательские сценарии идут сквозь сервисный слой.

### 1.2. Модели данных

Миграция `20261204120000_campaign_calendar` (base, 53 CREATE, additive) +
`20261204130000_campaign_calendar_fix` (fix-pass, additive):

- `PublicationPackage`: + `body`, `channelId` (без FK — по `id+projectId`),
  `operationId` c `@@unique([operationId])`, `version`;
- `ContentPlan`: `@@unique([generatorKey])` — идемпотентность генерации на уровне БД;
- генерация плана идемпотентна по ключу `plan:<projectId>:<operationKey>`;
- сервис отклоняет ключи вида `auto-<дата>` как единственную идентичность.

### 1.3. Семантика кампаний (`src/lib/campaign.ts`)

- период: `startAt` включительно; `endAt` — конец локального дня в
  `Campaign.timezone` (не таймзона процесса); naive datetime = настенное время в tz кампании;
- `zonedDateTime` экспортирован и используется действиями со слотами
  (перенос — настенное время в tz проекта);
- `SELECTED_RUBRICS` / `SELECTED_TOPICS` — списки включения;
- `MANUAL_PLACEMENT` — только явное ручное действие (`manual: true`);
- `STANDALONE_ONLY` — только отдельные акционные слоты, мягких вставок нет;
- `EVERY_N` n>=2 (неконфигурация — кампания не применяется, warning);
- `MIXED` — по явным правилам (каждый N-й + standalonePerWeek);
- несколько кампаний: детерминированное разрешение
  (priority → специфичность → createdAt → id), конфликт виден в warnings,
  provenance слота содержит причину победы;
- `PAUSED` / `FINISHED` / `CANCELED` / `enabled=false` не применяются;
  `ACTIVE` не отменяет проверку дат.

### 1.4. Контент-стратегия

- сохранение: транзакция, `version++`, идемпотентность (без изменений — версия не растёт),
  optimistic check (code=stale), audit, operationId;
- смена стратегии НЕ удаляет слоты: будущие помечаются `NEEDS_UPDATE`;
- impact preview (кол-во слотов/планов/что будет помечено) до сохранения;
- PERSONAL_BLOG: `promotionalMaxShare` хранится, автокоммерции нет.

### 1.5. План и слоты

- генерация — единая транзакция, bounded limits, validation errors;
- per-slot research basis: без исследования — честная пометка «не подтверждено»
  + обязательная причина риска при утверждении (code=risk_required) + audit;
  с утверждённым исследованием — per-slot привязка к разным болям/потребностям/гэпам;
- слоты: перенос (конфликт канала/времени отклоняется), статусы, удаление
  (материал не удаляется), обновление; изоляция projectId;
- `evaluateSlotReadiness` / `findSlotConflict` подключены к UI (readiness-панель,
  конфликт-баннер).

### 1.6. Варианты и комплекты

- Campaign Variant: не мутирует ArticleVersion; идемпотентен `@@unique([campaignId, articleId])`.
- Channel Variant: детерминированная адаптация `adaptBodyForChannel` без model calls
  (provenance: deterministic=true, modelCalls=0); исходник не меняется;
  короткий/пустой текст → body=null + `NEEDS_MANUAL_ADAPTATION` («Требуется ручная
  адаптация»), выдуманный текст не создаётся.
- Publication Package: полный черновик (body из версии площадки, channelId,
  images, campaign metadata: id/версия/промокод/срок, scheduledAt из слота),
  PENDING, approval (approvedBy/approvedAt), operationId, version++;
  утверждение ≠ публикация (коннекторы не вызываются, publications=0);
  идемпотентность `operationId @unique` — дубль фактически отклоняется,
  возвращается существующий packageId; утверждение чужого комплекта и
  cross-project операции отклоняются.

### 1.7. Страницы

`/planning` (expectedVersion), `/planning/plan` (без auto-date; approve-блок
с обязательной причиной риска), `/planning/queue` (move/transition/update/delete,
applyCampaign, channelVariant, preparePackage, exclude, readiness-панель,
конфликт-баннер), `/planning/calendar` (месяц/неделя grid + действия),
`/planning/campaigns` (timezone/priority/topics, preview, режимы с подсказками,
счётчики), `/planning/packages` (prepare/approve/reject/update; БЕЗ кнопки
«Опубликовать» — вместо неё текст «Отправка на площадку будет подключена на
отдельном этапе»).

---

## 2. Проверки (гейты, фактические результаты fix-pass)

| Гейт | Результат |
|---|---|
| `prisma validate` | ✅ valid |
| `prisma migrate deploy` (fresh DB `%TEMP%\opencode\cc-e2e\cc-test.db`) | ✅ все миграции, включая 20261204120000 и 20261204130000 |
| `prisma migrate deploy` (копия retained DB) | ✅ обе новые миграции применены на копии; retained `data\content-factory.db` не тронута (LastWriteTime 2026-12-03T16:34:32 до/после) |
| `npm run db:generate` | ✅ exit 0 |
| `npm run typecheck` | ✅ 0 ошибок (включая переписанный e2e-скрипт) |
| `npm run lint` | ✅ 0 errors, 3 warnings (= baseline: build-mirror.mjs, style-references.ts, style-references-editor.tsx) |
| `npm test` (unit) | ✅ 60 files, **541/541** (vitest per-file SQLite изоляция, retained DB не затрагивается) |
| `npx next build --webpack` | ✅ exit 0 |
| `npm run test:e2e:campaign-calendar` | ✅ **все сценарии через production path (planning-service)**, model calls: 0, публикации: 0 |
| `git diff --check` | ✅ exit 0 |
| Secret scan (15 изменённых файлов) | ✅ 0 совпадений |
| Browser walkthrough (playwright) | ✅ 6 страниц × 2 viewport (1440×900, 390×844): overflowX=0, console errors=0 |

### E2E через production path (`scripts/e2e-campaign-calendar.ts`)

Изолированная test DB (E2E_DATABASE_URL; retained DB отклоняется на старте),
prisma только fixture setup/cleanup, dev-сервер для read-only smoke.

1. Стратегия: version 1 → идемпотентность (без изменений версия не растёт) →
   генерация плана → изменение стратегии: version=2, будущие слоты помечены
   NEEDS_UPDATE, не удалены → optimistic check (expectedVersion=1 → code=stale) →
   impact preview → PERSONAL_BLOG promotionalMaxShare без автокоммерции.
2. Генерация: без исследования needsRiskAcceptance=true, честная пометка на каждый
   слот → идемпотентность generatorKey (тот же planId, count=1) → ключ `auto-дата`
   отклонён → короткий ключ отклонён → утверждение без причины (code=risk_required)
   отклонено → с причиной — ACTIVE + provenance + audit.
3. План с утверждённым исследованием: needsRiskAcceptance=false, per-slot basis
   (разные painPointId, audienceId/gapId, confidence), утверждение без причины проходит.
4. Кампании в генерации: MIXED каждый 3-й + 1 standalone/нед. только в выбранном
   канале; канальный таргетинг (MAX/ВК чисты); campaignId+campaignReason в provenance
   слота; standalone-слот с акционной пометкой в основании.
5. STANDALONE_ONLY (0 применений, 2 standalone), MANUAL_PLACEMENT (0/0),
   PAUSED/disabled/вне периода (0 применений).
6. SELECTED_TOPICS — включение (с темой применяется, без темы — нет).
7. Детерминизм: приоритет 1 побеждает, конфликт в warnings, причина победы в provenance.
8. Границы периода в tz кампании: слот ровно в startAt применяется; вечер последнего
   дня применяется; после полуночи и через день — нет.
9. Слоты: перенос на конфликтное время отклонён; перенос — настенное время в tz
   проекта + manualOverride; смена статуса; удаление (материал жив); cross-project
   канал и слот отклонены.
10. Применение кампании: MANUAL_PLACEMENT вручную — вариант с sourceVersionId и
    provenance; исходник не мутирован (markdown и число версий неизменны); повтор —
    существующий вариант; авто-MANUAL отклонён; вне периода отклонён; cross-project
    отклонён; исключение слота (campaignExcluded=true) + повторное применение отклонено.
11. Версия площадки: фактический текст, deterministic=true, modelCalls=0, исходник
    не изменён, дубликат возвращает существующую; короткий исходник → body=null +
    NEEDS_MANUAL_ADAPTATION; cross-project отклонён.
12. Комплект: полный черновик PENDING/PENDING/1; channelId; articleVersionId; body из
    версии площадки; images+alt; campaign metadata (промокод, срок); scheduledAt из
    слота; provenance с пометкой про отдельный этап отправки; **фактическое отклонение
    дубля по operationId (duplicate=true, существующий packageId, count=1)**;
    update → version=2; approve (approvedBy/approvedAt, публикация НЕ выполнена,
    publications=0); изменение утверждённого отклонено (code=stale); reject →
    PENDING + version выросла → снова редактируется; cross-project отклонён; audit.
13. Read-only smoke 6 страниц: HTTP 200 + маркеры.

---

## 3. Границы этапа (не реализовано намеренно)

| Возможность | Статус |
|---|---|
| CONTENT STRATEGY / PLAN / CALENDAR / QUEUE / CAMPAIGNS / VARIANTS / PACKAGES | **IMPLEMENTED (production path)** |
| REAL PUBLICATION (отправка на MAX/TG/VK) | NOT_IMPLEMENTED — «Отправка на площадку будет подключена на отдельном этапе» |
| AUTOPUBLICATION | NOT_IMPLEMENTED |
| REAL ANALYTICS | NOT_IMPLEMENTED |
| REAL IMAGE GENERATION | NOT_IMPLEMENTED |

## 4. Запреты — соблюдены

- push / merge / reset / clean / rebase — не выполнялись.
- model calls: 0; публикации: 0; images: 0.
- retained DB `data/content-factory.db` не тронута.
- миграция 20261204120000 не переписывалась (файл восстановлен до оригинала).

## 5. Коммиты fix-pass (на вершине 24154b4)

7 логических коммитов по темам: подключение кампаний к планированию (сервисный
слой), коррекция семантики повторов/таймзон кампаний, полные действия очереди и
календаря, версии площадок и публикационные комплекты, идемпотентность и
изоляция проектов на уровне схемы, E2E через production path, актуализация
статуса отчёта.

---

**CAMPAIGN CALENDAR PHASE = READY_FOR_FINAL_VERIFICATION**
