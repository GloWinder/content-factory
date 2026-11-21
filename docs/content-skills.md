# Skills OpenCode для Content Factory

32 skill лежат в `.opencode/skills/<id>/SKILL.md`. Формат — OpenCode V2: frontmatter `name` и `description`, тело — инструкции. Каждый skill содержит 10 обязательных разделов: назначение, условия применения, входные данные, инструменты, порядок работы, формат результата, критерии качества, запреты, контрольная точка, каталог результата.

## Важно про браузер

`browser-research` **не является браузером** и не дублирует установленный skill **Browser**. Он описывает исследовательский процесс: вопросы, доказательства, фиксацию источников и ручные остановки. Открытие вкладок, клики, ввод, снимки и скачивание выполняет **Browser** (`tools.browser.*`).

Общую механику fetch/browser selection, provenance, timestamp, extraction, screenshot, retry, authentication, CAPTCHA, waiting-user, deduplication и storage format задаёт `web-evidence-acquisition`. `browser-research`, `wordstat-browser-research`, `search-results-research`, `competitor-research` и `source-research` содержат только предметные правила.

`wordstat-browser-research` поддерживает два режима: ручной сбор по списку и очередь Content Factory (`runId`) через `scripts/wordstat-api.mjs`. Во втором режиме фразы выдаются по одной, задержка проверяется сервером, прогресс сохраняется после каждой фразы, а CAPTCHA/вход переводят запуск в `waiting_manual`.

## Маршрут

```
project-context
      ↓
browser-research → wordstat-browser-research
                 → search-results-research
                 → competitor-research
      ↓
audience-research
pain-discovery → need-discovery
competitor-solution-analysis
content-gap-analysis
      ↓
keyword-cleaning → keyword-clustering → search-intent
      ↓
direction-planning → topic-scoring → content-plan
      ↓
content-brief → expert-interview → source-research
      ↓
article-writing → fact-check → seo-audit → content-critic → human-editing
      ↓
image-planning → image-generation
      ↓
cms-draft → cms-publishing
      ↓
content-refresh
```

## Матрица

| Skill | Фаза | Вход | Результат |
| --- | --- | --- | --- |
| `project-context` | Контекст | `brand/`, экспорт API | контекст в ответе; сохранение — caller |
| `browser-research` | Исследование | вопросы, URL, доступ | `research/browser-session-*.md` |
| `web-evidence-acquisition` | Исследование | URL, страница, файл, доступ | evidence, provenance, `research/raw/*` |
| `wordstat-browser-research` | Спрос | seed-запросы, регион | `research/wordstat-*.json/.md` |
| `search-results-research` | Выдача | запросы, регион | `research/serp-*.md` |
| `competitor-research` | Конкуренты | конкуренты, сегмент | `research/competitors.md` |
| `audience-research` | Аудитория | база знаний, источники | `research/audience.md` |
| `pain-discovery` | Боли | Wordstat, SERP, конкуренты | `research/pains.md` |
| `need-discovery` | Потребности | карта болей | `research/needs.md` |
| `competitor-solution-analysis` | Решения | конкуренты, боли | `research/competitor-solutions.md` |
| `content-gap-analysis` | Гэпы | боли, SERP, конкуренты | `research/content-gaps.md/.json` |
| `keyword-cleaning` | Семантика | сырые запросы | `research/keywords-clean.json/.md` |
| `keyword-clustering` | Семантика | чистые запросы, интенты | `research/clusters.json/.md` |
| `search-intent` | Семантика | запросы, выдача | `research/intents.json/.md` |
| `direction-planning` | Стратегия | боли, кластеры, гэпы | `strategy/directions.md/.json` |
| `topic-scoring` | Стратегия | направления, данные | `strategy/topic-scores.md/.json` |
| `content-plan` | Стратегия | оценки, каналы, ресурсы | `strategy/content-plan.md`, `topics.json` |
| `content-brief` | Бриф | тема, исследования | `briefs/<topic>.md` |
| `expert-interview` | Эксперт | бриф, тезисы | `expert/questions-*.md`, `answers-*.md` |
| `source-research` | Источники | тезисы, бриф | `research/sources-*.md`, `claims-*.json` |
| `article-writing` | Черновик | бриф, ответы, источники | `drafts/<article>.md` |
| `fact-check` | Проверка | черновик, источники | `fact-check/<article>.md` |
| `seo-audit` | Проверка | статья, выдача, экспорт | `seo/<article>.md` |
| `content-critic` | Оценка | статья, версия, ТЗ, источники, конкуренты | `critic/<article>.md` + отчёт `/critic` |
| `human-editing` | Редактура | черновик, фактчек, SEO | `editorial/<article>.md` + changes |
| `image-planning` | Визуал | статья, стиль | `visuals/<article>.md` |
| `image-generation` | Визуал | план, разрешение | `images/<article>/manifest.json` |
| `cms-draft` | Публикация | финал, SEO, изображения | `publications/<article>.draft.json` |
| `cms-publishing` | Публикация | draft, `PUBLISH` | `publications/<article>.publish.json` |
| `content-refresh` | Аналитика | метрики, экспорт | `analytics/refresh-*.md` |
| `preference-learning` | Обучение | HumanPreferenceEvent, сравнения | PreferenceProfile, hypotheses, context |
| `token-efficiency` | Эффективность | ModelCallTrace, ContextManifest | recommendations, budgets, A/B |

> `critic-benchmark` — E2E-сценарий и диагностическая страница приложения (`/critic/benchmark`, `npm run test:e2e:critic-benchmark`), а не отдельный skill.

> `project-context` — read-only: только собирает и валидирует контекст, не пишет файлы, не выполняет CMS/browser, не меняет readiness или Model Routing, не публикует и не запускает реальные model calls.

## Использование

- Primary-агент или `content-director` загружает skill через инструмент `skill` по точному ID.
- В промпте можно указать `@project-context` или «используй skill content-brief».
- Skills не дают прав сами по себе: действуют permissions агента. Запись разрешена только в `work/`.
- Порядок этапов и статусы статей контролирует `content-director`; skill не меняет статусы.

## Общие правила

1. Не придумывать факты, кейсы, клиентов, цифры, цитаты и опыт.
2. Незаполненное — `TODO`, а не догадка.
3. Исследователи маркируют `[ФАКТ]`, `[ВЫВОД]`, `[ГИПОТЕЗА]`.
4. Wordstat — только через Browser, без API.
5. Публикация — только draft; `publish` требует `PUBLISH` и включённого разрешения.
6. Секреты не читаются и не сохраняются.
7. Каждый результат содержит источники, дату и ограничения.
8. Человек подтверждает вход в браузер, бриф, спорные данные и публикацию.

## Проверка

```bash
opencode debug agents
```

У каждого из 22 агентов skills доступны только через явные permissions. Полный список skills:

```bash
find .opencode/skills -name SKILL.md
```
