# Архитектура Content Factory

## 1. Назначение

Content Factory — локальное веб-приложение для управления автоматизированным контент-заводом. Пользователь работает с заводом через интерфейс, а OpenCode выполняет исследовательские, редакционные и технические задания: собирает данные Wordstat через установленный браузерный skill, готовит брифы, проверяет факты, выполняет SEO-ревью и возвращает результаты в приложение.

Ключевой принцип: **приложение — источник истины и очередь работ, агент — исполнитель**. Все изменения проходят через доменные правила, фиксируются в журнале и истории статусов.

## 2. Границы MVP

| Область | В MVP | Намеренно отключено |
| --- | --- | --- |
| Публикация | Черновик (`draft`), двухшаговое подтверждение `publish` | Реальный вызов CMS |
| Изображения | Промпты, alt-тексты, ручные ассеты, статусы | Генерация изображений моделью |
| Исследования | Wordstat через браузерный skill | Wordstat API |
| Секреты | Только переменные окружения | Хранение токенов/паролей в БД и коде |
| Интеграция с агентом | Локальный HTTP API с Bearer-токеном | Публичный доступ из интернета |

## 3. Технологический стек

- **Next.js 16** (App Router, Server Components, Server Actions)
- **React 19** + **TypeScript 5.9**
- **SQLite** через **Prisma 6**
- **Zod 4** — валидация форм и API
- **Tailwind CSS 4** (CSS-first конфигурация)
- **react-markdown + remark-gfm** — предпросмотр статей
- **Vitest 5** — модульные тесты

## 4. Слои приложения

```
src/
  app/                    маршруты и страницы (App Router)
    api/                  локальный HTTP API для OpenCode
    <раздел>/page.tsx     страницы 11 разделов
  actions/                server actions: валидация, транзакция, аудит
  components/             UI-компоненты (server + client)
  lib/                    доменные модули и инфраструктура
prisma/
  schema.prisma           схема БД
  migrations/             миграции
  seed.ts                 демонстрационные данные
tests/                    модульные тесты
docs/                     архитектура и аудит skill
```

Правило зависимостей: `app → actions → lib → prisma`. Обратных зависимостей нет. Страницы не пишут в БД напрямую — только через server actions или API-маршруты.

## 5. Модель данных

25 обязательных сущностей и служебная `StatusHistory`.

### Контур проекта
- `Project` — корень агрегата, к нему привязано всё остальное.
- `Audience`, `Product`, `Competitor` — контекст аудитории и рынка.

### Исследования
- `ResearchRun` — запуск исследования (регион, статус, источник).
- `SeedQuery` — запросы, которые агент вводит в Wordstat.
- `Keyword`, `KeywordCluster` — нормализованные фразы и их группы.
- `PainPoint`, `AudienceNeed` — боли и потребности.
- `CompetitorSolution`, `ContentGap` — решения конкурентов и контентные пробелы.

### Производство контента
- `Direction` → `Topic` → `Brief` → `Article`
- `ExpertAnswer` — ответы эксперта на вопросы брифа.
- `ArticleVersion` — иммутабельная версия текста при каждом сохранении.
- `Source`, `Claim` — источники и проверяемые утверждения.
- `ImageAsset` — план изображения: назначение, формат, место, соотношение сторон, допустимость генерации, реальный скриншот, промпт, модель, параметры, исходный файл, web-версия, alt, подпись, статус и вариант.
- `Publication` — публикация и её подтверждение.
- CMS: интерфейс `CmsAdapter` и WordPress-адаптер в `src/lib/cms/`. `Publication` хранит провайдера, external ID, slug, preview URL, remote status, featured media, последний ответ CMS и время проверки. `CmsCache` хранит категории и теги.
- `Job` — локальная очередь: тип, входные данные, статус, прогресс, этап, результат, ошибка, попытки, lease (`lockedBy`/`heartbeatAt`), связанный объект и ключ идемпотентности. `JobLog` — журналы задания. Восстановление после перезапуска и правила безопасного повтора — `src/lib/jobs/queue.ts`.

