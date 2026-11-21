# Content Critic: отчёт о реализации

Дата: 2026-11-20
Проект: Content Factory
Публикация в интернет: не выполнялась.

## 1. Что добавлено

- Единый Content Critic с режимами `originality`, `ai-style`, `added-value`, `competitor-challenge`, `full-review`.
- Отдельный агент `.opencode/agents/content-critic.md`.
- Skill `.opencode/skills/content-critic/SKILL.md`.
- Команда `.opencode/commands/critic.md`.
- CLI `node scripts/critic-api.mjs <articleId> <mode> [--force]`.
- API `POST /api/critic/review`.
- Страница `/critic` и вкладка «Критик» в статье.
- Интеграция с Article Readiness, Publication Readiness, Operator Inbox, Job, TestRun и AuditLog.
- Настройки Content Critic в `/settings`.
- Safe-E2E `npm run test:e2e:critic`.
- Документация `docs/content-critic.md`.
- Скриншоты:
  - `docs/screenshots/10-critic-report.png`
  - `docs/screenshots/11-critic-list.png`
  - `docs/screenshots/12-critic-article.png`
  - `docs/screenshots/13-inbox-critic.png`
  - `docs/screenshots/14-critic-settings.png`

## 2. Какие модели изменены

Добавлены:

- `ContentCriticReport`
- `CriticSection`
- `CriticFinding`

Дополнены:

- `Article` — связь с отчётами, статус `content-critic`.
- `ArticleVersion` — связь с отчётами.
- `Project` — связь с отчётами.
- `Job` — `mode`, `reportId`, `inputFingerprint`; `currentStage`/`attempts` используются как currentStep/retryCount.
- `Source` — `competitorId`, `testRunId`.
- `Claim` — `testRunId`.
- `Competitor` — `testRunId`.

Существующие механизмы не переделывались: лимиты исследования, `researchCompleteness`, `PARTIAL/truncated`, continue/dedup, `expectedStatus`, `waiting-user`, Inbox, readiness, environments, expertDataKind, sourceType, productionReady, Mock CMS, TestRun.

## 3. Какие миграции созданы

- `20261120180553_content_critic` — модели отчёта, секций и findings, поля Job, testRunId у Source/Claim/Competitor.
- `20261120181742_content_critic_source_link` — `Source.competitorId`.

Миграции аддитивные, без удаления существующих данных. Старые статьи не имеют отчётов и отображаются как `NOT_CHECKED`. Существующий `productionReady` не переключался в `true`.

## 4. Маршруты и страницы

- `/critic` — отчёты, фильтры, статистика, запуск full-review.
- `/articles/[id]#critic` — вкладка «Критик», отчёт, история, действия.
- `/inbox` — CRITICAL/HIGH, waiting-user, RESEARCH_MORE/REVISE/DO_NOT_PUBLISH, outdated, ready.
- `/settings` — настройки Content Critic.
- `POST /api/critic/review` — запуск через API.
- `scripts/critic-api.mjs` — CLI.

## 5. Статусы

Article:

`... → seo-review → content-critic → human-review → ...`

Отчёт: `queued`, `running`, `waiting-user`, `completed`, `failed`, `superseded`.

Finding: `OPEN`, `ACCEPTED`, `FIXED`, `FALSE_POSITIVE`, `WONT_FIX`.

Verdict: `PUBLISH`, `REVISE`, `RESEARCH_MORE`, `DO_NOT_PUBLISH`.

Completeness: `COMPLETE`, `PARTIAL`, `INSUFFICIENT_DATA`.

Все переходы Article/Job используют `expectedStatus`.

## 6. inputFingerprint

SHA-256 от стабильного JSON:

- articleId;
- articleVersionId;
- hash Markdown;
- ТЗ;
- экспертные ответы;
- источники;
- конкурентные материалы;
- mode;
- rules version.

Одинаковый fingerprint возвращает существующий отчёт. Изменение данных создаёт новый отчёт, старый получает `superseded`.

## 7. Влияние на readiness

Article Readiness содержит блок Critic Readiness:

