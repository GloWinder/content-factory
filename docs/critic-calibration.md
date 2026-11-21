# Content Critic Calibration

## Цель

Калибровка проверяет, насколько Content Critic различает полезные и шумные findings, совпадает ли его оценка с человеческой и какие пороги/правила стоит пересмотреть.

Это внутренняя настройка на синтетических TEST-материалах. Она не является научной валидацией, AI-detector, юридической проверкой плагиата или гарантией поисковых позиций.

## TEST-only

Калибровка доступна только при `Project.environment = TEST` и активном `TestRun`. Все сущности получают `testRunId` и удаляются существующей очисткой TestRun.

Запрещено:

- публиковать статьи;
- создавать production CMS-записи;
- менять PRODUCTION-пороги;
- изменять реальные статьи;
- использовать реальные сторонние статьи в fixtures.

## Процесс

1. Настройка: название, 10 тем, 5 выбрать, 4 варианта, типы, seed, synthetic конкуренты, full-review.
2. Темы: система предлагает 10 типов материалов; оператор выбирает, редактирует, заменяет, добавляет, отклоняет и подтверждает.
3. Генерация: создаются Direction, Topic, Brief, Article, ArticleVersion, synthetic Competitor/Source, CalibrationArticle.
4. Critic: для каждого варианта запускается full-review; проверяются 4 раздела.
5. Blind review: до оценки скрыты variantType, expectedProfile, Critic scores, verdict и findings.
6. Чтение: полный текст доступен в карточке, в отдельном reader-режиме и в сравнении двух вариантов рядом.
7. Оценка статьи: 6 шкал 0–100, verdict, confidence, комментарии; упрощённый режим.
8. Оценка findings: TRUE_POSITIVE / PARTIALLY_CORRECT / FALSE_POSITIVE / NOT_SURE, usefulness, severity, причины. Есть фильтры HIGH/CRITICAL/без оценки/INFO, «Все LOW → шум» и пакетная оценка по категории; пакетные действия применяются только к уже оценённым статьям.
9. Выбор лучшего и второго варианта по теме либо «ни один не подходит».
10. Анализ: metrics, rule performance, recommendations.
11. Рекомендации: только PROPOSED, без автоматического применения к PRODUCTION.
12. Завершение: проверяется минимальный объём ручной разметки и наличие рекомендаций.
13. Очистка: существующая очистка TestRun.

## Темы

Поддерживаются 10 articleTypes:

`HOW_TO`, `COMPARISON`, `EXPERT_ARTICLE`, `CHECKLIST`, `CASE`, `FAQ`, `REVIEW`, `PROBLEM_SOLUTION`, `DECISION_GUIDE`, `ANALYTICAL`.

CASE создаётся только как синтетический или обезличенный шаблон. Реальные вымышленные кейсы запрещены.

На этапе выбора доступны действия: выбрать, отклонить, отредактировать, заменить тему, предложить ещё темы и выбрать все рекомендуемые в пределах лимита. До подтверждения тем генерация заблокирована.

## Варианты статей

По умолчанию:

- `HUMAN_LIKE_EXPERT`
- `GENERIC_AI_STYLE`
- `DERIVATIVE_COMPETITOR`
- `PRACTICAL_BUT_IMPERFECT`

Дополнительно:

- `SEO_OVEROPTIMIZED`
- `WELL_WRITTEN_BUT_EMPTY`
- `SHORT_EXCELLENT`
- `STRUCTURED_HOW_TO`

Все тексты синтетические, `productionReady = false`, `testRunId` обязателен. Генератор шаблонный (`generatorMode=template`); внешняя LLM не имитируется.

В настройке задаются длина статей, сложность, seed и лимиты потоков. Генерация вариантов выполняется последовательно, Critic — пакетами с ограничением 1–2 (по умолчанию 1). Прогресс сохраняется после каждого пакета.

## Blind review

До сохранения HumanArticleEvaluation интерфейс показывает только:

- тему;
- анонимный номер варианта;
- полный текст.

После сохранения раскрываются variantType, expectedProfile, Critic report, scores и findings. Первоначальная оценка хранится в `initialJson`; повторная — в `revisedJson`. Основной анализ использует первоначальную blind-оценку.

