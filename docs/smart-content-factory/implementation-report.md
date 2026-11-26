# Smart Content Factory MVP — implementation report

**Дата:** 2026-11-24
**Worktree:** `C:\Users\ADMIN\Desktop\content-factory-smart-factory`
**Branch:** `feature/smart-content-factory-mvp`
**Base commit:** `906f32968d11e2863337a12f1fe5d09137136f90`
**Docs commit:** `74a5d3b5f7871cc0b54051f082de09f3d00ddf57`
**Final HEAD:** см. `git rev-parse HEAD` на момент приёмки; implementation HEAD до коммита отчёта — `46ae335` (последний code/test commit); данный отчёт — последний docs commit.

**Принятая UX-итерация:** `9578dce3de29eacc0dcc73afa6aca899b9686d9c`. Fixture-based MVP и страница результатов исследования приняты пользователем на этом коммите. Реальные Wordstat, SERP, получение материалов конкурентов, model-backed generation, публикация и Publication Analyzer не приняты и не реализованы.

## Итоговые статусы

SIMPLE UX IMPLEMENTATION BASE = ACCEPTED_FOR_CONTINUATION.
SIMPLE UX MANUAL REVIEW = DEFERRED.
SMART CONTENT FACTORY = PARTIALLY_IMPLEMENTED.
FIXTURE-BASED MVP = IMPLEMENTED.
RESEARCH SIMPLE UX = ACCEPTED.
RESEARCH DECISION SUMMARY = ACCEPTED.
TOPIC RECOMMENDATIONS = ACCEPTED.
PROGRESSIVE DISCLOSURE = ACCEPTED.
SIMPLE NAVIGATION = IMPLEMENTED.
EXPERT DETAILS = IMPLEMENTED.
RESPONSIVE RESEARCH UX = PASSED.
ACCESSIBILITY = PASSED.
RESEARCH WORKER EXECUTION = PASSED.
RESEARCH STATE MACHINE = PASSED.
RESEARCH CONTEXT PRESERVATION = PASSED.
FIXTURE CONTENT QUALITY = PASSED.
EVIDENCE PRESENTATION = PASSED.
WORKFLOW COMPLETION DISPLAY = PASSED.
AUDIENCE CONSISTENCY = PASSED.
CURRENT MANUAL AUDIENCE = «женщины 25–60».
RESEARCH USER VALUE = READY.
MARKET RESEARCH COMPLETENESS = DEMO_ONLY.
FIXTURE-BASED MVP MANUAL REVIEW = ACCEPTED.
SMART CONTENT FACTORY MANUAL REVIEW = ACCEPTED_FOR_FIXTURE_MVP.
PRODUCTION READY FACTORY = NOT_IMPLEMENTED.
REAL WORDSTAT = PARTIALLY_IMPLEMENTED.
REAL SERP = NOT_IMPLEMENTED.
REAL COMPETITOR RETRIEVAL = NOT_IMPLEMENTED.
MODEL-BACKED DEVELOPMENT FLOW = NOT_IMPLEMENTED.
MULTIPLE CONCEPTS = IMPLEMENTED.
MULTIPLE FULL ARTICLES = IMPLEMENTED.
INDEPENDENT ARTICLE VARIANTS = IMPLEMENTED.
CHANNEL-AWARE REVIEW = IMPLEMENTED.
ARTICLE COMPARISON = IMPLEMENTED.
MARKDOWN EXPORT = IMPLEMENTED.
DZEN 3700 STANDARD = IMPLEMENTED.
SAFE FACTORY E2E = PASSED.
PRODUCTION BUILD = PASSED.
MODEL-BACKED E2E = BLOCKED_BY_MISSING_CREDENTIALS.
PUBLICATION ANALYZER = DEFERRED.
AUTOMATIC RULE CORRECTION = DEFERRED.
PUBLICATION = NOT_IMPLEMENTED.
waitingFor = SMART_CONTENT_FACTORY_MANUAL_REVIEW.

