# Агенты OpenCode для Content Factory

22 агента лежат в `.opencode/agents/`. Формат — OpenCode V2: Markdown с frontmatter (`description`, `mode`, `permissions`) и системным промптом в теле. Агенты обнаруживаются автоматически; перезапуск OpenCode не нужен.

Проверка загрузки:

```bash
opencode debug agents
```

Переиспользуемые инструкции вынесены в 32 skill: см. [`docs/content-skills.md`](content-skills.md). Агенты имеют разрешения на загрузку релевантных skills; общую механику веб-сбора задаёт `web-evidence-acquisition`, а браузером управляет установленный skill **Browser**.

`wordstat-researcher` умеет работать с очередью страницы `/wordstat` через `scripts/wordstat-api.mjs`: `state`, `next`, `complete`, `manual`. Скрипт читает токен из `.env` сам.

Темы статей: кнопка «Отправить на исследование» создаёт задание `research.topic`. Паспорт темы читается и обновляется через `scripts/topics-api.mjs`: `show <topicId>` и `import <topicId> --file <payload.json>` (endpoint `/api/topics/[id]/research`). Импорт заполняет запросы, частотность, интент, боль, потребность, конкурентов, пробел, угол, формат, сложность, каннибализацию, сводку выдачи и оценки критериев `score*` (0–5). Веса внутренней оценки задаются в настройках и не являются вероятностью выхода в топ.

Калибровка Content Critic: `/critic/calibration` и `scripts/critic-calibration-api.mjs` (`create`, `topics`, `generate`, `review`, `analyze`, `report`, `cleanup`). Работает только в TEST, не публикует статьи и не меняет PRODUCTION-пороги автоматически.

Critic Ground Truth Benchmark: `/critic/benchmark`, Writer Arena, Gold approval, V0–V11, Ground Truth, Critic Arena и Human Validation. E2E: `npm run test:e2e:critic-benchmark`. Реальный benchmark использует только CONFIGURED ModelConfiguration и не подменяет model calls mocks.

ТЗ из темы создаётся кнопкой в карточке темы и живёт на `/briefs/[id]`. `brief-writer` заполняет все разделы ТЗ, вопросы эксперту создаются как обязательные `ExpertAnswer`. Проверка готовности — `src/lib/brief-readiness.ts`: направление и тема утверждены, боль и потребность подтверждены, конкуренты изучены, угол определён, обязательные ответы получены. Если данных нет — статус `waiting-expert`, статья не создаётся. `expert-interviewer` фиксирует ответы, после чего ТЗ становится `ready`.

Статья из готового ТЗ создаётся кнопкой на странице ТЗ. `article-writer` получает черновик, собранный из базы знаний, ТЗ и экспертных ответов; факты не придумываются. Дальше маршрут: `fact-checker` → `seo-reviewer` → `human-editor`, затем утверждение. В редакторе есть автосохранение, версии, построчное сравнение, комментарии, предпросмотр, утверждение и возврат на доработку.

`visual-director` планирует изображения на `/images`: назначение, формат, место, соотношение сторон, допустимость генерации и необходимость реального скриншота. `image-generator` вызывает провайдера только при включённой генерации и ключе в `.env`; поиск и скриншоты выполняются заданиями `image.search` и `image.screenshot`. Найденные файлы импортируются через `scripts/images-api.mjs` с указанием источника и лицензии.

`publisher` — технический сервис `SYSTEM_SERVICE` с `modelRequired=false`. Он проверяет Publication Readiness и готовит payload; CMS-мутацию выполняет код приложения через WordPress-адаптер. Публикация требует точную фразу `PUBLISH` и включённое разрешение. Опубликованный материал не заменяется без отдельного подтверждения и не удаляется автоматически. LLM допускается только через отдельный taskType `PUBLICATION_METADATA_PREPARATION`; publisher не имеет browser, shell и прямого CMS API.

