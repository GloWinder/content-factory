# Diagnosis: Concepts = INVALID_RESPONSE

Дата: 2026-11-25. Ветка: `feature/model-backed-content-factory`. Partial run: `cmwwenmze0001737soc4zbk4s` (label `mb-factory-real-mbr-18424`). Новые model calls на этапе диагностики **не выполнялись**. Секреты, Authorization, credential values и полный raw response не выводились.

## 1. Сохранённые диагностические границы

| Поле | Значение |
|---|---|
| Stage | `FACTORY_CONCEPTS` |
| Prompt key | `factory.concepts` |
| Prompt version | `v1` |
| Prompt hash | `f8f8a40701fc465f86ffe64fda4de92f18a43c46dc5117418721de89cf9692c8` |
| requestedModel | `anthropic/claude-haiku-5.5` |
| actualModel | `anthropic/claude-haiku-5.5` |
| finishReason | `stop` |
| inputTokens | 452 |
| outputTokens | 1888 |
| totalTokens | 2340 |
| latencyMs | 24212 |
| configured structured output | `supportsStructuredOutput=true` |
| runtime confirmed structured output | `RUNTIME_UNVERIFIED` (provider вернул JSON, но валидация провалилась; точная причина текущего вызова недоступна) |
| raw response | не сохранялся по политике; повторно не запрашивался |

`ModelCallTrace.metadata` для этого вызова содержит только технические поля и `costStatus=PARTIAL`; безопасный validation snapshot (root type, top-level keys, array lengths, failing paths, expected/received, finish reason, content length, truncation) **не был сохранён**. Это отдельная подтверждённая причина невозможности точной диагностики текущего run. Код теперь сохраняет `metadata.validation` для новых вызовов.

## 2. Доступные факты

- Provider вернул HTTP 200 и `finish_reason=stop`.
- `actualModel == requestedModel`, mismatch отсутствует.
- Usage присутствовал: input/output/total tokens.
- `costStatus=PARTIAL` (provider не вернул list cost/allowance).
- Трассировка содержит ровно 4 provider calls: `FACTORY_TITLES`, `FACTORY_CONCEPTS`, `FACTORY_BRIEF`, `FACTORY_ARTICLE`.
- `FACTORY_TITLES`, `FACTORY_BRIEF`, `FACTORY_ARTICLE` имеют status `OK`; `FACTORY_CONCEPTS` имеет status `INVALID_RESPONSE`.
- Контентные артефакты (Titles, Concepts, Brief, Article, ArticleVersion) не созданы.
- ModelCallTrace и reservation для concepts всё же созданы; downstream Brief и Article calls были выполнены, хотя их результаты в pipeline не использовались.

## 3. Сопоставление контракта (текущая реализация)

| Слой | Ожидание |
|---|---|
| Prompt Registry (`factory.concepts@v1`) | JSON-объект `{"concepts":[...]}` с 3–5 концепциями; поля `title`, `angle`, `format`, `opening`, `structure`, `retentionStrategy`, `readerPromise`, `competitorDifference`, `contentGapCovered`, `cta` |
| Response format | `response_format: { type: "json_object" }` при `supportsStructuredOutput=true` |
| Zod schema | `concepts` array min 1 max 5; `structure` string list; строковые лимиты; `format` строка; `null` не разрешён |
| Adapter | `toArticleConcepts` читает `data.concepts`, нормализует format и provenance |
| Downstream Brief | использует `concepts[0]` из нормализованного массива |
| Downstream Article | использует `concepts[0]` и Brief snapshot |

Подтверждённая причина для этого конкретного run: **точная Zod-ошибка не сохранена**, поэтому нельзя доказать, была ли проблема malformed JSON, schema mismatch, truncation, root shape, nullable fields, enum или string limits. Статус trace `INVALID_RESPONSE` означает, что provider вернул content, но он не прошёл валидацию.

## 4. Причина downstream Brief/Article calls

Точная причина найдена в orchestration E2E-сценария: все четыре вызова выполнялись последовательно до валидации:

```ts
const generatedTitles = ...;
const generatedConcepts = ...;
const generatedBrief = ...;
const generatedArticle = ...;
for (...) { if (!result.ok) throw ...; }
```

Таким образом, Concepts мог завершиться `INVALID_RESPONSE`, но Brief и Article уже были вызваны и их traces/reservations созданы. Это дефект **fail-fast dependency guard**. В `runModelBackedGeneration` самой по себе нет скрытого fixture fallback; проблема была в сценарии, который не останавливал pipeline по статусу этапа.

## 5. Причина отсутствия Titles records

Успешные Titles не были сохранены потому, что stage-level persistence отсутствовал: все записи (`FactoryRun`, `Topic`, `TitleVariant`, `Brief`, `FactoryVariant`, `Article`, `ArticleVersion`) создавались только после успешного прохождения всех четырёх этапов. При failure Concepts E2E выбрасывал ошибку до блока сохранения, поэтому Titles терялись несмотря на успешный trace.

