# Operator Inbox, readiness и безопасные прогоны

## P0

### 1–3. Лимиты исследования и продолжение блока
Комплексное исследование хранит общий safety-limit `maxResults` и отдельный `maxFindings` каждого блока. При достижении лимита:

- находки сохраняются до свободной ёмкости;
- разные findings не объединяются;
- блок получает `truncated`, `limitReached=true`, `partial=true`;
- исследование получает `researchCompleteness=PARTIAL`.

Кнопка **«Продолжить исследование этого блока»** возвращает блок в `running`, увеличивает его лимит на 10 и при необходимости общий safety-limit. Повторно уже сохранённые findings не создаются: работает дедупликация по содержимому.

### 4. Защита переходов статусов
Формы переходов передают `expectedStatus`. Действия проверяют его и меняют статус через `updateMany` с условием текущего статуса. Если статус уже изменился, возвращается сообщение «Статус … изменился: ожидался …, сейчас …». Это защищает от двух открытых вкладок, повторной отправки и гонок.

Покрыты:
- статьи: transition, approve, return;
- темы: transition;
- изображения: transition;
- публикации: draft, update, schedule, publish, refresh, return, cancel, image upload;
- задания: claim, wait, pause, resume, complete, fail, cancel, retry, dangerous resume;
- комплексные исследования: pause/resume.

### 5. waiting-user
`waiting-user` — полноценный статус задания:
- отображается в счётчиках, фильтрах и карточке задания;
- хранит `waitingFor` с причиной;
- поддерживает API `wait`, `resume`, `cancel`, `fail`, `complete`;
- опасные CMS-задания не запускаются из ожидания без фразы `ПРОВЕРЕНО: <key>`;
- попадает в Operator Inbox.

### 6. Operator Inbox
Страница `/inbox` собирает:
- задания `waiting-user`;
- ТЗ `waiting-expert` с неотвеченными обязательными вопросами;
- статьи `human-review`;
- изображения `generated/ready`;
- публикации `pending_confirmation/ready_to_publish`;
- комплексные исследования `waiting_manual`;
- Wordstat-запуски `waiting_manual`;
- Content Critic: CRITICAL/HIGH, waiting-user, RESEARCH_MORE/REVISE/DO_NOT_PUBLISH, устаревшие отчёты и статьи, готовые после Critic;
- CalibrationRun: `CALIBRATION_TOPIC_SELECTION`, `CALIBRATION_HUMAN_REVIEW`, `CALIBRATION_FINDING_REVIEW`, `CALIBRATION_RECOMMENDATION_REVIEW`, `CALIBRATION_READY_TO_COMPLETE`; прогоны в `failed` показываются с причиной ошибки.
- BenchmarkRun: `BENCHMARK_TOPIC_SELECTION`, `BENCHMARK_WRITER_REVIEW`, `BENCHMARK_CRITIC_ARENA`, `BENCHMARK_HUMAN_VALIDATION`, `BENCHMARK_REPORT_REVIEW`. Элемент ведёт на `/critic/benchmark/<run-id>` и показывает темы, Writer Arena, мутации, Critic results и human validations.

Для Critic используются существующие `waiting-user`/`waitingFor`:
`CRITIC_MISSING_SOURCES`, `CRITIC_EXPERT_INPUT`, `CRITIC_CRITICAL_FINDINGS`, `CRITIC_HIGH_FINDINGS`, `CRITIC_RESEARCH_REQUIRED`, `CRITIC_RISK_ACCEPTANCE`, `CRITIC_REVIEW_APPROVAL`.

## P1

### Readiness
- `evaluateBriefReadiness` — существующая проверка ТЗ.
- `evaluateArticleReadiness` — ТЗ, объём текста, комментарии, редактура, SEO, утверждённое изображение, Critic Readiness, production-проверки.
- `evaluatePublicationReadiness` — статья, draft, preview, CMS, productionReady, testRunId, подтверждение публикации.

Readiness отображается на страницах статьи и публикации. `productionReady` хранится у Article, ImageAsset и Publication.

