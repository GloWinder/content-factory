# Independent Architecture Audit — Content Factory

Дата: 2026-11-21
Тип: review-only. Код, Prisma schema, миграции, PRODUCTION и Model Routing не изменялись.

## 0. Метаданные прогона

| Параметр | Значение |
|---|---|
| Ветка отчёта | `review/kimi-architecture-audit` |
| Базовая ветка | `feature/multichannel-architecture` |
| HEAD | `1e4bccad4f64825f3a6a1a3a3a3d89f478e9817f` |
| Node | `v26.13.0` |
| OpenCode | `v2.2.7` |
| Запрошенная модель | Kimi K3.1 Pro |
| Actual response model | провайдером не сообщено |
| Режим модели | пользователь разрешил продолжить на текущей модели; идентичность модели не утверждается |

Состояние на старте: рабочее дерево было нечистым — 10 изменённых файлов `docs/multichannel/`. Они не исправлялись в ходе аудита и не вошли в review-коммит. Позже пользователь повторно подтвердил уточнение модели бренда; эти изменения закоммичены отдельно в `feature/multichannel-architecture` как `1e4bcca`. Audit branch обновлён на этот HEAD.

## 1. Метод и границы

Изучены README, AGENTS.md, `package.json`, `prisma/schema.prisma`, `prisma/migrations` (33 файла), `src/app` (103 файла), `src/lib` (81), `src/actions` (21), `scripts` (24), `tests` (32), `.opencode/agents` (22), `.opencode/skills` (32), `docs/architecture.md`, `docs/content-agents.md`, `docs/content-skills.md`, `docs/model-routing.md`, `docs/preference-learning.md`, `docs/token-efficiency.md`, `docs/operator-inbox-and-readiness.md`, `docs/audit/`, `docs/multichannel/` (12 файлов).

Не анализировались: `node_modules`, build artifacts, базы данных, browser profiles, secrets. Не выполнялись: real model calls через приложение, MCP, публикации, installation packages, migration apply.

Результат: **29 findings** — P0: 4, P1: 13, P2: 9, P3: 3; severity CRITICAL: 2, HIGH: 14, MEDIUM: 11, LOW: 2. Машиночитаемый формат: [`kimi-findings.json`](kimi-findings.json).

## 2. Статические проверки (код не менялся)

| Проверка | Результат |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0 |
| `npm test` | exit 0, 32 файла / 246 тестов |
| `npm run build` | exit 0 |

Проверки не являются доказательством safety: E2E-скрипты не входят в `npm test`, CI workflow отсутствует (KA-015).

## 3. Ключевые выводы

### 3.1 Блокирующие P0

- **KA-001** — серверные actions и UI не аутентифицируют пользователя; `actor=local-user`; docs утверждают localhost-only без реализации. При tunnel/reverse proxy это полный обход прав.
- **KA-002** — `/api/images/[id]` делает `fetch()` по произвольному URL без block private IP, redirect recheck, timeout и streaming limit. SSRF + memory DoS.
- **KA-003** — CMS publish/draft/schedule вызываются до атомарного захвата статуса; параллельные запросы могут выполнить два remote-вызова.
- **KA-004** — ошибка publish сразу пишет `failed`; timeout после успешной публикации оставляет локальный статус ложным без dead-letter.

### 3.2 Важные P1

- Docs противоречат коду: реальный WordPress publish описан как отключённый (KA-005).
- `Publication.idempotencyKey` не имеет уникального ограничения (KA-006).
- Новые Prisma-модели не имеют FK/relations к Project/Channel/ArticleVersion (KA-007).
- `@@unique([articleVersionId, channelId, platform, format])` противоречит adaptationVersion (KA-008).
- Нет timezone/DST/wall-clock семантики расписания (KA-009).
- EXPORT может быть спутан с PUBLISHED, имя export-пакета коллидирует в один день (KA-010).
- Внешний research-контент не isolation как untrusted (KA-011, INFERRED).
- Файл изображения пишется до транзакции и не удаляется при её откате (KA-012).
- Нет claim-level проверки фактов между ArticleVersion и вариантом (KA-013).
- Ручные policy decisions не сохраняются в воспроизводимом виде (KA-014).
- E2E вне `npm test`, нет CI (KA-015).
- Нет fault injection для crash между remote success и commit (KA-016).
- Каскадное удаление стирает AuditLog и delivery history (KA-017).

## 4. Ответы на конкретные вопросы задания

### PublicationPolicyDecision — нужен ли отдельный?

**Не на первом этапе.** `Job.effectivePolicySnapshotJson`, `PublicationPolicyHistory` и AuditLog уже дают воспроизводимость для Job-based действий. Проблема только в ручных draft/export — её закрывает минимальная запись decision JSON в AuditLog (KA-014). Отдельную сущность стоит добавить, только если появится требование выборки/отчётности по решениям без Job.

### Project → BrandProfile достаточно для «один бренд → несколько проектов»?

На текущем этапе **да**: `Project.brandProfile = BrandProfile?` и `BrandProfile.projectId @unique` задают ровно один профиль на проект; `BrandVersion[]` — история одного профиля. Это зафиксировано в обновлённых документах. Для будущего сценария один бренд → несколько проектов связь **недостаточна** и требует выделения `Brand` с миграцией `Brand → BrandVersion → BrandPublicationPolicy → Projects`; путь описан в `migration-plan.md`, но не реализован. Иерархия политики — `System → Project → Channel`, отдельный BrandPublicationPolicy не создаётся.

