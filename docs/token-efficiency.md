# Token Efficiency: наблюдение и оптимизация без ухудшения качества

## 1. Назначение

Контур отвечает только за:

- стоимость;
- токены;
- latency;
- размер контекста;
- повторное использование контекста;
- эффективность model routing;
- влияние оптимизации на качество.

Ответственность не добавлена `content-director`, `preference-learning-analyst`, `performance-analyst` или `content-critic`.

Приоритет:

1. безопасность;
2. достоверность;
3. полнота обязательного контекста;
4. качество результата;
5. экономия токенов.

Оптимизация не считается успешной, если расход снизился, а качество вышло за допустимый порог.

## 2. Агент и роль

Агент: `token-efficiency-analyst` — **Оптимизатор контекста и токенов**.

Служебная роль: `TOKEN_OPTIMIZER_MODEL`.

В интерфейсе:

```text
Основные роли: 7
Служебные модельные роли: PREFERENCE_MODEL, TOKEN_OPTIMIZER_MODEL; техническая: SYSTEM_SERVICE
```

Настройки роли: primary, fallback, reasoning mode, maxOutputTokens, timeoutSeconds, batchSize, minimumCallsForAnalysis, minimumTokensForAnalysis, qualityTolerance, autoAnalysisEnabled, humanApprovalRequired, optimizationEnvironment, excludedTaskTypes.

По умолчанию `humanApprovalRequired=true`; модель не назначается автоматически, статус `NOT_CONFIGURED`.

## 3. Телеметрия

`ModelCallTrace` хранит:

- project/environment/testRun/job/agent/task/role;
- requested/actual model, fallback;
- context package/version, prompt/static/dynamic hashes;
- response cache key/hash, cache eligible/reported/hit;
- input/cached/output/reasoning/total tokens;
- estimated/provider/list/Go allowance cost и billing source;
- latency, TTFT, retries, status, finish reason;
- quality evaluation id, preference profile version, article version, source version, freshness.

Если provider не вернул значение — `null` и `UNKNOWN`. `UNKNOWN` не превращается в `0`.

Стоимость показывается раздельно:

- list cost;
- provider-reported cost;
- Go allowance / подписка;
- estimated cost.

## 4. ContextManifest

Для каждого блока сохраняется:

- тип (`SYSTEM_INSTRUCTION`, `AGENT_INSTRUCTION`, `SKILL_INSTRUCTION`, `PROJECT_CONTEXT`, `PREFERENCE_CONTEXT`, `TOPIC_CONTEXT`, `BRIEF`, `ARTICLE`, `ARTICLE_VERSION`, `SOURCE`, `COMPETITOR`, `SERP`, `WORDSTAT`, `EXPERT_DATA`, `CRITIC_FINDING`, `EDITORIAL_POLICY`, `TOOL_SCHEMA`, `OUTPUT_SCHEMA`, `EXAMPLE`, `COUNTEREXAMPLE`, `CONVERSATION_HISTORY`, `OTHER`);
- source entity и версия;
- token estimate;
- required;
- selected/omitted reason;
- relevance score;
- content hash;
- order index;
- cacheable.

Manifest объясняет, почему блок включён, обязателен ли он, можно ли его кэшировать и чем подтверждена релевантность.

## 5. ContextPackage

Версионированный package: project/environment, taskType, agentId, modelRole, version, status, staticPrefix, dynamicContext, requiredItems, optionalItems, tokenBudget, outputBudget, qualityPolicy, cachePolicy, approved/superseded.

Статусы: `DRAFT`, `PROPOSED`, `APPROVED_TEST`, `APPROVED_STAGING`, `APPROVED_PRODUCTION`, `SUPERSEDED`, `REJECTED`.

PRODUCTION не меняется автоматически. Для утверждения в PRODUCTION:

```text
APPLY TOKEN OPTIMIZATION: <recommendationId или packageId>
```

Rollback:

```text
ROLLBACK TOKEN OPTIMIZATION: <recommendationId или packageId>
```

