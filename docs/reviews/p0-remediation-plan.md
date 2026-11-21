# P0 Remediation Plan (proposed, not implemented)

**Контекст:** план по четырём подтверждённым P0 из `p0-validation-report.md` / `p0-validation-evidence.json`.
**Статус:** **НИЧЕГО НЕ РЕАЛИЗОВАНО.** Это предложение, а не выполненная работа. Схема не менялась,
миграции не применялись, код не правился, внешние интеграции не запускались.

Каждый finding подтверждён (KA-002 — severity понижена до HIGH, см. отчёт). Для каждого — два
независимых решения:

- **MINIMAL_BEFORE_MOCK** — минимум, чтобы безопасно строить/запускать mock-каналы и мок-публикацию.
- **REQUIRED_BEFORE_REAL_PUBLISH** — обязательное, прежде чем включать реальную удалённую публикацию.

Порядок не задаёт сроков и не является планом спринта; он отражает зависимости.

---

## KA-001 — Нет аутентификации Server Actions и реального actor

**Вердикт:** CONFIRMED, CRITICAL. **Доказательства:** `runAction` без auth (`src/lib/action-result.ts:42-81`),
`getDefaultProject` через cookie (`src/lib/project.ts:20-32`), actor `local-user` (`src/lib/audit.ts:22,46`),
`next.config.ts` без привязки, `dev`/`start` без `-H` при дефолтном bind на все интерфейсы.

### MINIMAL_BEFORE_MOCK
1. Не слушать наружу по умолчанию: bind на loopback (`127.0.0.1`) в `dev`/`start` либо не-loopback
   только за явным флагом (`ALLOW_REMOTE`-подобным), с предупреждением в логе.
2. Требовать единый токен/сессию для **всех** мутирующих Server Actions — по образцу
   `authorizeApiRequest` (`src/lib/api-auth.ts`), а не только для `/api`.
3. Вместо `'local-user'` писать настоящий идентификатор actor (хотя бы session/операторский id).

### REQUIRED_BEFORE_REAL_PUBLISH
1. Единая локальная сессия/actor-модель с project-scoped авторизацией на границе actions/API.
2. `AuditLog`/`StatusHistory` всегда содержат actor сессии и оба ключа атрибуции.
3. Binding по умолчанию loopback (или явный документированный флаг), и `docs/architecture.md`
   соответствует фактическому поведению (сейчас `:313` утверждает localhost-only — неверно).

### Предлагаемые тесты
- Мутация Server Action без токена/сессии отклоняется (в т.ч. при сетевом доступе).
- Cookie `cf_project` не даёт доступ к чужому проекту.
- Audit содержит actor сессии, а не `local-user`.
- Не-loopback старт без явного разрешения не открывает порт наружу.

### Блокеры
Продуктовое решение о модели доступа (одна локальная сессия vs строгий loopback-only).

---

## KA-002 — SSRF при импорте изображения

**Вердикт:** CONFIRMED, HIGH (в аудите CRITICAL). **Доказательства:** `fetch(downloadUrl)` без проверок
(`src/app/api/images/[id]/route.ts:97`), лимит после буферизации (`:101-102`), content-type без magic
bytes (`:99`); без таймаутов также `src/actions/images.ts:94,126`.

### MINIMAL_BEFORE_MOCK
1. Ввести центральный `safeFetch`/downloader и использовать его в импорте изображения:
   - только `http`/`https`;
   - блок loopback / private / link-local / multicast диапазонов;
   - разрешение DNS и **повторная** проверка после каждого редиректа (`redirect: "manual"`);
   - `AbortSignal.timeout(...)`;
   - **потоковый** лимит размера до буферизации;
   - проверка magic bytes (не только заголовок `content-type`); re-encode перед сохранением.
2. Для URL, возвращённых провайдером изображений (`src/actions/images.ts:126`), — тот же `safeFetch`
   (при необходимости — per-host allowlist провайдера).

### REQUIRED_BEFORE_REAL_PUBLISH
1. Единый безопасный downloader применяется к CMS, провайдеру изображений и research-загрузкам.
2. Политика редиректов, dns-rebinding-защита и allowlist зафиксированы и покрыты тестами.
3. Миграция/карантин ранее сохранённых внешних URL.

### Предлагаемые тесты
- Отклонение loopback и `169.254.169.254`.
- Отклонение редиректа на внутренний адрес.
- Таймаут и лимит срабатывают до полной буферизации.
- Подмена `content-type` не проходит (magic bytes).
- URL от провайдера изображений проверяется тем же `safeFetch`.

