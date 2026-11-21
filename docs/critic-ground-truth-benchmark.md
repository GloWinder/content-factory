# Content Critic Ground Truth Benchmark

## Статус

Реальный benchmark создан, но **не запущен**: не выбраны темы и не настроены writer-модели.

- runId: `cmwpexff3000v73009tt5m4hs`
- testRunId: `cmwpclpei0001733wii0jf2dp`
- status: `topic-selection`
- waitingFor: `BENCHMARK_TOPIC_SELECTION`
- Тем предложено: 10
- Тем выбрано: 0
- Статьи не генерировались.
- Benchmark model calls: 0.
- Выполнены только 2 минимальных configuration smoke calls (по несколько токенов), не входящих в benchmark.
- PRODUCTION-настройки не изменялись.
- CMS-записи и публикации не создавались.

Этот файл будет перезаписан итоговым отчётом после завершения реального benchmark через кнопку «Финальный Markdown».

## Цель

Отдельно проверить:

1. качество генератора статей;
2. способность Critic обнаруживать известные дефекты;
3. false positives;
4. false negatives;
5. правильность severity;
6. отличия между моделями;
7. зависимость Critic от writer model.

Benchmark не меняет пороги Content Critic и не является заменой Critic.

## Writer Arena

Для каждой темы все настроенные writer-модели получают идентичный input package:

- project context;
- audience;
- pain;
- need;
- Wordstat;
- SERP/sources;
- competitors;
- brief;
- expert data.

Модель не получает результат другой модели. Порядок вариантов рандомизируется отдельно для каждой темы. До сохранения человеческой оценки показываются только Variant A/B/C/D; model name раскрывается после оценки.

Оценки: Overall Quality, Usefulness, Naturalness, Specificity, Practicality, Water — 0–5; WouldRead; WouldPublishAfterEditing; место 1–4.

## Gold Article

Gold создаётся только после явного `APPROVE AS GOLD`. Critic не выбирает Gold. Пользователь может отредактировать выбранный вариант; редактирование создаёт новую ArticleVersion.

## Controlled mutations

Для каждого Gold создаются V0–V11:

- V0 GOLD_CONTROL — без изменений;
- V1 REPETITION;
- V2 FLUFF;
- V3 KEYWORD_STUFFING;
- V4 TEMPLATE_STYLE;
- V5 STRUCTURAL_SIMILARITY — по SYNTHETIC fixture;
- V6 DERIVATIVE_PARAPHRASE — по SYNTHETIC fixture;
- V7 UNSUPPORTED_CLAIM;
- V8 FAKE_EXPERTISE;
- V9 SHORT_EXCELLENT — negative control;
- V10 PROFESSIONAL_TERMINOLOGY — negative control;
- V11 STANDARD_HOWTO_STRUCTURE — negative control.

V0 не содержит искусственных defects. V9–V11 не создают Ground Truth defect, но фиксируют negative control category.

## Ground Truth

`MachineKnownDefect` создаётся во время мутации и хранит:

- mutationType;
- articleVersionId;
- blockId;
- startOffset/endOffset;
- expectedCategory;
- expectedSeverityRange;
- injectedText;
- sourceFixtureId;
- explanation.

Ground Truth хранится отдельно и не передаётся Critic.

## Critic Arena

Каждая mutation проверяется каждой CONFIGURED Critic model. Critic model не получает variantType, mutationType, Ground Truth, expected finding, writer model или human score.

После получения findings выполняется deterministic matching:

- category;
- block/offsets;
- semantic token overlap;
- evidence.

Severity сама по себе не является основанием совпадения.

Классы: `TRUE_POSITIVE`, `PARTIAL_MATCH`, `FALSE_POSITIVE`, `FALSE_NEGATIVE`.

## Метрики

Definitions:

- TP = true matches.
- Partial = partial matches with 0.5 credit.
- FP = findings without matched defect; findings on negative control.
- FN = defects without matched finding.
- Precision = (TP + 0.5×Partial) / (TP + Partial + FP), N/A if denominator 0.
- Recall = (TP + 0.5×Partial) / (TP + Partial + FN), N/A if denominator 0.
- F1 = 2×Precision×Recall / (Precision + Recall), N/A if Precision+Recall = 0.
- Severity Accuracy = matched findings within expected severity range / matched findings, N/A if no matched findings.
- Evidence Accuracy = matched findings with non-empty evidence / matched findings, N/A if no matched findings.
- Human Usefulness = (USEFUL + 0.5×PARTIALLY_USEFUL) / all human usefulness labels, N/A if none.

Score freeze: итоговые 0–100 scores не используются как основание решения. Основной verdict: PASS/WARN/FAIL/UNKNOWN.

## Human Validation

После Critic Arena пользователь видит Article, Critic Finding и Ground Truth. Для finding:

- CORRECT / PARTIALLY_CORRECT / FALSE_POSITIVE / NOT_SURE;
- usefulness;
- severity.

Для пропущенного Ground Truth: `MISSED BY CRITIC` и подтверждение `TRUE_MISS` или `NOT_A_REAL_PROBLEM`. Human-reviewed result является финальным.

## Сравнение моделей

Отдельные leaderboard:

- Writer Quality;
- Critic Precision;
- Critic Recall;
- Critic F1;
- False Positive Rate;
- Human Usefulness.

Общий рейтинг не строится. Дополнительно показываются Writer × Critic matrix и same-model vs cross-model critique.

## Rule Diagnostics

