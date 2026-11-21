---
name: token-efficiency
description: Наблюдение и оптимизация токенов без ухудшения качества — traces, context manifests, cache, recommendations, budgets и A/B experiments
---

# Token Efficiency

## 1. Принцип

Не оптимизируй вслепую. Любая рекомендация учитывает качество, completeness, findings, human evaluation, повторные запуски, latency, стоимость и риск потери evidence.

Приоритет: safety → достоверность → обязательный контекст → качество → экономия.

## 2. Телеметрия

`ModelCallTrace` хранит usage, cache evidence, cost, latency, retry, requested/actual model, context hashes и версии. `ContextManifest` объясняет каждый блок: тип, источник, обязательность, токены, причину включения, hash и cacheable.

Если provider не вернул поле — `null` и `UNKNOWN`, не `0`.

Разделяй:

- list cost;
- provider-reported cost;
- Go allowance / подписку;
- реальные денежные расходы.

## 3. Cache

- Cache hit только при provider evidence (cached tokens / cache hit).
- Cache miss причину показывай явно.
- Exact response cache учитывает taskType, prompt/context hashes, model, parameters, tool schema, preference profile version, article version, sources и freshness.
- Wordstat, SERP, публикации, истёкшая freshness, regenerate и изменившиеся источники не используют старый response cache.

## 4. Стратегии

`USE_CACHE`, `STABILIZE_PREFIX`, `REMOVE_EXACT_DUPLICATE`, `SELECT_PASSAGES`, `SUMMARIZE_OPTIONAL_CONTEXT`, `REDUCE_OUTPUT_SCHEMA`, `LOWER_REASONING`, `CHANGE_MODEL`, `BATCH_CALLS`, `EARLY_EXIT`, `LIMIT_HISTORY`, `NO_CHANGE`.

Не применяй автоматически. `CHANGE_MODEL` требует benchmark evidence по тому же taskType и `INSUFFICIENT_DATA` при нехватке данных.

## 5. Quality gates

A/B меняет один фактор. Пройдено только если:

- required context сохранён;
- completeness не ниже baseline;
- evidence coverage не ниже baseline;
- нет новых HIGH/CRITICAL;
- human score в пределах tolerance;
- есть измеримая экономия;
- sample size достаточный.

Иначе `TEST_FAILED` или `INSUFFICIENT_DATA`.

## 6. Budgets

Проверяй budget до следующего вызова. Действия: WARN, REQUIRE_APPROVAL, PAUSE, BLOCK. Не блокируй уже завершённую критическую операцию и не связывай публикацию с токен-бюджетом после выполненной проверки.

## 7. Ограничения

- Не удаляй safety, evidence, expert data, provenance, output schema.
- Не отменяй fact-check и не понижай severity.
- Не меняй PreferenceProfile, routing и production settings.
- Не записывай полный prompt в AuditLog.
- Любая применённая оптимизация должна иметь rollback.
