# Model Routing: 7 основных + 2 служебные модельные + 1 техническая

## 1. Что это

Model Routing — расширение существующих `ModelConfiguration` и `ModelRoutingRule`, а не вторая система моделей. Одна и та же `ModelConfiguration` используется в Model Arena, Critic Ground Truth Benchmark и веб-настройках `/settings/models`.

Ключевые принципы:

- модель выбирается по роли, а не отдельно для каждого агента;
- агент по умолчанию наследует primary роли;
- override — явное исключение с причиной, версией и записью в историю;
- fallback разрешён только настройкой роли; скрытого fallback нет;
- `requestedModelId` и `actualResponseModel` сохраняются отдельно;
- расхождение `requestedModelId !== actualResponseModel` даёт `MODEL_MISMATCH`;
- TEST, STAGING и PRODUCTION имеют раздельные настройки ролей;
- PRODUCTION требует точную фразу подтверждения;
- API keys в БД не хранятся: только имя переменной окружения.

## 2. Семь основных, две служебные модельные и одна техническая

| Роль | Назначение | Основные агенты |
| --- | --- | --- |
| `RESEARCH_MODEL` | Wordstat, SERP, извлечение страниц, аудитория, конкуренты, performance analytics, очистка и предварительная классификация | `wordstat-researcher`, `serp-researcher`, `audience-researcher`, `competitor-researcher`, `performance-analyst` |
| `STRATEGY_MODEL` | Боли, потребности, стратегический анализ конкурентов, пробелы, направления, Topic Discovery, приоритизация, контент-план | `pain-need-analyst`, `competitor-analyst`, `content-strategist`, `content-director`, `semantic-clusterer` |
| `WRITER_MODEL` | ТЗ, вопросы эксперту, статьи, FAQ, метаданные, CTA | `brief-writer`, `expert-interviewer`, `article-writer` |
| `CRITIC_MODEL` | Content Critic, originality, AI-style, added value, competitor challenge, Ground Truth Benchmark | `content-critic` |
| `EDITOR_MODEL` | Фактчек, SEO-review, человеческая редактура, шаблонность, структура, финальная доработка | `fact-checker`, `seo-reviewer`, `human-editor` |
| `VISUAL_MODEL` | Необходимость визуала, задание, промпты, будущие поиск, лицензии и Visual Critic | `visual-director`, `image-generator` |
| `CODING_MODEL` | Изменение Content Factory, Prisma, API, UI, тесты, debugging, длинные agentic-задачи | выбор вручную в OpenCode |

Генерация изображения может использовать отдельный Image Provider и не обязана выполняться текстовой моделью роли `VISUAL_MODEL`.

Служебные модельные роли: `PREFERENCE_MODEL`, `TOKEN_OPTIMIZER_MODEL`. Техническая роль: `SYSTEM_SERVICE`. Для `SYSTEM_SERVICE` `modelRequired=false`: publisher выполняет CMS-мутации кодом, а LLM используется только через taskType `PUBLICATION_METADATA_PREPARATION`.

### Связь taskType → роль

- `RESEARCH_MODEL`: `WORDSTAT_RESEARCH`, `SERP_RESEARCH`, `DATA_EXTRACTION`, `AUDIENCE_RESEARCH`, `COMPETITOR_RESEARCH`, `CONTENT_PERFORMANCE_ANALYSIS`, `KEYWORD_CLEANING`, `PRELIMINARY_CLUSTERING`.
- `STRATEGY_MODEL`: `PAIN_DISCOVERY`, `NEED_DISCOVERY`, `COMPETITOR_ANALYSIS`, `COMPETITOR_SOLUTION_ANALYSIS`, `CONTENT_GAP`, `DIRECTION_PLANNING`, `TOPIC_DISCOVERY`, `TOPIC_SCORING`, `CONTENT_PLAN`.
- `WRITER_MODEL`: `CONTENT_BRIEF`, `EXPERT_QUESTIONS`, `ARTICLE_WRITING`, `FAQ_WRITING`, `META_WRITING`, `PUBLICATION_METADATA_PREPARATION`.
- `CRITIC_MODEL`: `CONTENT_CRITIC`, `ORIGINALITY`, `AI_STYLE`, `ADDED_VALUE`, `COMPETITOR_CHALLENGE`, `BENCHMARK_CRITIC`.
- `EDITOR_MODEL`: `FACT_CHECK`, `SEO_REVIEW`, `HUMAN_EDITING`, `FINAL_EDITING`.
- `VISUAL_MODEL`: `IMAGE_PLANNING`, `VISUAL_PROMPT`, `VISUAL_REVIEW`, `IMAGE_SEARCH`, `LICENSE_REVIEW`.
- `CODING_MODEL`: `CODING_AGENT`, `ARCHITECTURE`, `DATABASE_MIGRATION`, `DEBUGGING`, `TEST_GENERATION`.
- `SYSTEM_SERVICE`: собственных taskType нет; `PUBLICATION_METADATA_PREPARATION` относится к `WRITER_MODEL` и вызывается кодом отдельно.