API `GET /api/critic/calibration/<run-id>` и `POST .../topics` для неоценённых статей возвращают полный текст, но не `variantType`, `expectedProfile`, `expectedWeaknesses`, `expectedStrengths` и `criticReportId`. После сохранения HumanArticleEvaluation эти поля раскрываются.

## Метрики

- Findings: total, evaluated, true/partial/false, noisy, useful, severity too high/low, по категориям и типам.
- Статьи: MAE, median absolute error, level agreement, verdict agreement по каждому показателю.
- Rule Performance: срабатывания, true/false/noisy, полезность, severity, примеры.
- Ограничение: малая выборка.

## Ошибки и повторная генерация

Ошибка генерации переводит прогон в `failed`, сохраняет текст ошибки и останавливает Job. На странице прогона показывается причина и кнопка «Вернуться к выбору тем»; после возврата можно исправить выбор и повторить генерацию.

Повторная генерация идемпотентна: Brief, Competitor, Source, Article, ArticleVersion и CalibrationArticle переиспользуются по стабильным ключам. Имена synthetic competitors содержат суффикс прогона, поэтому несколько калибровок в одном TEST-контуре не конфликтуют.

## Экспорт

Отчёт доступен на `/critic/calibration/<run-id>/report` в трёх форматах:

- Markdown — `docs/calibration/critic-calibration-<run-id>.md`;
- JSON — полный снимок тем, статей, оценок, findings и рекомендаций;
- CSV — таблица статей и человеческих оценок.

Экспорт не публикует статьи и не меняет настройки.

## Рекомендации

Типы: threshold, weight, severity, exception, article type, disable rule, evidence, wording, no change.

Статусы: `PROPOSED`, `ACCEPTED`, `REJECTED`, `APPLIED_TO_TEST`, `APPLIED_TO_STAGING`, `APPLIED_TO_PRODUCTION`.

В автоматическом тесте рекомендации остаются `PROPOSED`. Кнопки `APPLIED_TO_TEST` и `APPLIED_TO_STAGING` только фиксируют решение в истории прогона и не меняют действующие настройки. Кнопка применения к PRODUCTION отсутствует.

## Readiness и Inbox

Job калибровки последовательно переходит между `CALIBRATION_TOPIC_SELECTION`, `CALIBRATION_HUMAN_REVIEW`, `CALIBRATION_FINDING_REVIEW`, `CALIBRATION_READY_TO_COMPLETE` и `CALIBRATION_RECOMMENDATION_REVIEW`. Соответствующие элементы появляются в Operator Inbox с прогрессом, числом тем, статей, findings и следующей кнопкой действия.

Отмена доступна для прогонов в `topic-selection`, `waiting-user` и `failed`. Отмена во время синхронной генерации не поддерживается; после ошибки используйте «Вернуться к выбору тем» и повторную генерацию.

## Safe E2E

```bash
npm run test:e2e:critic-calibration
```

Сценарий создаёт TestRun, CalibrationRun, 10 тем, выбирает 5, генерирует 20 статей, запускает Critic, создаёт synthetic human evaluations и finding evaluations, проверяет readiness и переход Job, считает метрики, создаёт рекомендации, проверяет Inbox/waiting-user, экспорт Markdown/JSON/CSV, отсутствие publish и очищает TestRun.

Автоматическая human evaluation — только техническая проверка контура. Реальная калибровка требует оценки пользователя.

## Реальный прогон

1. Откройте `/critic/calibration`.
2. Нажмите «Запустить реальную калибровку».
3. Выберите 3–5 тем.
4. Подтвердите темы.
5. Прочитайте варианты вслепую.
6. Оцените статьи и findings.
7. Выберите лучшие варианты.
8. Рассчитайте метрики.
9. Изучите рекомендации.
10. Решите, что принять.

PRODUCTION-настройки не меняются автоматически.

## Ограничения

- Нет Visual Researcher/Critic, поиска и генерации изображений.
- Нет автоматической production-публикации.
- Нет автоматического применения рекомендаций к PRODUCTION.
- Генератор статей шаблонный, не LLM.
- Результаты зависят от качества synthetic fixtures и человеческой разметки.
- Генерация выполняется в одном серверном действии; pause/resume внутри неё не поддерживается. Доступны отмена до/после генерации, повтор после ошибки и продолжение с уже созданными статьями.
- Автоматическое применение рекомендаций к среде не выполняется: статусы APPLIED_TO_TEST/STAGING только фиксируют решение.