Фоновые задания: агент забирает задачу через `GET /api/jobs/next?claim=1&worker=<name>` или `scripts/jobs-api.mjs`, отмечает прогресс и этап (`progress`), пишет журналы (`log`), при необходимости переводит в `waiting-user` и завершает (`complete`) или фиксирует ошибку (`fail`). Опасные CMS-задания после перезапуска не перезапускаются автоматически: сначала проверяется результат по slug/внешнему ID, затем пользователь вводит `ПРОВЕРЕНО: <dedupeKey или jobId>`.

## Роли и маршрут

```
idea
  audience-researcher
  wordstat-researcher
  serp-researcher
  competitor-researcher → competitor-analyst
        ↓
  pain-need-analyst
        ↓
  semantic-clusterer
        ↓
approved-topic
  content-strategist
        ↓
brief
  brief-writer
        ↓
waiting-expert
  expert-interviewer
        ↓
draft
  article-writer
        ↓
fact-check
  fact-checker
        ↓
seo-review
  seo-reviewer
        ↓
content-critic
  content-critic
        ↓
human-review
  human-editor
        ↓
images
  visual-director → image-generator
        ↓
approved
  publisher (payload + readiness; CMS mutation — код)
        ↓
cms-draft / scheduled / published
  performance-analyst
```

Управляет маршрутом **content-director**: он проверяет статус, выбирает минимальный набор субагентов и не разрешает перескакивать через этапы.

## Матрица агентов

| Агент | Режим | Что делает | Вход | Результат |
| --- | --- | --- | --- | --- |
| `content-director` | primary | Оркестрация, ворота статусов, пакеты задач | запрос, `brand/`, `work/`, экспорт Content Factory | отчёт о воротах и запущенных агентах |
| `audience-researcher` | subagent | Сегменты, задачи, боли, потребности, страхи, возражения, критерии выбора | база знаний, публичные источники | `work/<project>/research/audience.md` |
| `wordstat-researcher` | subagent | Wordstat через Browser: запросы, частотность, динамика, регионы, устройства | seed-запросы, регион, период | `research/wordstat-<date>.json` + `.md` |
| `serp-researcher` | subagent | Типы страниц, заголовки, сниппеты, форматы, вопросы, интенты выдачи | запросы, регион, поисковик | `research/serp-<query>.md` |
| `competitor-researcher` | subagent | URL, страницы, продукты, характеристики, опубликованные цены, evidence, provenance | список конкурентов, их сайты | `research/competitors.md` |
| `competitor-analyst` | subagent | Способ решения боли, сильные/слабые стороны, незакрытые потребности, content gaps, стратегические выводы | `research/competitors.md`, база знаний, SERP | `research/competitor-solutions.md` |
| `pain-need-analyst` | subagent | Синтез: боль → контекст → потребность → результат → ниша → угол | Wordstat + SERP + конкуренты + аудитория | `research/pain-need-map.md` |
| `semantic-clusterer` | subagent | Кластеры по смыслу и интенту, не по словам | запросы, SERP, боли | `research/clusters.json` + `.md` |
| `content-strategist` | subagent | Направления, карта контента, темы, очерёдность | кластеры, боли, конкуренты, каналы | `strategy/directions.md`, `content-map.md`, `topic-queue.md`, `topics.json` |
| `brief-writer` | subagent | Подробное ТЗ: структура, тезисы, источники, вопросы, SEO, приёмка | тема, исследования, база знаний | `briefs/<topic-slug>.md` |
| `expert-interviewer` | subagent | Вопросы владельцу проекта для реального опыта | бриф, экспертиза, кейсы | `expert/questions-<topic-slug>.md` |
| `article-writer` | subagent | Черновик только после брифа и обязательных ответов | бриф, ответы, источники, tone of voice | `drafts/<article-slug>.md` + `.meta.json` |
| `fact-checker` | subagent | Проверка утверждений и источников | черновик, источники | `fact-check/<article-slug>.md` |
| `seo-reviewer` | subagent | Интент, структура, метаданные, полнота, каннибализация | статья, выдача, экспорт статей | `seo/<article-slug>.md` |
| `content-critic` | subagent | Оригинальность, шаблонность, added value, competitor challenge | статья, версия, ТЗ, источники, конкуренты, другие статьи | `critic/<article-slug>.md` + отчёт `/critic` |
| `human-editor` | subagent | Убирает шаблонный стиль, сохраняет факты | черновик, SEO-ревью, tone of voice | `editorial/<article-slug>.md` + `.changes.md` |
| `visual-director` | subagent | Нужность, назначение, промпты и alt изображений | статья, визуальный стиль | `visuals/<article-slug>.md` |
| `image-generator` | subagent | Генерация через провайдер или подбор картинок | визуальный план, разрешение генерации | `images/<article-slug>/manifest.json` + файлы |
| `publisher` | subagent | `SYSTEM_SERVICE`, `modelRequired=false`: readiness и payload; CMS-мутацию выполняет код | статья approved, SEO, изображения, CMS | `publications/<article-slug>.json` + `.md` |
| `performance-analyst` | subagent | `RESEARCH_MODEL`, `CONTENT_PERFORMANCE_ANALYSIS`: вторичный сигнал Preference Learning; не меняет профиль | экспорт статей, публикации, реальные метрики | `analytics/<YYYY-MM-DD>.md` |