Существующие taskType не дублируются. Новые значения добавляются в `TASK_TYPES_BY_ROLE`.

## 3. Иерархия выбора модели

```
agent.modelOverride
  ?? role.primaryModel
  ?? project.defaultModel
  ?? system.defaultModel
```

Дополнительно действует task-specific правило только для явно обозначенного taskType. Сейчас такое правило одно: `TOPIC_DISCOVERY` → Qwen4 Max, `ACTIVE_USER_APPROVED`. Оно не применяется к `ARTICLE_WRITING`, `CONTENT_CRITIC` или другим задачам.

Источники в UI и API:

- `AGENT_OVERRIDE`;
- `TASK_SPECIFIC_RULE`;
- `ROLE_PRIMARY`;
- `PROJECT_DEFAULT`;
- `SYSTEM_DEFAULT`;
- `MANUAL_SELECTION_REQUIRED`;
- `SERVICE_ONLY`;
- `FAST_BUDGET`;
- `NONE`.

Project default и system default читаются из `Setting`:

- `models.default_model_configuration_id`;
- `models.system_default_model_configuration_id`.

Если ключ не задан, system default выбирает первую включённую и настроенную конфигурацию проекта. Это не скрытый fallback: источник явно показывается как `SYSTEM_DEFAULT`.

## 4. Fallback

Порядок только такой:

1. primary;
2. fallback, если `fallbackEnabled`;
3. budget fallback, если `budgetFallbackEnabled` и режим не `QUALITY`;
4. остановка с ошибкой.

Правила:

- fallback не выбирается «на всякий случай»;
- `QUALITY` по умолчанию запрещает budget fallback;
- `FAST` использует budget model только для разрешённых taskType: research, strategy, `FACT_CHECK`, `SEO_REVIEW`;
- каждое переключение пишется в `AuditLog`, `Job.routingSnapshotJson`, `Job.fallbackReason` и `ModelUsageEvent`;
- `Job` хранит `requestedModelId`, `actualResponseModel`, `modelAttempt` и `fallbackReason`;
- если `actualResponseModel` не совпадает с requested, выставляется `MODEL_MISMATCH`; вызов не считается успешным без явной политики.

## 5. Reviewer separation

`requireDifferentReviewer` требует, чтобы reviewer был другой моделью.

Применяется минимум для:

- `ARTICLE_WRITING` → `CONTENT_CRITIC`;
- `ARTICLE_WRITING` → `FINAL_EDITING`;
- benchmark writer → benchmark critic.

Если reviewer не настроен:

- модель не подменяется скрытно;
- маршрут получает `waitingFor=MODEL_REVIEWER_REQUIRED`;
- проблема показывается в `/settings/models` и Operator Inbox;
- Job переводится в `waiting-user`.

Для fact-check разделение настраивается через `requireDifferentReviewer` роли `EDITOR_MODEL`.

## 6. Environments

`ModelRoleConfiguration` и `ModelAgentOverride` уникальны по `(projectId, environment, role|agentId)`.

- Изменение TEST не меняет STAGING или PRODUCTION.
- Изменение PRODUCTION требует точную фразу:

```
APPLY MODEL ROUTING: <projectId>:PRODUCTION
```

- Без точной фразы mutation отклоняется с `PRODUCTION_CONFIRMATION_REQUIRED`.
- В TEST дополнительное подтверждение не требуется, но изменение журналируется.