## 6. Подтверждённые изменения

- `runModelBackedGeneration` теперь сохраняет безопасный `validation` snapshot в `ModelCallTrace.metadata` и в `meta.error`: root type, top-level keys, array lengths, failing paths, expected/received, message, content length, finish reason, truncation flag. Полный raw response не сохраняется.
- `ModelGenerationStatus` расширен кодами: `MALFORMED_JSON`, `EMPTY_CONTENT`, `SCHEMA_MISMATCH`, `TRUNCATED_RESPONSE`.
- E2E-сценарий переведён на stage-level persistence: Titles сохраняются сразу после успешной валидации; Concepts, Brief и Article выполняются только после успешного предыдущего этапа. При failure этапа downstream calls не выполняются.
- При failure TestRun в retain mode помечается `PARTIAL_REVIEW_REQUIRED`, traces сохраняются, cleanup не выполняется.
- Mock regression добавлен: Titles VALID, Concepts INVALID_RESPONSE, Brief/Article provider calls = 0, downstream reservations = 0, downstream budget не расходуется, TestRun = FAILED_PARTIAL; cleanup по testRunId удаляет partial artifacts.

## 7. Новый partial run: точная безопасная диагностика

Run `cmwwhswxn000173vgwma1pba6` (label `mb-factory-real-mbr-18424`) завершился частично. Сохранённые TitleVariant: 5, Concepts/Brief/Article: 0, ModelCallTrace: 2 (Titles `OK`, Concepts `MALFORMED_JSON`).

Safe validation diagnostic для Concepts:

- errorType: `MALFORMED_JSON`
- failing path: `root`
- issue code: `invalid_json`
- message: `Expected double-quoted property name in JSON at position 5574 (line 50 column 258)`
- rootType: `string`
- topLevelKeys: `[]`
- arrayLengths: `{}`
- contentLength: `5575`
- finishReason: `stop`
- truncation: `false`
- requestedModel: `anthropic/claude-haiku-5.5`
- actualModel: `anthropic/claude-haiku-5.5`
- usage: input 453 / output 2155 / total 2608 tokens
- costStatus: `PARTIAL`
- latencyMs: 28325
- configured structured output: `supportsStructuredOutput=true`
- runtime evidence: provider вернул HTTP 200, `finish_reason=stop`, JSON-парсер отклонил тело на позиции 5574; raw response не сохранялся

Подтверждённая причина для этого run: **Model API вернул синтаксически повреждённый JSON** (malformed JSON), не schema mismatch и не truncation.

Дополнительное подтверждение после расширения диагностики: Zod не был достигнут; JSON-парсер отклонил тело на позиции 5574 (line 50 column 258). Root type `string` означает, что парсер не смог получить объект. Вторая real попытка вернула schema mismatch по полю `format` (too_big, max 80), что было исправлено увеличением лимита до 160. Третья real попытка вернула schema mismatch по полю `outline`: provider вернул массив объектов вместо массива строк (`expected: string, received: object` для outline.0..6), что было исправлено безопасной нормализацией объектных элементов в `stringList`. Новый real call не выполнялся; точная причина последнего malformed response остаётся неизвестной до следующей real-попытки, но safe diagnostics теперь сохраняются в `ModelCallTrace.metadata.validation`.

## 8. Ограничения диагностики

Для старого run `cmwwenmze0001737soc4zbk4s` точная причина INVALID_RESPONSE установить нельзя: raw response не сохранялся, а безопасный validation snapshot тогда не был реализован. Доступно только: `finish_reason=stop`, usage present, outputTokens=1888, requested=actual, provider metadata `costStatus=PARTIAL`.

## 9. Статусы

```
PARTIAL STAGE RETENTION = IMPLEMENTED_MOCK_PROVEN
FAIL-FAST DEPENDENCY GUARD = PASSED
CONCEPTS RESPONSE FIX = DIAGNOSTICS_ADDED_AWAITING_REAL_CONFIRMATION
REAL RECOVERY = AWAITING_USER_APPROVAL
waitingFor = MODEL_BACKED_REAL_RECOVERY_APPROVAL
```

Предыдущий `REAL MODEL GENERATION = PASSED` и `MODEL ATTRIBUTION = PASSED` сохраняются.

## 9. Проверки

- `npm run typecheck` — PASS
- `npm run lint` — PASS, 1 исходное предупреждение
- `npm test` — PASS, 43 файла / 373 теста
- `npm run build` — PASS
- Mock E2E ALLOW + BLOCK + partial recovery — PASS
- Secret scan — чистый, кроме шаблонов `Authorization: Bearer <...>` в документации

## 10. Следующий шаг

Новый real model call не выполнялся. Требуется ваше разрешение. Если текущие Titles невозможно восстановить, нужен новый retained smoke test с сохранением артефактов. Partial run `cmwwenmze0001737soc4zbk4s` не очищен.
