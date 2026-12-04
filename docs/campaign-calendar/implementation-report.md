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
| `prisma migrate deploy` (fresh DB `%TEMP%\opencode\cc-e2e\cc-test.db`) | ✅ все миграции, включая 20261204120000, 20261204130000 и 20261204150000_notification_inbox_plan_version |
| `prisma migrate deploy` (копия retained DB) | ✅ миграции применены на копии; retained `data\content-factory.db` не тронута |
| `npm run db:generate` | ✅ exit 0 |
| `npm run typecheck` | ✅ 0 ошибок (включая переписанный e2e-скрипт) |
| `npm run lint` | ✅ 0 errors, 3 warnings (= baseline: build-mirror.mjs, style-references.ts, style-references-editor.tsx) |
| `npm test` (unit) | ✅ 61 files, **566/566** (vitest per-file SQLite изоляция, retained DB не затрагивается; включая tests/notification-inbox.test.ts 25/25) |
| `npx next build --webpack` | ✅ exit 0 |
| `npm run test:e2e:campaign-calendar` | ✅ **все сценарии через production path (planning-service)**, включая сценарий 29 Notification & Decision Inbox (D1–D6), + read-only smoke 6 страниц, model calls: 0, публикации: 0 |
| `git diff --check` | ✅ exit 0 |
| Secret scan (7 изменённых файлов) | ✅ 0 совпадений |
| Browser walkthrough (playwright) | N/A — UI не изменялся (правки только в `src/lib/*`, schema/миграция, тесты/E2E) |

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
14. Notification & Decision Inbox (граница ADR-007): блокер плана эмитит единое
    BLOCKED-событие (waiting-user, dedupeKey, correlationId, без секретного
    payload) и полноценный DecisionRequest (contentPlan, без plain APPROVE, с
    CANCEL); идемпотентность (events=1 при повторе); DecisionRequest для
    комплекта (expectedVersion=1, allowedDecisions, requiresReason); §7 —
    устаревшее решение отклонено (code=stale); APPROVE через resolver →
    APPROVED + событие закрыто (resolvedAt/resolution, Job completed);
    CANCEL отклонён для комплекта (code=not_allowed); ctx чужого проекта
    (code=cross_project) и невидимость события из чужого проекта (not_found);
    REQUEST_CHANGES без причины (code=reason_required) / с причиной → возврат
    на доработку; dispatchDueNotifications (только in-app) + идемпотентность
    повторного dispatch; audit notification.emit / notification.decisionResolved
    (полный набор D1). Дополнительно (D5): expired, повторное решение
    (already_resolved), plain APPROVE для плана (not_allowed),
    APPROVE_WITH_NOTES → ACTIVE, REQUEST_CHANGES не утверждает (DRAFT),
    CANCEL (не трогает план, request CANCELLED), stale plan (version changed),
    cross-project plan, прямое утверждение закрывает BLOCKED.

---

## 3. Границы этапа (не реализовано намеренно)

| Возможность | Статус |
|---|---|
| CONTENT STRATEGY / PLAN / CALENDAR / QUEUE / CAMPAIGNS / VARIANTS / PACKAGES | **IMPLEMENTED (production path)** |
| REAL PUBLICATION (отправка на MAX/TG/VK) | NOT_IMPLEMENTED — «Отправка на площадку будет подключена на отдельном этапе» |
| AUTOPUBLICATION | NOT_IMPLEMENTED |
| REAL ANALYTICS | NOT_IMPLEMENTED |
| REAL IMAGE GENERATION | NOT_IMPLEMENTED |

## 3a. Границы перехода local-first → SaaS (применены только в контуре Campaign Calendar)

Дополнительное архитектурное ограничение применено ТОЛЬКО к новым/изменяемым
участкам Campaign Calendar; старые модули не рефакторились.

### Применено сейчас

1. **Transport/UI без бизнес-логики и транзакций.** Все server actions
   (`src/actions/{content-plan,campaigns,publication-packages}.ts`) — тонкие
   обёртки: разбор формы + сборка контекста + вызов сервиса. Транзакции,
   проверки и вычисления — только в `src/lib/planning-service.ts`.
   Создание/переходы кампаний перенесены из actions в сервисы
   (`createCampaignService`, `transitionCampaignService`): транзакция + аудит.