## Общие правила

1. **Статус — ворота.** Агент работает только в своём статусе; иначе возвращает отказ с указанием ожидаемого статуса.
2. **Нет вымысла.** Запрещены придуманные кейсы, клиенты, отзывы, цифры, цитаты, награды, опыт и преимущества.
3. **TODO вместо догадки.** Если данных нет, пишется `TODO` и указывается, что нужно получить.
4. **Разделение доказательности.** Исследователи помечают `[ФАКТ]`, `[ВЫВОД]`, `[ГИПОТЕЗА]` и указывают источник.
5. **Секреты не читаются.** Во всех агентах `.env` и секреты закрыты permissions.
6. **Запись только в `work/`.** Агенты не редактируют код, схему БД, миграции и базу знаний `brand/`; база знаний меняется через интерфейс Content Factory.
7. **Публикация запрещена без `PUBLISH`.** В MVP реальная публикация отключена; publisher возвращает `blocked`.
8. **Wordstat — только Browser.** `wordstat-researcher` не использует Wordstat API, curl и парсинг XHR.
9. **CAPTCHA и авторизация не обходятся.** Нужен ручной вход человека.
10. **Артефакты самодостаточны.** Каждый файл содержит дату, источники, ограничения и TODO.

## Права

В каждом агенте permissions построены по принципу «запрещено всё, кроме явно разрешённого»:

- `read`, `glob`, `grep` — чтение проекта;
- `edit` — только конкретный подкаталог `work/...`;
- `webfetch`/`websearch` — только исследователям, фактчекеру, SEO и аналитику;
- `browser*` — только агентам, которым нужен браузер (Wordstat, SERP, competitor-researcher, image-generator);
- `experimental_image_generate` — только image-generator;
- `subagent` — только content-director, ровно 19 разрешённых агентов;
- `shell` — запрещён всем: агенты работают через файлы и чтение, без произвольных команд;
- `publisher` не имеет browser, shell, webfetch и прямого CMS API.

## Артефакты

```
work/<project>/
  research/
    audience.md
    wordstat-YYYY-MM-DD.json
    wordstat-YYYY-MM-DD.md
    serp-<query>.md
    competitors.md
    pain-need-map.md
    clusters.json
    clusters.md
  strategy/
    directions.md
    content-map.md
    topic-queue.md
    topics.json
  briefs/<topic-slug>.md
  expert/questions-<topic-slug>.md
  drafts/<article-slug>.md
  drafts/<article-slug>.meta.json
  fact-check/<article-slug>.md
  seo/<article-slug>.md
  critic/<article-slug>.md
  editorial/<article-slug>.md
  editorial/<article-slug>.changes.md
  visuals/<article-slug>.md
  images/<article-slug>/manifest.json
  publications/<article-slug>.json
  analytics/YYYY-MM-DD.md
```

## Запуск

