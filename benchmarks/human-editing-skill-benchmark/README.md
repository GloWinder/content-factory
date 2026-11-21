# HUMAN_EDITING_SKILL_BENCHMARK

Статус: **STATIC_READY_AWAITING_APPROVAL**
waitingFor: `HUMAN_EDITING_BENCHMARK_REVIEW`
Реальные model calls: **не выполнялись**.

## 1. Цель

Сравнить три режима на одинаковом входе и одинаковой модели:

- **A** — наш `human-editing` skill;
- **B** — внешний `copy-editing` skill из изолированной benchmark-копии;
- **C** — та же модель без skill, с минимальной инструкцией задачи.

Победитель не применяется автоматически и не меняет `human-editor`, skills или Model Routing.

## 2. Внешний skill

- Repository: https://github.com/coreyhaines31/marketingskills
- Commit SHA: `5b2b400eec1e7e1cec76245a715d0b0d4fd2a9c1`
- License: MIT
- Source path: `skills/copy-editing/`
- Isolated copy: `benchmarks/external-skills/copy-editing/`
- Installation: не устанавливался в `.opencode/skills/`
- Scripts: в skill нет; install scripts не копировались и не запускались
- Network access: не требуется
- Secrets: не требуются
- Destructive actions: нет; skill возвращает текст, не пишет исходники

Полный список файлов и provenance: `benchmarks/external-skills/copy-editing/PROVENANCE.md`.

## 3. Fixtures

| ID | Что проверяет |
|---|---|
| `TEMPLATE_AI_TEXT` | удаление AI-штампов при сохранении фактов |
| `BUREAUCRATIC_TEXT` | перевод канцелярита в деловой язык |
| `PRACTICAL_BAD_STRUCTURE` | структура без потери шагов и ролей |
| `SHORT_GOOD_CONTROL` | отсутствие избыточной правки хорошего текста |

Каждый fixture содержит immutable facts, forbidden claims, required meaning, allowed stylistic changes и expected non-changes.

## 4. Модель и параметры

- ModelConfiguration: `writer-gpt-6-luna` (GPT-6 Luna).
- Одна и та же ModelConfiguration для A/B/C.
- `maxOutputTokens`: 1200.
- `reasoningMode`: `STANDARD`.
- `temperature`: 0.3.
- `responseFormat`: text.
- Тон: деловой, конкретный, спокойный; без канцелярита, AI-штампов и продающего давления.
- Model Routing не изменяется; при отсутствии/disabled слота benchmark останавливается.

## 5. Ожидаемое число вызовов

**12 primary model calls**: 4 fixtures × 3 modes.

Retries — только при transient network/5xx, максимум 2 на вызов, учитываются отдельно. Ожидаемое число без retries: **12**. Judge model calls не предусмотрены: оценка человеческая.

## 6. Blind protocol

- Для каждого fixture outputs получают случайные метки `V1`, `V2`, `V3`.
- Соответствие режимов хранится в `review/blind-mapping.local.json`.
- Human evaluator не видит mode/skill/model names до завершения всех форм.
- После сохранения всех форм выполняется reveal.
- Порядок вариантов рандомизируется отдельно для каждого fixture.

## 7. Human evaluation

Критерии:

- fact preservation;
- naturalness;
- specificity;
- conciseness;
- structure;
- tone;
- unsupported claims;
- meaning distortion;
- publishability.

Форма: `review/human-evaluation.md`.

## 8. Метрики

Для каждого вызова сохраняются:

- input tokens;
- output tokens;
- reasoning tokens;
- cached tokens;
- latency;
- list cost;
- provider-reported cost;
- retries;
- requested model;
- actual response model.

Если provider не вернул метрику — `null` + `UNKNOWN`. Ноль не подставляется.

## 9. Запуск

Не запускать без отдельного подтверждения пользователя. При подтверждении:

1. Зафиксировать SHA и license.
2. Загрузить fixtures и prompts.
3. Запустить 12 вызовов с одной ModelConfiguration.
4. Сохранить outputs и метрики.
5. Перемешать варианты и скрыть mapping.
6. Провести human review.
7. Раскрыть режимы.
8. Сравнить и записать отчёт.
9. Не применять победителя автоматически.
