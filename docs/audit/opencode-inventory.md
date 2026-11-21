# OpenCode Component Inventory

Дата аудита: 2026-11-21
Режим: static audit. Внешние skills не устанавливались, MCP не подключались, opencode config не изменялся.

## 1. Источники и границы

Проверено:

- `.opencode/agents/` — 21 файл;
- `.opencode/skills/` — 31 skill;
- `.opencode/commands/` — 5 команд;
- `.opencode/tools/` — отсутствует;
- проектный `opencode.json`, `opencode.jsonc`, `.mcp.json` — отсутствуют;
- глобальный `%USERPROFILE%\.config\opencode\opencode.json` — MCP и providers;
- `package.json` scripts — все ссылки на файлы существуют;
- `docs/content-agents.md`, `docs/content-skills.md`, `docs/architecture.md`, `docs/model-routing.md`, `docs/preference-learning.md`, `docs/token-efficiency.md`.

Важно: MCP-конфигурация находится вне репозитория. Проект не содержит per-agent MCP allowlist. Поэтому «allowed agents» для MCP ниже — это рекомендуемая политика, а не текущая реализация.

## 2. Агенты

| name | file | description | modelRole | tools | skills | permissions | taskTypes | workflow | tests | overlap | status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| article-writer | `.opencode/agents/article-writer.md` | Пишет черновик после ТЗ и экспертных данных | `WRITER_MODEL` | — | project-context, article-writing | read/glob/grep; edit `work/*/drafts`; без env | CONTENT_BRIEF, EXPERT_QUESTIONS, ARTICLE_WRITING, FAQ_WRITING, META_WRITING | director subagent | INDIRECT: article-draft.test.ts; нет eval | brief-writer, content-brief | KEEP |
| audience-researcher | `.opencode/agents/audience-researcher.md` | Сегменты, боли, потребности, возражения | `RESEARCH_MODEL` | webfetch, websearch, browser* | project-context, browser-research, audience-research, pain-discovery, need-discovery, source-research | read/glob/grep; edit `work/*/research`; web | WORDSTAT_RESEARCH, SERP_RESEARCH, AUDIENCE_RESEARCH, DATA_EXTRACTION | director subagent | NEEDS_TEST | pain-need-analyst, customer-research external | AUGMENT |
| brief-writer | `.opencode/agents/brief-writer.md` | Создаёт ТЗ | `WRITER_MODEL` | webfetch | project-context, content-brief, search-intent | read/glob/grep; edit `work/*/briefs`; localhost | CONTENT_BRIEF | director subagent | PARTIAL: brief.test.ts | content-wide | KEEP |
| competitor-analyst | `.opencode/agents/competitor-analyst.md` | Разбирает сайты конкурентов | `STRATEGY_MODEL` (также указан в RESEARCH_MODEL) | webfetch, websearch, browser* | browser, project-context, browser-research, competitor-research, competitor-solution-analysis, content-gap-analysis | read/glob/grep; edit `work/*/research`; web | COMPETITOR_ANALYSIS, COMPETITOR_SOLUTION_ANALYSIS, CONTENT_GAP; RESEARCH taskTypes | director subagent | NEEDS_TEST | competitor-research, competitor-solution-analysis | AUGMENT |
| content-critic | `.opencode/agents/content-critic.md` | Content Critic | `CRITIC_MODEL` | — | project-context, content-critic | read/glob/grep; edit `work/*/critic`; без web | CONTENT_CRITIC, ORIGINALITY, AI_STYLE, ADDED_VALUE, COMPETITOR_CHALLENGE, BENCHMARK_CRITIC | director subagent, `/critic`, calibration | PARTIAL: content-critic*.test.ts + e2e-critic | content-critic skill, calibration, benchmark | AUGMENT |
| content-director | `.opencode/agents/content-director.md` | Оркестратор контент-завода | `STRATEGY_MODEL` | webfetch, question | 27 skills (все, кроме preference/token) | read/glob/grep; edit `work/*`; 18 subagent permissions; localhost | STRATEGY taskTypes + orchestration | primary orchestrator | NEEDS_TEST | content-strategist; все skills | AUGMENT |
| content-strategist | `.opencode/agents/content-strategist.md` | Направления, карта, темы, очередь | `STRATEGY_MODEL` | webfetch | project-context, direction-planning, topic-scoring, content-plan, content-gap-analysis | read/glob/grep; edit `work/*/strategy`; localhost | DIRECTION_PLANNING, TOPIC_SCORING, CONTENT_PLAN, CONTENT_GAP | director subagent | NEEDS_TEST | content-director, content-plan | AUGMENT |
| expert-interviewer | `.opencode/agents/expert-interviewer.md` | Вопросы владельцу проекта | `WRITER_MODEL` | webfetch | project-context, expert-interview | read/glob/grep; edit `work/*/expert`; localhost | EXPERT_QUESTIONS | director subagent | NEEDS_TEST | brief-writer | KEEP |
| fact-checker | `.opencode/agents/fact-checker.md` | Проверка фактов и источников | `EDITOR_MODEL` | webfetch, websearch | project-context, fact-check, source-research | read/glob/grep; edit `work/*/fact-check`; web | FACT_CHECK, FINAL_EDITING | director subagent | NEEDS_TEST | seo-reviewer, human-editor | KEEP |
| human-editor | `.opencode/agents/human-editor.md` | Убирает шаблонность, сохраняет факты | `EDITOR_MODEL` | — | project-context, human-editing | read/glob/grep; edit `work/*/editorial`; без web | HUMAN_EDITING, FINAL_EDITING | director subagent | NEEDS_TEST | copy-editing external | AUGMENT |
| image-generator | `.opencode/agents/image-generator.md` | Генерация/подбор изображений | `VISUAL_MODEL` | webfetch, websearch, browser*, experimental_image_generate | browser, project-context, image-planning, image-generation | read/glob/grep; edit `work/*/images`; image generate | IMAGE_SEARCH, VISUAL_PROMPT | director subagent | PARTIAL: images.test.ts | visual-director, browser | AUGMENT |
| pain-need-analyst | `.opencode/agents/pain-need-analyst.md` | Карта боль → потребность → ниша | `STRATEGY_MODEL` | webfetch | project-context, pain-discovery, need-discovery, competitor-solution-analysis, content-gap-analysis | read/glob/grep; edit `work/*/research`; web | PAIN_DISCOVERY, NEED_DISCOVERY, CONTENT_GAP | director subagent | NEEDS_TEST | pain/need skills, competitor-analyst | AUGMENT |
| performance-analyst | `.opencode/agents/performance-analyst.md` | Анализ опубликованных материалов | **нет modelRole** | webfetch, websearch | project-context, content-refresh, seo-audit | read/glob/grep; edit `work/*/analytics`; web | публикационная аналитика; нет role mapping | director subagent | NEEDS_TEST | seo-reviewer | AUGMENT |
| preference-learning-analyst | `.opencode/agents/preference-learning-analyst.md` | Редактор предпочтений | `PREFERENCE_MODEL` | webfetch | project-context, preference-learning | read/glob/grep; edit `work/*/preferences`; localhost API | PREFERENCE_ANALYSIS, PREFERENCE_CONTEXT, PREFERENCE_EFFECTIVENESS, PREFERENCE_DRIFT | manual API/command; не director | YES: preference-learning.integration + e2e-preferences | token-efficiency, content-critic | KEEP |
| publisher | `.opencode/agents/publisher.md` | Черновики публикаций, CMS draft | **нет modelRole** | webfetch | project-context, cms-draft, cms-publishing | read/glob/grep; edit `work/*/publications`; localhost | публикация/CMS; нет role mapping | director subagent | PARTIAL: cms.test.ts + e2e-safe | cms skills, performance | AUGMENT |
| semantic-clusterer | `.opencode/agents/semantic-clusterer.md` | Кластеризация по смыслу и интенту | `STRATEGY_MODEL` | — | project-context, keyword-cleaning, keyword-clustering, search-intent | read/glob/grep; edit `work/*/research`; без web | KEYWORD_CLEANING, PRELIMINARY_CLUSTERING, TOPIC_SCORING | director subagent | NEEDS_TEST | keyword skills, content-strategist | KEEP |
| seo-reviewer | `.opencode/agents/seo-reviewer.md` | SEO-ревью | `EDITOR_MODEL` | webfetch, websearch | project-context, seo-audit, search-results-research, search-intent | read/glob/grep; edit `work/*/seo`; web | SEO_REVIEW | director subagent | NEEDS_TEST | seo-audit external, search-intent | AUGMENT |
| serp-researcher | `.opencode/agents/serp-researcher.md` | Анализ поисковой выдачи | `RESEARCH_MODEL` | webfetch, websearch, browser* | browser, project-context, browser-research, search-results-research, search-intent | read/glob/grep; edit `work/*/research`; web | SERP_RESEARCH | director subagent | NEEDS_TEST | browser-research, search-results | AUGMENT |
| token-efficiency-analyst | `.opencode/agents/token-efficiency-analyst.md` | Оптимизатор контекста и токенов | `TOKEN_OPTIMIZER_MODEL` | webfetch | project-context, token-efficiency | read/glob/grep; edit `work/*/token-efficiency`; localhost API | TOKEN_EFFICIENCY_ANALYSIS, TOKEN_CONTEXT_OPTIMIZATION, TOKEN_EXPERIMENT_REVIEW, TOKEN_BUDGET_REVIEW | manual API/command; не director | YES: token-efficiency.integration + e2e-token-efficiency | preference-learning, model routing | KEEP |
| visual-director | `.opencode/agents/visual-director.md` | Визуальный план и промпты | `VISUAL_MODEL` | webfetch | project-context, image-planning | read/glob/grep; edit `work/*/visuals`; web | IMAGE_PLANNING, VISUAL_REVIEW | director subagent | NEEDS_TEST | image-generator | KEEP |
| wordstat-researcher | `.opencode/agents/wordstat-researcher.md` | Wordstat через Browser | `RESEARCH_MODEL` | browser*, shell (`node scripts/wordstat-api.mjs *`) | browser, project-context, browser-research, wordstat-browser-research, keyword-cleaning | read/glob/grep; edit `work/*/research`; browser; narrow shell | WORDSTAT_RESEARCH, KEYWORD_CLEANING | director subagent | PARTIAL: wordstat.test.ts | browser-research, wordstat skill | AUGMENT |

