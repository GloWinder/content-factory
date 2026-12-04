# ADR-007: Notification, Decision Inbox and Bidirectional Connectors

**Статус:** Accepted (граница; реализация коннекторов — следующий этап)
**Дата:** 2026-12-04
**Контур:** Content Factory — planning / campaigns / approval / publication packages / worker
**Связанный код:** `src/lib/notification-inbox.ts`, интеграция в `src/lib/planning-service.ts`

---

## Контекст

Заводу нужен двусторонний контур уведомлений и удалённого согласования:
обнаружение «требуется решение» → единое событие → доставка в приложение /
Telegram / MAX / email → структурированный ответ → проверка полномочий и
актуальности → применение решения через доменный сервис → audit/provenance →
продолжение workflow. Типовые точки согласования уже есть: планы
(needsRiskAcceptance), publication packages (approvalStatus), кампании,
слоты, channel variants; уже существуют Job (dedupeKey, waitingFor),
Operator Inbox (`/inbox`), AuditLog, Channel.

## Решение

1. **Единая модель событий.** Все контуры формируют события ТОЛЬКО через
   `emitNotificationEventService` / `createDecisionRequestService`
   (`src/lib/notification-inbox.ts`). NotificationEvent хранит: projectId,
   eventType, priority (INFO/ACTION_REQUIRED/DUE_SOON/BLOCKED/CRITICAL),
   title, summary, entityType/entityId/entityVersion, workflowId,
   actionRequired, availableActions, dueAt, expiresAt, dedupeKey,
   correlationId, resolution, provenance, deliveryStatus. Секретный payload
   не хранится.
2. **Единая модель решений.** DecisionRequest (логическая сущность в payload
   события): expectedVersion, question, preview, allowedDecisions,
   requiresReason, assignedApprover, dueAt, expiresAt, status, correlationId,
   operationId, createdBy/resolvedBy/resolvedAt/resolutionReason. Решения:
   APPROVE / APPROVE_WITH_NOTES / REQUEST_CHANGES / REJECT / POSTPONE /
   OPEN_IN_APP / CANCEL — не каждая задача поддерживает все. Закрытие запроса
   пишет ЯВНЫЙ результат `result` (APPLIED / CANCELED / POSTPONED /
   CHANGES_REQUESTED / REJECTED) через типизированный builder
   `buildDecisionResolvedAuditDetails` — неструктурированный summary НЕ
   является источником результата; actorId/actorType берутся из
   ExecutionContext, expectedVersion/operationId — из DecisionRequest.
3. **Коннекторы без бизнес-логики.** Порт `NotificationConnector`
   (sendNotification / updateNotification / cancelNotification / verifySender /
   parseDecision / acknowledgeDecision). Реализации: InApp (сейчас),
   Telegram, MAX, Email, Mock (следующий этап). Коннектор только доставляет,
   аутентифицирует источник и нормализует ответ — решение применяет
   DecisionService.
4. **Единый DecisionService.** `resolvePlanningDecisionService` в
   planning-service — ЕДИНСТВЕННАЯ точка применения решений для
   planning-контура. Telegram/MAX/email-коннекторы будут вызывать его же:
   отдельной бизнес-логики на канал НЕ создаётся.
5. **Строгие структурированные внешние команды.** Email — команда в первой
   строке + correlation code (например, «APPROVE CF-7K2P»); Telegram/MAX —
   inline-кнопки с одноразовым токеном `decision:<shortToken>` (настоящее
   состояние в БД, callback бизнес-данных не содержит). LLM НЕ используется
   для интерпретации произвольного текста как разрешения. «Да»/«ок»/
   «хорошо» решением не считаются.
6. **expectedVersion.** Ответ по внешнему каналу может прийти после изменения
   материала. Resolver проверяет projectId, entityId, expectedVersion, статус
   request, expiresAt, actor, допустимость действия, Kill Switch, blockers.
   Версия изменилась → решение НЕ применяется, честный ответ: «Комплект
   изменился после отправки на согласование. Откройте актуальную версию.»
   Для contentPlan введена колонка `ContentPlan.version` (малая additive
   миграция), растущая при изменении состава плана (move/update/delete/
   transition слота) — та же защита от устаревшего решения, что и у
   PublicationPackage.
7. **Атомарность разрешения.** Применение решения к сущности + закрытие
   DecisionRequest + закрытие NotificationEvent + audit выполняются в ОДНОЙ
   транзакции (`resolvePlanningDecisionService`). Не бывает промежуточного
   состояния «сущность применена, а запрос остался PENDING». Прямое
   утверждение из приложения (`approveContentPlanService`) идемпотентно
   закрывает связанные открытые DecisionRequest/BLOCKED-события по сущности.
8. **Хранение событий без новой таблицы.** Событие хранится в существующей
   модели Job (`type: "notification-event"`, dedupeKey, relatedType/relatedId =
   entityType/entityId, waitingFor, payload = JSON события). Показ — в
   существующем Operator Inbox; href-маппинг по relatedType уже добавлен
   (publicationPackage → /planning/packages, contentPlan → /planning/plan,
   contentPlanSlot → /planning/queue, campaign → /planning/campaigns).
9. **Доставка.** Приоритет каналов: in-app → telegram|max → email →
   резервный. Без пользовательской настройки событие НЕ отправляется во все
   каналы сразу. per-event-type политика: enabled, preferredChannels, urgency,
   quietHours, digestMode (INFO-события дайджестятся), debounceMs,
   dedupeKey, reminder schedule, escalation policy, expiresAt, maxReminders.
   Точные интервалы настраиваются, пример из ТЗ не хардкодится.