- отчёт текущей версии;
- fingerprint;
- completeness;
- CRITICAL/HIGH;
- verdict;
- принятые риски с `resolutionNote`;
- outdated/superseded.

Правила:

- TEST: PARTIAL допустим, findings не блокируют safe E2E, productionReady false для тестовых признаков.
- STAGING: PARTIAL с предупреждением, CRITICAL блокирует, HIGH требует решения/риска.
- PRODUCTION: COMPLETE, verdict PUBLISH, без открытых CRITICAL/HIGH, REAL expertDataKind, без testRunId.

Publication Readiness использует Article Readiness. В PRODUCTION publish блокируется без productionReady.

## 8. Operator Inbox

Добавлены элементы Critic и счётчик. Используются существующие `waiting-user`/`waitingFor`:

`CRITIC_MISSING_SOURCES`, `CRITIC_EXPERT_INPUT`, `CRITIC_CRITICAL_FINDINGS`, `CRITIC_HIGH_FINDINGS`, `CRITIC_RESEARCH_REQUIRED`, `CRITIC_RISK_ACCEPTANCE`, `CRITIC_REVIEW_APPROVAL`.

Отдельный Inbox не создавался.

## 9. Настройки

- `critic.enabled`;
- `critic.required_full_review`;
- пороги higher-better/higher-worse;
- max competitors;
- max internal articles;
- min evidence;
- blocking severity по environment;
- completeness rules;
- freshness конкурентов;
- auto-fix;
- risk acceptance role/note requirement.

Изменения журналируются в AuditLog.

## 10. Тесты

Добавлены:

- `tests/content-critic.test.ts` — режимы, evidence, fingerprint, readiness, fixes, schemas.
- `tests/content-critic.integration.test.ts` — привязка к ArticleVersion, идемпотентность, superseded, fingerprint.
- `tests/content-critic-ui.test.ts` — запрещённые формулировки в UI.
- `scripts/e2e-critic.ts` — safe-E2E.

Обновлены тесты статусов и Job types.

## 11. Результаты проверок

- `npm run typecheck` — успешно.
- `npm run lint` — без ошибок.
- `npm test` — 18 файлов, 124 теста, все прошли.
- `npm run build` — успешно.

## 12. Safe-E2E

`npm run test:e2e:safe` — успешно: TEST, mock CMS, draft, preview, remote status draft, publish не вызывался, очистка выполнена.

## 13. Critic E2E

`npm run test:e2e:critic` — успешно:

- Mock CMS;
- TEST и TestRun;
- синтетические конкуренты и источники;
- full-review;
- 4 раздела;
- findings с evidence;
- verdict;
- productionReady=false в TEST;
- идемпотентный повтор;
- автоисправление в новой версии;
- superseded;
- повторная проверка;
- CMS draft и preview;
- remote status=draft;
- publish не вызывался;
- очистка TestRun.

## 14. Ограничения

- Анализатор эвристический, не LLM. Он не заменяет экспертную редактуру.
- Сравнение с конкурентами ограничено сохранёнными материалами. Если сохранён только URL, отчёт помечает неполноту.
- Автоисправление ограничено безопасными шаблонными конструкциями. Факты, источники и экспертные данные не меняются.
- E2E-скрипты используют общий проект и настройки; запускать их нужно последовательно, не параллельно.
- Старые статьи без отчёта показываются как NOT_CHECKED и не получают productionReady.
- Confidence evidence рассчитывается эвристически через similarity/наличие фрагмента.

## 15. Что пока не реализовано

- Visual Researcher, Visual Critic, поиск изображений и проверка лицензий.
- Автоматическая production-публикация.
- Обход AI-detectors (намеренно запрещён).
- LLM-генерация правок и сложная семантическая кластеризация аргументов.
- Отдельные агенты originality/ai-style/added-value/competitor.

## 16. Что требует ручной проверки

- Стартовые пороги GREEN/YELLOW/RED.
- Политика принятия риска и роль.
- Достаточность evidence для HIGH/CRITICAL в реальных материалах.
- Качество сравнения с конкурентами при неполных сохранённых текстах.
- Формулировки автоисправлений на реальных статьях.
- Реальный CMS и production-контур.