### Агенты без model role

- `performance-analyst`;
- `publisher`.

Оба имеют workflow в `content-director`, но не сопоставлены ни одной из 9 ролей `ModelRole`. Это разрыв между агентским слоем и Model Routing.

### Дубли и пересечения агентов

- Точных дублей файлов нет.
- `competitor-analyst` одновременно указан в `RESEARCH_MODEL` и `STRATEGY_MODEL`; `SUGGESTED_AGENT_ROLE` выбирает `STRATEGY_MODEL`, а `MODEL_ROLE_AGENTS` — обе. Это конфликт role mapping.
- `content-director` и `content-strategist` пересекаются в стратегии и planning.
- `pain-need-analyst` объединяет две отдельные skills.
- `semantic-clusterer` использует три близкие skills.
- `seo-reviewer` и `performance-analyst` оба используют `seo-audit`.
- `visual-director` и `image-generator` используют `image-planning`.
- `content-critic` и calibration/benchmark — связанные, но не дублирующие ответственности.

## 3. Skills

`token size` — приблизительно, `bytes / 4`, не measurement провайдера. Все skills имеют русский текст; фактический token count зависит от токенизатора.

| name | file | description | triggers / inputs | outputs | scripts | references | agents | taskTypes | tests | overlap | token size | status |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| project-context | `project-context/SKILL.md` | Контекст проекта перед работой | любой проект, brand, API | `context/project-context.md` | — | — | 21 | все | NEEDS_TEST | все агенты | ~1,106 | AUGMENT |
| browser-research | `browser-research/SKILL.md` | Процесс браузерного исследования | URL, поиск, источники | `research/browser-session-*.md` | — | — | 5 | RESEARCH | NEEDS_TEST | Browser skill, wordstat/search-results | ~1,243 | AUGMENT |
| wordstat-browser-research | `wordstat-browser-research/SKILL.md` | Wordstat через Browser | seed, регион, runId | `research/wordstat-*` | `scripts/wordstat-api.mjs` | — | 2 | WORDSTAT_RESEARCH | PARTIAL | browser-research | ~1,391 | KEEP |
| search-results-research | `search-results-research/SKILL.md` | Разбор SERP | запрос, регион | `research/serp-*.md` | — | — | 3 | SERP_RESEARCH | NEEDS_TEST | browser-research, search-intent | ~888 | AUGMENT |
| competitor-research | `competitor-research/SKILL.md` | Анализ сайтов конкурентов | конкуренты, сегмент | `research/competitors.md` | — | — | 2 | COMPETITOR_ANALYSIS | NEEDS_TEST | competitor-solution-analysis, competitor-profiling external | ~904 | AUGMENT |
| audience-research | `audience-research/SKILL.md` | Сегменты, боли, возражения | сегмент, источники | `research/audience.md` | — | — | 2 | AUDIENCE_RESEARCH | NEEDS_TEST | customer-research external | ~840 | KEEP |
| pain-discovery | `pain-discovery/SKILL.md` | Выявление болей | Wordstat, SERP, конкуренты | `research/pains.md` | — | — | 3 | PAIN_DISCOVERY | NEEDS_TEST | need-discovery, pain-need-analyst | ~748 | KEEP |
| need-discovery | `need-discovery/SKILL.md` | Выявление потребностей | боли, аудитория | `research/needs.md` | — | — | 3 | NEED_DISCOVERY | NEEDS_TEST | pain-discovery | ~743 | KEEP |
| competitor-solution-analysis | `competitor-solution-analysis/SKILL.md` | Анализ решений конкурентов | конкуренты, боли | `research/competitor-solutions.md` | — | — | 3 | COMPETITOR_SOLUTION_ANALYSIS | NEEDS_TEST | competitor-research | ~812 | AUGMENT |
| content-gap-analysis | `content-gap-analysis/SKILL.md` | Информационные пробелы | SERP, конкуренты, боли | `research/content-gaps.*` | — | — | 4 | CONTENT_GAP | NEEDS_TEST | competitor-research | ~797 | KEEP |
| keyword-cleaning | `keyword-cleaning/SKILL.md` | Очистка запросов | список фраз | `research/keywords-clean.*` | — | — | 3 | KEYWORD_CLEANING | NEEDS_TEST | keyword-clustering | ~778 | KEEP |
| keyword-clustering | `keyword-clustering/SKILL.md` | Кластеры по смыслу | чистые фразы, интенты | `research/clusters.*` | — | — | 2 | PRELIMINARY_CLUSTERING | NEEDS_TEST | keyword-cleaning, semantic-clusterer | ~754 | KEEP |
| search-intent | `search-intent/SKILL.md` | Поисковый интент | запросы, SERP | `research/intents.*` | — | — | 5 | SERP_RESEARCH, SEO_REVIEW | NEEDS_TEST | search-results-research | ~754 | AUGMENT |
| direction-planning | `direction-planning/SKILL.md` | Тематические направления | боли, кластеры, продукт | `strategy/directions.*` | — | — | 2 | DIRECTION_PLANNING | NEEDS_TEST | content-plan, content-strategy external | ~759 | KEEP |
| topic-scoring | `topic-scoring/SKILL.md` | Приоритизация тем | направления, темы | `strategy/topic-scores.*` | — | — | 2 | TOPIC_SCORING | PARTIAL: topic-score.test.ts | content-plan | ~721 | KEEP |
| content-plan | `content-plan/SKILL.md` | Контент-план | оценки, ресурсы, каналы | `strategy/content-plan.md`, `topics.json` | — | — | 2 | CONTENT_PLAN | NEEDS_TEST | direction-planning, topic-scoring | ~784 | AUGMENT |
| content-brief | `content-brief/SKILL.md` | Подробное ТЗ | тема, исследования | `briefs/<topic>.md` | — | — | 2 | CONTENT_BRIEF | PARTIAL: brief.test.ts | brief-writer | ~777 | KEEP |
| expert-interview | `expert-interview/SKILL.md` | Вопросы эксперту | ТЗ, тезисы | `expert/questions-*.md`, answers | — | — | 2 | EXPERT_QUESTIONS | NEEDS_TEST | brief-writer | ~770 | KEEP |
| source-research | `source-research/SKILL.md` | Источники и claims | тезисы, URL | `research/sources-*`, `claims-*` | — | — | 3 | FACT_CHECK, DATA_EXTRACTION | NEEDS_TEST | fact-check, MCP Fetch | ~800 | KEEP |
| article-writing | `article-writing/SKILL.md` | Черновик статьи | ТЗ, ответы, источники | `drafts/<article>.md` | — | — | 2 | ARTICLE_WRITING | PARTIAL: article-draft.test.ts | content-brief | ~746 | KEEP |
| fact-check | `fact-check/SKILL.md` | Проверка фактов | черновик, источники | `fact-check/<article>.md` | — | — | 2 | FACT_CHECK | NEEDS_TEST | seo-audit, human-editing | ~710 | KEEP |
| seo-audit | `seo-audit/SKILL.md` | SEO-ревью | статья, выдача, конкуренты | `seo/<article>.md` | — | — | 3 | SEO_REVIEW | NEEDS_TEST | search-intent, claude-seo | ~769 | AUGMENT |
| content-critic | `content-critic/SKILL.md` | Критика качества | статья, версия, ТЗ, источники | `critic/<article>.md` | — | — | 1 | CONTENT_CRITIC | PARTIAL: content-critic tests + e2e | calibration/benchmark | ~1,611 | AUGMENT |
| critic-benchmark | документация | Упомянут в `docs/content-skills.md` | — | — | — | — | 0 | — | — | — | — | REMOVE_CANDIDATE |
| human-editing | `human-editing/SKILL.md` | Редактура без шаблонности | черновик, фактчек, SEO | `editorial/<article>.md` | — | — | 2 | HUMAN_EDITING | NEEDS_TEST | copy-editing external | ~684 | AUGMENT |
| image-planning | `image-planning/SKILL.md` | Визуальный план | статья, стиль | `visuals/<article>.md` | — | — | 3 | IMAGE_PLANNING | PARTIAL: images.test.ts | image-generation | ~766 | KEEP |
| image-generation | `image-generation/SKILL.md` | Генерация/подбор картинок | план, разрешение | `images/<article>/manifest.json` | — | — | 2 | IMAGE_SEARCH, VISUAL_PROMPT | PARTIAL: images.test.ts | image-planning, Browser | ~809 | KEEP |
| cms-draft | `cms-draft/SKILL.md` | Черновик публикации | статья, SEO, изображения | `publications/*.draft.json` | — | — | 2 | PUBLICATION | PARTIAL: cms.test.ts + e2e-safe | cms-publishing | ~765 | KEEP |
| cms-publishing | `cms-publishing/SKILL.md` | CMS publish с подтверждением | draft, `PUBLISH` | `publications/*.publish.json` | — | — | 2 | PUBLICATION | PARTIAL: cms.test.ts + e2e-safe | cms-draft | ~761 | KEEP |
| content-refresh | `content-refresh/SKILL.md` | Обновление материалов | метрики, публикации | `analytics/refresh-*.md` | — | — | 2 | ANALYTICS | NEEDS_TEST | performance-analyst, seo-audit | ~808 | KEEP |
| preference-learning | `preference-learning/SKILL.md` | Preference events/профили | human choice | preference artifacts | — | — | 1 | PREFERENCE_* | PARTIAL: integration + e2e | token-efficiency | ~641 | KEEP |
| token-efficiency | `token-efficiency/SKILL.md` | Токены/cache/quality | traces, manifests | recommendations/experiments | — | — | 1 | TOKEN_* | PARTIAL: integration + e2e | preference-learning, routing | ~629 | KEEP |