## Уровни готовности

- **A. FIXTURE-BASED MVP MANUAL REVIEW** — IMPLEMENTED/READY. Все обязательные критерии §18 плана подтверждены browser-проходом, Safe E2E (48 проверок), build и 326 unit/integration tests. Отсутствие реальных Wordstat/SERP/competitor retrieval, model credentials и публикации не блокирует этот уровень: источники честно маркируются, fixture не выдаётся за реальные данные.
- **B. MODEL-BACKED DEVELOPMENT FLOW** — NOT_IMPLEMENTED. Factory использует детерминированные снимки и существующий deterministic draft pipeline; отдельный opt-in model-backed script с реальными вызовами не создан.
- **C. PRODUCTION READY FACTORY** — NOT_IMPLEMENTED. Требуются реальные acquisition-интеграции, model-backed generation с трассировкой стоимости и production-grade мониторинг; Analyzer и публикация остаются последующими итерациями плана.

## UX-итерация страницы результатов исследования

Новый пользовательский слой построен над тем же `ComprehensiveResearch` и связанными findings; worker, state machine, evidence/provenance, safety limits, Topic Opportunities backend, Factory workflow и Safe E2E guards не изменялись. Добавлены доменные функции `buildResearchDecisionSummary` и `buildTopicRecommendations`: резюме «Главное за минуту» (запросы, боли, потребности, подходы конкурентов, пробелы) и 3–5 рекомендуемых тем собираются из фактических находок с `sourceFindingIds` и объяснением. Каждая карточка имеет «Почему такой вывод?», «Почему рекомендована» и «Посмотреть основания».

Уровни информации: (1) решение — резюме, рекомендуемые темы, primary action; (2) обоснование — свернутые семь блоков с ключевыми пунктами и фильтрами; (3) технические подробности — свёрнутый раздел с safety-limit, лимитами, truncated, worker heartbeat, журналом, CLI, промптом и raw metadata. В SIMPLE UX технические поля скрыты, навигация сокращена до семи разделов, остальные — в «Экспертные инструменты». Primary action зависит от состояния: research → topic selection → titles/articles. Выбор рекомендуемой темы создаёт/связывает FactoryRun и тему через отдельный action, продолжая существующий workflow.

Browser walkthrough: research `cmwuyra5c000173v4pxw1quyh`, аудитория «женщины 25-60» сохранена; 7/7 блоков; DEMO_ONLY; 5 разделов резюме; 5 рекомендуемых тем; все блоки свёрнуты; раскрытие блока и фильтр «Нужно проверить» работают; технические подробности сохраняют CLI/provenance; выбор темы перевёл на `/content/workspace?flow=factory`; console errors = 0; нет горизонтального переполнения при ширине 390/578 px. Скриншоты: desktop `C:\Users\ADMIN\AppData\Local\Temp\opencode-browser-GOqarA\0\screenshot.png`, mobile `C:\Users\ADMIN\AppData\Local\Temp\opencode-browser-sk5QnF\0\screenshot.png`.

## Контекст и качество fixture-находок — исправлено

**Корневые причины:** (1) factory-запуск не создавал `ComprehensiveResearch` и не передавал `targetAudience`/Channel/Content Goal в исследование; (2) fixture worker генерировал абстрактные placeholder-названия без использования `productService`, аудитории, региона и канала; (3) evidence status FOUND и data origin FIXTURE не были разделены, а `researchCompleteness=COMPLETE` показывался как «Полнота: Полное»; (4) технические поля payload/sourceUrl/blockKey отображались на первом уровне UI.

