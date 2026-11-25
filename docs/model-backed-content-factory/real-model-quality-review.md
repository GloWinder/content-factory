# Real model output quality review — MODEL_BACKED Content Factory

Дата: 2026-11-25. Ветка: `feature/model-backed-content-factory`. Запуск: read-only проверка сохранённых артефактов real smoke test. Новые model calls и повторная генерация **не выполнялись**. Секреты не читались и не выводились.

## Блокировка: артефакты контента не сохранены

Read-only запрос к БД показал, что успешный smoke run завершился штатной очисткой `cleanupTestRunData`:

| Поле | Значение |
|---|---|
| Smoke TestRun | `cmww9xn7u0001730s3d8pojez` (`mb-factory-real-mbr-10396`) |
| Статус TestRun | `cleaned`, `cleanedAt=2026-11-25T15:25:01.003Z` |
| FactoryRun | `cmww9yrfz000n730s1grgpwv4` (`status=TOPICS_READY`) |
| Topic | 0 |
| TitleVariant | 0 |
| ArticleConcept | 0 |
| Brief / Brief Approval | 0 |
| FactoryVariant | 0 |
| Article / Draft | 0 |
| ArticleVersion | 0 |
| ModelCallTrace | 0 |
| ModelGenerationReservation | 0 |
| Sources / Claims / Findings | 0 |

В `FactoryRun.modelGenerationJson` сохранилась только техническая мета-запись последнего этапа: `promptId`, `promptVersion`, `promptHash`, `requestedModel`, `actualModel`, `usage`, `costStatus`, `latencyMs`, `traceId`, `budget`. `titlesJson`, `conceptsJson` и `variantsJson` пусты.

Единственные доступные описательные данные — это атрибуция, выведенная самим E2E до очистки: 5 заголовков, 3 концепции, Brief `uniqueAngle`/`outline`, article title и `actualCharacters=2912`. Полные тексты Five Titles, Concepts, Brief и Article не сохранены.

Для исправления process defect добавлен retention-режим, но единственный real retained прогон (`cmwwenmze0001737soc4zbk4s`, `mb-factory-real-mbr-18424`) завершился частично: все 4 provider calls выполнены и traces сохранены, валидация Concepts вернула `INVALID_RESPONSE` до создания FactoryRun/Titles/Concepts/Brief/Article. TestRun переведён в `PARTIAL_REVIEW_REQUIRED`. Повторный платный прогон не выполнялся по правилу «не начинать новый run без решения пользователя».

Поэтому статическая оценка пяти заголовков, сравнение концепций по 15 полям и проверка статьи на основе сохранённых записей **невозможны без выдумывания данных**.

## 1. Идентификация smoke run

| Сущность | Идентификатор | Состояние |
|---|---|---|
| Project | `proj_pulse` | сохранён |
| TestRun | `cmww9xn7u0001730s3d8pojez` | cleaned |
| FactoryRun | `cmww9yrfz000n730s1grgpwv4` | сохранён, JSON-снимки пусты |
| ModelCallTrace ×4 | — | удалены очисткой |
| ArticleVersion v1 | — | удалена очисткой |

Другие `mb-*` TestRun в БД также находятся в статусе `cleaned` (diagnostic runs и неудачные попытки), что подтверждает: cleanup выполнялся для каждого прогона.

## 2. Titles

Индивидуальная оценка: **NOT_EXECUTED_ARTIFACTS_NOT_RETAINED**.

Доступно только из E2E-атрибуции:
- количество: 5;
- язык: русский;
- связь с темой обеспечивалась prompt variables (`topic`, `audience`, `pains`, `needs`, `goal`, `channel`);
- `requestedModel = actualModel = anthropic/claude-haiku-5.5`, prompt `factory.titles@v1`.

Нельзя проверить: конкретность, понятность, яркость, честность, reader promise, кликбейт, выдуманные числа, ложную срочность, соответствие готовой статье и отличие заголовков друг от друга.

Итог по заголовкам: **INCONCLUSIVE**.

## 3. Concepts

Сравнение по 15 полям: **NOT_EXECUTED_ARTIFACTS_NOT_RETAINED**.

Доступно только из E2E-атрибуции:
- концепций: 3 (smoke policy slice);
- `provenance=MODEL_BACKED`;
- audience/channel/goal передавались в prompt без изменений.

Нельзя проверить: `contentAngle`, `format`, `targetAudience`, `audiencePain`, `audienceNeed`, `readerPromise`, `hook`, `openingStrategy`, `outline`, `retentionStrategy`, `competitorDifference`, `contentGapCovered`, `evidencePlan`, `CTA`, `risks`; нет возможности убедиться в отсутствии поверхностного рерайта и в том, что выбранная концепция соответствует Brief и статье.

Итог по концепциям: **INCONCLUSIVE**.

## 4. Brief

Статус: **INCONCLUSIVE / NOT_READY**.

Доступно из E2E-атрибуции:
- `uniqueAngle`: «Практичный пошаговый план именно на первый месяц для женщин 30–55 лет, которые начинают вести семейный бюджет с нуля, без сложных систем учёта и без абстрактной теории»;
- `outline`: 8 пунктов, включая вводную проблему, шаги 1–5, ветку «что делать, если денег не хватает» и итог/чек-лист;
- DZEN target из адаптера = 3700;
- `requiredClaims`/`forbiddenClaims` заданы Prompt Registry.

