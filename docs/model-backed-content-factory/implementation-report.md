# MODEL_BACKED Content Factory — implementation report

Дата: 2026-11-25. Ветка: `feature/model-backed-content-factory`. Base: `3000687abff9d2a597363a69f978822ea14b65d4`.

Принятая база: `FIXTURE-BASED MVP = ACCEPTED`, `SMART CONTENT FACTORY MANUAL REVIEW = ACCEPTED_FOR_FIXTURE_MVP`. Fixture-ветка и её production-сервер на `3187` не изменялись; для этой ветки использован отдельный dev-сервер на `3188` и отдельная БД.

## Статусы

| Компонент | Статус |
| --- | --- |
| MODEL-BACKED CONTENT FACTORY | IMPLEMENTED (конфигурационная граница и mock-проверка) |
| GENERATION MODE | IMPLEMENTED |
| MODEL_BACKED MODE | IMPLEMENTED (opt-in) |
| MODEL-BACKED TITLES | EXECUTED (real smoke, quality pending) |
| MODEL-BACKED CONCEPTS | EXECUTED (real smoke, quality pending) |
| VARIANT-SPECIFIC BRIEF | EXECUTED (real smoke, quality pending) |
| MODEL-BACKED ARTICLE VARIANT | EXECUTED (real smoke, quality pending) |
| PROMPT REGISTRY | IMPLEMENTED |
| REQUESTED MODEL / ACTUAL MODEL | IMPLEMENTED |
| USAGE / COST STATUS | IMPLEMENTED |
| MODEL CALL TRACE INTEGRATION | IMPLEMENTED |
| APPLICATION BUDGET GUARD | IMPLEMENTED |
| CALL COUNT GUARD | IMPLEMENTED |
| TOKEN GUARD | IMPLEMENTED (input/output estimate + role caps) |
| CONCURRENCY PROTECTION | IMPLEMENTED (in-process serialization, `concurrency=1`) |
| RESERVATION | IMPLEMENTED (минимальная таблица, operationId, stale → STALE/consumed) |
| REVIEWER BUDGET ACCOUNTING | CONFIGURATION_ONLY (reviewer выбирается, не вызывается) |
| MONETARY COST GUARD | NOT_IMPLEMENTED / UNKNOWN (pricing отсутствует) |
| SAFE E2E (без моделей) | PASSED |
| OPT-IN MODEL-BACKED E2E (mock ALLOW+BLOCK) | PASSED |
| OPT-IN MODEL-BACKED E2E (REAL provider) | PASSED |
| ARTIFACT RETENTION | IMPLEMENTED_MOCK_PROVEN |
| REAL RETAINED SMOKE TEST | BLOCKED_BY_BUDGET (readiness before call) |
| REAL MODEL GENERATION | PASSED |
| MODEL ATTRIBUTION | PASSED |
| CALL COUNT GUARD | IMPLEMENTED |
| TOKEN GUARD | IMPLEMENTED (input/output estimate + role caps) |
| CONCURRENCY PROTECTION | IMPLEMENTED (in-process serialization, `concurrency=1`) |
| RESERVATION | IMPLEMENTED (минимальная таблица, operationId, stale → STALE/consumed) |
| REVIEWER BUDGET ACCOUNTING | CONFIGURATION_ONLY (reviewer выбирается, не вызывается) |
| MONETARY COST GUARD | NOT_IMPLEMENTED / UNKNOWN (pricing отсутствует) |
| MOCK MODEL UTF-8 | PASSED |
| PARTIAL REVIEW UTF-8 | PASSED |
| FAIL-FAST DEPENDENCY GUARD | PASSED |
| PARTIAL STAGE RETENTION | PASSED |
| CONCEPTS RESPONSE FIX | DIAGNOSTICS_ADDED_AWAITING_REAL_CONFIRMATION |
| BUDGET EDITOR UX | IMPLEMENTED_MOCK_PROVEN |
| BUDGET COMPOSITE KEY SAFETY | PASSED |
| BUDGET DUPLICATE PREVENTION | PASSED |
| BUDGET READINESS PREVIEW | PASSED |
| CONCEPTS JSON REPAIR | IMPLEMENTED_MOCK_PROVEN |
| REAL RECOVERY | AWAITING_USER_APPROVAL |
| REAL MODEL UTF-8 | NOT_VERIFIED_ARTIFACTS_UNAVAILABLE |
| MODEL-BACKED QUALITY | NOT_READY (ARTIFACTS_NOT_RETAINED) |
| MODEL-BACKED MANUAL REVIEW | NOT_READY |
| PRODUCTION READY FACTORY | NOT_IMPLEMENTED |
| REAL WORDSTAT / SERP / COMPETITOR RETRIEVAL | NOT_IMPLEMENTED (вне scope) |
| PUBLICATION / PUBLICATION ANALYZER | NOT_IMPLEMENTED (вне scope) |
| ENV FILE PATH | `C:\Users\ADMIN\Desktop\content-factory-model-backed\.env` |
| waitingFor | MODEL_BACKED_CONCEPTS_RESPONSE_REVIEW |