### Critic Readiness
- TEST: PARTIAL допустим, findings не блокируют safe E2E, productionReady false.
- STAGING: PARTIAL с предупреждением, CRITICAL блокирует, HIGH требует решения/риска.
- PRODUCTION: COMPLETE full-review, verdict PUBLISH, без открытых CRITICAL/HIGH, REAL expertDataKind, принятые риски с resolutionNote.

### Environment
`Project.environment`: `TEST`, `STAGING`, `PRODUCTION`. Показывается в шапке приложения и меняется в карточке проекта. В `PRODUCTION` публикация требует `productionReady`.

### Тип экспертных данных
`Brief.expertDataKind`: `REAL`, `TEST`, `SYNTHETIC`, `NONE`. Задаётся в ТЗ. Для productionReady нужен `REAL`.

### Тип изображения
`ImageAsset.sourceType`: `GENERATED`, `UPLOADED`, `STOCK`, `SCREENSHOT`, `TEST_PLACEHOLDER`.

`productionReady` изображения требует:
- статус `approved`;
- наличие файла;
- не `TEST_PLACEHOLDER`;
- лицензию для `STOCK`;
- источник для `SCREENSHOT`.

## P2

### Mock CMS
`npm run cms:mock` запускает штатный mock WordPress на `http://localhost:3999`. Он поддерживает connection, draft, update, media, status и не публикует ничего наружу.

### testRunId и очистка
`Project.activeTestRunId` задаётся в `/settings`. Новые направления, темы, ТЗ, статьи, изображения, публикации, задания и исследования получают этот `testRunId`.

Очистка выполняется там же по фразе `CLEANUP <testRunId>`. Удаляются все сущности прогона; запись TestRun остаётся со статусом `cleaned` как аудит.

### Safe E2E
`npm run test:e2e:safe`:
1. поднимает mock CMS;
2. включает TEST и testRunId;
3. создаёт направление, тему, ТЗ, статью, изображение и draft;
4. проверяет readiness, preview, remote status=draft и отсутствие publish;
5. очищает прогон и восстанавливает настройки CMS.

Публикация в тесте не вызывается.

## Model Routing и Operator Inbox

`ModelRoleConfiguration` может создать `waiting-user` через `waitingFor=MODEL_REVIEWER_REQUIRED`, если `requireDifferentReviewer=true`, а reviewer не назначен или совпадает с writer. Это не скрытый fallback: Job не выбирает ту же модель молча, а показывает проблему в `/inbox` и `/settings/models`.

Дополнительно:

- `MODEL_MISMATCH` фиксируется в `Job.error` и `JobLog`, если `actualResponseModel` не совпал с requested.
- `Job.routingSnapshotJson` хранит маршрут на момент запуска; изменение настроек не меняет активный Job.
- TEST / STAGING / PRODUCTION раздельны; PRODUCTION mutation требует `APPLY MODEL ROUTING: <projectId>:PRODUCTION`.
- CODING_MODEL имеет `MANUAL_SELECTION_REQUIRED` и не переключается веб-приложением.
- PREFERENCE_MODEL — служебная роль preference learning; `PREFERENCE_PROFILE_APPROVAL` и `PREFERENCE_DRIFT_REVIEW` используют существующий Inbox.
- Preference context не отменяет fact-check, не понижает severity и не подменяет compliance/safety.
- TOKEN_OPTIMIZER_MODEL — служебная роль token efficiency; `TOKEN_OPTIMIZATION_REVIEW`, `TOKEN_EXPERIMENT_REVIEW`, `TOKEN_BUDGET_WARNING`, `TOKEN_BUDGET_EXCEEDED`, `TOKEN_QUALITY_REGRESSION`, `TOKEN_CACHE_MISS_SPIKE`, `TOKEN_ROUTING_RECOMMENDATION` и `TOKEN_EFFICIENCY_INITIAL_REVIEW` используют существующий Inbox.
- Токен-бюджет проверяется до следующего вызова; завершённая критическая операция и публикация после выполненной проверки не отменяются.

Подробно: [`docs/model-routing.md`](model-routing.md), [`docs/token-efficiency.md`](token-efficiency.md).