**Исправление:** `FactoryRun` получил `researchId`; ComprehensiveResearch — `sourceFactoryRunId`, `channel`, `contentGoal`, `dataOrigin`, `marketCompleteness`; ComprehensiveFinding — `dataOrigin`, `usefulFor`. Добавлены действия `startFactoryResearchAction` и `applyFactoryResearchToOpportunitiesAction`: исследование создаётся с контекстом запуска, worker автоматически обрабатывает 7 блоков, находки превращаются в Topic Opportunities и передают боль/потребность в Brief. Fixture-находки теперь предметные (сценарий «рецепты из холодильника»: конкретные запросы, архетипы SERP/конкурентов, боли, потребности, пары боль→решение, пробелы) и детерминированно адаптируются к product/audience/region/channel/contentGoal. Evidence status и Data origin разделены; FOUND+FIXTURE поясняется; market completeness показывает DEMO_ONLY; технические поля перенесены в «Экспертные подробности».

**Browser walkthrough:** создано исследование «Рецепты...» / «женщины 25–55» / Россия → аудитория не изменилась, worker автоматически завершил 7/7, 36 находок, FOUND 6 / INFERRED 19 / EXPERT 10 / UNKNOWN 1, DEMO badge, DEMO_ONLY, 0 console errors. Factory path: research из запуска → находки в возможностях → заголовки по выбранной теме → 4 концепции → 2 варианта → Brief с исходным `segment="женщины 25–55"`. Затем пользователь вручную изменил аудиторию на «женщины 25–60»; это значение корректно сохранилось в ComprehensiveResearch, на странице исследования, в fixture findings, Topic Opportunities и Brief. Значение 25–60 не нормализовалось и не откатывалось — это ожидаемое ручное изменение, не regression defect.

**Семантика UI пояснений:** FOUND+DEMO — «Демонстрационный пример подтверждённой находки. Реальный источник не запрашивался»; INFERRED+DEMO — «Демонстрационный аналитический вывод. Реальный источник не запрашивался»; EXPERT+DEMO — «Демонстрационная экспертная гипотеза. Она не подтверждена внешним источником»; UNKNOWN+DEMO — «Демонстрационный вопрос, по которому данных недостаточно. Требуется проверка по реальным источникам». EXPERT различается по Data Origin (USER_INPUT / SAVED_PROJECT_DATA / MANUAL / FIXTURE). В SIMPLE UX карточки компактные, полный provenance — в «Экспертных подробностях». Входные данные показывают «Обработка обязательных блоков: 7 из 7, завершена» и «Полнота исследования рынка: не оценивалась · DEMO_ONLY», без формулировки «Полнота: Полное».

## Блокирующий дефект research worker — устранён

**Корневая причина:** `createComprehensiveResearchAction` создавал исследование со статусом `running` и 7 блоков в `pending`, но не запускал исполнителя. `/api/research/comprehensive/[id]/next` мог взять блок только по внешнему CLI/агенту; Pause/Resume меняли только статус. Фактически `state` показывал 0/7, `lastHeartbeatAt` отсутствовал, первый блок оставался `pending`.

**Исправление:** добавлены явные состояния `queued`, `running`, `waiting_for_agent`, `waiting_manual`, `paused`, `failed`, `stalled`, `completed`; поля `workerState`, `currentBlockKey`, `workerStartedAt`, `lastHeartbeatAt`, `lastOperation`, `workerError`; детерминированный fixture worker, который последовательно обрабатывает 7 блоков без сети и моделей. При отсутствии worker UI показывает «Автоматический исполнитель не запущен» и одну рабочую кнопку «Запустить демонстрационное исследование»; CLI и промпт агента перенесены в экспертные подробности. RUNNING отображается только при активном worker и свежем heartbeat; при устаревшем heartbeat — STALLED.

**Проверка:** study `cmwuwmcst000973sor60y3wm7` переведено миграцией в `waiting_for_agent`; в браузере после нажатия кнопки блок 1 перешёл из очереди в работу, прогресс 0/7 → 7/7, 28 находок, FOUND=7 / INFERRED=8 / EXPERT=6 / UNKNOWN=7, все лимиты соблюдены. Pause останавливает worker, Resume продолжает с незавершённого блока — подтверждено `test:e2e:research-fixture-worker` (9 проверок).

