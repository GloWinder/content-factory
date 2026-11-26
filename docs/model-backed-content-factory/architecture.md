# Архитектура: MODEL_BACKED Content Factory

Ветка: `feature/model-backed-content-factory`. Base: `3000687abff9d2a597363a69f978822ea14b65d4`.

## 1. Принципы

1. **Fixture — default.** Существующий детерминированный путь не меняется. Без явного opt-in Factory не делает сетевых вызовов.
2. **Один слой конфигурации моделей.** Выбор модели идёт через существующий `resolveEffectiveRouting` (роль `WRITER_MODEL`, taskType из реестра), а не через новую систему моделей.
3. **Явная граница.** `MODEL_BACKED` включается только при `CONTENT_FACTORY_MODEL_BACKED_ENABLED=true` и наличии настроенной `ModelConfiguration` с доступной переменной `apiKeyEnv`. Иначе операция возвращает `BLOCKED_BY_MISSING_CREDENTIALS` / `MODEL_BACKED_DISABLED` и не создаёт артефакты.
4. **Никакого скрытого fallback.** Если модель недоступна или ответ не проходит валидацию, операция завершается ошибкой. Не происходит тихой подмены fixture-результатом.
5. **Честная телеметрия.** `requestedModel`, `actualModel`, usage и cost status сохраняются отдельно; `UNKNOWN` не превращается в `0`; расхождение моделей фиксируется как `MODEL_MISMATCH`.
6. **Гейты остаются.** Approval Brief, ручной выбор концепций/заголовка, Review и Primary Selection не автоматизируются.

## 2. Generation Mode

- `GenerationMode = "FIXTURE" | "MODEL_BACKED"`.
- Хранится в `FactoryRun.generationMode` (default `FIXTURE`) вместе с `FactoryRun.modelGenerationJson`.
- Выбирается на старте Factory; смена режима не затрагивает уже созданные run.
- `MODEL_BACKED` без конфигурации не может быть выбран: старт возвращает понятную ошибку.

Потоки:

| Stage | FIXTURE | MODEL_BACKED |
| --- | --- | --- |
| Titles | `buildFactoryTitles` | Prompt `factory.titles.v1` → валидированный JSON |
| Concepts | `createArticleConcepts` | Prompt `factory.concepts.v1` → 3–5 концепций |
| Brief | `buildFactoryBrief` | Prompt `factory.brief.v1`, отдельно для каждого варианта |
| ArticleVariant | `buildArticleDraft` | Prompt `factory.article.v1` → Markdown + workflow |

## 3. Prompt Registry

`src/lib/model-backed/prompt-registry.ts` — версионированный реестр с id, version, системным/пользовательским шаблоном и Zod-схемой ответа. Хэш шаблона вычисляется детерминированно и пишется в телеметрию. Промпты не хранят секреты и не содержат конкретных тем/аудиторий — только подстановки из данных исследования.

## 4. Вызов модели

Новый модуль `src/lib/model-backed/model-client.ts` переиспользует проверенную схему `callModelDiagnostic`: OpenAI-совместимый `POST {baseUrl}/chat/completions`, `response_format: json_object`, таймаут, reading `x-zen-model` / `body.model`, usage, finish reason.

Дополнительно:

- `apiKey` берётся только из `process.env[model.apiKeyEnv]`; значения не journalизируются и не возвращаются в UI;
- cost status: `KNOWN` при числовом `list_cost`/`allowance`, `PARTIAL` при частичном usage, `UNKNOWN` при отсутствии;
- mismatch actual ≠ requested помечается `MODEL_MISMATCH`;
- каждый вызов пишется в `ModelCallTrace` через существующий `recordModelCallTrace` с metadata `{factoryRunId, factoryVariantId, promptId, promptVersion}`.

## 5. Хранение результатов

- `FactoryRun.modelGenerationJson`: сводка по вызовам Titles/Concepts: mode, prompt refs, requested/actual, usage, costStatus, status.
- `FactoryVariant.modelGenerationJson`: то же для Brief и ArticleVariant, плюс `traceId` и `MODEL_MISMATCH` флаг.
- `ArticleVersion` сохраняет текст, как и в fixture-пути; способ генерации виден в variant metadata.

## 5.1. Application-level budget guard

- До каждого provider call `runModelBackedGeneration` вызывает `reserveModelGeneration` с обязательным `operationId`.
- Переиспользуются `evaluateTokenBudgets`/`TokenBudget` (расширено учётом `pendingCalls`, `pendingInputTokens`, `pendingOutputTokens` и транзакционного клиента) и лимиты `ModelRoleConfiguration` (`maxOutputTokens`, `monthlyCallLimit`, `monthlyTokenLimit`).
- Минимальная таблица `ModelGenerationReservation` хранит operationId, оценку, решение и статус (`ACTIVE`/`COMMITTED`/`RELEASED`/`STALE`). Просроченные резервации считаются потреблёнными.
- Вызовы сериализуются внутри одного Node-процесса по `(projectId, environment)`; `operationId` уникален. Распределённая блокировка между процессами не реализована.
- Без активного `TokenBudget` с `action=BLOCK` вызов блокируется (`BLOCKED_BY_BUDGET_CONFIGURATION`). BLOCK не вызывает provider, не пишет trace и AuditLog-решение фиксируется.
- Reviewer в QUALITY routing требуется конфигурацией, но отдельно не вызывается; один factory operation = один provider call. Monetary cost guard отсутствует, пока pricing неизвестен.

## 6. UI

- На старте Factory — выбор `FIXTURE` / `MODEL_BACKED` с пояснением про opt-in и конфигурацию.
- В карточке варианта — компактный badge режима и cost status; подробности (запрошенная/фактическая модель, usage, prompt version) — под спойлером.
- Ошибки конфигурации показываются как понятное сообщение с указанием, что нужно настроить в `/settings/models`.

## 7. Проверки

- Unit/интеграционные тесты на config boundary, prompt registry, parsing, mismatch, cost status и absence of hidden fallback.
- Safe E2E остаются без моделей.
- Отдельный opt-in `test:e2e:model-backed-factory`: локальный mock OpenAI-совместимый провайдер, отдельная БД и порт, проверка полного пути до ArticleVariant и телеметрии. Без `CONTENT_FACTORY_MODEL_BACKED_E2E=1` тест пропускается с явным статусом.

## 8. Ограничения

- Реальные внешние провайдеры не вызываются: `BLOCKED_BY_MISSING_CREDENTIALS`.
- Mock E2E не считается реальной генерацией.
- Publication, Analyzer, Wordstat/SERP/competitor retrieval не входят в scope.
- Fixture production-сервер на порту 3187 не является сервером этой ветки и не изменяется.
