# Model Routing Implementation Report

Дата: 2026-11-21
Scope: расширение существующих `ModelConfiguration` и `ModelRoutingRule`, без параллельной системы моделей.

## 1. Модели и поля

Добавлены модели:

- `ModelRoleConfiguration` — семь ролей × environment, primary/fallback/budget/reviewer, лимиты, версия, статус.
- `ModelAgentOverride` — явный override агента с ролью, моделью, reviewer, причиной и версией.
- `ModelDiagnosticRun` — результат минимальной реальной проверки модели.
- `ModelRoutingHistory` — before/after, environment, роль/агент, причина, версия.
- `ModelUsageEvent` — calls, tokens, cost, latency, requested/actual model, fallback, mismatch.

Расширена `ModelConfiguration`:

- `notes`;
- `lastDiagnosticAt`, `lastDiagnosticStatus`, `lastActualResponseModel`, `lastLatencyMs`, `lastMaxContext`;
- `supportsReasoning`, `supportsTemperature`, `supportsStructuredOutput`;
- `lastError`, `contextMetadataJson`.

Расширен `Job`:

- `requestedModelId`;
- `actualResponseModel`;
- `fallbackReason`;
- `modelAttempt`;
- `routingSnapshotJson`.

## 2. Миграции

- `20261121093357_model_role_routing` — новые таблицы Model Routing.
- `20261121093706_model_routing_fields` — поля ModelConfiguration и Job.

## 3. Страницы

- `/settings/models` — семь вкладок: Роли, Агенты, Модели, Диагностика, Routing Preview, Использование, История изменений.
- `/settings` — подраздел «Модели и маршрутизация».
- Навигация: пункт «Модели».

Скриншоты:

- `docs/screenshots/22-model-routing-roles.png`
- `docs/screenshots/23-model-routing-agents.png`
- `docs/screenshots/24-model-routing-models.png`
- `docs/screenshots/25-model-routing-diagnostics.png`
- `docs/screenshots/26-model-routing-preview.png`
- `docs/screenshots/27-model-routing-history.png`

## 4. API

Добавлены:

- `GET /api/settings/models`;
- `GET /api/settings/model-roles`;
- `PUT /api/settings/model-roles/:role`;
- `GET /api/settings/model-agents`;
- `PUT /api/settings/model-agents/:agentId`;
- `DELETE /api/settings/model-agents/:agentId/override`;
- `POST /api/settings/models/diagnostics`;
- `POST /api/settings/models/routing-preview`;
- `POST /api/settings/models/routing-preview/execute`;
- `GET /api/settings/models/history`;
- `POST /api/settings/models/history/:versionId/rollback`.

Все mutating endpoints используют Zod, проверяют environment, version/expectedStatus, пишут AuditLog и ModelRoutingHistory, не возвращают секреты.

## 5. Семь ролей

`RESEARCH_MODEL`, `STRATEGY_MODEL`, `WRITER_MODEL`, `CRITIC_MODEL`, `EDITOR_MODEL`, `VISUAL_MODEL`, `CODING_MODEL`.

Связь taskType → роль задана в `TASK_TYPES_BY_ROLE`. Существующие taskType переиспользованы, дублирующий enum не создавался.

## 6. Наследование агентами

Порядок:

```
agent override
  → task-specific rule
  → role primary
  → project default
  → system default
```

Агент по умолчанию наследует primary роли. Список агентов читается из `.opencode/agents/`. Новый агент — `UNASSIGNED`; удалённый — `MISSING`, история сохраняется.

## 7. Override

`ModelAgentOverride` задаёт роль, модель или reviewer. Override имеет приоритет над ролью, версионируется, журналируется и удаляется отдельным действием. После удаления агент снова наследует роль.

## 8. Fallback

Порядок: primary → fallback → budget fallback → остановка с ошибкой.

- Fallback разрешён только `fallbackEnabled`.
- Budget fallback разрешён только `budgetFallbackEnabled`.
- `QUALITY` запрещает budget fallback по умолчанию.
- `FAST` использует budget только для research/strategy/fact-check/SEO taskType.
- Скрытый fallback отсутствует.
- `requestedModelId` и `actualResponseModel` сохраняются отдельно.
- `MODEL_MISMATCH` фиксируется в Job, JobLog и ModelUsageEvent.

## 9. Reviewer separation

`requireDifferentReviewer` запрещает primary == reviewer. При отсутствии reviewer маршрут получает `waitingFor=MODEL_REVIEWER_REQUIRED`; Job переводится в `waiting-user`, проблема видна в `/settings/models` и Inbox. Для fact-check разделение настраивается.