## 7. Веб-интерфейс

Страница: `/settings/models`.

Вкладки:

1. **Роли** — семь карточек: primary, fallback, budget fallback, reviewer, reasoning mode, лимиты, статус, последний успешный вызов, actual model, latency, ошибки, расход за 30 дней. Действия: изменить, проверить подключение, предпросмотр, smoke-test.
2. **Агенты** — все `.opencode/agents`: роль, effective model, источник, override, reviewer, последний вызов, статус. Действия: задать роль, override, reviewer override, удалить override, проверить.
3. **Модели** — все `ModelConfiguration`: provider, modelId, actual, capabilities, secret env name, последняя проверка. Действия: создать, изменить, выключить, проверить, клонировать, удалить.
4. **Диагностика** — минимальные реальные запросы к назначенным моделям, PASS/WARN/FAIL/UNKNOWN.
5. **Routing Preview** — симуляция без model call; отдельная кнопка выполняет ровно один минимальный вызов.
6. **Использование** — `ModelUsageEvent` за 30 дней: calls, errors, tokens, cost (только если provider вернул), latency, fallback, mismatch.
7. **История изменений** — before/after, environment, пользователь, причина, rollback.

Подраздел «Модели и маршрутизация» есть и на `/settings`.

## 8. Агенты и синхронизация

Список агентов читается из `.opencode/agents/` при каждом запросе.

- Новый файл агента появляется как `UNASSIGNED`, если для него нет понятного правила.
- `suggestedRole` может быть вычислена по metadata, но пользователь подтверждает назначение.
- Запись БД не создаёт агента.
- Если файл агента удалён, история и override сохраняются, агент получает `MISSING`, новые вызовы через него отключаются.
- Override можно удалить; агент снова наследует модель роли.

## 9. Статусы

- `CONFIGURED` — primary настроен, обязательные параметры роли заполнены.
- `PARTIALLY_CONFIGURED` — primary есть, но fallback/reviewer или диагностика неполные.
- `NOT_CONFIGURED` — роль выключена или primary отсутствует.
- `CONNECTION_FAILED` — последняя диагностика FAIL без расхождения модели.
- `MODEL_MISMATCH` — requested и actual разошлись.
- `MANUAL_SELECTION_REQUIRED` — CODING_MODEL.

## 10. Диагностика

Endpoint: `POST /api/settings/models/diagnostics`.

Проверяется:

- connection и HTTP status;
- configured modelId;
- actual response model из `x-zen-model` (поле `model` в теле не является доказательством);
- незаявленный fallback;
- русский язык;
- structured output;
- token usage;
- latency;
- finish reason;
- error.

Результат сохраняется в `ModelDiagnosticRun`, `ModelUsageEvent`, `AuditLog` и обновляет `ModelConfiguration.last*`. Диагностика не меняет routing.

`heuristic` и `mock` провайдеры не делают сетевой запрос. Mock E2E не считается реальной диагностикой моделей.

## 11. Routing Preview

Preview:

- выбирает environment, agent, taskType, режим FAST/BALANCED/QUALITY;
- может искусственно пометить primary как unavailable;
- показывает override, роль, primary, reviewer, fallback, budget fallback, effective model, порядок fallback, причины и лимиты;
- не вызывает модель.

`POST /api/settings/models/routing-preview/execute` выполняет ровно один минимальный вызов и не меняет routing.

## 12. Job snapshot

При создании Job сохраняется `routingSnapshotJson`:

- role;
- agent;
- requested model;
- fallback chain;
- parameters;
- environment;
- role version;
- waitingFor.

Последующее изменение настроек не меняет уже запущенный Job.

## 13. История и rollback

`ModelRoutingHistory` хранит:

- кто и когда;
- environment;
- роль или агент;
- before/after;
- причину;
- версию;
- benchmark/smoke evidence, если передано.

Rollback:

- создаёт новую версию настроек;
- не удаляет историю;
- не влияет на завершённые Job;
- в PRODUCTION требует точную confirmation phrase.

Rollback доступен для `ModelRoleConfiguration` и `ModelAgentOverride`. Версия без previous state не откатывается, чтобы не удалять сущность неявно.

