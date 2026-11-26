# Read-only аудит: Model Routing как база MODEL_BACKED Content Factory

Дата: 2026-11-25. Ветка: `feature/model-backed-content-factory`. Base: `3000687abff9d2a597363a69f978822ea14b65d4`.

Аудит performed read-only: ни один исходный файл, конфигурация или база fixture-ветки не изменялись. Проверялись только файлы нового worktree и доступность локальных эндпоинтов.

## 1. Что уже есть в Model Routing

- Это расширение существующих `ModelConfiguration` и `ModelRoutingRule`, а не параллельная система моделей (`docs/model-routing.md`, `docs/model-routing-implementation-report.md`).
- Семь ролей: `RESEARCH_MODEL`, `STRATEGY_MODEL`, `WRITER_MODEL`, `CRITIC_MODEL`, `EDITOR_MODEL`, `VISUAL_MODEL`, `CODING_MODEL`; служебные `PREFERENCE_MODEL`, `TOKEN_OPTIMIZER_MODEL`, техническая `SYSTEM_SERVICE` с `modelRequired=false`.
- Иерархия выбора: `agent override → task-specific rule → role primary → project default → system default`. Источник выбора Workplace/API явно отображается, скрытого fallback нет.
- Fallback: primary → fallback (если разрешён) → budget fallback (если разрешён и не `QUALITY`) → ошибка. Каждое переключение фиксируется в `AuditLog`, `Job.routingSnapshotJson`, `Job.fallbackReason`, `ModelUsageEvent`.
- `requestedModelId` и `actualResponseModel` хранятся отдельно; расхождение даёт `MODEL_MISMATCH`.
- TEST / STAGING / PRODUCTION раздельны; PRODUCTION-мутации требуют фразу `APPLY MODEL ROUTING: <projectId>:PRODUCTION`.
- `ModelCallTrace` хранит usage, cache evidence, стоимость, latency, retries, requested/actual model, хэши промптов и версии. UNKNOWN usage/cost не превращаются в 0 (`docs/token-efficiency.md`, `docs/architecture.md` §18, §20).
- `ModelConfiguration` хранит не секрет, а имя переменной окружения `apiKeyEnv`; API keys в БД не попадают.

Вывод: у Factory уже есть готовая система выбора модели, учёта фактической модели, usage и стоимости. MODEL_BACKED должен переиспользовать её, а не создавать второй слой конфигурации.

## 2. Текущее состояние Factory

- Factory-путь (`src/lib/smart-content-factory.ts`, `src/actions/smart-content-factory.ts`) работает на fixture/deterministic-данных: Topic Opportunities, Titles, Concepts, Brief, ArticleVariant формируются кодом.
- `src/lib/research-decision.ts` собирает резюме и рекомендации из реальных findings, но тоже без вызова модели.
- Generation Mode и `MODEL_BACKED` в базе отсутствуют; Prompt Registry отсутствует.
- Safe E2E (`scripts/e2e-smart-content-factory.ts`, `scripts/e2e-research-fixture-worker.ts`, `scripts/e2e-research-simple-ux.ts`) не вызывает модели.

Вывод: model-backed генерация должна быть отдельным opt-in режимом поверх существующего fixture-пути, с сохранением default-поведения без моделей.

## 2.1. Фактический код Model Routing (read-only)

- `src/lib/model-routing-service.ts::resolveEffectiveRouting` — единственная точка выбора модели: `agent override → task-specific rule (только TOPIC_DISCOVERY) → role primary → project default → system default`; `QUALITY` включает требование reviewer separation и запрещает fallback.
- `src/lib/model-configuration.ts::callOpenAICompatibleDetailed` — существующий адаптер, который реально выполняет `POST {baseUrl}/chat/completions`, читает `apiKey` из `process.env[apiKeyEnv]`, фиксирует `actualResponseModel` из `x-zen-model`/body и разбирает usage, включая `opencode.list_cost`, `allowance`, `billing_source`. Отдельных адаптеров OpenRouter/Ollama в коде нет: они конфигурируются как `openai-compatible` с явным `baseUrl`.
- `src/lib/token-efficiency-service.ts::recordModelCallTrace` — существующий журнал вызовов с requested/actual model, usage, cost, fallback, prompt hash и metadata. Не надо создавать вторую таблицу телеметрии.
- `modelConfigurationStatus` требует `modelId`, `baseUrl`, `apiKeyEnv` и наличия переменной окружения; `sanitizeModelConfiguration` и UI показывают только `set/missing`, а не значение ключа.
- `MODEL_ROLE_MODEL_REQUIRED` и `reviewerRequired`: для `WRITER_MODEL` в режиме `QUALITY` нужен отдельный reviewer, иначе `waitingFor=MODEL_REVIEWER_REQUIRED`. Это сохранено в MODEL_BACKED как гейт, а не обходится.
- Текущие реальные вызовы в репозитории находятся только в диагностике/routing preview и benchmark (`benchmark-service.ts`); в Factory их не было.

Вывод: новая генерация должна быть тонким слоем над перечисленными функциями, с явным opt-in и без дублирования адаптера/журнала.

## 3. Конфигурационная граница и credentials

Проверено без вывода секретов:

- Переменных окружения с именами `OPENROUTER`, `OPENAI`, `ANTHROPIC`, `OLLAMA`, `API_KEY`, `API_TOKEN`, `GO_`, `MODEL` в процессе нет.
- В новом worktree `.env` отсутствует (fixture-ветка и её production-сервер не трогались).
- Глобальный конфиг OpenCode содержит провайдеров, включая reference на файл ключа и `ollama-remote` на `127.0.0.1:11435`; значения секретов не читались и в отчёт не попадают.
- `127.0.0.1:11435` недоступен; локальный OpenAI-совместимый эндпоинт Ollama `127.0.0.1:11434/v1` доступен, в нём есть модели.

Вывод для реальной генерации: `BLOCKED_BY_MISSING_CREDENTIALS` в части внешних провайдеров. Это не блокирует реализацию: безопасная граница — явный opt-in `CONTENT_FACTORY_MODEL_BACKED_ENABLED=true` плюс настроенная в `/settings/models` модель с существующим `baseUrl`/`apiKeyEnv`. Без этого Factory остаётся в fixture-режиме и не делает сетевых вызовов. Opt-in E2E использует локальный mock-провайдер и не считается реальной генерацией.

## 4. Границы изоляции

- Fixture-ветка `feature/smart-content-factory-mvp` и её worktree не изменялись.
- Production-сервер fixture-ветки на порту `3187` не останавливался и не перенастраивался; он не является сервером этой ветки.
- Зависимости для нового worktree скопированы из fixture-ветки в его собственный каталог, без изменения исходного `node_modules`.
- Для проверок новой ветки используются отдельная БД и отдельный порт.
