# MODEL_BACKED Content Factory — implementation report

Дата: 2026-11-25. Ветка: `feature/model-backed-content-factory`. Base: `3000687abff9d2a597363a69f978822ea14b65d4`.

Принятая база: `FIXTURE-BASED MVP = ACCEPTED`, `SMART CONTENT FACTORY MANUAL REVIEW = ACCEPTED_FOR_FIXTURE_MVP`. Fixture-ветка и её production-сервер на `3187` не изменялись; для этой ветки использован отдельный dev-сервер на `3188` и отдельная БД.

## Статусы

| Компонент | Статус |
| --- | --- |
| MODEL-BACKED CONTENT FACTORY | IMPLEMENTED (конфигурационная граница и mock-проверка) |
| GENERATION MODE | IMPLEMENTED |
| MODEL_BACKED MODE | IMPLEMENTED (opt-in) |
| MODEL-BACKED TITLES | IMPLEMENTED (mock-proven) |
| MODEL-BACKED CONCEPTS | IMPLEMENTED (mock-proven) |
| VARIANT-SPECIFIC BRIEF | IMPLEMENTED (mock-proven) |
| MODEL-BACKED ARTICLE VARIANT | IMPLEMENTED (mock-proven) |
| PROMPT REGISTRY | IMPLEMENTED |
| REQUESTED MODEL / ACTUAL MODEL | IMPLEMENTED |
| USAGE / COST STATUS | IMPLEMENTED |
| MODEL CALL TRACE INTEGRATION | IMPLEMENTED |
| SAFE E2E (без моделей) | PASSED |
| OPT-IN MODEL-BACKED E2E (mock) | PASSED |
| REAL MODEL GENERATION | BLOCKED_BY_MISSING_CREDENTIALS |
| PRODUCTION READY FACTORY | NOT_IMPLEMENTED |
| REAL WORDSTAT / SERP / COMPETITOR RETRIEVAL | NOT_IMPLEMENTED (вне scope) |
| PUBLICATION / PUBLICATION ANALYZER | NOT_IMPLEMENTED (вне scope) |
| waitingFor | MODEL_BACKED_FACTORY_MANUAL_REVIEW |

## Что реализовано

- `FactoryRun.generationMode` (`FIXTURE` по умолчанию) и `FactoryRun.modelGenerationJson`, `FactoryVariant.modelGenerationJson` — миграция `20261125110000_model_backed_factory`.
- Server actions Factory ветвятся по режиму: Titles, Concepts,variant-specific Brief и ArticleVariant вызывают модель только при `MODEL_BACKED`; гейты ручного утверждения Brief, выбора концепций/заголовка и Review сохранены.
- Единая точка генерации `runModelBackedGeneration`: opt-in `CONTENT_FACTORY_MODEL_BACKED_ENABLED=true`, `resolveEffectiveRouting` в роли `WRITER_MODEL` и `QUALITY`, проверка `modelConfigurationStatus`, существующий адаптер `callOpenAICompatibleDetailed`, запись `ModelCallTrace`, отказ при `MODEL_MISMATCH` и при невалидном JSON. Нет скрытого fallback на fixture.
- Prompt Registry с четырьмя версионированными промптами (`factory.titles`, `factory.concepts`, `factory.brief`, `factory.article`), Zod-валидацией и детерминированным хэшем.
- Адаптеры превращают ответ модели в существующие `FactoryTitle`, `ArticleConcept`, Brief snapshot и `ArticleDraft` без изменения доменных контрактов.
- UI: выбор режима на старте Factory, отображение режима в карточке run и спойлер «Модель и стоимость» у варианта (prompt version, requested/actual model, cost status, ошибка).

## Что НЕ считается реализованным

- Реальные внешние модели: провайдер не настроен, `apiKeyEnv` в окружении отсутствует. Статус `BLOCKED_BY_MISSING_CREDENTIALS`.
- Mock E2E не является реальной генерацией или диагностикой моделей.
- publication, Analyzer, автоматическая корректировка правил, реальный Wordstat/SERP/competitor retrieval — вне этой итерации.

## Проверки

| Проверка | Результат |
| --- | --- |
| `npm run db:generate` / `npx prisma migrate deploy` | PASS (39 migration) |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS, 1 существующее предупреждение `.github/scripts/build-mirror.mjs:276` |
| `npm test` | PASS, 41 файл / 352 теста |
| `npm run build` | PASS |
| `npm run test:e2e:safe` | PASS |
| `npm run test:e2e:model-routing` | PASS |
| `npm run test:e2e:token-efficiency` | PASS |
| `npm run test:e2e:preferences` | PASS |
| `npm run test:e2e:core-content-mvp` | PASS |
| `npm run test:e2e:core-content-ux` | PASS |
| `npm run test:e2e:smart-content-factory` | PASS |
| `npm run test:e2e:research-fixture-worker` | PASS |
| `npm run test:e2e:model-backed-factory` без opt-in | SKIP (явный статус, exit 0) |
| `CONTENT_FACTORY_MODEL_BACKED_E2E=1 npm run test:e2e:model-backed-factory` | PASS: 4 генерации, 4 trace, requested/actual совпадают, cost KNOWN, внешняя сеть = 0, публикаций = 0 |

Opt-in E2E использует локальный mock OpenAI-совместимый провайдер на порту `4015`, отдельную временную SQLite-БД и не публикует материалы. Реальные модели не вызывались.

## Связь с принятой базой

Fixture-режим остался поведением по умолчанию: все Safe E2E проходят без вызовов моделей. Новая ветка расширяет существующие сущности, gates и Model Routing, не создавая параллельного workflow. ИсходныйFixture production-сервер на `3187` продолжает работать на принятом коммите.
