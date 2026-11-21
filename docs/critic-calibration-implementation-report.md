# Content Critic Calibration: отчёт о реализации

Дата: 2026-11-21
Проект: Content Factory
Публикация в интернет и создание production CMS-записей: не выполнялись.

## 1. Что добавлено

- Модуль Content Critic Calibration.
- Страница `/critic/calibration` и рабочий экран `/critic/calibration/<run-id>`.
- Отчёт `/critic/calibration/<run-id>/report`.
- Пункт навигации «Калибровка критика».
- API `/api/critic/calibration` и `/api/critic/calibration/:id/...`.
- CLI `scripts/critic-calibration-api.mjs`.
- Команда `.opencode/commands/critic-calibration.md`.
- Автоматический E2E `npm run test:e2e:critic-calibration`.
- Документация `docs/critic-calibration.md`.
- Скриншоты:
  - `docs/screenshots/15-calibration-list.png`
  - `docs/screenshots/16-calibration-topics.png`
  - `docs/screenshots/17-calibration-article-review.png`
  - `docs/screenshots/18-calibration-reveal.png`
  - `docs/screenshots/19-calibration-findings.png`
  - `docs/screenshots/20-calibration-report.png`
  - `docs/screenshots/21-calibration-recommendations.png`

## 2. Модели

Добавлены:

- `CalibrationRun`
- `CalibrationTopic`
- `CalibrationArticle`
- `HumanArticleEvaluation`
- `HumanFindingEvaluation`
- `CalibrationRecommendation`

Все модели имеют `testRunId` и удаляются существующей очисткой TestRun.

## 3. Миграции

- `20261120185048_critic_calibration` — модели калибровки, связи с Article, ArticleVersion, Topic, Project.

Миграция аддитивная, существующие данные не удалялись.

## 4. Страницы

- `/critic/calibration` — создание, история, статистика.
- `/critic/calibration/<id>` — этапы, темы, генерация, blind review, оценки, findings, анализ, рекомендации.
- `/critic/calibration/<id>/article/<calibrationArticleId>` — отдельный полноэкранный reader с полным текстом.
- `/critic/calibration/<id>/compare` — сравнение двух вариантов рядом.
- `/critic/calibration/<id>/report` — полный отчёт и экспорт Markdown/JSON/CSV.
- `/inbox` — элементы калибровки и переходы Job.

## 5. API и CLI

- `POST /api/critic/calibration`
- `GET /api/critic/calibration`
- `GET /api/critic/calibration/:id`
- `POST /api/critic/calibration/:id/topics`
- `POST /api/critic/calibration/:id/select-topics`
- `POST /api/critic/calibration/:id/generate`
- `POST /api/critic/calibration/:id/run-critic`
- `POST /api/critic/calibration/:id/article-evaluation`
- `POST /api/critic/calibration/:id/finding-evaluation`
- `POST /api/critic/calibration/:id/analyze`
- `GET /api/critic/calibration/:id/report`
- `POST /api/critic/calibration/:id/complete`
- `POST /api/critic/calibration/:id/cleanup` (возвращает testRunId и фразу CLEANUP)

Все изменяющие POST-операции API проверяют `expectedStatus`, если он передан, и возвращают понятную ошибку stale state. CLI: `node scripts/critic-calibration-api.mjs create|topics|generate|review|analyze|report|cleanup`.

Дополнительные UI-действия: выбрать все рекомендуемые темы, заменить тему, предложить ещё темы, отменить прогон, пакетная оценка findings по категории.

## 6. Темы

- 10 articleTypes: HOW_TO, COMPARISON, EXPERT_ARTICLE, CHECKLIST, CASE, FAQ, REVIEW, PROBLEM_SOLUTION, DECISION_GUIDE, ANALYTICAL.
- Используется контекст проекта: продукт, аудитория, боль, потребность, направление, gap, запрос.
- При отсутствии контекста темы помечаются SYNTHETIC.
- CASE не создаёт вымышленные реальные кейсы; генератор использует синтетические/обезличенные шаблоны.
- Оператор выбирает, редактирует, заменяет, добавляет, отклоняет и подтверждает темы.
- Доступны «Выбрать все рекомендуемые» и «Предложить ещё 3» в пределах лимита.
- До подтверждения генерация невозможна.

## 7. Варианты

Базовые:

- HUMAN_LIKE_EXPERT
- GENERIC_AI_STYLE
- DERIVATIVE_COMPETITOR
- PRACTICAL_BUT_IMPERFECT

Дополнительные:

- SEO_OVEROPTIMIZED
- WELL_WRITTEN_BUT_EMPTY
- SHORT_EXCELLENT
- STRUCTURED_HOW_TO

Каждая статья:

- Article + ArticleVersion;
- variantType, anonymousLabel, expectedProfile, expectedWeaknesses, expectedStrengths, generationSeed;
- testRunId;
- productionReady=false;
- полный текст доступен в UI.

Synthetic competitors создаются как Competitor/Source с `fixture://` URL и пометкой SYNTHETIC_FIXTURE.

## 8. Blind review

- До сохранения HumanArticleEvaluation скрыты variantType, expectedProfile, Critic scores, verdict и findings.
- Показываются тема, анонимный номер варианта и полный текст.
- После сохранения результаты раскрываются.
- `initialJson` хранит первоначальную blind-оценку; `revisedJson` — пересмотр.
- Основной анализ использует первоначальную оценку.
- API также соблюдает blind review: до сохранения оценки не отдаёт `variantType`, `expectedProfile`, `expectedWeaknesses`, `expectedStrengths` и `criticReportId`.

## 9. Человеческая оценка статьи

- Overall Quality, Originality, Template Style Risk, Expert Contribution, Practical Value, Competitor Advantage (0–100).
- Verdict, confidence, полезные/слабые разделы, комментарии.
- Упрощённый режим: хороший/средний/слабый/не уверен.
- Выбор лучшего и второго варианта, либо «ни один не подходит».

## 10. Оценка findings

- TRUE_POSITIVE / PARTIALLY_CORRECT / FALSE_POSITIVE / NOT_SURE.
- Usefulness: USEFUL / PARTIALLY_USEFUL / NOISY / NOT_USEFUL.
- Severity: CORRECT / TOO_LOW / TOO_HIGH / SHOULD_NOT_EXIST.
- Причина, предлагаемая severity, keep/change/disable rule, зависимость от articleType.
- Пакетное действие «Все LOW → шум» с подтверждением.
- Пакетная оценка по категории с подтверждением и журналированием.
- Фильтры: все, только HIGH/CRITICAL, без оценки, INFO.
- Пакетные действия применяются только к findings уже оценённых статей.

## 11. Метрики

Findings:

- total, evaluated, true/partial/false positives, noisy, useful;
- usefulness rate, false-positive rate;
- severity too high/low;
- без evidence;
- по категориям, типам статей, variantType, severity.

Статьи:

- MAE и median absolute error по показателям;
- level agreement GREEN/YELLOW/RED;
- verdict agreement;
- разбивка по articleType и variantType.

Rule Performance:

- срабатывания, true/false/noisy, полезность, severity, примеры хороших и плохих findings.

## 12. Рекомендации

- ADJUST_THRESHOLD, ADJUST_WEIGHT, LOWER_SEVERITY, RAISE_SEVERITY, ADD_EXCEPTION, ARTICLE_TYPE_ONLY, DISABLE_RULE, REQUIRE_MORE_EVIDENCE, CHANGE_WORDING, NO_CHANGE.
- evidenceCount, confidence, rationale, risk, expectedEffect.
- По умолчанию только PROPOSED.
- Принять/отклонить можно вручную.
- `APPLIED_TO_TEST` и `APPLIED_TO_STAGING` только фиксируют решение в истории; действующие настройки не меняются.
- Кнопка применения к PRODUCTION отсутствует.

## 13. Защита PRODUCTION

- Калибровка доступна только в TEST.
- Все сущности имеют testRunId.
- Нет CMS publish, нет production CMS-записей.
- Recommendations не меняют `critic.*` settings автоматически.
- PRODUCTION-кнопка применения отсутствует.
- Cleanup использует существующий механизм TestRun.
- API принимает `ACCEPTED`/`REJECTED`/`APPLIED_TO_TEST`/`APPLIED_TO_STAGING` только для рекомендации своего прогона; настройки при этом не изменяются.
- Ошибка генерации сохраняется в `errorMessage`, Job переводится в `failed`, а страница предлагает вернуться к выбору тем.
- Повторная генерация идемпотентна: Brief, Competitor, Source, Article, ArticleVersion и CalibrationArticle переиспользуются.
- Имена synthetic competitors включают суффикс прогона, поэтому калибровки не конфликтуют в общем TEST-контуре.