## 10. CODING_MODEL

Автоматическое переключение coding-модели OpenCode недоступно, поэтому:

- статус `MANUAL_SELECTION_REQUIRED`;
- UI показывает инструкцию `/models`;
- кандидаты: GLM-5.3, Step 5 Preview, DeepSeek V4 Pro, Kimi K3.1 Pro;
- веб-приложение не имитирует переключение.

## 11. Environments

`ModelRoleConfiguration` и `ModelAgentOverride` уникальны по `(projectId, environment, role|agentId)`. TEST, STAGING и PRODUCTION раздельны. Изменение TEST не меняет PRODUCTION.

PRODUCTION mutation требует точную фразу:

```
APPLY MODEL ROUTING: <projectId>:PRODUCTION
```

Без неё API/action возвращает `PRODUCTION_CONFIRMATION_REQUIRED`.

## 12. История и rollback

`ModelRoutingHistory` хранит before/after, environment, роль/агента, причину, версию и автора. Rollback:

- создаёт новую версию;
- не удаляет историю;
- не меняет завершённые Job;
- в PRODUCTION требует confirmation phrase;
- не откатывает версию без previous state, чтобы не удалять сущность неявно.

## 13. Тесты

Unit: `tests/model-routing.test.ts` — семь ролей, task mapping, capabilities, UNSUPPORTED, MODEL_MISMATCH, статусы, secrets, confirmation, environment, preview default.

Integration: `tests/model-routing.integration.test.ts` — наследование, override, удаление override, project/system default, fallback, reviewer separation, waiting-user, TEST/PRODUCTION, disabled primary, запрет удаления используемой модели, TOPIC_DISCOVERY scope, FAST/QUALITY, CODING manual, Job snapshot, mismatch AuditLog, history/rollback, agent discovery, TestRun cleanup.

E2E: `scripts/e2e-model-routing.ts` — mock provider, 21 шаг, 2 минимальных mock call, без publish.

## 14. Результаты проверок

| Проверка | Результат |
| --- | --- |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS, 0 warnings |
| `npm test` | PASS, 24 files, 181 tests |
| `npm run build` | PASS |
| `npm run test:e2e:safe` | PASS |
| `npm run test:e2e:critic` | PASS |
| `npm run test:e2e:critic-calibration` | PASS |
| `npm run test:e2e:critic-benchmark` | PASS после исправления E2E: role BOTH отключается вместе с WRITER |
| `npm run test:e2e:model-routing` | PASS |

Причина исправления benchmark E2E: Qwen4 Max, Kimi K3.1 Pro и GLM-5.3 получили роль `BOTH`, поэтому старый E2E, отключавший только `WRITER`, мог вызвать реальные модели. Теперь E2E отключает `WRITER` и `BOTH` и использует только mock writers.

## 15. Известные ограничения

- Реальная диагностика моделей в этой итерации не запускалась; E2E использует mock и не считается реальной диагностикой.
- `ModelDiagnosticRun` хранит сырой ответ провайдера; секреты туда не попадают, но ответ может содержать текст модели.
- История `ModelConfiguration` имеет environment `GLOBAL`; история ролей и override — TEST/STAGING/PRODUCTION.
- `ModelUsageEvent` начинает накапливать данные с этой итерации; прошлые benchmark-вызовы не backfilled.
- Нет фонового мониторинга лимитов: лимиты отображаются и входят в snapshot, но автоматическая остановка по месячному лимиту не реализована.
- API требует `CONTENT_FACTORY_API_TOKEN`; UI работает через server actions.
- CODING_MODEL не переключается автоматически.
- `ModelRoutingRule` остаётся task-specific; автоматическое создание правил из ролей не выполняется.

## 16. Что требует ручной настройки

1. Открыть `/settings/models` в TEST.
2. Подтвердить стартовые TEST-настройки из `docs/model-routing.md`, раздел 19.
3. Не менять PRODUCTION без отдельного подтверждения.
4. Для PRODUCTION ввести точную фразу `APPLY MODEL ROUTING: proj_pulse:PRODUCTION`.
5. Для CODING_MODEL выбрать модель вручную в OpenCode через `/models`.
6. Для реальной диагностики назначить модели ролям и нажать «Проверить все назначенные модели».

Текущее состояние: роли не созданы, override нет, диагностик и usage-событий нет, routing `TOPIC_DISCOVERY` остаётся `ACTIVE_USER_APPROVED` с primary Qwen4 Max. PRODUCTION не изменялся. Публикаций нет.

Ожидание пользователя:

```
MODEL_ROUTING_INITIAL_SETUP
```