2. **Доменные операции доступны из Server Action и worker.** Единый
   сервисный слой; E2E гоняет его в режиме worker (actorType="worker") —
   тот же код, другой вход.
3. **ExecutionContext на всех мутациях** (`src/lib/execution-context.ts`):
   actorId, actorType, projectId, environment, requestId, timezone. Контекст
   приходит извне (transport его собирает, домен не создаёт); несовпадение
   ctx.projectId с projectId операции отклоняется (code=cross_project,
   проверено E2E). Аудит и approvedBy используют ctx.actorId, provenance —
   executionContextForAudit (actor/environment/requestId).
4. **Запросы явно ограничены projectId.** Все findFirst/count в сервисах
   фильтруют по projectId; канал ищется по id+projectId; cross-project
   операции отклонены (E2E).
5. **Абсолютных путей нет** — только относительные импорты/алиасы `@/`.
6. **process.env не читается в доменных сервисах.** planning-service,
   execution-context, campaign, content-plan — без env; env остаётся на
   границе транспорта/скриптов.
7. **Таймзона проекта — явно.** Сервисы берут таймзону из
   ExecutionContext (ctxTimezone), а не из окружения процесса; действия
   передают ctx с явной timezone.
8. **Фоновые операции**: operationId (идемпотентность комплектов, unique в
   БД), expectedVersion (optimistic concurrency стратегии/комплектов/кампаний),
   dedupeKeyFor (хелпер для будущих воркеров), audit с requestId.
9. **DeliveryAdapter** (`planning-service.ts`): контур публикации вызываем
   через адаптер (`setDeliveryAdapter`, вызов в
   approvePublicationPackageService); сейчас подключена заглушка
   noop-delivery — реальная публикация не реализуется, факт шва фиксируется
   в audit (`delivery: { adapter, delivered: false }`).

### Оставлено следующему этапу

- PostgreSQL, User/Organization/Role, RBAC UI, S3, Redis, pg-boss, SaaS,
  микросервисы — НЕ добавлены (по ограничению).
- Реальная реализация DeliveryAdapter (коннекторы MAX/TG/VK) и автопубликация.
- Аутентификация ExecutionContext: пока actorId="local-user"/"worker",
  без сессий/токенов.
- Project.timezone как поле схемы: таймзона приходит в ctx из формы/дефолта
  (DEFAULT_PLANNING_TIMEZONE), поле в модели не добавлено.
- Вынос таймзоны и environment в единый config-слой проекта.

### Где остаётся local-only

- `getDefaultProject()` в actions (cookies/локальный один проект) —
  транспортный слой, при SaaS заменяется на сессионный резолвер.
- SQLite-файл БД и `prisma` singleton в `src/lib/db.ts` (не в контуре
  Campaign Calendar — не трогался).
- Audit actor по умолчанию "local-user" в старых модулях (`src/lib/audit.ts`).

### Что потребуется для перехода к PostgreSQL/SaaS

1. Замена DATABASE_URL на PostgreSQL-провайдер; миграции уже additive
   и не содержат SQLite-специфики (проверить типы JSON/DateTime).
2. Резолвер проекта из сессии вместо getDefaultProject; прокидывание
   user/org в ExecutionContext (actorId уже абстрагирован).
3. Реализация DeliveryAdapter + очередь фоновых задач (pg-boss/аналог)
   с operationId/dedupeKey/expectedVersion — контракт уже зафиксирован.
4. RBAC-проверка в transport-слое на уровне actions (домен уже получает
   готовый ctx с actorType).
5. Наблюдаемость: requestId уже пишется в audit — связка с логами/трейсами
   на инфраструктуре SaaS.

## 4. Запреты — соблюдены

- push / merge / reset / clean / rebase — не выполнялись.
- model calls: 0; публикации: 0; images: 0.
- retained DB `data/content-factory.db` не тронута.
- миграция 20261204120000 не переписывалась (файл восстановлен до оригинала).
- Telegram / MAX / email / webhook / входящие ответы / approval portal — НЕ
  реализованы (граница only; см. 4a).