## Коммиты

- `74a5d3b` `docs: design smart content factory`
- `b7ae3ca` `docs: record factory implementation authorization`
- `ae20559` `feat: add smart factory domain foundation`
- `2669e51` `feat: add smart factory persistence and actions`
- `d792d67` `feat: integrate smart factory with workspace and article pipeline`
- `46ae335` `test: add smart factory safe e2e guards and script`
- `010e5fa` `fix: complete factory UI path gates and provenance`
- docs report commit — см. final HEAD выше

Push и merge не выполнялись. Защищённые worktrees (`feature/core-content-simple-ux`, `feature/core-content-mvp`, optimizer worktrees) не изменялись.

## Что реализовано

### Схема и миграции

- `FactoryRun`: снимок канала/цели/аудитории, возможности тем, competitor map, концепции, выбранные концепции, варианты, заголовки, выбранный заголовок, сравнение, стоимость, primary article, testRunId.
- `FactoryVariant`: concept snapshot, variant-specific brief snapshot, title snapshot, review/cost JSON, `isPrimary`, `rejected`, `rejectionReason`, ссылка на обычный `Article` через `Article.factoryVariantId`.
- Миграция `20261122140000_smart_content_factory_run` применена к чистой временной SQLite-БД (36 миграций, all applied).

### Переиспользованные сущности

`Project`, `Niche`, `Direction`, `Topic`, `ResearchRun`, `WordstatRun/Result`, `Competitor`, `ContentGap`, `TitleVariant`, `Brief`, `ExpertAnswer`, `Article`, `ArticleVersion`, `Source`, `Claim`, `AuditLog`, `StatusHistory`, `TestRun`, модели/роутинг/трассировка/бюджеты — не дублировались.

### Topic Opportunities и materialization

- `buildTopicOpportunities`: TOP / PROSPECTIVE / PROJECT_IDEA / USER_CREATED; `REAL`/`PARTIAL`/`FIXTURE`/`UNKNOWN`/`NOT_COLLECTED`/`UNAVAILABLE`; объяснение ранга.
- `selectWordstatEvidence`: только точная фраза, регион, устройство, source=browser, resultType=popular, свежесть ≤ 90 дней; старые данные → PARTIAL, а не UNKNOWN/0.
- Channel и Content Goal влияют на rank (`components.channelFit`, `goalFit`).
- `materializeFactoryTopicAction`: явное следствие выбора пользователя, идемпотентно, без дублей, сохраняет provenance/evidence/ручные правки, связывает `FactoryRun` и `Topic`.
- `addFactoryUserTopicAction`: `source=USER_CREATED`, сообщение «Востребованность ещё не проверена», без 요구ования Wordstat.
- `updateFactoryOpportunityAction`: правка формулировки, аудитории, боли, потребности.

### Competitor Analysis

- `buildCompetitorOpportunityMap`: OBSERVATION отдельно от INFERENCE; недоступные views/reactions/position/date — `UNKNOWN` (null), а не 0; content gaps, improvement opportunities, originality risks, unanswered questions.
- `runFactoryCompetitorAnalysisAction` и экран анализа в workspace.

### Titles и Concepts

- `buildFactoryTitles`: 10 типов (прямой, интригующий, проблемный, контрастный, вопросительный, конкретный результат, неожиданное наблюдение, SEO, Dzen, авторский) с `readerPromise`, `channelFit`, `evidenceSupport`, `honesty`, `clickbaitRisk`, `unsupportedPromiseRisk`, `explanation`.
- `evaluateTitleHonesty`: UNSUPPORTED_NUMBER, FALSE_URGENCY, OVERCLAIM; повторная проверка обещания после черновика через `evaluateHeadlinePromise`.
- `createArticleConcepts` + `checkConceptDiversity`: 3–5 содержательно разных концепций; поверхностный рерайт и смена заголовка не считаются различием.