Нельзя проверить: фактический Brief ID, approval status, был ли Brief утверждён до Draft, не смешивал ли он концепции, не добавил ли неподтверждённые факты. Отдельной записи Brief в БД после очистки нет.

DZEN target = 3700 подтверждён кодом адаптера, но не сохранённым Brief-записью.

## 5. Article

Статус: **INCONCLUSIVE / NOT_READY**.

Доступно из атрибуции:
- title: «Куда уходят деньги в семье: как за неделю увидеть свои траты»;
- `actualCharacters=2912`, `targetCharacters=3700`, отклонение −788 (≈21%);
- `ArticleVersion` создавалась (versions=1) и была удалена очисткой;
- проверка «raw trace metadata не в Markdown» proшла в момент E2E;
- `readingTime=4`.

Нельзя проверить: выполнение обещания заголовка, начало, шаблонные AI-фразы, соответствие тексту Brief и выбранной концепции, конкретику, повторы, Source/Claim достоверность, рискованные утверждения, DZEN-удержание и CTA.

### Рекомендация по длине

Однозначный выбор A/B/C/D **невозможен без текста**: решение зависит от содержания, а не только от числа символов. По формальному признаку `evaluateLength` для DZEN при 2912 против 3700 даёт `DEVIATION` (порог 15%), но это **не** автоматический провал и не основание для B/C/D без чтения статьи.

Требуется повторное сохранение артефактов (без генерации) или ручная проверка пользователем на существующем smoke-прогоне, если текст у него сохранился вне БД. До этого любые A/B/C/D были бы выдумыванием.

## 6. Детерминированные проверки

Проверено по коду, какие функции чисто детерминированные и не обращаются к сети:

| Проверка | Фактический запуск | Причина |
|---|---|---|
| `evaluateHeadlinePromise` | NOT_EXECUTED_ARTIFACTS_NOT_RETAINED | нужен Markdown |
| `evaluateLength` | EXECUTED (по числовым данным) | modelCalls=0, networkCalls=0; результат `DEVIATION`, −788 от 3700 |
| `evaluateTitleHonesty` | NOT_EXECUTED_ARTIFACTS_NOT_RETAINED | нужен Markdown для сверки чисел |
| Channel Review (`reviewFactoryArticle`) | NOT_EXECUTED_ARTIFACTS_NOT_RETAINED | нужен Markdown |
| Originality Risk Review | NOT_EXECUTED_REQUIRES_EXTERNAL_SOURCE | нужны Competitor/SERP данные; в прогоне их нет |
| Fact-check (`evaluateClaims`) | NOT_EXECUTED_ARTIFACTS_NOT_RETAINED | нет Sources/Claims |
| Human Editing (`runHumanEditing`) | NOT_EXECUTED_ARTIFACTS_NOT_RETAINED | нужен текст |
| Content Critic (`startCriticReview`) | NOT_EXECUTED_REQUIRES_MODEL_CALL | по коду создаёт Job и использует модельный review |

Ручной просмотр атрибуции не считается автоматическим Fact-check.

## 7. Атрибуция

По данным, зафиксированным в E2E до очистки:

- provider calls = 4 (write/r titles, concepts, brief, article);
- reviewer calls = 0 — reviewer required только конфигурацией QUALITY routing;
- validation retries = 0;
- requested = actual = `anthropic/claude-haiku-5.5`;
- input tokens: 390 / 428 / 405 / 408 (итого 1631);
- output tokens: 1146 / 1323 / 1165 / 1271 (итого 4905);
- cost status: `PARTIAL`; monetary cost = **UNKNOWN**;
- publication = 0;
- fixture marker в model-backed контенте не добавлялся (provenance `MODEL_BACKED`);
- raw trace metadata в Markdown не попадала — проверка прошла в момент E2E.

Текущие БД-записи `ModelCallTrace` и `ModelGenerationReservation` для этого прогона удалены очисткой, поэтому повторная read-only верификация их полей невозможна. Секреты, Authorization и raw provider response не выводились.

## 8. Найденные проблемы

1. **Критическая process-проблема:** E2E удалил все контентные артефакты и traces сразу после прогона (`cleanupTestRunData`), поэтому оценка качества по сохранённым записям невозможна.
2. Формальное отклонение длины: 2912 против 3700 (−21%) зафиксировано, но без текста не классифицируется как A/B/C/D.
3. Не подтверждены: уникальность концепций, отсутствие выдуманных цифр/источников, честность заголовков, соответствие Brief и статье.

## 9. Статусы

```
REAL MODEL GENERATION = PASSED
MODEL ATTRIBUTION = PASSED
APPLICATION BUDGET GUARD = IMPLEMENTED
MODEL-BACKED QUALITY = NOT_READY (ARTIFACTS_NOT_RETAINED)
MODEL-BACKED MANUAL REVIEW = NOT_READY
waitingFor = MODEL_BACKED_CONCEPTS_RESPONSE_REVIEW
```

`MODEL-BACKED QUALITY = ACCEPTED` не устанавливается без ручного решения пользователя.

## 10. Требуемые исправления

1. Для следующего smoke test сохранять артефакты до ручной проверки: не вызывать `cleanupTestRunData` сразу после прогона, либо экспортировать Titles/Concepts/Brief/Markdown/Trace IDs в отдельный immutable report до очистки.
2. Пользователю — предоставить текст статьи из внешнего источника, если он сохранился, для ручной проверки и выбора A/B/C/D.
3. После сохранения артефактов повторить read-only quality review без генерации.