Итого skills: ~104 248 bytes, ~26 062 tokens, если загрузить все тела. `content-director` имеет permissions на 27 skills (~92 725 bytes, ~23 181 tokens upper bound), но фактическая загрузка зависит от lazy skill loading. Это главный token-risk агентского слоя.

### Skills со слишком широкой ответственностью

- `project-context` — 21 агент, 1 106 tokens; смешивает brand, research, production, artifacts.
- `browser-research` — 5 агентов; описывает процесс, который должен принадлежать Browser skill/tool.
- `content-critic` — 1 611 tokens; смешивает critique, calibration, scoring, readiness.
- `seo-audit` — SEO, content, SERP, cannibalization, meta; внешний `claude-seo` делает это глубже, но крупнее.
- `content-plan` — planning + queue + priority; пересекается с direction/topic.
- `wordstat-browser-research` — 1 391 tokens + script; специфичен, но зависит от Browser skill и app API.

### Skills, повторяющие Browser tool

- `browser-research` — прямо говорит, что управление браузером выполняет Browser skill; но всё равно повторяет шаги навигации/сбора.
- `wordstat-browser-research` — повторяет browser workflow плюс app API.
- `search-results-research` — описывает сбор SERP, хотя Browser tool даёт навигацию/снимки.
- `competitor-research` — описывает открытие сайтов и фиксацию источников.
- `seo-audit` — использует webfetch/websearch, не Browser; не является дублем Browser.