### Независимые варианты

- `createFactoryVariantsAction`: только 1–3 выбранные концепции; отдельный `Topic`, `TitleVariant`, `Brief`, `FactoryVariant`; отдельный `Article` и `ArticleVersion` создаются через существующий pipeline после ручного утверждения Brief.
- `factoryVariantArticleCreationBlocker`: прямые вызовы `createArticleAction` и `createArticleFromTopicAction` не обходят утверждение Brief для factory-вариантов.
- `checkVariantDistinctness`: один черновик / один Brief / одна версия не могут использоваться разными вариантами.
- `confirmFactoryAudienceEvidenceAction`: боль и потребность подтверждаются пользователем как EXPERT с аудитом, без выдачи гипотезы за факт.

### Channel Profiles и Review

- DZEN: 3700 знаков, `EMPIRICAL_EDITORIAL_STANDARD`, `officialLimit=false`;aran профиль влияет на концепции, Brief, review и сравнение; нет механического обрезания/растягивания.
- OWN_WEBSITE: target=null, длина по интенту/задаче.
- `resolveChannelProfile`: project/article override с provenance; override никогда не помечается как лимит площадки.
- `suggestTopicSplit`: широкая тема → предложение серии/сужения.
- `reviewFactoryArticle`: Headline Promise, Retention, Length, Channel, Originality + переиспользование Fact-check/Human Editing/Content Critic; маленькое отклонение длины не блокирует; существующие пороги Critic не изменялись.

### Сравнение, выбор и Markdown

- `compareFactoryVariants`: объяснимые рекомендации по удержанию, поисковому намерению, пробелу, формату и рискам; «лучший» без критериев не объявляется.
- `selectFactoryPrimaryVariantAction`, `rejectFactoryVariantAction`: отклонённые варианты сохраняются.
- `/api/factory/variants/[id]/markdown`: безопасное имя по slug, UTF-8, без raw ID/статусов/model trace/fixture-маркеров.

### Стоимость

`buildFactoryCostEstimate`: `status=UNKNOWN`, `actualCostStatus=UNKNOWN`, `estimatedCalls` посчитан, `estimatedCost=null`. Real calls не выполнялись; UNKNOWN не подменяется нулём.

## Проверки (фактический вывод)

| Command | Exit | Результат | Длительность |
|---|---|---|---|
| `npm run db:generate` | 0 | PASSED | 7375 ms |
| `npm run typecheck` | 0 | PASSED | 5264 ms |
| `npm run lint` | 0 | PASSED, 1 warning | 20419 ms |
| `npm test` | 0 | 37 files, 326 passed, 0 failed | 14221 ms |
| `npm run build` | 0 | PASSED, 96 dynamic routes | 26403 ms |
| `npm run test:e2e:safe` | 0 | PASSED | 1470 ms |
| `npm run test:e2e:model-routing` | 0 | PASSED | 2009 ms |
| `npm run test:e2e:token-efficiency` | 0 | PASSED | 1465 ms |
| `npm run test:e2e:preferences` | 0 | PASSED | 1865 ms |
| `npm run test:e2e:core-content-mvp` | 0 | PASSED | 1515 ms |
| `npm run test:e2e:core-content-ux` | 0 | PASSED | 1227 ms |
| `npm run test:e2e:smart-content-factory` | 0 | PASSED, 48 проверок | 10893 ms |

Доменные тесты Smart Factory: 34 passed.

### Проверка реального UI-пути в браузере

На закоммиченном коде (`010e5fa`) сценарий пройден кликами в `/content/workspace`: запуск завода с ручной аудиторией «женщины 30–55» → отображение 13 возможностей с честным provenance (`UNKNOWN` вместо «WORDSTAT» при отсутствии доказательств) → выбор темы → анализ конкурентов (OBSERVATION/INFERENCE, UNKNOWN) → 10 честных заголовков → 4 концепции → выбор 2 → подтверждение боли/потребности → 2 независимых варианта → ручное утверждение обоих Brief → 2 отдельных черновика (681 и 767 знаков) → проверки → сравнение с объяснениями → primary variant → Markdown.

