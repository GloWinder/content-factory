# Token Efficiency Implementation Report

Дата: 2026-11-21
Scope: наблюдение и оптимизация потребления токенов без ухудшения качества.

## 1. Модели и миграции

Миграции:

- `20261121105257_token_efficiency`;
- `20261121110841_model_call_trace_cache_key_index`.

Добавлены:

- `ModelCallTrace`;
- `ContextManifest`;
- `ContextPackage`;
- `TokenOptimizationRecommendation`;
- `TokenOptimizationExperiment`;
- `TokenBudget`;
- `TokenEfficiencyAnalysisRun`.

Расширены:

- `ModelRoleConfiguration`: `minimumCallsForAnalysis`, `minimumTokensForAnalysis`, `qualityTolerance`, `optimizationEnvironment`, `excludedTaskTypes`.
- `Job`: `contextPackageId`, `contextPackageVersion`.

## 2. Телеметрия

`ModelCallTrace` сохраняет requested/actual model, fallback, context package/version, prompt/static/dynamic hashes, cache key/hash, cache evidence, input/cached/output/reasoning/total tokens, estimated/provider/list/Go allowance cost, billing source, latency, retries, status, finish reason, quality evaluation, preference profile version, article/source versions и freshness.

Если provider не вернул поле — `null`, в UI — `UNKNOWN`. `UNKNOWN` не приравнивается к нулю.

Интегрировано в:

- `runAssignedModelDiagnostics` — диагностические вызовы;
- `generateWriterArena` — реальные writer calls;
- `runBenchmarkCriticArena` — реальные critic calls.

Benchmark traces создаются только для реальных provider calls; mock fixtures не считаются model calls.

## 3. ContextManifest

Manifest создаётся для system/agent/topic/article/output/source/critic и других блоков. Хранит тип, источник, версию, token estimate, required, selected/omitted reason, relevance, content hash, order, cacheable.

## 4. ContextPackage

Версионированный package с environment, taskType, agentId, modelRole, staticPrefix, dynamicContext, requiredItems, optionalItems, tokenBudget, outputBudget, qualityPolicy, cachePolicy.

Статусы: DRAFT, PROPOSED, APPROVED_TEST, APPROVED_STAGING, APPROVED_PRODUCTION, SUPERSEDED, REJECTED.

PRODUCTION approval требует `APPLY TOKEN OPTIMIZATION: <packageId>`, rollback — `ROLLBACK TOKEN OPTIMIZATION: <packageId>`.

## 5. Агент и skill

- `.opencode/agents/token-efficiency-analyst.md` — **Оптимизатор контекста и токенов**.
- `.opencode/skills/token-efficiency/SKILL.md`.
- `.opencode/commands/token-efficiency.md`.
- `scripts/token-efficiency-api.mjs`.

Ответственность не добавлена `content-director`, `preference-learning-analyst`, `performance-analyst`, `content-critic`.

## 6. TOKEN_OPTIMIZER_MODEL

Служебная роль. UI: 7 основных + 2 служебные (`PREFERENCE_MODEL`, `TOKEN_OPTIMIZER_MODEL`). Поля: primary, fallback, reasoning, maxOutputTokens, timeoutSeconds, batchSize, minimumCallsForAnalysis, minimumTokensForAnalysis, qualityTolerance, autoAnalysisEnabled, humanApprovalRequired, optimizationEnvironment, excludedTaskTypes.

По умолчанию `NOT_CONFIGURED`, `humanApprovalRequired=true`.

## 7. UI

`/token-efficiency` — 10 вкладок:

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

Показаны UNKNOWN, раздельные стоимости, p50/p95, cache evidence, largest calls, repeated prompt hashes, ContextManifest trace detail, agent/role breakdown, recommendations, A/B gates, budgets и audit.

`/settings/models` показывает `TOKEN_OPTIMIZER_MODEL` в служебных ролях.

## 8. API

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

Mutating endpoints валидируются Zod, проверяют version/status/environment, журналируются и не раскрывают секреты.

## 9. Cache

`buildResponseCacheKey` учитывает taskType, prompt/static/dynamic hashes, model, parameters, tool/output schema versions, preference profile version, article version, source version.

`isResponseCacheEligible` исключает Wordstat, SERP, публикации, regenerate, истёкшую freshness, изменённые источники и ArticleVersion.

Cache hit сохраняется только при provider evidence. При отсутствии evidence — UNKNOWN.

## 10. Recommendations

