# P0 Finding Validation Report

**Задача:** validation-only проверка четырёх P0-findings (KA-001…KA-004) из `review/kimi-architecture-audit` (`8ddd9b2`).
**Ветка:** `review/p0-finding-validation` (от `origin/main` = `985bb27`).
**Дата:** 2026-11-22.
**Модель:** DeepSeek V4 Pro (Kimi K3.1 Pro недоступен; см. `kimi-findings.json.modelSelection`).

## Что это за документ

Это результат **только чтения кода**. Ничего не исправлялось, миграции не применялись,
packages не подключались, PRODUCTION не менялся, реальные внешние интеграции не запускались,
ничего не публиковалось. Источник findings — `docs/reviews/kimi-findings.json` в ветке аудита
(читается через `git show 8ddd9b2:docs/reviews/kimi-findings.json`), в эту ветку не переносится.

Каждый вердикт и severity обоснован фактическим кодом (`file:line` + symbol). Формулировки аудита
не использовались как доказательство сами по себе. Символы и номера строк могут смещаться при
последующих правках — приведены на состоянии `985bb27`.

## Метод

- Инвентарь Server Actions (`src/actions/*`, `'use server'` + `runAction`) и API routes (`src/app/api/**`).
- Чтение реальных исходников: `action-result.ts`, `project.ts`, `audit.ts`, `api-auth.ts`,
  `publish`/`schedule`/`draft`-пути в `publications.ts`, `statuses.ts`, `status-guard.ts`,
  `readiness-service.ts`, `cms/settings.ts`, `cms/wordpress.ts`, `api/images/[id]/route.ts`,
  `actions/images.ts`, `prisma/schema.prisma`, `next.config.ts`, `package.json`.
- Поведение фреймворка подтверждено **по реальному `node_modules/next`**, а не по памяти:
  Next.js **16.4.6** (`package.json:42`).
  - `node_modules/next/dist/docs/01-app/02-guides/server-actions.md:78` — «Treat every action as an untrusted entry point».
  - там же `:82` — CSRF-проверка `Origin` ↔ `Host`/`X-Forwarded-Host`; запрос без заголовка `Origin` пропускается с warning.
  - там же `:87-89` — framework-защита не заменяет app-level `authenticate and authorize`.
  - `node_modules/next/dist/cli/next-dev.js:303-305` — «We do not set a default host value here… relying on listening on other interfaces».
  - `node_modules/next/dist/server/lib/start-server.js:251` — `server.listen(port, hostname)` при `hostname === undefined` → Node слушает все интерфейсы (`0.0.0.0`/`::`).

## Verification commands

Прогон на `985bb27` (ветка `review/p0-finding-validation`), только фиксация факта, без правок:

| Команда | Результат |
| --- | --- |
| `npm run typecheck` (`tsc --noEmit`) | ✅ успех, без ошибок |
| `npm run lint` (`eslint .`) | ✅ успех, без замечаний |
| `npm test` (`vitest run`) | ✅ 32 файла / 246 тестов passed |
| `npm run build` (`next build`, Turbopack) | ✅ Compiled successfully; Next.js 16.4.6; `experiments: serverActions` |

Упавших проверок нет. Ни одна из них не покрывает 4 findings (это не тесты безопасности), поэтому
зелёный прогон **не** означает отсутствие проблем.

## Сводка вердиктов

| ID | Тема | Вердикт | Severity в аудите | Severity после проверки | Confidence |
| --- | --- | --- | --- | --- | --- |
| KA-001 | Нет аутентификации Server Actions и реального actor | CONFIRMED | CRITICAL | CRITICAL | HIGH |
| KA-002 | SSRF при импорте изображения (fetch произвольного URL) | CONFIRMED | CRITICAL | HIGH | HIGH |
| KA-003 | Remote-вызов публикации до атомарного захвата статуса | CONFIRMED | HIGH | HIGH | HIGH |
| KA-004 | `failed` без reconciliation после ошибки publish | CONFIRMED | HIGH | HIGH | HIGH |

Расхождение с аудитом только по severity KA-002 (CRITICAL → HIGH): код-дефект подтверждён полностью,
но единственная точка входа требует Bearer-токена, то есть это **не анонимный** SSRF. Обоснование — ниже.