### Направления и темы
- `Direction` — кандидат/утверждённое направление: продукт, сегмент, основная боль и потребность, воронка, экспертиза, форматы, коммерческая связь, доказательства, предположения, `status` и `approvedAt`.
- `DirectionCluster` — связь направления с поисковыми кластерами.
- Объединённые/разделённые направления связаны self-relations `mergedInto` и `splitFrom`.
- `Topic` — паспорт темы: запросы и частотность, динамика, регион, интент, сегмент, боль, потребность, продукт, кластер, конкурентные решения, пробел, угол, формат, экспертные сведения, сложность, проверка каннибализации, сводка выдачи и статус.
- Внутренняя оценка темы: девять полей `score*` (0–5) и настраиваемые веса в настройке `topics.score_weights`. Расчёт — `src/lib/topic-score.ts`; оценка служит только для приоритизации и не является прогнозом позиции в поиске.
- `Brief` — техническое задание: контекст, запросы, SEO-поля, структура, конкуренты, пробел, угол, источники, FAQ, практические материалы, ссылки, CTA, иллюстрации, критерии и запреты. Готовность считается в `src/lib/brief-readiness.ts`; статус `waiting-expert` блокирует статью.
- `ExpertAnswer` — обязательные вопросы эксперту; ответы и `answeredAt` участвуют в проверке готовности ТЗ.
- `Article` хранит Markdown, SEO-поля, `workflowJson` (шаги производства и замечания первого черновика) и `autosavedAt`.
- `ArticleVersion` — снимок текста при явном сохранении и утверждении; версии сравниваются построчно.
- `ArticleComment` — комментарии редактора; открытые комментарии блокируют утверждение.
- Форматы темы заданы в `src/lib/topic-formats.ts`; `suggestTopicFormat` подбирает формат по запросу и интенту, а не превращает каждый кластер в статью.
- Нормализация запросов, очистка мусора и проверка каннибализации — `src/lib/topics.ts`.
- Создание тем и статей требует `Direction.status = "approved"`; проверка выполняется в server actions.

### Матрица возможностей
- `PainPoint` расширен сегментом, контекстом, причиной, последствиями, интентом, экспертизой, материалом, оффером, открытыми вопросами, приоритетом, `evidenceLevel` и связями с потребностью, продуктом, направлением и темой.
- `PainKeyword` — связь боли с запросами Wordstat.
- `CompetitorSolution` — решение конкурента, привязанное к боли.
- Объединённые и разделённые боли связаны через self-relations `mergedInto` и `splitFrom`.

### Служебные
- `Job` — очередь заданий для OpenCode.
- `AuditLog` — журнал действий.
- `Setting` — настройки проекта.
- `StatusHistory` — история переходов статусов.

### База знаний и каналы
- `BrandProfile` — 19 ответов мастера (сайт и бизнес-контекст), 1:1 к проекту.
- `BrandVersion` — снимок профиля, каналов и Markdown, номер версии и комментарий.
- `Channel` — сайт, блог, группа в соцсети или канал в мессенджере. Связан с темами и статьями.

### Wordstat
- `WordstatRun` — запуск: направление, регион, устройство, флаги, виды уточнений, топ-N, лимит, задержка, статус, прогресс и ручная блокировка.
- `WordstatQuery` — исходное выражение, вид частотности, оператор, очередь, попытки, статус, ошибка и доказательства.
- `WordstatResult` — строка результата: фраза, частотность, вид частотности, оператор, исходное выражение, тип, регион, устройство, период, источник, `isJunk`.
- `WordstatLog` — журнал действий запуска.

