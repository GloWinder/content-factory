# Real model smoke report — MODEL_BACKED Content Factory

Дата: 2026-11-25. Ветка: `feature/model-backed-content-factory`. Запуск: `CONTENT_FACTORY_MODEL_BACKED_E2E=1 CONTENT_FACTORY_MODEL_BACKED_REAL=1 npm run test:e2e:model-backed-factory`.

Секреты, Authorization и значения env в отчёт не включены. Полный raw response не сохранялся.

## Контекст

| Поле | Значение |
|---|---|
| Topic | Семейный бюджет |
| Audience | женщины 30–55 |
| Channel | DZEN |
| Content Goal | PRACTICAL_SOLUTION |
| Provider | CloseRouter через существующий `openai-compatible` adapter (`https://api.closerouter.dev/v1`, host разрешён явно) |
| Requested model | `anthropic/claude-haiku-5.5` |
| Actual model | `anthropic/claude-haiku-5.5` во всех 4 вызовах |
| Режим | REAL (не mock) |

## Вызовы

| Категория | Количество |
|---|---|
| Factory operations | 4 (Titles, Concepts, Brief, Article) |
| Writer provider calls | 4 |
| Reviewer provider calls | 0 — reviewer требуется только конфигурацией QUALITY routing |
| Validation retries | 0 |
| **Total provider calls** | **4** |
| Publications | 0 |

Hard limit `CALL_COUNT=4`, `INPUT_TOKENS=20000`, `OUTPUT_TOKENS=12000`, `maxOutputTokens=6000`, `concurrency=1`, `maxRetries=0`, `timeout=120s`. Все вызовы прошли через `reserveModelGeneration` → `ModelCallTrace`.

## Результаты по этапам

### Titles

- Получено 5 заголовков на русском языке, связанных с темой и аудиторией через prompt variables.
- Prompt version: `factory.titles@v1`, requested/actual совпадают.
- Явный автоматический clickbait/fabricated-numbers scan в этом smoke test не выполнялся — требуется ручная проверка.

### Concepts

- Получено ровно 3 концепции для smoke test.
- `provenance=MODEL_BACKED`, audience/channel/goal сохранены.
- Программная проверка содержательной уникальности полей (`contentAngle`, `openingStrategy`, `outline`, `retentionStrategy`, `competitorDifference`, Content Gap) в этом запуске не выполнялась.

### Brief

- Variant-specific snapshot создан адаптером из ответа модели.
- Audience и Channel не изменялись, DZEN target = 3700 записан в snapshot.
- Approval gate остаётся ручным; в E2E Brief не сохранялся как отдельная запись с статусом, если только не используется полный server-action path.
- Запрещённые утверждения заданы в prompt: не выдумывать факты, цифры и источники.

### Article

- Создан один независимый Draft и одна `ArticleVersion` (version 1).
- `actualCharacters=2912`, `targetCharacters=3700`, отклонение `-788` (≈21.3%), объясняется более коротким ответом модели; автоматического растягивания текста не производилось.
- Raw trace metadata (`ModelCallTrace`, `promptHash`) в Markdown не попала.
- Источники и статистика не добавлялись адаптером; фактическая проверка утверждений остаётся ручным гейтом.

## Атрибуция

| Вызов | requestedModel | actualModel | input | output | latency, ms | cost status | status |
|---|---|---|---:|---:|---:|---|---|
| Titles | anthropic/claude-haiku-5.5 | anthropic/claude-haiku-5.5 | 390 | 1146 | 8681 | PARTIAL | OK |
| Concepts | anthropic/claude-haiku-5.5 | anthropic/claude-haiku-5.5 | 428 | 1323 | 12307 | PARTIAL | OK |
| Brief | anthropic/claude-haiku-5.5 | anthropic/claude-haiku-5.5 | 405 | 1165 | 15110 | PARTIAL | OK |
| Article | anthropic/claude-haiku-5.5 | anthropic/claude-haiku-5.5 | 408 | 1271 | 15786 | PARTIAL | OK |
| **Итого** |  |  | **1631** | **4905** |  | **UNKNOWN (денежная стоимость)** |  |

`ModelCallTrace`: 4 записи, prompt key/version, requested/actual, usage, completedAt, failure status absent. `ModelGenerationReservation`: все 4 переведены в `COMMITTED`. `AuditLog` содержит решения budget guard.

## Проверки

- `typecheck`, `lint` (1 исходное предупреждение), `npm test` — 42 файла / 365 тестов, `build` — PASS.
- Mock opt-in E2E — PASS (ALLOW + BLOCK).
- Real opt-in E2E — PASS: 4 вызова, traces=4, внешние вызовы только к `api.closerouter.dev`, publications=0.
- Safe E2E (8 наборов) — PASS, real model calls в них = 0.
- Secret scan — PASS.

## Статусы

```
REAL MODEL GENERATION = PASSED
MODEL ATTRIBUTION = PASSED
MODEL-BACKED TITLES = EXECUTED
MODEL-BACKED CONCEPTS = EXECUTED
MODEL-BACKED BRIEF = EXECUTED
MODEL-BACKED FULL ARTICLE = EXECUTED
MODEL-BACKED QUALITY = NOT_READY
MODEL-BACKED MANUAL REVIEW = NOT_READY
waitingFor = MODEL_BACKED_CONTENT_FACTORY_MANUAL_REVIEW
```

## Ограничения

- Monetary cost = UNKNOWN: provider вернул token usage, но не list cost/allowance; pricing catalogue в этой ветке отсутствует.
- Reviewer не вызывается, отдельного reviewer trace/cost нет.
- Контент после E2E очищен по `testRunId`; browser walkthrough на сохранённых артефактах не проводился.
- Качество текстов, уникальность концепций, отсутствие выдуманных источников и соответствие DZEN-объёму требуют ручной проверки перед приёмкой.