---

## KA-001 — UI/Server Actions без аутентификации и реального actor

**Вердикт: CONFIRMED.** **Severity: CRITICAL** (не меняется). **Confidence: HIGH.**

### Что проверено

- `src/lib/action-result.ts:42-81` — `runAction(name, fn)`: только `try/catch`, логирование и
  маппинг ошибок (`StaleStatusError`, `ZodError`). **Нет** ни проверки сессии, ни Bearer-токена,
  ни rate-limit. Каждое действие с `'use server'` идёт через него.
- `src/lib/project.ts:4` `ACTIVE_PROJECT_COOKIE = "cf_project"`; `getActiveProjectId()` (`:10-13`)
  и `getDefaultProject()` (`:20-32`) выбирают проект по cookie `cf_project`, иначе — первый проект
  (`findFirst`, `:27`). Проверки прав/владельца нет: любой клиент может переключить проект cookie.
- `src/lib/audit.ts:22` (`recordAudit`) и `:46` (`recordStatusChange`) — `actor: input.actor ?? "local-user"`.
  Actor по умолчанию всегда `local-user`; в publish-пути так и пишется (`publications.ts:611` `confirmedBy: "local-user"`, `:577` `actorId: "local-user"`).
- `next.config.ts:1-12` — только `reactStrictMode` и `experimental.serverActions.bodySizeLimit: "2mb"`.
  Нет auth, нет `serverActions.allowedOrigins`, binding конфигом не ограничен.
- `package.json:7,9` — `"dev": "next dev"`, `"start": "next start"` **без** `-H/--hostname`.
  По коду Next.js 16.4.6 (см. Метод) это означает bind на все интерфейсы, а не на loopback.
- API-маршруты защищены иначе: `src/lib/api-auth.ts:7-34` `authorizeApiRequest` (Bearer,
  `timingSafeEqual`); вызывается, например, в `src/app/api/images/[id]/route.ts:35,58`. Server Actions
  этот механизм **не** используют.
- `docs/architecture.md:313` утверждает «Локальный HTTP API, доступный только с localhost» — код это
  не обеспечивает (совпадает с KA-005, но здесь важно как evidence: заявленный контроль отсутствует).

### Почему вердикт именно такой

Аудит формулирует finding как «нет аутентификации и реального actor» — это подтверждается безусловно:
в проекте вообще нет слоя логина/сессии для UI и Server Actions. Встроенная CSRF-защита Next
(`serverActions.md:82`) сравнивает `Origin` и `Host` **и пропускает запрос без `Origin` с warning**;
она не даёт аутентификации и не мешает не-browser клиенту (curl/скрипт/агент) с сетевого доступа.

### Exploitability

- **currentExploitability: HIGH в конфигурации по умолчанию.** `next dev`/`next start` слушают все
  интерфейсы → узел достижим из LAN; проверки прав нет; журнал даёт `local-user`. Реально ограничивает
  только хостовый firewall/изоляция сети. В строго loopback+firewall сценарии — LOW.
- **futureExploitability: CRITICAL.** Любой tunnel/reverse-proxy/публикация наружу = полный
  неавторизованный контроль над mutations (контент, публикации, jobs, настройки моделей).

### Блокеры

Решение о модели доступа (локальная одна сессия / actor id / loopback-only) — продуктовое, а не
техническое. Пока оно не зафиксировано, менять поведение нельзя (в этой задаче не менялось).

---

## KA-002 — SSRF при импорте изображения

**Вердикт: CONFIRMED.** **Severity: HIGH** (в аудите CRITICAL — понижено, обоснование ниже). **Confidence: HIGH.**

### Что проверено

`src/app/api/images/[id]/route.ts`, обработчик `POST`:

- `:15-23` `bodySchema` — `sourceUrl`/`imageUrl` валидируются только `z.string().trim().url()`.
- `:93` `const downloadUrl = parsed.data.imageUrl ?? parsed.data.sourceUrl!;`
- `:97` `const response = await fetch(downloadUrl);` — **без** allowlist хостов, **без** блокировки
  loopback/private/link-local, **без** политики редиректов, **без** таймаута (fetch по умолчанию).