## 14. Секреты

В БД хранится только `apiKeyEnv` — имя переменной. API и UI показывают:

- имя переменной;
- установлен ли секрет;
- дату последней проверки.

Значение секрета не возвращается API и не рендерится в UI.

## 15. CODING_MODEL

Веб-приложение не переключает активную coding-модель OpenCode автоматически.

- Статус: `MANUAL_SELECTION_REQUIRED`.
- UI показывает точную инструкцию: `/models` в OpenCode.
- Кандидаты: GLM-5.3, Step 5 Preview, DeepSeek V4 Pro, Kimi K3.1 Pro.
- Это рекомендация, а не автоматическое назначение.

## 16. Связь с Model Arena и Benchmark

- `/models/arena` показывает `ModelRoutingRule` и evidence.
- `/settings/models` управляет ролями, override и диагностикой.
- Ground Truth Benchmark использует те же `ModelConfiguration`.
- Результаты `TOPIC_DISCOVERY`, `CONTENT_CRITIC`, `CODING_AGENT` хранятся отдельно; единый рейтинг моделей не строится.

### TOPIC_DISCOVERY evidence

- primary: **Qwen4 Max**;
- status: `ACTIVE_USER_APPROVED`;
- Variant A, 38/40, средняя 4.75;
- слепое сравнение, один input package;
- evidence: `docs/topic-discovery/smoke-test-result.md`;
- packageHash: `a7c1110cd7178eac5c602dc629a54ce04d81a5f5300fe6b99deebbe29a3bd509`.

Это не универсальное доказательство превосходства Qwen4 Max. Для `COMPETITOR_ANALYSIS`, `CONTENT_GAP`, `DIRECTION_PLANNING` и других задач STRATEGY_MODEL действует общая primary роли, а UI показывает `NO TASK-SPECIFIC EVIDENCE`.

## 17. API

| Метод | Маршрут |
| --- | --- |
| `GET` | `/api/settings/models` |
| `GET` | `/api/settings/model-roles` |
| `PUT` | `/api/settings/model-roles/:role` |
| `GET` | `/api/settings/model-agents` |
| `PUT` | `/api/settings/model-agents/:agentId` |
| `DELETE` | `/api/settings/model-agents/:agentId/override` |
| `POST` | `/api/settings/models/diagnostics` |
| `POST` | `/api/settings/models/routing-preview` |
| `POST` | `/api/settings/models/routing-preview/execute` |
| `GET` | `/api/settings/models/history` |
| `POST` | `/api/settings/models/history/:versionId/rollback` |

Все mutating endpoints:

- проверяют environment;
- проверяют version/expectedStatus;
- валидируются Zod;
- журналируются;
- не раскрывают секреты.

## 18. OpenCode command

`.opencode/commands/model-routing.md`:

```text
/model-routing list
/model-routing role STRATEGY_MODEL
/model-routing diagnostics
/model-routing preview content-strategist TOPIC_DISCOVERY
/model-routing history
/model-routing rollback <version-id>
```

CLI: `node scripts/model-routing-api.mjs <command>`. Команда не обходит web-настройки и PRODUCTION confirmation.

## 19. Стартовые TEST-настройки (не применены)

Ожидают `waiting-user: MODEL_ROUTING_INITIAL_SETUP`.

| Роль | Primary | Fallback | Budget | Reviewer | Статус |
| --- | --- | --- | --- | --- | --- |
| `RESEARCH_MODEL` | DeepSeek Flash | GPT-6 Luna | — | — | предложение |
| `STRATEGY_MODEL` | Qwen4 Max | GPT-6 Luna | DeepSeek Flash | GLM-5.3 | предложение; `TOPIC_DISCOVERY` evidence |
| `WRITER_MODEL` | не назначено | — | — | — | `NOT_CONFIGURED_UNTIL_BENCHMARK`; кандидаты Qwen4 Max, Kimi K3.1 Pro, GPT-6 Luna, GLM-5.3 |
| `CRITIC_MODEL` | не назначено | — | — | — | `NOT_CONFIGURED_UNTIL_GROUND_TRUTH_BENCHMARK`; кандидаты Content Critic Rules, Qwen4 Max, Kimi K3.1 Pro, GLM-5.3 |
| `EDITOR_MODEL` | не назначено | — | — | — | `NOT_CONFIGURED_UNTIL_BENCHMARK`; кандидаты GPT-6 Luna, Qwen4 Max, GLM-5.3 |
| `VISUAL_MODEL` | не назначено | — | — | — | `NOT_CONFIGURED` |
| `CODING_MODEL` | вручную | — | — | — | `MANUAL_SELECTION_REQUIRED`; кандидаты GLM-5.3, Step 5 Preview, DeepSeek V4 Pro, Kimi K3.1 Pro |