### Блокеры
Не зафиксирована сетевая политика. Требуется отдельное решение + миграция существующих URL.

---

## KA-003 — Remote-вызов публикации до атомарного захвата статуса

**Вердикт:** CONFIRMED, HIGH. **Доказательства:** `adapter.publish` (`src/actions/publications.ts:582`)
до `updateMany`/`StaleStatusError` (`:596-620`); то же в `schedule` (`:455` до `:458-481`) и
`createCmsDraft` (`:248` до `:284`); в `Publication` нет `idempotencyKey` (`prisma/schema.prisma:1002-1035`).

### MINIMAL_BEFORE_MOCK
1. Атомарно захватывать намерение **до** remote-вызова:
   `updateMany({ where: { id, status: expectedStatus } }, { status: 'publishing' | 'scheduling' })`;
   при `count === 0` — сразу вернуть stale, не вызывая адаптер.
2. Добавить уникальный `idempotencyKey`/dedupe для publish/schedule/createCmsDraft.

### REQUIRED_BEFORE_REAL_PUBLISH
1. Операционная запись/lease (`idempotencyKey` с уникальным ограничением, `attempts`, `lockedBy`).
2. Remote-вызов выполняется **только** после успешного захвата.
3. Reconciliation при crash между remote-успехом и локальным commit.

### Предлагаемые тесты
- `Promise.all` двух publish: один remote-вызов, один stale, один audit-след.
- Двойной `createCmsDraft` не создаёт дубликат.
- Двойной `schedule`: один remote-вызов.
- Уникальность `idempotencyKey` (повтор = no-op).

### Блокеры
Схемное решение (in-flight статус и/или уникальный ключ + операционная запись). Миграция вне рамок задачи.

---

## KA-004 — `failed` без reconciliation после ошибки publish

**Вердикт:** CONFIRMED, HIGH. **Доказательства:** немедленный `status: 'failed'` без сверки
(`src/actions/publications.ts:582-593`); reconciliation `getStatus` только на следующей попытке
(`:561-580`); нет dead-letter/`waiting-user`-элемента.

### MINIMAL_BEFORE_MOCK
1. В ветке ошибки publish сначала вызывать `getStatus`/`findBySlug`:
   - подтверждён `publish` → записать `published` (с `publishedAt`, `remoteStatus`);
   - состояние неизвестно → отдельный `waiting-user`/reconcile статус вместо `failed`.
2. Не писать `failed` «наугад», пока remote-состояние не подтверждено как неуспешное.

### REQUIRED_BEFORE_REAL_PUBLISH
1. Recovery-протокол: reconcile → idempotent retry → Operator Inbox / dead-letter → ручной override с подтверждением.
2. Фиксировать `reconcileReason` для разбора инцидентов.
3. Сохранить идемпотентность retry (pre-publish `getStatus` уже частично помогает для WordPress).

### Предлагаемые тесты
- Таймаут после remote success → не `failed` (published или waiting-user/reconcile).
- Remote published + local failed → reconciler переводит в published.
- Dead-letter item создаётся при неизвестном remote-состоянии.
- Повторный retry не дублирует публикацию.

### Блокеры
Нужен recovery-протокол и, вероятно, поля `failStatusCode`/`reconcileReason` (схемные изменения).

---

## Сводка предложений

| ID | MINIMAL_BEFORE_MOCK | REQUIRED_BEFORE_REAL_PUBLISH | Схемные изменения |
| --- | --- | --- | --- |
| KA-001 | loopback bind + токен для actions + реальный actor | сессия/actor-модель + синхронизация docs↔код | нет |
| KA-002 | центральный `safeFetch` (IP/timeout/redirect/magic bytes) | единый downloader для CMS/provider/research + миграция URL | нет |
| KA-003 | атомарный захват до remote + idempotencyKey | операционная запись/lease + reconciliation | да (in-flight/key) |
| KA-004 | reconcile в ветке ошибки, `waiting-user` при unknown | recovery-протокол + Operator Inbox | вероятно (reconcileReason) |

## Порядок зависимостей

1. **KA-001** — без контроля доступа остальные меры защищают недостижимую для посторонних систему.
2. **KA-002** — SSRF изолируется центральным downloader, на который опираются и другие точки.
3. **KA-003** — сначала захват/idempotency, иначе reconciliation (KA-004) не надёжен.
4. **KA-004** — recovery опирается на idempotency из KA-003.

Всё перечисленное — **предложение**. Никаких изменений в этой задаче не вносилось.

`waitingFor = P0_FINDING_VALIDATION_REVIEW`