- В TUI выберите агента **content-director** как primary и опишите задачу: проект, тема, что нужно.
- Director сам вызовет нужных субагентов через `subagent`.
- Для точечной работы можно вызвать субагента из primary-сессии, но он всё равно проверит свой статусный вход.
- Перед работой полезно дать slug проекта и ссылку на текущий статус статьи.

## Проверка конфигурации

```bash
opencode debug agents
```

В списке должны быть все 22 агента: `content-director` в режиме `primary`, остальные — `subagent`. Director имеет 19 разрешений `subagent` на агентов конвейера; `preference-learning-analyst` и `token-efficiency-analyst` — отдельные служебные агенты и не вызываются автоматически.

## Model Routing для агентов

Агент не настраивает модель сам. Он наследует primary роли, к которой привязан taskType:

| Роль | Агенты |
| --- | --- |
| `RESEARCH_MODEL` | `wordstat-researcher`, `serp-researcher`, `audience-researcher`, `competitor-researcher`, `performance-analyst` |
| `STRATEGY_MODEL` | `pain-need-analyst`, `competitor-analyst`, `content-strategist`, `content-director`, `semantic-clusterer` |
| `WRITER_MODEL` | `brief-writer`, `expert-interviewer`, `article-writer` |
| `CRITIC_MODEL` | `content-critic` |
| `EDITOR_MODEL` | `fact-checker`, `seo-reviewer`, `human-editor` |
| `VISUAL_MODEL` | `visual-director`, `image-generator` |
| `CODING_MODEL` | выбор вручную в OpenCode |
| `PREFERENCE_MODEL` | `preference-learning-analyst` (служебная роль) |
| `TOKEN_OPTIMIZER_MODEL` | `token-efficiency-analyst` (служебная роль) |
| `SYSTEM_SERVICE` | `publisher` (`modelRequired=false`, CMS-мутации кодом) |

Порядок выбора: agent override → task-specific rule → role primary → project default → system default. Fallback разрешён только настройкой роли. `requireDifferentReviewer` не позволяет скрытно использовать ту же модель для writer и reviewer; при отсутствии reviewer агент получает `waitingFor=MODEL_REVIEWER_REQUIRED`.

Настройка: `/settings/models` → «Агенты». Список синхронизирован с `.opencode/agents`: удалённый файл даёт `MISSING`, новый — `UNASSIGNED`. Запись БД не создаёт агента.

Подробно: [`docs/model-routing.md`](model-routing.md).

## Preference Learning для агентов

Добавлен отдельный агент `preference-learning-analyst` — **Редактор предпочтений**. Он не дублирует ответственность `content-director`, `performance-analyst`, `content-strategist`, `article-writer` или `content-critic`.

- `content-director` использует утверждённые предпочтения для workflow.
- `performance-analyst` анализирует результаты после публикации как **вторичный сигнал** Preference Learning, не меняет `PreferenceProfile` и не имитирует отсутствующие метрики.
- `preference-learning-analyst` фиксирует выбор, строит гипотезы, готовит версии профиля, проверяет drift и эффективность.

Настройка: `/settings/models` → служебные роли → `PREFERENCE_MODEL` (7 основных + 2 служебные + 1 техническая). По умолчанию `NOT_CONFIGURED` и `humanApprovalRequired=true`.

Подробно: [`docs/preference-learning.md`](preference-learning.md).

## Token Efficiency для агентов

Добавлен отдельный агент `token-efficiency-analyst` — **Оптимизатор контекста и токенов**. Он не дублирует `content-director`, `preference-learning-analyst`, `performance-analyst` или `content-critic`.

- `content-director` использует утверждённую политику.
- `preference-learning-analyst` оценивает предпочтения человека.
- `performance-analyst` оценивает опубликованный контент.
- `token-efficiency-analyst` отвечает только за стоимость, токены, latency, контекст, cache, routing efficiency и влияние оптимизаций на качество.

Настройка: `/settings/models` → служебные роли → `TOKEN_OPTIMIZER_MODEL` (7 основных + 2 служебные + 1 техническая). По умолчанию `NOT_CONFIGURED` и `humanApprovalRequired=true`.

Подробно: [`docs/token-efficiency.md`](token-efficiency.md).