- `:99` тип берётся из заголовка `content-type` (доверительно, без magic bytes).
- `:101-102` `Buffer.from(await response.arrayBuffer())`, и **только потом** проверка `> 15 МБ` —
  лимит после полной буферизации в память (потенциальный memory/disk DoS).
- `:109-119` catch возвращает 422; файл во временный путь не пишется, но и не удаляется — пересечение с KA-012.

Дополнительные точки `fetch` без таймаута (весь SSRF-периметр):

- `src/actions/images.ts:94` — `fetch(`${settings.baseUrl}/images/generations`)` (baseUrl из настроек, без таймаута).
- `src/actions/images.ts:126` — `fetch(first.url)`; `first.url` возвращает **провайдер изображений**,
  проверок адреса нет; вызов доступен через Server Action (см. KA-001).
- Для сравнения, у CMS/моделей таймаут есть: `src/lib/cms/wordpress.ts:62,65` (`AbortSignal.timeout`),
  `src/lib/model-configuration.ts:165,179`, `src/lib/model-diagnostics.ts:102,110`.

### Почему severity понижена до HIGH

Код-дефект полный: защиты от SSRF нет ни в одной точке импорта. Но единственная точка с
пользовательским URL (`route.ts:97`) требует `authorizeApiRequest` (Bearer-токен, `:35,58`), то есть
это **не анонимный** SSRF. Понижение CRITICAL → HIGH отражает, что эксплуатация требует действующего
токена. При этом токен — один статический секрет без scopes, доступный и скриптам/агентам
(см. KA-018 в `kimi-findings.json`), поэтому CRITICAL остаётся защитимым, если считать токен
низкодоверенным. Путь `images.ts:126` (provider-returned URL) вообще не гейтится токеном, но требует
сговора/компрометации провайдера.

### Exploitability

- **currentExploitability: MEDIUM.** Нужен bearer-токен (или provider, вернувший внутренний URL);
  при наличии токена — доступ к loopback/metadata/внутренним сервисам и запись ответа как «изображения».
- **futureExploitability: HIGH.** Мультиканальность добавляет новые download/import точки; без
  центрального `safeFetch` каждая станет отдельным SSRF.

### Блокеры

Нужно решить политику сети (dns-rebinding, `redirect: manual` + ре-валидация, allowlist). В задаче
ничего не реализовывалось.

---

## KA-003 — Remote-вызов публикации до атомарного захвата статуса и idempotency

**Вердикт: CONFIRMED.** **Severity: HIGH** (не меняется). **Confidence: HIGH.**

### Что проверено

`src/actions/publications.ts`:

- `stalePublicationStatus(...)` — `:54`; это проверка `expectedStatus` **вне** транзакции.
- `publishCmsPublicationAction` (`:519-664`): stale-проверка `:535-536` → readiness `:549-559` →
  pre-publish `getStatus` `:561-580` → **remote** `:582` `await context.adapter.publish(publication.externalId)`
  → и только затем атомарный `prisma.$transaction` `:596-620` с
  `updateMany({ where: { id, status: expectedStatus || status } })` и `throw StaleStatusError` при `count === 0`
  (`:615-619`).
- `scheduleCmsPublicationAction` (`:417`): **remote** `:455` `context.adapter.schedule(...)` → транзакция
  `:458-481` с тем же `updateMany`/`StaleStatusError`.
- `createCmsDraftAction` (`:188`): **remote** `:248` `context.adapter.createDraft(...)` → транзакция `:284`.
  Здесь есть частичная идемпотентность: при ошибке `adapter.findBySlug` (`:250-271`) находит уже
  созданный черновик и не дублирует.
- Схема: `prisma/schema.prisma:1002-1035` `Publication` — **нет** поля `idempotencyKey`, нет
  промежуточного in-flight статуса. `PUBLICATION_STATUSES`/`PUBLICATION_TRANSITIONS`
  (`src/lib/statuses.ts:221-251`) не содержат `publishing`/`scheduling`; `updateMany` фильтрует по
  прежнему статусу, и если `expectedStatus` пуст — по `publication.status`.
- Lease-поля для Job существуют (`schema.prisma:1064-1085`: `attempts`, `maxAttempts`, `dedupeKey`,
  `lockedBy`, `lockedAt`, `heartbeatAt`; уникальность `@@unique([projectId, dedupeKey])` `:1095`), но
  publish/schedule их **не** используют — это синхронные Server Actions.