## 4a. Notification & Decision Inbox — архитектурная граница (ADR-007)

Добавлена как ГРАНИЦА (порты/типы/service boundaries/ADR/точки интеграции),
без реализации коннекторов и без большой миграции. Полная запись:
`docs/adr/ADR-007-notification-decision-inbox.md`.

### Что сделано сейчас (не закрывает будущую возможность)

- `src/lib/notification-inbox.ts`: типы NotificationEvent (§5 ТЗ) и
  DecisionRequest (§6), приоритеты INFO/ACTION_REQUIRED/DUE_SOON/BLOCKED/
  CRITICAL (CRITICAL запрещён для редакционных рекомендаций), каталог типов
  событий, политика дайджестов/debounce/maxReminders, correlation code CF-XXXX.
- Порт `NotificationConnector` (send/update/cancel/verifySender/parseDecision/
  acknowledge) + InApp-реализация + реестр коннекторов. Коннекторы НЕ применяют
  решения — их применяет DecisionService.
- Хранение БЕЗ миграции: событие = Job (`type: "notification-event"`, dedupeKey,
  relatedType/relatedId, waitingFor, payload=JSON). Inbox-страница маршрутизирует
  relatedType → planning-страницы.
- Точки интеграции в планировании: блокер плана (needsRiskAcceptance) эмитит
  BLOCKED-событие `decision-required.content-plan.risk` (идемпотентно по
  dedupeKey); preparePublicationPackageService создаёт DecisionRequest с
  expectedVersion; `resolvePlanningDecisionService` — ЕДИНЫЙ DecisionService
  (approve → утверждение комплекта + закрытие события; request_changes/reject →
  возврат на доработку; postpone; open_in_app), с проверками §7 (projectId,
  статус, expiresAt, allowedDecisions, обязательная причина, expectedVersion —
  устаревшее решение НЕ применяется, честный ответ «Комплект изменился…»).
- Worker-точка `dispatchDueNotifications()` — будущая точка планировщика
  напоминаний/эскалаций (сейчас только in-app, model calls: 0).
- Безопасность: SAFE_EXTERNAL_DECISIONS / NEVER_EXTERNAL_OPERATIONS; секретный
  payload в событии не хранится (только title/summary/preview).
- Проверено: unit 25 тестов (tests/notification-inbox.test.ts), E2E-сценарий 29
  (эмиссия, идемпотентность, DecisionRequest, stale-версия, APPROVE через
  resolver, закрытие события, not_allowed, cross_project, reason_required,
  dispatch, audit + расширенный набор D5).

### Исправления дефектов границы (D1–D6, fix-pass)

Подтверждённые дефекты Notification & Decision Inbox границы закрыты:

- **D1 — полный audit.** Явный результат закрытия запроса
  (`DECISION_RESULTS`: APPLIED/CANCELED/POSTPONED/CHANGES_REQUESTED/REJECTED,
  сопоставление `decisionResult`); типизированный builder
  `buildDecisionResolvedAuditDetails` пишет actorId/actorType (из
  ExecutionContext), projectId/requestId/entityType/entityId,
  expectedVersion/operationId (из DecisionRequest, не из клиентского ввода),
  decision/reason/result/correlationId/resolvedAt/timestamp. summary не
  является источником результата.
- **D2 — блокер плана = полноценный DecisionRequest.** Генерация плана с
  needsRiskAcceptance эмитит `createDecisionRequestService` (entityType=
  contentPlan, entityId=planId, expectedVersion=plan.version, allowedDecisions
  БЕЗ plain APPROVE: APPROVE_WITH_NOTES/REQUEST_CHANGES/REJECT/POSTPONE/
  OPEN_IN_APP/CANCEL, requiresReason=[APPROVE_WITH_NOTES, REQUEST_CHANGES],
  operationId, correlationId). Прямое утверждение из приложения
  (`approveContentPlanService`) идемпотентно закрывает связанные
  DecisionRequest/BLOCKED-события через `closeOpenDecisionsForEntity`.