### Комплексное исследование
- `ComprehensiveResearch` — входные данные, глубина, лимит, статус и ручная блокировка.
- `ComprehensiveBlock` — семь обязательных блоков, статус, сводка и payload.
- `ComprehensiveFinding` — находка с `evidenceLevel` (`FOUND/INFERRED/EXPERT/UNKNOWN`), источником и уверенностью.
- `ComprehensiveLog` — журнал этапов.

### Соглашения

- Все сущности проекта содержат `projectId` и каскадно удаляются вместе с проектом (кроме связей `SetNull`).
- Статусы хранятся строками: SQLite не поддерживает enum. Валидация — Zod + `src/lib/statuses.ts`.
- Денежные/секретные поля отсутствуют: секреты только в env.
- Уникальность: `Project.slug`, `Article(projectId, slug)`, `Topic(projectId, slug)`, `Keyword(researchRunId, phrase, region)`, `Setting(projectId, key)`.

## 6. Статусная модель

### Статья — 15 статусов

`idea → approved-topic → brief → waiting-expert → draft → fact-check → seo-review → human-review → images → approved → cms-draft → scheduled → published → needs-update → archived`

Переходы описаны в `ARTICLE_TRANSITIONS` и строго проверяются. Разрешены только объявленные переходы, включая возвраты (`draft → waiting-expert`, `human-review → draft`) и `archived → idea`. Прыжки через этапы запрещены.

### Другие сущности

- **Тема**: `idea → approved → briefed → in_progress → published → archived`.
- **Исследование**: `draft → running → completed / failed → archived`.
- **Публикация**: `draft → pending_confirmation → ready_to_publish → scheduled → published` (+ `failed`, `cancelled`).
- **Задание**: `queued → running → succeeded / failed`, ветки `blocked`, `cancelled`.
- **Изображение**: `planned → prompt_ready → ready`, ветка `rejected`.

Каждый переход пишется в `StatusHistory` и `AuditLog` в одной транзакции с изменением сущности.

## 7. Мультипроектность и мастер настройки

Проектов может быть несколько. Активный проект хранится в cookie `cf_project`; `getDefaultProject()` читает cookie и откатывается к первому проекту, если cookie отсутствует или устарел. Все страницы и API автоматически работают с активным проектом, а переключатель в боковой панели вызывает server action и обновляет cookie.

Мастер `/setup` состоит из 20 шагов (`BRAND_STEPS` в `src/lib/brand-profile.ts`). Каждый шаг — отдельная форма с server action:

1. действие валидирует и сохраняет ответ в `Project`/`BrandProfile`;
2. пересобирает Markdown-файлы `brand/<slug>/`;
3. создаёт `BrandVersion`;
4. редиректит на следующий шаг.

Пустой ответ допустим и сохраняется как `TODO`. Название проекта обязательно. Мастер можно прервать, вернуться к любому шагу и пропустить вопрос; TODO-список доступен в «Бренде».

## 8. База знаний, версии и экспорт

- **Двойное хранение**: структурированные данные в SQLite и человекочитаемые Markdown-файлы в `brand/<slug>/`.
- **Генерация**: `src/lib/brand-files.ts` собирает 22 файла, включая `20-channels.md` и `21-market-research.md`; рыночная сводка строится из реальных исследований (`src/lib/market.ts`).
- **Версии**: `BrandVersion` хранит JSON-снимок профиля/каналов и полный Markdown. Восстановление применяет снимок и создаёт новую версию, не удаляя историю.
- **Экспорт**: `GET /api/brand/export` отдаёт JSON `content-factory-knowledge` без секретов, заданий, публикаций и журналов.
- **Импорт**: `src/lib/brand-import.ts` объединяет данные по slug проекта, названиям каналов/исследований и slug тем/статей. Импорт выполняется в транзакции; для статей без версий создаётся версия 1.

## 9. Wordstat через браузерный skill

Wordstat API не используется. Приложение не управляет браузером само: оно создаёт запуск, очередь фраз и API, а сбор выполняет агент `wordstat-researcher` через установленный skill **Browser**.