### Неиспользуемые / отсутствующие

- `critic-benchmark` упомянут в `docs/content-skills.md`, но такого skill-файла нет. Это documentation-only capability.
- Все 31 реальных skill используются хотя бы одним агентом.
- `project-context` используется всеми, включая service-агентов.

## 4. Commands

| name | file | description | tests | status |
|---|---|---|---|---|
| critic-calibration | `.opencode/commands/critic-calibration.md` | Калибровка Critic в TEST | e2e-critic-calibration | KEEP |
| critic | `.opencode/commands/critic.md` | Запуск Content Critic | e2e-critic | KEEP |
| model-routing | `.opencode/commands/model-routing.md` | Routing, preview, history | e2e-model-routing | KEEP |
| preferences | `.opencode/commands/preferences.md` | Preference learning | e2e-preferences | KEEP |
| token-efficiency | `.opencode/commands/token-efficiency.md` | Token efficiency | e2e-token-efficiency | KEEP |

## 5. Custom tools

`.opencode/tools/` отсутствует. Custom tools, дублирующих MCP или built-in tools, нет.

## 6. MCP inventory

Точные schema token counts не измерялись: MCP не подключались в аудиторской сессии. Оценка `~300 tokens/tool` — ориентир, не measurement.

| name | source | local/remote | enabled | tools count | allowed agents (сейчас / рекомендация) | approx schema/context | secrets | use cases | last usage | duplicate capabilities | security risk | status |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| bsl-ls | global opencode.json | local | yes | 2 | нет per-agent allowlist / только 1C engineering | ~600 | нет | BSL static analysis | UNKNOWN | bsl-ai-toolkit | локальный JAR, чтение исходников | UNUSED |
| onec-code | global opencode.json | local | yes | 4 | нет allowlist / только 1C engineering | ~1,200 | нет | 1C code search | UNKNOWN | bsl-ls, onec-ops | reads `Desktop/1C-WORK` | UNUSED |
| onec-ops | global opencode.json | local | yes | 12 | нет allowlist / только 1C engineering | ~3,600 | нет | 1C ops | UNKNOWN | onec-code | live operations | UNUSED |
| onec-data | global opencode.json | local | **disabled** | 0 | none | 0 | env `ONEC_DATA_BASE_URL` | 1C data | DISABLED | onec-ops | secret boundary | DISABLED |
| 1c-local-bridge | global opencode.json | local | yes | 8 | нет allowlist / только 1C live work | ~2,400 | no | live 1C session | UNKNOWN | onec-ops | controls user 1C window | UNUSED |
| playwright | global opencode.json | local | yes | 25 | нет allowlist / CODING + VISUAL only | ~7,500 | no | browser automation | UNKNOWN | browse, built-in browser | `npx @latest`, downloads browser, network | REPLACE_CANDIDATE |
| browse | global opencode.json | local | yes | 26 | нет allowlist / RESEARCH + VISUAL only | ~7,800 | no | real Chrome, user session | UNKNOWN | playwright, built-in browser | auto-update, user browser profile | AUGMENT |
| opencode_console | runtime MCP (not in project config) | remote/managed | yes in session | 11 | none / admin only | ~3,300 | managed | workspace console | UNKNOWN | web UI/admin | high privilege | DISABLED |