- **D3 — CANCEL.** CANCEL добавлен в SAFE_EXTERNAL_DECISIONS; убрано
  противоречивое исключение `&& decision !== "CANCEL"`. CANCEL допустим только
  если присутствует в request.allowedDecisions, запрос не истёк, версия
  актуальна, projectId совпадает. CANCEL отменяет ЗАПРОС (result=CANCELED,
  requestStatus=CANCELLED), но НЕ выполняет действие над сущностью.
- **D4 — атомарность.** Применение решения + закрытие DecisionRequest +
  закрытие NotificationEvent + audit выполняются в ОДНОЙ `prisma.$transaction`
  (tx-aware ядра applyApprove/applyReject/recordContentPlanDecision +
  markDecisionResolved внутри транзакции). Нет состояния «сущность применена,
  а запрос PENDING».
- **D5 — E2E.** Сценарий 29 расширен: expired, повторное решение
  (already_resolved), запрещённая операция (plain APPROVE для плана →
  not_allowed), идемпотентность dispatch, план-blocker → DecisionRequest,
  APPROVE_WITH_NOTES (ACTIVE), REQUEST_CHANGES не утверждает (DRAFT),
  CANCEL (не трогает план), stale plan (version changed), cross-project plan,
  полный audit D1, прямое утверждение закрывает BLOCKED.
- **D6 — корреляционный код.** `nextUniqueCorrelationCode` генерирует
  CF-XXXX уникальным в пределах проекта, при коллизии — повтор до
  `CORRELATION_COLLISION_MAX_ATTEMPTS`, при исчерпании — типизированная ошибка
  `correlation_collision` (без молчаливого переиспользования чужого кода).

Миграция: `20261204150000_notification_inbox_plan_version` — additive
`ALTER TABLE "ContentPlan" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0`
(защита от устаревшего решения по плану; растёт в move/update/delete/
transition слота).

### Оставлено следующему этапу (NOTIFICATION & DECISION INBOX)

Telegram/MAX/email коннекторы (inline buttons, callback-токены `decision:<shortToken>`,
email-команды «APPROVE CF-7K2P», парсер строгих команд), webhook, входящие
ответы, напоминания/эскалация/quiet hours, digest-сборка, настройки
preferredChannels, отдельные таблицы NotificationEvent/DecisionRequest,
approval portal / multi-user RBAC (DecisionRequest уже хранит assignedApprover).

## 5. Коммиты fix-pass (на вершине 24154b4)

7 логических коммитов по темам: подключение кампаний к планированию (сервисный
слой), коррекция семантики повторов/таймзон кампаний, полные действия очереди и
календаря, версии площадок и публикационные комплекты, идемпотентность и
изоляция проектов на уровне схемы, E2E через production path, актуализация
статуса отчёта. Поверх них — коммит границ local-first → SaaS
(ExecutionContext, сервисы кампаний, DeliveryAdapter, worker-режим E2E,
раздел 3a отчёта). Поверх — коммит Notification & Decision Inbox (ADR-007:
доменный модуль notification-inbox, порт коннекторов, единый resolver решений,
worker-точка dispatchDueNotifications, сценарий 29 E2E, ADR-007 в docs/adr);
все гейты перезапущены и зелёные.

Поверх — fix-pass Notification & Decision Inbox (D1–D6): полный audit с явным
result (APPLIED/CANCELED/POSTPONED/CHANGES_REQUESTED/REJECTED) и типизированным
`buildDecisionResolvedAuditDetails`; блокер плана → полноценный DecisionRequest
(contentPlan, без plain APPROVE, с CANCEL); CANCEL в SAFE_EXTERNAL_DECISIONS с
семантикой «отменяет запрос, не трогает сущность»; атомарное применение решения
(apply + markDecisionResolved в одной транзакции); расширенный E2E-сценарий 29
(12 доп. проверок D5); correlation collision retry (D6); малая additive миграция
`ContentPlan.version`. Три логических коммита: `fix:` (audit + lifecycle),
`test:` (edge cases), `docs:` (статус). Все гейты перезапущены и зелёные.

---

**CAMPAIGN CALENDAR NOTIFICATION BOUNDARY FIX = READY_FOR_FINAL_RECHECK**
*(waitingFor: FINAL_RECHECK_D1_D2_D3)*