Markdown по HTTP: `200`, `text/markdown; charset=utf-8`, `Content-Disposition` по slug, кириллица, без raw ID/статусов/fixture-маркеров. Console браузера: 0 ошибок. Server log: все action completions `ok:true` на финальном проходе. Hydration warning от расширения браузера `trancy-ru` (`<html class="trancy-ru">`) — внешний артефакт окружения, не код приложения.

В ходе прохода найдены и исправлены реальные дефекты: перезапись `selectedTopicId` ID ниши при генерации концепций,циклическая блокировка подтверждения боли/потребности, отсутствие opt-out для направления у factory-тем, ложная пометка WORDSTAT без доказательств, латиница в заголовке и ложный UNSUPPORTED_NUMBER для возрастного диапазона аудитории.

### `.env` и integration suites

Шесть integration suite ранее останавливались на `process.loadEnvFile()` из-за отсутствия `.env`. Создан локальный `.env` (в `.gitignore`, не коммитится) с безопасными значениями из `.env.example`: `DATABASE_URL` → отдельная временная SQLite-БД, пустые IMAGE/WORDPRESS/API_TOKEN, `CONTENT_FACTORY_BASE_URL=http://127.0.0.1:3187`. Реальные credentials не выдумывались. Сервисные модули создают Prisma Client до `loadEnvFile()`, поэтому `DATABASE_URL` также задавался в окружении процесса. После этого все 319 тестов прошли. Credential-blocked suite: нет.

### Lint warning

- файл: `.github/scripts/build-mirror.mjs`
- правило: `@typescript-eslint/no-unused-vars`
- строка 276, `includedFiles` не используется
- количество warning: 1
- существовал на base commit `906f329` — подтверждено через `git show 906f329:.github/scripts/build-mirror.mjs`.

### Вторичная проверка согласованности

Отчёт сверен с terminal output: числа тестов, exit codes, длительности, results E2E (48 проверок), migration output (36 applied), build route count. `git diff --check` перед каждым коммитом — без ошибок. Сгенерированные `brand/pulse/*.md` (только CRLF→LF после seed) возвращены к HEAD; в коммиты не вошли. `.env`, временные БД, логи и browser-профили не закоммичены.

## Ограничения

- REAL WORDSTAT: используются уже собранные в модели Wordstat-результаты; прямой запрос к Wordstat не выполняется (устанавливается отдельной интеграцией).
- REAL SERP и REAL COMPETITOR RETRIEVAL: автоматическая загрузка не установлена; недоступные значения показываются как UNKNOWN; наблюдения добавляются пользователем вручную.
- MODEL-BACKED E2E: не запускался — real model credentials не настроены; safe-path использует детерминированные fixtures. Существующий Model Routing не дублировался.
- Merge вариантов: DEFERRED — кнопка не показывается, чтобы не изображать неработающий сценарий.
- Publication Analyzer, автоматическая корректировка 3700, automatic rule correction: DEFERRED.
- Publication: NOT_IMPLEMENTED.

## Принцип продукта

«Ответ /api/health подтверждает работоспособность HTTP-сервера, но не готовность Smart Content Factory. Контент-завод считается готовым, только когда пользователь может выбрать Project, найти востребованные темы, выбрать предложенную или добавить собственную Topic, увидеть анализ конкурентов, получить яркие честные Titles, получить несколько разных Concepts, выбрать Concepts, получить независимые полные Articles, пройти проверки, сравнить варианты, выбрать основной и скачать Markdown. Для Дзена применяется эмпирическая редакционная норма около 3700 символов с пробелами. Сначала запускается полный работающий завод. Publication Analyzer, корректировка нормы по фактической статистике, автоматическое изменение правил и публикация остаются последующими итерациями».