### Запуск

Страница `/wordstat` принимает:

- направление (целевые запросы тем добавляются в очередь);
- ручные фразы;
- регион и устройство;
- флаги динамики и регионов;
- лимит фраз и задержку;
- режим `visible`.

Создаётся `WordstatRun` со статусом `running` и `WordstatQuery` со статусом `pending`. Прогресс, текущая фраза, найденные фразы, ошибки и журнал видны в интерфейсе.

### Частотность и операторы

Сначала собирается широкая семантика без операторов. После завершения широкой фазы API выбирает топ-N запросов по широкой частотности и создаёт уточнённые запросы, если включены режимы:

- `phrase` — `"..."`, фразовая частотность и фиксация порядка слов;
- `word_forms` — `!` перед каждым словом;
- `exact` — `!"..."`.

`WordstatQuery.frequencyType`, `operator` и `sourceExpression` фиксируют вид частотности и исходное выражение целиком. `WordstatResult` хранит те же поля, поэтому широкая, фразовая и точная частотности не смешиваются. В UI вид частотности и оператор показаны в очереди и результатах. Исходные фразы принимаются без операторов; `"`, `!` и `+` отклоняются при создании запуска.

### Протокол агента

| Шаг | API | Поведение |
| --- | --- | --- |
| Состояние | `GET /api/wordstat/runs/:id/state` | Конфиг, прогресс, текущая фраза, журнал |
| Взять фразу | `POST .../next` | Одна фраза; `wait` при задержке; `waiting_manual` при блокировке |
| Сохранить | `POST .../queries/:queryId/complete` | Результаты, статус, доказательства; пересчёт прогресса |
| Ручное действие | `POST .../manual` | `auth`, `captcha`, `other`; статус `waiting_manual` |
| Heartbeat | `POST .../heartbeat` | Отметка живости |

CLI-мост `scripts/wordstat-api.mjs` читает `CONTENT_FACTORY_API_TOKEN` из `.env` и не печатает его. Агент вызывает `state`, `next`, `complete --file`, `manual`.

### Гарантии

- **Одна фраза за раз.** `currentQueryId` и транзакция не дают выдать новую фразу, пока текущая не завершена.
- **Задержка.** Следующая фраза не выдаётся раньше `lastFinishedAt + delayMs`.
- **Прогресс после каждой фразы.** `complete` сохраняет результаты и пересчитывает счётчики; при остановке ничего не теряется.
- **Продолжение.** `stop` возвращает текущую фразу в `pending`; `resume` запускает очередь снова.
- **Ручная блокировка.** При входе, 2FA или CAPTCHA агент вызывает `manual`; интерфейс показывает инструкцию, продолжение — только после действия человека.
- **Без CAPTCHA-обхода.** Агент не вводит пароли и не обходит защиту.
- **Мусор.** `WordstatResult.isJunk` исключает фразу из `foundCount`; ручное исключение доступно в интерфейсе по нормализованной форме.

## 10. Мастер комплексного исследования

`/research/wizard` создаёт `ComprehensiveResearch` с семью обязательными блоками:

1. Wordstat;
2. поисковая выдача;
3. конкуренты;
4. боли;
5. потребности;
6. решения конкурентов;
7. информационные и продуктовые пробелы.

### Входные данные

Продукт/услуга, аудитория, регион, seed-запросы, конкуренты, глубина (`quick/standard/deep`), общий safety-limit `maxResults` (10–1000) и отдельный `maxFindings` для каждого из семи блоков (1–200).

### Порядок и хранение