### Retention iteration

- Добавлен opt-in `CONTENT_FACTORY_MODEL_BACKED_RETAIN=true`: после успешного smoke test `cleanupTestRunData` **не вызывается**, TestRun получает статус `AWAITING_MANUAL_REVIEW`, поля `retainedForManualReview`, `retainedAt`, `reviewStatus`, `cleanupEligibleAt`.
- По умолчанию (без флага) Mock/Safe E2E по-прежнему очищают данные автоматически.
- Добавлен отдельный cleanup-скрипт `npm run test:e2e:model-backed-factory:cleanup -- <testRunId>`: требует явный id, печатает preview удаляемых типов, идемпотентен, не трогает model configurations, budgets и чужие TestRun.
- Экран ручного чтения: `/model-review/<testRunId>` на сервере `3188`.
- Mock retain E2E: PASS — сохранены 5 Titles, 3 Concepts, Brief, ArticleVariant, Draft, ArticleVersion, 4 traces, 4 reservations; explicit cleanup по testRunId прошел успешно (проверено на mock-БД).
- Real retained smoke test прервался на валидации Concepts после того, как все 4 provider calls уже были выполнены. Новый платный прогон **не запускался**; TestRun `cmwwenmze0001737soc4zbk4s` переведён в `PARTIAL_REVIEW_REQUIRED` с 4 сохранёнными traces. Контентные артефакты (Titles/Concepts/Brief/Article) в этом частичном запуске не созданы, поэтому оценка качества по-прежнему невозможна.
- Скрипт теперь помечает такие частичные прогоны как `PARTIAL_REVIEW_REQUIRED` и запрещает автоматический retry.

## Что реализовано

- `FactoryRun.generationMode` (`FIXTURE` по умолчанию) и `FactoryRun.modelGenerationJson`, `FactoryVariant.modelGenerationJson` — миграция `20261125110000_model_backed_factory`.
- Server actions Factory ветвятся по режиму: Titles, Concepts,variant-specific Brief и ArticleVariant вызывают модель только при `MODEL_BACKED`; гейты ручного утверждения Brief, выбора концепций/заголовка и Review сохранены.
- Единая точка генерации `runModelBackedGeneration`: opt-in `CONTENT_FACTORY_MODEL_BACKED_ENABLED=true`, `resolveEffectiveRouting` в роли `WRITER_MODEL` и `QUALITY`, проверка `modelConfigurationStatus`, существующий адаптер `callOpenAICompatibleDetailed`, запись `ModelCallTrace`, отказ при `MODEL_MISMATCH` и при невалидном JSON. Нет скрытого fallback на fixture.
- Prompt Registry с четырьмя версионированными промптами (`factory.titles`, `factory.concepts`, `factory.brief`, `factory.article`), Zod-валидацией и детерминированным хэшем.
- Адаптеры превращают ответ модели в существующие `FactoryTitle`, `ArticleConcept`, Brief snapshot и `ArticleDraft` без изменения доменных контрактов.
- UI: выбор режима на старте Factory, отображение режима в карточке run и спойлер «Модель и стоимость» у варианта (prompt version, requested/actual model, cost status, ошибка).