Типы: USE_CACHE, STABILIZE_PREFIX, REMOVE_EXACT_DUPLICATE, SELECT_PASSAGES, SUMMARIZE_OPTIONAL_CONTEXT, REDUCE_OUTPUT_SCHEMA, LOWER_REASONING, CHANGE_MODEL, BATCH_CALLS, EARLY_EXIT, LIMIT_HISTORY, NO_CHANGE.

Анализ создаёт `PROPOSED` рекомендации и Inbox item. Автоматически не применяет. `CHANGE_MODEL` без benchmark evidence по тому же taskType не предлагается как доказанный выбор.

## 11. A/B experiments

`TokenOptimizationExperiment` хранит baseline/optimized, factorChanged, sampleSize, metrics, quality gates и verdict.

Проверяются:

- required context preserved;
- completeness;
- evidence coverage;
- новые HIGH/CRITICAL;
- human score с tolerance;
- измеримая экономия;
- sample size.

При малой выборке — `INSUFFICIENT_DATA`; при regression — `TEST_FAILED`.

## 12. Budgets

Scope: global/project/environment/role/agent/taskType/model/job.
Period: day/week/month.
Limit: call count, input/output/total tokens, list/provider cost.
Actions: WARN, REQUIRE_APPROVAL, PAUSE, BLOCK.

`evaluateTokenBudgets` вычисляет usage до следующего вызова и возвращает худший статус. Уже выполненные calls не отменяются.

## 13. Audit и rollback

AuditLog: анализ, период, выборка, рекомендации, A/B, фактическая экономия, regression, rollback, budget и ContextPackage изменения. Полные prompts не пишутся; только hashes и ссылки на traces.

Rollback ContextPackage создаёт новую версию. Rollback recommendation переводит статус в `ROLLED_BACK`. Завершённые Job не меняются.

## 14. Тесты

- `tests/token-efficiency.test.ts` — cache key/invalidation, UNKNOWN, static prefix, required items, A/B gates.
- `tests/token-efficiency.integration.test.ts` — traces/manifests, cache evidence, analysis, recommendations, experiments, context package/version, budget, environments, cleanup, audit.
- `scripts/e2e-token-efficiency.ts` — 22 шага, mock calls, recommendations, A/B pass/fail, cache invalidation, budget WARN/BLOCK, Inbox, rollback, cleanup.

## 15. Результаты проверок

| Проверка | Результат |
| --- | --- |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| `npm test` | PASS — 27 files, 215 tests |
| `npm run build` | PASS |
| `npm run test:e2e:safe` | PASS |
| `npm run test:e2e:model-routing` | PASS |
| `npm run test:e2e:preferences` | PASS |
| `npm run test:e2e:token-efficiency` | PASS |

## 16. Текущее состояние

В проекте нет реальных traced model calls:

- ModelCallTrace: 0;
- ContextManifest: 0;
- recommendations: 0;
- experiments: 0;
- budgets: 0;
- ContextPackage: 0;
- TOKEN_OPTIMIZER_MODEL: NOT_CONFIGURED;
- PRODUCTION recommendations: 0;
- публикаций: 0.

Создан только диагностический initial review Job:

```text
waitingFor = TOKEN_EFFICIENCY_INITIAL_REVIEW
```

Синтетические метрики не использовались как доказательство экономии.

## 17. Ограничения

- Реальные calls отсутствуют; доказательной экономии нет.
- Mock E2E не является доказательством реальной экономии.
- Exact response cache не выполняет фактический возврат сохранённого ответа; реализованы cache key, eligibility и invalidation. Для реального response reuse нужен защищённый response store.
- Бюджеты проверяются сервисом/API; не все legacy call paths instrumented перед вызовом.
- CHANGE_MODEL не предлагается без benchmark evidence.
- Автоматический scheduler не создавался.
- TTFT сохраняется, если provider его вернул; иначе UNKNOWN.
- Prompt caching зависит от provider; без cache evidence benefit не заявляется.

## 18. Что требует ручной проверки

1. Открыть `/token-efficiency` в TEST.
2. Убедиться, что показан INSUFFICIENT_DATA и initial review.
3. Назначить `TOKEN_OPTIMIZER_MODEL` вручную, если нужен LLM-анализ; по умолчанию NOT_CONFIGURED.
4. После появления реальных calls запустить анализ.
5. Проверить recommendations и принять только безопасную для теста.
6. Заполнить BASELINE/OPTIMIZED и проверить quality gates.
7. Не утверждать PRODUCTION без `APPLY TOKEN OPTIMIZATION: <id>`.
8. Не менять Content Critic thresholds, PreferenceProfile, Model Routing и production settings.