- Блоки создаются в фиксированном порядке; `complete` принимает только первый незавершённый блок.
- Каждый блок хранит статус, сводку, payload, ошибку, попытки, `maxFindings`, `limitReached`, `partial` и число продолжений.
- Находки хранятся в `ComprehensiveFinding` с `evidenceLevel`, `sourceUrl`, `confidence` и произвольным payload под поля блока.
- `maxResults` — общий safety-limit, `maxFindings` — лимит блока. API не объединяет разные находки: сохраняет поместившееся, отбрасывает лишнее и ставит блоку `truncated`, а исследованию `researchCompleteness=PARTIAL`.
- `truncated` считается обработанным статусом и не блокирует следующие блоки. Кнопка «Продолжить исследование этого блока» возвращает блок в `running`, увеличивает его лимит и, при необходимости, общий safety-limit; уже сохранённые находки дедуплицируются.
- Все семь блоков обязательны: исследование завершается, когда все блоки `completed` или `truncated`.

### Уровни доказательности

`FOUND` — прямо в источнике; `INFERRED` — аналитический вывод; `EXPERT` — опыт владельца; `UNKNOWN` — данных недостаточно. Интерфейс показывает метку у каждой находки; `INFERRED` не подаётся как факт.

### API и CLI

`GET /api/research/comprehensive/:id/state`, `POST .../next`, `POST .../blocks/:key/complete`, `POST .../manual`. CLI — `scripts/research-api.mjs`, читает токен из `.env`.

Подробная карта полей: `docs/comprehensive-research.md`.

## 11. Operator Inbox, environment и readiness

- `/inbox` — единая очередь ручных действий: `waiting-user` задания, `waiting-expert` ТЗ, `human-review` статьи, изображения, публикации, `waiting_manual` исследования.
- `Project.environment` — `TEST`, `STAGING`, `PRODUCTION`. В `PRODUCTION` публикация требует `productionReady`.
- `Brief.expertDataKind` — `REAL`, `TEST`, `SYNTHETIC`, `NONE`.
- `ImageAsset.sourceType` — `GENERATED`, `UPLOADED`, `STOCK`, `SCREENSHOT`, `TEST_PLACEHOLDER`.
- `Article` и `Publication` хранят `readinessJson` и `productionReady`; `ImageAsset` — `productionReady`.
- `Project.activeTestRunId` и `TestRun` позволяют пометить и одной операцией очистить E2E-прогон.
- Штатный mock CMS: `npm run cms:mock` на `http://localhost:3999`.
- Safe E2E: `npm run test:e2e:safe` (mock CMS, TEST, draft-only, очистка).

Подробно: `docs/operator-inbox-and-readiness.md`.

### Content Critic

- Один агент `content-critic` и skill `.opencode/skills/content-critic/SKILL.md`.
- Режимы: `originality`, `ai-style`, `added-value`, `competitor-challenge`, `full-review`.
- Модели: `ContentCriticReport`, `CriticSection`, `CriticFinding`.
- Отчёт привязан к `ArticleVersion`, имеет `inputFingerprint`, `completeness`, `overallVerdict`.
- Evidence-first: findings без evidence не становятся HIGH/CRITICAL.
- Article status: `content-critic` между `seo-review` и `human-review`.
- Article/Publication Readiness учитывают Critic Readiness.
- `/critic`, вкладка «Критик» в статье, `/inbox`, Job `content-critic-review`.
- `testRunId` и очистка TestRun удаляют отчёты, sections и findings.
- `npm run test:e2e:critic` проверяет полный сценарий без publish.

Подробно: `docs/content-critic.md`.

### Content Critic Calibration

- `CalibrationRun`, `CalibrationTopic`, `CalibrationArticle`, `HumanArticleEvaluation`, `HumanFindingEvaluation`, `CalibrationRecommendation`.
- TEST-only, обязательный `testRunId`, полная очистка через существующий TestRun cleanup.
- 10 articleTypes, synthetic competitor fixtures, 4 базовых варианта статей.
- Blind review до сохранения HumanArticleEvaluation; initial/revised оценки.
- Метрики findings и статей, Rule Performance, рекомендации PROPOSED.
- Автоматическое применение к PRODUCTION запрещено.
- `/critic/calibration`, `/critic/calibration/[id]`, `/critic/calibration/[id]/article/[calibrationArticleId]`, `/critic/calibration/[id]/compare`, `/critic/calibration/[id]/report`.
- `POST /api/critic/calibration`, `/api/critic/calibration/:id/...`.
- `npm run test:e2e:critic-calibration`.