Rollback создаёт новую версию, не удаляет историю и не меняет завершённые Job.

## 6. Порядок контекста

1. Стабильные системные инструкции.
2. Стабильные инструкции агента.
3. Стабильные tool schemas.
4. Стабильные output schemas.
5. Редакционная политика.
6. Утверждённый preference profile.
7. Динамический task context.
8. Текущий пользовательский запрос.

Неизменные блоки не переставляются без причины: это повышает prompt-cache reuse.

Cache benefit не заявляется, если provider не сообщил cached tokens/cache hit.

## 7. Стратегии

- `USE_CACHE` — exact response cache.
- `STABILIZE_PREFIX` — одинаковый стабильный префикс.
- `REMOVE_EXACT_DUPLICATE` — только точные/подтверждённые дубликаты.
- `SELECT_PASSAGES` — релевантные passages вместо полного документа.
- `SUMMARIZE_OPTIONAL_CONTEXT` — summary только со ссылками на источники.
- `REDUCE_OUTPUT_SCHEMA` — только реально используемые поля.
- `LOWER_REASONING` — минимально достаточный reasoning.
- `CHANGE_MODEL` — только с benchmark evidence по тому же taskType.
- `BATCH_CALLS` — совместимые запросы без потери изоляции.
- `EARLY_EXIT` — остановка до model call при неготовых обязательных входах.
- `LIMIT_HISTORY` — ограничение истории.
- `NO_CHANGE` — безопасной экономии не найдено.

Рекомендации не применяются автоматически.

## 8. Запрещённые оптимизации

Не удалять автоматически:

- safety instructions;
- environment restrictions;
- publication confirmation;
- expectedStatus;
- evidence requirements;
- output schema;
- обязательные источники;
- expert data;
- legal/compliance restrictions;
- product limitations;
- Critic Ground Truth isolation;
- blind review isolation;
- reviewer separation;
- user-approved preferences;
- provenance.

Не сокращать статью, если нужен полный анализ. Не заменять источники summary в fact-check. Не менять reasoning/модель в обход routing.

## 9. Response cache

Ключ учитывает taskType, promptHash, staticPrefixHash, dynamicContextHash, modelId, parametersHash, tool/output schema versions, preferenceProfileVersion, articleVersionId, sourceVersionHash.

Не использовать response cache для:

- Wordstat;
- SERP;
- публикаций;
- актуальных данных;
- истёкшей freshness;
- regenerate;
- изменившейся ArticleVersion;
- изменившихся источников;
- задач со случайным разнообразием.

Изменение PreferenceProfile или ArticleVersion инвалидирует cache key.

## 10. Quality gates

A/B: `BASELINE` vs `OPTIMIZED`, один изменённый фактор.

Пройдено только если:

- required context сохранён;
- completeness не ниже baseline;
- evidence coverage не ниже baseline;
- нет новых CRITICAL/HIGH;
- human score в пределах `qualityTolerance`;
- есть измеримая экономия;
- sample size достаточный.

Иначе `TEST_FAILED` или `INSUFFICIENT_DATA`.

## 11. Связи

- `preference-learning-analyst` оценивает предпочтения; token optimizer не объявляет качество сам.
- `content-critic` проверяет потерю смысла/evidence; token optimizer не понижает severity и не закрывает findings.
- Model routing меняется только отдельным решением с benchmark evidence.
- `performance-analyst` отвечает за опубликованный контент, не за токены.

## 12. UI

`/token-efficiency`:

1. Overview.
2. Calls.
3. Context.
4. Agents.
5. Roles.
6. Cache.
7. Recommendations.
8. Experiments.
9. Budgets.
10. History.

Overview: calls, input/cached/output/reasoning/total tokens, list/provider/Go cost, p50/p95, retry rate, cache usage, breakdown by role/agent/task/model/environment, largest calls, repeated prompt hashes, recommendations, verified savings.