`SYSTEM_SERVICE` не входит в таблицу primary/fallback: `modelRequired=false`, publisher не получает модель. Настройки не применяются автоматически и не меняют PRODUCTION.

## 20. Проверка

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e:model-routing
```

E2E использует mock provider и проверяет: семь основных, две служебные модельные и одну техническую роль, наследование, override, fallback, mismatch, TEST/PRODUCTION, reviewer separation, waiting-user, preview, snapshot, history, rollback и cleanup. Mock E2E не является реальной диагностикой моделей и не выполняет реальные model calls.

## 21. PREFERENCE_MODEL

Служебная роль `PREFERENCE_MODEL`. В интерфейсе показывается как:

```text
Основные роли: 7
Служебные модельные роли: PREFERENCE_MODEL, TOKEN_OPTIMIZER_MODEL; техническая: SYSTEM_SERVICE
```

Назначение:

- анализ `HumanPreferenceEvent`;
- сравнение выбранных и отклонённых вариантов;
- `PreferenceHypothesis`;
- подготовка версий `PreferenceProfile`;
- объяснение предложенных изменений.

Поля: primary, fallback, reasoning, maxOutputTokens, batchSize, minimumEvidence, autoAnalysisEnabled, humanApprovalRequired. По умолчанию `humanApprovalRequired=true`, модель не назначается автоматически и роль имеет `NOT_CONFIGURED`.

PREFERENCE_MODEL не заменяет семь рабочих ролей и не влияет на `TOPIC_DISCOVERY` routing. Профиль утверждается человеком; PRODUCTION требует `APPROVE PREFERENCE PROFILE: <profileId>:<version>`.

Подробно: [`docs/preference-learning.md`](preference-learning.md).

## 22. TOKEN_OPTIMIZER_MODEL

Служебная модельная роль оптимизации контекста и токенов. В интерфейсе — вторая служебная модельная роль после `PREFERENCE_MODEL`; `SYSTEM_SERVICE` показана отдельно как техническая роль.

Поля: primary, fallback, reasoning, maxOutputTokens, timeoutSeconds, batchSize, minimumCallsForAnalysis, minimumTokensForAnalysis, qualityTolerance, autoAnalysisEnabled, humanApprovalRequired, optimizationEnvironment, excludedTaskTypes.

По умолчанию `NOT_CONFIGURED`, `humanApprovalRequired=true`. Роль не заменяет рабочие роли, не меняет routing автоматически и не ухудшает качество без подтверждения.

Подробно: [`docs/token-efficiency.md`](token-efficiency.md).

## 23. SYSTEM_SERVICE

Служебная роль для технических сервисов. В интерфейсе:

```text
Основные роли: 7
Служебные модельные роли: PREFERENCE_MODEL, TOKEN_OPTIMIZER_MODEL; техническая: SYSTEM_SERVICE
```

- `modelRequired = false`;
- `MODEL_ROLE_MODEL_REQUIRED.SYSTEM_SERVICE = false`;
- `MODEL_ROLE_AGENTS.SYSTEM_SERVICE = ["publisher"]`;
- статус `SERVICE_ONLY`;
- модель не выбирается через role primary / project default / system default;
- CMS-мутации выполняет код приложения после Publication Readiness;
- LLM допускается только через отдельный taskType `PUBLICATION_METADATA_PREPARATION`, который относится к `WRITER_MODEL`;
- publisher не имеет browser, shell и прямого CMS API.

SYSTEM_SERVICE не заменяет семь основных ролей и не участвует в reviewer separation.