Подробно: `docs/critic-calibration.md`.

### Critic Ground Truth Benchmark

- `BenchmarkRun`, `BenchmarkTopic`, `WriterArenaVariant`, `WriterHumanEvaluation`, `GoldArticle`, `BenchmarkMutation`, `MachineKnownDefect`, `BenchmarkCriticResult`, `BenchmarkCriticFinding`, `BenchmarkMatch`, `BenchmarkHumanValidation`, `BenchmarkRecommendation`, `ModelConfiguration`.
- TEST-only, `testRunId` у benchmark-сущностей, очистка через TestRun cleanup.
- `/critic/benchmark`, `/critic/benchmark/[id]`, `/critic/benchmark/[id]/report`.
- Writer Arena с blind review, Gold approval, V0–V11, Ground Truth, Critic Arena, Human Validation, отдельные leaderboard.
- E2E: `npm run test:e2e:critic-benchmark` (mock fixtures, не Model Benchmark).

Подробно: `docs/critic-ground-truth-benchmark.md`.

## 12. Безопасность публикации

Публикация — самая рискованная операция, поэтому она разделена на шаги:

1. **`draft` (по умолчанию).** Создаётся из статьи в статусе `approved`/`cms-draft`. Внешних вызовов нет.
2. **Запрос `publish`.** Публикация переходит в `pending_confirmation`. Это ещё не публикация.
3. **Отдельное подтверждение.** Пользователь вводит слово `PUBLISH`. Только тогда статус становится `ready_to_publish`.
4. **Блокировка внешнего вызова.** Вместо публикации создаётся `Job(type=publish.cms, status=blocked)` с `error=PUBLISH_DISABLED`. Реальная интеграция с CMS не подключена.

Дополнительно: при переходе статьи в `cms-draft` автоматически создаётся только draft-публикация.

## 13. Взаимодействие с OpenCode

Локальный HTTP API, доступный только с `localhost`. Авторизация — `Authorization: Bearer <CONTENT_FACTORY_API_TOKEN>`.

| Метод | Маршрут | Назначение |
| --- | --- | --- |
| `GET` | `/api/health` | Проверка живости, БД и конфигурации |
| `GET` | `/api/brand/export` | Экспорт базы знаний проекта в JSON |
| `GET` | `/api/wordstat/runs/:id/state` | Состояние запуска Wordstat |
| `POST` | `/api/wordstat/runs/:id/next` | Выдать следующую фразу с учётом задержки |
| `POST` | `/api/wordstat/runs/:id/queries/:queryId/complete` | Сохранить результаты фразы |
| `POST` | `/api/wordstat/runs/:id/manual` | Отметить вход/CAPTCHA/другое |
| `POST` | `/api/wordstat/runs/:id/heartbeat` | Отметить живость агента |
| `GET` | `/api/research/comprehensive/:id/state` | Статус комплексного исследования |
| `POST` | `/api/research/comprehensive/:id/next` | Следующий обязательный блок |
| `POST` | `/api/research/comprehensive/:id/blocks/:key/complete` | Завершить блок и сохранить находки |
| `POST` | `/api/research/comprehensive/:id/manual` | Вход/CAPTCHA/другое |
| `POST` | `/api/research/import` | Импорт нормализованных строк Wordstat |
| `GET` | `/api/jobs/next?type=...` | Забрать следующее задание из очереди |
| `POST` | `/api/jobs/[id]` | `claim` / `complete` / `fail` для задания |

Если `CONTENT_FACTORY_API_TOKEN` пуст, API импорта и заданий отвечают `503`: безопасное поведение по умолчанию.

### Почему импорт не принимает CSV