### Новые сущности — оправданы ли?

- **ChannelContentVariant** — нужна, потому что canonical ArticleVersion нельзя смешивать с платформенной адаптацией. Минимально: одна current-запись с `adaptationVersion`, история через Job/отчёт адаптации. Цена — решение KA-008 до backfill.
- **PlatformCapability** — нужна, потому что числа без официального источника нельзя превращать в HARD_LIMIT. Минимально: `UNKNOWN/null` по умолчанию. Отложить нельзя: это safety-граница.
- **ImageRightsManifest** — нужна, потому что ImageAsset не различает source/license/current rights. Минимально: текущий статус + checkedAt/checkedBy. Отложить нельзя до реальной публикации изображений.
- **RemotePublication** — нужна, потому что `Publication.status` — локальный lifecycle, а remote identity/status имеет другую природу. Минимально: 1:1 snapshot. Можно отложить transitional externalId только до mock-slice.
- **Operation/lease для publish** — нужна из-за KA-003; можно использовать существующий `Job.dedupeKey` + `lockedBy/heartbeatAt`, не создавая отдельную очередь.
- **PublicationPolicyDecision** — можно отложить (см. выше).
- **PerformanceMetric** — можно отложить до первого реального platform source (KA-028).

Не предлагаются микросервисы, Kubernetes, event sourcing целиком, новые MCP, новые агенты без ответственности и новые очереди «ради архитектуры».

## 5. 10 наиболее опасных проблем

1. KA-001 — нет аутентификации серверных actions.
2. KA-002 — SSRF через импорт изображений.
3. KA-003 — двойной CMS publish/schedule из-за гонки.
4. KA-004 — false failed после timeout.
5. KA-005 — docs противоречат реальному publish path.
6. KA-006 — нет уникального idempotency key.
7. KA-007 — нет FK/tenancy у новых моделей.
8. KA-009 — нет timezone/DST в расписании.
9. KA-011 — prompt injection из research-страниц.
10. KA-017 — каскадное удаление audit/delivery истории.

## 6. 10 наиболее ценных улучшений

1. KA-003 — атомарный claim до remote call.
2. KA-004 — безопасный recovery protocol.
3. KA-013 — claim-level fact preservation.
4. KA-007 — relation/tenancy constraints.
5. KA-006 — DB-garanted idempotency.
6. KA-009 — timezone-aware scheduling.
7. KA-012 — безопасный file lifecycle.
8. KA-015 — E2E/CI как обязательный proof.
9. KA-016 — crash fault injection.
10. KA-025 — онбординг до первого канала/export.

## 7. 10 потенциальных упрощений

1. KA-014 — не создавать PublicationPolicyDecision, писать decision в AuditLog.
2. KA-008 — оставить один current variant и историю через Job.
3. KA-024 — переиспользовать fact pack вместо полного context на канал.
4. KA-023 — добавить risk routing только при подтверждённой необходимости.
5. KA-028 — сначала метрики в responseJson, без новой таблицы.
6. KA-018 — разделить scopes token вместо полноценной RBAC-системы.
7. KA-019 — re-encode вместо отдельного хранилища бинарников.
8. KA-021 — export-only для соцсетей как первый шаг вместо cross-posting engine.
9. KA-027 — один toggle «детали политики» вместо novice/expert режимов.
10. KA-010 — EXPORTED как статус в Publication без отдельного artifact registry.

## 8. 10 решений, которые уже сделаны хорошо

1. Единственный publication contour: ArticleVersion → ChannelContentVariant → Publication → DeliveryAdapter → RemotePublication.
2. `Publication` остаётся центральной сущностью; WordPress — один из адаптеров.
3. Явные capabilities DeliveryAdapter и `UNSUPPORTED_CAPABILITY`.
4. PlatformCapability с `UNKNOWN/null` без выдуманных чисел.
5. ImageRightsManifest как отдельный source of truth.
6. Независимые статусы каналов и Platform Preview с меткой «не официальный».
7. Effective Publication Policy с источником каждого значения.
8. Snapshot в Job и неизменяемость уже запущенного Job.
9. `SYSTEM_SERVICE` publisher и `modelRequired=false`.
10. TEST/STAGING/PRODUCTION isolation и automatic publishing OFF по умолчанию.

## 9. Ограничения уверенности

- KA-011, KA-016, KA-029 помечены INFERRED там, где отсутствует прямой prove в коде: реальные prompt-шаблоны агентов, поведение внешних webhook и сценарии crash требуют проверки на тестовом стенде.
- Severity/cost оценки KA-024 — оценка, не измерение.
- Аудит не проверял реальные аккаунты, API, сетевые вызовы и production-данные.

## 10. Итог

Архитектура в основных чертах не требует замены. До первой mock-реализации нужно закрыть P0/P1: аутентификация/actor, SSRF, atomарный publish claim, recovery protocol, docs-code match, уникальный idempotency key, FK/tenancy, версионность variant, timezone, export semantics, fact preservation, E2E и fault injection.

```text
waitingFor = KIMI_ARCHITECTURE_AUDIT_REVIEW
```