### Сценарий (подтверждён кодом)

Два параллельных вызова `publishCmsPublicationAction` проходят stale-проверку (вне транзакции) с одним
`expectedStatus`, оба доходят до `adapter.publish` (`:582`), затем первый `updateMany` успевает,
второй получает `count === 0` и бросает `StaleStatusError` — **после** реального publish. Итог:
дублирующий remote-вызов и ложное сообщение об ошибке. Резервирования/лизы перед remote-вызовом нет.

### Exploitability

- **currentExploitability: MEDIUM.** Нужны конкурентные запросы; реалистично при двойном клике,
  ретрае, двух вкладках, авто-сценариях. В локальном однопользовательском режиме — реже.
- **futureExploitability: HIGH.** Реальная доставка и многоканальность делают конкурентность нормой.

### Блокеры

Нужно схемное решение (in-flight статус и/или `idempotencyKey` с уникальным ограничением, операционная
запись/lease). В задаче не проектировалось и не применялось.

---

## KA-004 — Publish error помечает `failed` без reconciliation

**Вердикт: CONFIRMED.** **Severity: HIGH** (не меняется). **Confidence: HIGH.**

### Что проверено

`src/actions/publications.ts` `publishCmsPublicationAction`:

- `:582-593`: при `!published.ok` сразу `prisma.publication.update({ status: "failed", ... })` и
  `actionFail` — **без** `getStatus`/`findBySlug` в ветке ошибки, без проверки `remoteStatus`/`remoteId`.
- `:561-580`: единственная reconciliation (`adapter.getStatus`, и при `"publish"` → запись `published`)
  стоит **до** `adapter.publish`, то есть срабатывает только при **следующем** вызове. Это ровно то,
  что утверждает аудит: «повторный getStatus есть только при следующей попытке».
- Отдельного dead-letter / `waiting-user` элемента для неизвестного remote-состояния publish-путь не
  создаёт (хотя статус `waiting-user` в `src/lib/statuses.ts:262` существует для Job).
- В draft-пути похожая, но частичная компенсация есть (`findBySlug`, `:250-271`); в publish — нет.

### Почему вердикт CONFIRMED, а не PARTIALLY

Заявленный дефект присутствует буквально: при ошибке статус немедленно становится `failed` без
reconciliation. Что действительно **частично смягчено** — риск повторной публикации: перед повторным
`adapter.publish` выполняется `getStatus` (`:561-580`), и для WordPress повторный publish по тому же
`externalId` идемпотентен. Это снижает тяжесть «дублирующей публикации», но не отменяет:
ложный `failed` при фактически опубликованной записи, отсутствие автоматической сверки и пробел в
audit trail (нет «unknown remote state»).

### Exploitability

- **currentExploitability: MEDIUM.** Проявляется при таймауте/сетевой ошибке **после** успешного remote-вызова.
- **futureExploitability: HIGH.** Реальные интеграции и webhooks увеличивают окно рассинхрона.

### Блокеры

Нужен recovery-протокол (reconcile → idempotent retry → Operator Inbox / dead-letter). В задаче не
проектировался.

---

## Границы проверки (что НЕ делалось)

- Не исправлялся код, не применялись миграции, не подключались packages, не менялся PRODUCTION.
- Не реализовывалась мультиканальность, ничего не публиковалось, реальные интеграции не запускались.
- Файлы `docs/multichannel/*` (включая изменения brand-model) не читались и не менялись.
- Четыре файла аудита (`kimi-architecture-audit.md`, `kimi-findings.json`, `kimi-priority-plan.md`,
  `kimi-open-questions.md`) не переносились в эту ветку и не коммитились.
- Неподтверждённые находки не повышались в статусе и не переносятся в production-документацию как факты.

## Итог

Все четыре P0 подтверждены по фактическому коду (KA-002 — с понижением severity до HIGH из-за
Bearer-гейта). Рекомендации без реализации — в `p0-validation-evidence.json` (поля
`minimalBeforeMock` / `requiredBeforeRealPublish` / `tests`) и в `p0-remediation-plan.md`.

`waitingFor = P0_FINDING_VALIDATION_REVIEW`