Wordstat отдаёт CSV в UTF-8 с BOM, разделителем `;` и `\r`, а формат зависит от типа выгрузки. Разбор выполняет агент, приложение принимает нормализованный JSON:

```json
{
  "researchRunId": "run_id",
  "region": "Россия",
  "queries": [
    { "phrase": "миграция отчетов", "frequency": 720, "cluster": "Внедрение и миграция", "intent": "commercial" }
  ]
}
```

Это делает контракт стабильным и не привязывает приложение к вёрстке Wordstat.

## 14. Журналирование и обработка ошибок

- **Файловый лог** `logs/app.log` (JSON Lines). Пишется через `src/lib/logger.ts`. Значения с именами `token`, `secret`, `password`, `apiKey` редактируются.
- **AuditLog** в SQLite — действия пользователя и API, доступны в разделе «Журнал».
- **StatusHistory** — переходы статусов с указанием `from`/`to`.
- **Server actions** возвращают типизированный `ActionState` (`ok`, `message`, `fieldErrors`); ошибки не «глотаются».
- **Error boundaries**: `error.tsx`, `global-error.tsx`, `not-found.tsx`.
- **Инструментирование**: `src/instrumentation.ts` пишет событие `app.started` при старте сервера.

## 15. UI

- Русский интерфейс, тёмная «industrial editorial» тема.
- Каркас: боковая навигация на десктопе и мобильное меню.
- 21 раздел: Главная, Operator Inbox, Проекты, Проект, Бренд, Рынок, Матрица возможностей, Исследования, Wordstat, Мастер комплексного исследования, Тематические направления, Темы статей, Статьи, Content Critic, Model Arena, Предпочтения, Токены, Изображения, Публикации, Фоновые задания, Журнал, Настройки.
- Дополнительно: `/setup` — мастер настройки, `/research/wizard` — мастер исследования, `/docs` — встроенный просмотр документации и отчёта аудита.
- Компоненты: `PageHeader`, `Section`, `StatCard`, `StatusBadge`, `Priority`, `Progress`, `EmptyState`, `ActionForm`, `ActionButton`, `MarkdownEditor`.

## 16. Тестирование

`npm test` (Vitest):

- `tests/statuses.test.ts` — все 15 статусов, запрет недопустимых переходов, достижимость `published`.
- `tests/validation.test.ts` — Zod-схемы публикации, подтверждения `PUBLISH`, импорта, настроек.
- `tests/brand.test.ts` — 20 шагов мастера, TODO вместо выдуманных данных, Markdown-файлы, схема импорта.
- `tests/wordstat.test.ts` — очистка и дедупликация фраз, схема запуска, чекбоксы, лимиты, payload результатов.
- `tests/comprehensive.test.ts` — входные данные мастера, лимиты, доказательные метки и payload блоков.
- `tests/opportunities.test.ts` — действия матрицы: направление, тема, исключение, разделение, комментарий.
- `tests/helpers.test.ts` — slugify, excerpt, время чтения, склонения, обрезка.

Дополнительно: `npm run typecheck`, `npm run lint`, `npm run build`.

## 17. Ограничения и развитие

- Реальная публикация и генерация изображений отключены до завершения MVP.
- Wordstat-сбор выполняет внешний агент через Browser; приложение не управляет браузером и не обходит CAPTCHA.
- Мультипроектность есть; активный проект хранится в cookie и один на сессию.
- Нет фонового воркера: задания и Wordstat выполняет внешний агент или локальная симуляция.
- Нет аутентификации интерфейса: приложение рассчитано на локальный запуск одним пользователем. Перед публикацией в сеть требуется аутентификация и HTTPS.

## 18. Model Routing