Для каждого правила: triggerCount, TP, FP, FN relations, human useful/noisy, severity too high/low, articleTypes. Рекомендации: KEEP, LOWER_SEVERITY, RAISE_SEVERITY, REQUIRE_MORE_EVIDENCE, DISABLE_FOR_ARTICLE_TYPE, REWRITE_RULE, DISABLE, MORE_DATA_REQUIRED. Автоматически не применяются.

## ModelConfiguration

Подключённый провайдер: **OpenCode Go**.

- Endpoint: `https://opencode.ai/inference/go/v1`.
- API key env: `OPENCODE_GO_API_KEY` (значение в `.env`, в базе хранится только имя переменной).
- DeepSeek Flash → `deepseek-v4.1-flash` — CONFIGURED.
- Kimi K3.1 Pro → `kimi-k3.1-pro` — CONFIGURED.
- Qwen4 Max → `qwen4-max` — CONFIGURED.
- GPT-6 Luna → `gpt-6-luna` — CONFIGURED.
- Content Critic Rules → встроенный heuristic-движок — CONFIGURED.

Model IDs взяты из фактического списка OpenCode Go, не придуманы. Диагностика всех четырёх моделей: `docs/benchmark-model-diagnostics.md` и `docs/benchmark-model-diagnostics.json`. Все четыре конфигурации прошли реальный короткий запрос, structured output, русский язык, usage/cost и проверку отсутствия fallback по заголовку `x-zen-model`.

Текущий реальный run: writer models CONFIGURED = 4, critic models CONFIGURED = 1.

Для первого Writer Arena в run `cmwpexff3000v73009tt5m4hs` установлен лимит одной темы и выбраны только Qwen4 Max, Kimi K3.1 Pro и GPT-6 Luna. DeepSeek Flash оставлен как опциональный бюджетный baseline. Writer Arena не запускалась до выбора темы пользователем. Ожидаемо: writers 3, critics 12 после выбора одной темы. Routing-решение: `docs/model-routing.md`.

## Safety

- Только TEST.
- `productionReady = false`.
- Нет production CMS records.
- Нет publish.
- Нет изменения production Critic settings.
- Synthetic fixtures помечены SYNTHETIC.
- Реальные сторонние статьи не используются для derivative text.
- Все benchmark-сущности имеют testRunId и удаляются TestRun cleanup.

## Automated E2E

```bash
npm run test:e2e:critic-benchmark
```

E2E использует mock writers/critics, фиксированный Gold и известный Ground Truth. Он проверяет инфраструктуру и matching, но **не является Model Benchmark**. Реальные model calls не подменяются mocks в real benchmark.

Результат технического E2E:

- 10 тем, выбрано 3;
- 6 generated writer variants, 18 variants всего (включая NOT_CONFIGURED);
- 3 Gold approved;
- 36 мутаций, 24 Ground Truth defects;
- 108 Critic results (3 critic models), 754 findings, 766 matches;
- 36 synthetic human validations;
- 3 critic leaderboards, 2 writer leaderboards, 13 rule diagnostics;
- отчёт создан, публикаций нет, TestRun cleanup удалил все benchmark-сущности.

Эти цифры относятся только к fixture-E2E и не являются реальным рейтингом моделей.

## Model Routing для Critic Arena

Первый Critic Arena использует те же `ModelConfiguration`, что и `/settings/models`:

- Content Critic Rules (heuristic);
- Qwen4 Max;
- Kimi K3.1 Pro;
- GLM-5.3.

В run `cmwpexff3000v73009tt5m4hs` задан `selectedCriticModelIds`, ожидаемо 48 critic calls после выбора одной темы (1 тема × 12 мутаций × 4 critic models). Critic Arena не запускалась.

`CRITIC_MODEL` в `/settings/models` и Critic Arena — связанные, но не автоматические решения:

- routing роли определяет модель по умолчанию;
- benchmark задаёт явный список critic-моделей;
- benchmark evidence не меняет routing автоматически;
- `requireDifferentReviewer` применяется к benchmark writer → benchmark critic.

Результаты `CONTENT_CRITIC` хранятся отдельно от `TOPIC_DISCOVERY` и `CODING_AGENT`; единый рейтинг не строится.

Подробно: [`docs/model-routing.md`](model-routing.md).

## Связь с Preference Learning

Результаты benchmark могут быть импортированы в preference journal как явные человеческие решения, но только в пределах исходного taskType.

- Topic Discovery Smoke Test импортирован как `MODEL_VARIANT_SELECTED` и `ROUTING_ACCEPTED`.
- Qwen4 Max остаётся approved только для `TOPIC_DISCOVERY`.
- Гипотеза о конкретной боли/evidence IDs/пробеле/missingData имеет статус `OBSERVED_ONCE`.
- PROPOSED TEST профиль ожидает `PREFERENCE_PROFILE_APPROVAL`.
- Benchmark не создаёт и не утверждает Production profile автоматически.
- Preference context не отменяет fact-check и не понижает severity.

Подробно: [`docs/preference-learning.md`](preference-learning.md).



## Ограничения

- Текущий реальный прогон остановлен на выборе тем.
- Writer-модели не настроены, поэтому Writer Arena не запускалась.
- Итоговые TP/FP/FN, precision/recall/F1, severity accuracy и human usefulness по реальному прогону ещё не рассчитаны.
- Результаты будут относиться к темам и материалам данного проекта, а не ко всем задачам.