## Бюджетная итерация: MODEL-BACKED GENERATION BUDGET GUARD

### Канонический env-файл

- `next dev` / `next start` читают `.env` из рабочего каталога worktree: `C:\Users\ADMIN\Desktop\content-factory-model-backed\.env`.
- Opt-in E2E (`scripts/e2e-model-backed-factory.ts`) также явно загружает этот же файл через `process.loadEnvFile`, затем подменяет `DATABASE_URL` на отдельную временную БД и задаёт тестовые значения для mock-провайдера.
- `.env.local` отсутствует; ошибочный путь без разделителя не используется. Копий ключа в нескольких env-файлах нет.

### Фактическая схема enforcement

1. `runModelBackedGeneration` получает обязательный `operationId` из вызывающего action (`<runId>:titles`, `<runId>:concepts`, `<runId>:brief:<conceptId>`, `<variantId>:article`).
2. После opt-in, resolution модели и проверки `modelConfigurationStatus`, но **до** provider call, вызывается `reserveModelGeneration`.
3. Внутри одной транзакции: просроченные (`>10 мин`) ACTIVE-резервации переводятся в `STALE` и считаются потреблёнными; оцениваются активные `TokenBudget` через существующий `evaluateTokenBudgets` (расширенный `pendingCalls`/`pendingInputTokens`/`pendingOutputTokens`/`client`/`zeroWhenNoTraces`) и лимиты роли (`maxOutputTokens`, `monthlyCallLimit`, `monthlyTokenLimit`).
4. Если нет активного `TokenBudget` с `action=BLOCK`, вызов блокируется как `BLOCKED_BY_BUDGET_CONFIGURATION` — одного UI-warning недостаточно.
5. При BLOCK: provider не вызывается, reservation не создаётся, trace/usage/ArticleVersion не создаются, решение пишется в `AuditLog` (`model.generation.budget_block`), UI показывает `BLOCKED_BY_BUDGET`.
6. При ALLOW: создаётся уникальная reservation; после успешного вызова она переходит в `COMMITTED` и получает фактический usage, при ошибке провайдера — в `RELEASED`. `UNKNOWN` usage остаётся `null`, а не `0`.
7. Concurrency: в рамках одного Node-процесса вызовы сериализуются по `(projectId, environment)`; уникальный `operationId` предотвращает двойную резервацию. Ограничение: защита действует для одного процесса (UI/UI E2E); распределённый multi-process guards не реализован.

### Максимум provider calls для smoke test

- 4 factory operations = 4 writer calls: Titles, Concepts, Brief, Article.
- Reviewer в текущей реализации требуется только конфигурацией QUALITY routing и реально не вызывается; отдельного reviewer trace и budget consumption нет.
- Validation retry не реализован (`maxRetries=0`). Если retry будет включён, он считается отдельным вызовом.
- Hard limit smoke test: 4 provider calls, ~16000 input tokens, 6000 output tokens, `concurrency=1`, `timeout=120s`, publication=0.

## Что НЕ считается реализованным

- Реальный внешний вызов выполнен в отдельном smoke test (CloseRouter). Монетарная стоимость остаётся UNKNOWN, публикация и Analyzer не подключались. Качество контента ещё не принято вручную.
- Mock E2E не является реальной генерацией или диагностикой моделей.
- publication, Analyzer, автоматическая корректировка правил, реальный Wordstat/SERP/competitor retrieval — вне этой итерации.

## Real smoke test