10. **Safe actions.** Из внешних сообщений допустимы: approve, approve with
    note, request changes, reject, postpone, open in app, cancel. Публикация из
    сообщения — только отдельное подтверждение готового неизменившегося
    Publication Package с expectedVersion. Для рискованных публикаций —
    [Открыть предпросмотр], финальное действие в приложении.
    CANCEL отменяет ЗАПРОС согласования (result=CANCELED), но НЕ выполняет
    действие над сущностью; разрешён только если присутствует в
    request.allowedDecisions и запрос не истёк/не устарел. Никогда по внешнему
    сообщению: credentials, бюджет, удаление проекта, массовая публикация,
    отключение Kill Switch, правила безопасности, destructive actions
    (см. `NEVER_EXTERNAL_OPERATIONS`).
11. **Worker-точка.** `dispatchDueNotifications(db, { ctx, projectId, now })` —
    будущая точка планировщика напоминаний/эскалаций (критерии dueAt, не
    решено, не истекло), идемпотентная по deliveryStatus-маркеру. Вызов
    периодическим воркером — следующий этап.
12. **Корреляционный код.** Код CF-XXXX генерируется уникальным в пределах
    проекта; при коллизии — повторная генерация ограниченное число раз
    (`nextUniqueCorrelationCode`), при исчерпании — типизированная ошибка
    `correlation_collision` (без молчаливого переиспользования чужого кода).
13. **Escalation/digest.** Напоминания/эскалация/дайджесты — следующий этап
    (нужны delivery-таблицы); дайджест по умолчанию для INFO уже отражён
    в политике типов.

## Что уже сделано в Campaign Calendar (граница, без расширения scope)

- `src/lib/notification-inbox.ts`: типы, приоритеты, каталог типов событий
  (решения/действия/запас контента/сроки/риски/результаты), политика
  подавления спама, correlation code, порт NotificationConnector +
  InApp-коннектор, emit/create/validate/resolve/markResolved,
  dispatchDueNotifications, SAFE_EXTERNAL_DECISIONS, NEVER_EXTERNAL_OPERATIONS.
- Интеграция в planning-service: генерация плана с needsRiskAcceptance=true
  эмитит BLOCKED-событие `decision-required.content-plan.risk` (идемпотентно
  по dedupeKey `plan-risk:<project>:<plan>`); preparePublicationPackageService
  создаёт DecisionRequest с expectedVersion=pkg.version;
  `resolvePlanningDecisionService` применяет решения (approve → approve
 PublicationPackageService + закрытие события; request_changes/reject →
  reject + закрытие; postpone → закрытие; open_in_app → честный ответ) с
  проверками §7.
- job-types: `notification-event` (+ label/hint) — события видны в Jobs и
  Operator Inbox.
- Operator Inbox: маршрутизация relatedType → planning-страницы.

## Что НЕ сделано намеренно (следующий этап: NOTIFICATION & DECISION INBOX)

- Telegram / MAX / email коннекторы (отправка, callbacks, webhook, входящие
  ответы, токены, парсер команд, SMTP, polling).
- Реальные напоминания, эскалация, дайджест-сборка, quiet hours.
- Расширенные настройки пользователя (preferredChannels per event type).
- Отдельные таблицы NotificationEvent/DecisionRequest (сейчас Job+payload;
  миграция появится вместе с коннекторами, когда понадобится delivery-статус
  по каналам).
- Approval portal / multi-user RBAC (DecisionRequest уже хранит
  assignedApprover/sender/actor identities для future).

## Порядок следующего этапа

1. In-App Inbox (ф Filters «Требует решения», дайджест).
2. Telegram notifications + callback decisions.
3. Email outgoing notifications.
4. Email incoming decisions (polling/ручная синхронизация; webhook — только
   для будущего SaaS).
5. MAX notifications + callback decisions (после проверки фактических API,
   прав бота и ограничений аккаунта).
6. Escalation и digests.

## Проверка существующей инфраструктуры (перед следующим этапом)

- notification components: отсутствуют как отдельные — Operator Inbox уже
  главный список работы.
- inbox: `src/app/inbox/page.tsx` (Job+relatedType маппинг добавлен).
- Job: `prisma Job` (dedupeKey, relatedType/relatedId, waitingFor) —
  используется для событий без миграции.
- AuditLog: `recordAudit` (+ actor из ExecutionContext).
- Channel: `prisma Channel` (каналы публикаций, не уведомлений).
- Contact: отсутствует — assignedApprover пока внешний контакт-строка.
- approval: approvalStatus у PublicationPackage; campaign approvals нет.
- webhook: отсутствует.
- Outbox pattern: отсутствует (доставка через коннекторы напрямую).
- email tooling: отсутствует.

## Последствия

- Функция не «случайная кнопка UI»: согласования = DecisionRequest с
  expectedVersion и audit.
- Добавление нового канала = реализация NotificationConnector + регистрация;
  домен не меняется.
- Local-first: in-app сейчас; внешний assignedApprover — строка, привязанная
  к проекту (без RBAC).
- Ограничение: события в Job.payload (JSON) — не SQL-запросы по полям
  событий; при росте объёма — отдельная таблица (следующий этап).