- `ModelRoleConfiguration` — семь ролей × environment, с primary/fallback/budget/reviewer, лимитами и версией.
- `ModelAgentOverride` — явный override агента; агент по умолчанию наследует роль.
- `ModelDiagnosticRun`, `ModelUsageEvent`, `ModelRoutingHistory` — диагностика, расход и история.
- `ModelConfiguration` расширена capabilities, последней диагностикой, actual model и заметками.
- `Job` хранит `routingSnapshotJson`, `requestedModelId`, `actualResponseModel`, `fallbackReason`, `modelAttempt`.
- Иерархия: agent override → task-specific rule → role primary → project default → system default.
- TEST / STAGING / PRODUCTION раздельны; PRODUCTION mutation требует `APPLY MODEL ROUTING: <projectId>:PRODUCTION`.
- `/settings/models` — роли, агенты, модели, диагностика, preview, usage, history.
- API: `/api/settings/models`, `/api/settings/model-roles`, `/api/settings/model-agents`, history/rollback.
- CODING_MODEL не переключается веб-приложением: `MANUAL_SELECTION_REQUIRED`.
- E2E: `npm run test:e2e:model-routing` (mock provider).

Подробно: `docs/model-routing.md`.

## 19. Preference Learning

- `HumanPreferenceEvent` — единый журнал человеческого выбора с источником, весом, selected/rejected candidates и причиной.
- `PreferenceArtifactSnapshot` — immutable ссылка на `ArticleVersion` + hash + structured features; полный текст не копируется.
- `PreferenceHypothesis` — OBSERVED_ONCE / EMERGING / CONSISTENT / CONFLICTING / DEPRECATED.
- `PreferenceProfile` — версионированный профиль; PROPOSED создаётся анализом, APPROVED_PRODUCTION — только вручную с фразой `APPROVE PREFERENCE PROFILE: <profileId>:<version>`.
- `PreferenceEffectivenessTest` — WITHOUT_PROFILE vs WITH_PROFILE, blind evaluation, INSUFFICIENT_DATA при малой выборке.
- `PreferenceAnalysisRun` — история запусков анализа.
- `Job` хранит `preferenceProfileVersion`, `preferenceContextHash`, `preferenceContextJson`.
- Context Builder передаёт только релевантные правила/примеры, ограничен по размеру и не отменяет fact-check, safety и severity.
- `/preferences` — 9 вкладок; `/settings/models` → служебная роль `PREFERENCE_MODEL`.
- API: `/api/preferences/*`; команда `/preferences`; E2E `npm run test:e2e:preferences`.
- Это не fine-tuning: модель не переобучается.

Подробно: `docs/preference-learning.md`.

## 20. Token Efficiency

- `ModelCallTrace` — телеметрия вызова: usage, cache evidence, cost, latency, retries, requested/actual model, hashes и версии.
- `ContextManifest` — объяснение каждого блока контекста: тип, источник, обязательность, токены, selected/omitted reason, hash, cacheable.
- `ContextPackage` — версионированный static/dynamic context с required/optional items и бюджетами.
- `TokenOptimizationRecommendation` — рекомендации USE_CACHE, STABILIZE_PREFIX, SELECT_PASSAGES и другие; не применяются автоматически.
- `TokenOptimizationExperiment` — A/B BASELINE vs OPTIMIZED с quality gates.
- `TokenBudget` — global/project/environment/role/agent/task/model/job, день/неделя/месяц, WARN/REQUIRE_APPROVAL/PAUSE/BLOCK.
- `Job` хранит `contextPackageId` и `contextPackageVersion`.
- `/token-efficiency` — 10 вкладок; `/settings/models` → служебная роль `TOKEN_OPTIMIZER_MODEL`.
- API: `/api/token-efficiency/*`; команда `/token-efficiency`; E2E `npm run test:e2e:token-efficiency`.
- UNKNOWN usage/cache/cost не превращается в 0. PRODUCTION требует `APPLY TOKEN OPTIMIZATION: <id>`; rollback — `ROLLBACK TOKEN OPTIMIZATION: <id>`.

Подробно: `docs/token-efficiency.md`.