Agent view: calls, average input/output, reasoning, cached, cost, latency, retries, context items, repeated context, рекомендации, trace detail.

Role view: 7 основных + 2 служебные модельные (PREFERENCE_MODEL, TOKEN_OPTIMIZER_MODEL) + 1 техническая (SYSTEM_SERVICE), assigned model, calls, tokens, cost, cache, quality, fallback rate, recommendations, approved context package.

## 13. Budgets

Scope: global/project/environment/role/agent/taskType/model/job.

Period: day/week/month.

Limit: call count, input/output/total tokens, list/provider cost.

Actions: `WARN`, `REQUIRE_APPROVAL`, `PAUSE`, `BLOCK`.

Проверка выполняется до следующего вызова. Уже выполненный model call и завершённая критическая операция не отменяются. Публикация не зависит от токен-бюджета после выполненной проверки.

## 14. Operator Inbox

Используется существующий Inbox. `waitingFor`:

- `TOKEN_BUDGET_WARNING`;
- `TOKEN_BUDGET_EXCEEDED`;
- `TOKEN_OPTIMIZATION_REVIEW`;
- `TOKEN_EXPERIMENT_REVIEW`;
- `TOKEN_QUALITY_REGRESSION`;
- `TOKEN_CACHE_MISS_SPIKE`;
- `TOKEN_ROUTING_RECOMMENDATION`;
- `TOKEN_EFFICIENCY_INITIAL_REVIEW`.

## 15. Анализ

Job: `token-efficiency-analysis`.

Запуск:

- вручную;
- после минимального числа calls/токенов;
- после benchmark/Model Arena;
- после изменения PreferenceProfile или Model Routing;
- по расписанию, если scheduler существует.

После каждого вызова анализ не запускается.

Результат: метрики, anomalies, recommendations, proposed experiments, Inbox item.

## 16. API

- `GET /api/token-efficiency/overview`
- `GET /api/token-efficiency/calls`
- `GET /api/token-efficiency/calls/:id`
- `GET /api/token-efficiency/agents`
- `GET /api/token-efficiency/roles`
- `GET /api/token-efficiency/cache`
- `GET /api/token-efficiency/recommendations`
- `POST /api/token-efficiency/analyze`
- `POST /api/token-efficiency/recommendations/:id/accept-test`
- `POST /api/token-efficiency/recommendations/:id/reject`
- `POST /api/token-efficiency/experiments`
- `GET /api/token-efficiency/experiments/:id`
- `POST /api/token-efficiency/experiments/:id/approve`
- `GET /api/token-efficiency/budgets`
- `PUT /api/token-efficiency/budgets/:id`
- `GET /api/token-efficiency/history`

Mutating endpoints используют version/expectedStatus, AuditLog, environment и не раскрывают секреты.

## 17. Аудит и rollback

AuditLog хранит начало анализа, период, выборку, рекомендацию, A/B, фактическую экономию, regression, rollback, budget и ContextPackage изменения. Полный prompt в AuditLog не пишется — только hashes и ссылки на traces.

Rollback ContextPackage создаёт новую версию. Rollback рекомендации возвращает статус `ROLLED_BACK`; завершённые Job не меняются.

## 18. Ограничения

- Cache hit показывается только при provider evidence.
- Mock E2E не является доказательством реальной экономии.
- CHANGE_MODEL без benchmark evidence даёт `INSUFFICIENT_DATA`.
- Автоматический scheduler не создавался.
- Бюджеты проверяются сервисом до вызова; вызовы вне traced path не блокируются.
- Реальные traces начинают накапливаться после включения телеметрии; исторические calls без usage не восстанавливаются.

## 19. Текущий статус

Реальных traced model calls в проекте пока нет. Поэтому:

- рекомендации не создавались;
- синтетические метрики не использовались;
- создан только диагностический обзор;
- `waitingFor = TOKEN_EFFICIENCY_INITIAL_REVIEW`;
- PRODUCTION не изменялся;
- публикаций нет.