Выполнен отдельный opt-in REAL-запуск (`CONTENT_FACTORY_MODEL_BACKED_E2E=1` + `CONTENT_FACTORY_MODEL_BACKED_REAL=1`) через существующий `openai-compatible` adapter CloseRouter. Requested и actual model совпадают: `anthropic/claude-haiku-5.5`. 4 writer calls, 0 reviewer calls, 0 validation retries, 4 `ModelCallTrace`, все резервации `COMMITTED`, публикаций 0. Usage: input 1631 / output 4905 tokens, monetary cost UNKNOWN (provider не вернул list cost/allowance). Подробности и ограничения — `docs/model-backed-content-factory/real-model-smoke-report.md`.

Качество текстов, уникальность концепций и соответствие DZEN-объёму (фактически 2912 против целевых 3700 знаков) требуют ручной проверки. По этой причине `MODEL-BACKED QUALITY = NOT_READY` и `MODEL-BACKED MANUAL REVIEW = NOT_READY`, хотя технический real call и атрибуция прошли.

## Оценка качества real output

Read-only quality review сохранённых артефактов: `docs/model-backed-content-factory/real-model-quality-review.md`. Успешный smoke run (`cmww9xn7u0001730s3d8pojez`) был очищён штатным `cleanupTestRunData`, поэтому полные тексты Titles/Concepts/Brief/Article и traces не сохранены. Качество не может быть оценено по фактам без выдумывания; `MODEL-BACKED QUALITY = NOT_READY (ARTIFACTS_NOT_RETAINED)`, `waitingFor = MODEL_BACKED_REAL_RECOVERY_APPROVAL`.

## Проверки

| Проверка | Результат |
| --- | --- |
| `npm run db:generate` / `npx prisma migrate deploy` | PASS (40 migration) |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS, 1 существующее предупреждение `.github/scripts/build-mirror.mjs:276` |
| `npm test` | PASS, 42 файла / 365 тестов |
| `npm run build` | PASS |
| `npm run test:e2e:safe` | PASS |
| `npm run test:e2e:model-routing` | PASS |
| `npm run test:e2e:token-efficiency` | PASS |
| `npm run test:e2e:preferences` | PASS |
| `npm run test:e2e:core-content-mvp` | PASS |
| `npm run test:e2e:core-content-ux` | PASS |
| `npm run test:e2e:smart-content-factory` | PASS |
| `npm run test:e2e:research-fixture-worker` | PASS |
| `npm run test:e2e:model-backed-factory` без opt-in | SKIP (явный статус, exit 0) |
| `CONTENT_FACTORY_MODEL_BACKED_E2E=1 npm run test:e2e:model-backed-factory` | PASS: ALLOW — 4 генерации, 4 trace; BLOCK — provider calls=0, trace/ArticleVersion не созданы, AuditLog есть, резервация не создана; внешняя сеть = 0, публикаций = 0 |
| `CONTENT_FACTORY_MODEL_BACKED_E2E=1 CONTENT_FACTORY_MODEL_BACKED_REAL=1 npm run test:e2e:model-backed-factory` | PASS: реальный CloseRouter, 4 calls, requested=actual, usage записан, только `api.closerouter.dev`, публикаций 0 |
| Secret scan | PASS: найдены только существующие тестовые литералы `test-app-password` в Safe E2E; provider API keys отсутствуют |

Opt-in E2E использует локальный mock OpenAI-совместимый провайдер на порту `4015`, отдельную временную SQLite-БД и не публикует материалы. Реальные модели не вызывались. Browser walkthrough на `3188`: при выборе `MODEL_BACKED` отображается панель «Модель и ограничения запуска», кнопка недоступна (`Недоступно`) из-за отсутствующего активного budget, console errors = 0.

## Связь с принятой базой

Fixture-режим остался поведением по умолчанию: все Safe E2E проходят без вызовов моделей. Новая ветка расширяет существующие сущности, gates и Model Routing, не создавая параллельного workflow. Fixture worktree и сервер на `3187` не изменялись этим спринтом; по фактическому состоянию `3187` недоступен, новая ветка работает на отдельном сервере `3188`.