Итого enabled MCP tools: 88, approximate upper bound ~26 400 tokens if every schema is eagerly loaded. Это не доказанный расход: OpenCode может загружать schemas лениво или по toolset.

### MCP, доступные большему числу агентов, чем необходимо

В проекте нет per-agent MCP allowlist. Глобальные MCP включены на уровне OpenCode. Агентские permissions не содержат явных MCP action allowlist; wildcard `*` deny может блокировать MCP-действия, но это не документировано и не проверено runtime. Нельзя считать текущую конфигурацию least-privilege.

## 7. Глобальные не-MCP риски

- `opencode-mem` plugin: `autoCaptureEnabled: true`, локальная память `~/.opencode-mem/data`, web UI на `127.0.0.1:4747`. Может сохранять чувствительный контекст. Требует review, не входит в MCP.
- `closerouter` API key хранится в файле `~/.config/.closerouter-key` (значение не раскрывается).
- `service.json` содержит plaintext password-поле (значение не раскрывается). Не коммитить, проверить назначение и ротацию.
- `playwright` запускается через `npx @playwright/mcp@latest`; supply-chain риск.
- `browse` имеет `OPENCODE_BROWSER_RUNTIME=auto-update`.

## 8. Capabilities only in documentation

- `critic-benchmark` skill указан в `docs/content-skills.md`, но отсутствует в `.opencode/skills`.
- `docs/content-skills.md` говорит «29 skills», фактически 31.
- `docs/content-skills.md` содержит сломанную строку `human-editing || image-planning`.
- `docs/content-agents.md` говорит «21 агент», фактически 21; но `content-skills` не синхронизирован.
- MCP deny-by-default и per-agent MCP policy отсутствуют и в docs, и в config.
- `opencode_console` и `browse`/`playwright` не описаны в `docs/content-agents.md`/`architecture.md`.
- `browser` skill используется в permissions, но отсутствует в репозитории: это внешняя зависимость.
- `performance-analyst` и `publisher` не имеют modelRole, хотя docs описывают их как часть pipeline.
- `content-director` имеет permissions на 27 skills, но не имеет subagent permissions на preference/token (это ожидаемо, но не описано как intentional service boundary).