## 14. Тесты

Добавлены:

- `tests/calibration.test.ts` — articleTypes, варианты, expectedProfile, synthetic fixtures, стадии, схема.
- `tests/calibration.integration.test.ts` — TEST-only, замена и автоподбор тем, генерация, повторная генерация без дублей, stale `expectedStatus` не переводит прогон в `failed`, readiness-переходы, blind initial/revised, пакетная оценка findings, metrics, recommendations, complete, отмена прогона.
- `scripts/e2e-critic-calibration.ts` — полный технический E2E, включая уникальность competitors и экспорт Markdown/JSON/CSV.
- обновлён `tests/jobs.test.ts` для нового job type.

## 15. Результаты проверок

- `npm run typecheck` — успешно.
- `npm run lint` — без ошибок.
- `npm test` — 20 файлов, 134 теста, все прошли.
- `npm run build` — успешно.
- `npm run test:e2e:safe` — успешно.
- `npm run test:e2e:critic` — успешно.
- `npm run test:e2e:critic-calibration` — успешно: 20 статей, 369 findings, readiness `CALIBRATION_READY_TO_COMPLETE`, 10 рекомендаций, экспорт JSON/CSV/Markdown и cleanup без остатков.
- Browser smoke: `/critic/calibration`, reader, compare, report и фильтры findings открываются без runtime-ошибок.

## 16. Calibration E2E

Сценарий проверил:

- TestRun и CalibrationRun;
- 10 тем и 10 articleTypes;
- выбор 5 тем;
- 20 статей (4 варианта × 5 тем);
- synthetic competitors с уникальными именами;
- 20 Critic reports по 4 раздела;
- findings с evidence;
- completeness;
- productionReady=false;
- blind initial/revised;
- human article evaluations;
- human finding evaluations;
- preferred variants;
- readiness `CALIBRATION_READY_TO_COMPLETE`;
- metrics;
- recommendations только PROPOSED;
- waiting-user job;
- Markdown, JSON и CSV export;
- complete;
- отсутствие публикаций;
- TestRun cleanup и отсутствие остатков.

## 17. Демонстрационный и реальный прогоны

- Demo run: `cmwpclpfo0003733wmj3dbyn6` — оставлен для ручной проверки (12 статей, 3 темы, 215 оценок findings, 11 рекомендаций, статус `waiting-user`, Job `CALIBRATION_RECOMMENDATION_REVIEW`).
- Real run: `cmwpcm2q0000173toqksig3qd` — 10 тем предложены. Пользователь выбрал 2 темы, запустил генерацию и оценил все 8 статей. Сейчас Job ожидает `CALIBRATION_FINDING_REVIEW`; findings ещё не размечены.
- Первая генерация real run остановилась на unique constraint `Competitor(projectId, name)`: имена synthetic competitors совпадали между прогонами. Исправлено суффиксом прогона; добавлены идемпотентные upsert и обработка ошибок.
- Новый реальный прогон: `cmwpdws35000173sg2elxgr6q` — 10 тем, 0 выбрано, статус `topic-selection`, Job `CALIBRATION_TOPIC_SELECTION`. Открыт для выбора тем; темы за пользователя не выбирались.
- Все три прогона используют TestRun `cmwpclpei0001733wii0jf2dp`; очистка выполняется штатным механизмом TestRun.

## 18. Известные ограничения

- Генератор статей шаблонный, не LLM. Внешняя LLM не имитируется.
- Synthetic human evaluation в E2E проверяет только технический контур, не реальную калибровку.
- Recommendations не применяются к действующим порогам автоматически; TEST/STAGING-статусы только фиксируют решение, PRODUCTION-применение требует отдельной итерации и ручного решения.
- Метрики на малой выборке не являются научной валидацией.
- Генерация выполняется в одном серверном действии: pause/resume внутри неё не поддерживается; доступны отмена, повтор после ошибки и продолжение с уже созданными статьями.
- Полноэкранное чтение и сравнение реализованы отдельными страницами; автосохранение черновика оценки и «отложить статью» не добавлялись.
- Нет Visual Researcher/Critic, изображений и production-публикации.
- Реальная калибровка требует ручной оценки пользователя.