## 9. Тесты и покрытие

- Skills с прямым/частичным покрытием: content-critic, wordstat-browser-research, cms-draft, cms-publishing, image-planning, image-generation, content-brief, article-writing, topic-scoring, preference-learning, token-efficiency.
- Skills без прямого теста: project-context, browser-research, search-results-research, competitor-research, audience-research, pain-discovery, need-discovery, competitor-solution-analysis, content-gap-analysis, keyword-cleaning, keyword-clustering, search-intent, direction-planning, content-plan, expert-interview, source-research, fact-check, seo-audit, human-editing, content-refresh.
- У skills нет eval sets, аналогичных внешним `marketingskills/skills/*/evals`.
- E2E проверяют приложение, API и fixtures, но не качество prompt/skill outputs.

## 10. Итоговые статусы

- KEEP: 8 агентов, 21 skill, 5 commands.
- AUGMENT: 13 агентов, 10 skills.
- MERGE: 0 прямых merge до benchmark; кандидаты — competitor-research/solution, search-results/search-intent, content-plan/direction.
- REPLACE_CANDIDATE: playwright, seo-audit/human-editing/content-critic (только после benchmark).
- REMOVE_CANDIDATE: documentation-only `critic-benchmark`; 1C MCPs для Content Factory; opencode_console для контент-агентов.
- DISABLED: onec-data (уже), рекомендуется opencode_console/1C MCP для content profile.
- UNUSED: 1C MCPs в контексте Content Factory.
- NEEDS_TEST: перечисленные skills/agents без eval.
