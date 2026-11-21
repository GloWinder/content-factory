# Local Stabilization Report

Дата: 2026-11-21
Режим: локальная стабилизация исходного кода.
Внешние skills не устанавливались, новые MCP не подключались, PRODUCTION routing не изменялся, реальные model calls не выполнялись, публикация не запускалась.

## 1. Итог

- `content-director` ограничен orchestration-функциями.
- Работа с конкурентами разделена на `competitor-researcher` и `competitor-analyst`.
- `performance-analyst` получил `RESEARCH_MODEL` и `CONTENT_PERFORMANCE_ANALYSIS`.
- `publisher` переведён в `SYSTEM_SERVICE` с `modelRequired=false`.
- Создан единый `article-taxonomy.ts`.
- Создан `web-evidence-acquisition`; пять исследовательских skills переведены на общий фундамент.
- Документация синхронизирована, добавлены тесты против drift.
- Все обязательные проверки и оба безопасных E2E прошли.

## 2. Агенты: до и после

| Показатель | До | После |
|---|---:|---:|
| Agents | 21 | 22 |
| Skills | 31 | 32 |
| Director direct skills | 28 | 1 |
| Director subagents | 18 | 19 |
| Director `edit` permission | yes | no |
| Director browser/shell | no | no |
| Service model roles | 2 | 2 |
| Technical roles | 0 | 1 |

Новый агент:

- `competitor-researcher` — `RESEARCH_MODEL`, сбор URL, страниц, фактов, характеристик, опубликованных цен, продуктов, evidence и provenance.

Изменённые роли:

| Агент | До | После |
|---|---|---|
| `competitor-researcher` | — | `RESEARCH_MODEL` |
| `competitor-analyst` | `RESEARCH_MODEL` + `STRATEGY_MODEL` | только `STRATEGY_MODEL` |
| `performance-analyst` | без роли | `RESEARCH_MODEL` |
| `publisher` | без роли | `SYSTEM_SERVICE`, `modelRequired=false` |
| `content-director` | orchestration + implementation skills | только orchestration |

## 3. Permissions директора

До:

- 28 direct skill permissions, включая Wordstat, SERP, competitor research, article writing, fact-check, SEO, human editing, image generation, CMS draft/publish;
- `edit work/*`;
- 18 subagent permissions.

После:

- 1 direct skill: `project-context`;
- 0 `edit`, `shell`, `browser*`;
- 19 subagent permissions, включая `competitor-researcher`;
- implementation skills доступны только специализированным subagents.

Добавлен тест `tests/local-stabilization.test.ts`, который проверяет:

- отсутствие implementation skills у director;
- отсутствие `edit`, `shell`, `browser*`;
- сохранение доступа к специализированным subagents.

## 4. Model Routing

Изменения:

- `MODEL_ROLE_AGENTS.RESEARCH_MODEL`: добавлены `competitor-researcher`, `performance-analyst`; удалён `competitor-analyst`;
- `MODEL_ROLE_AGENTS.STRATEGY_MODEL`: оставлен `competitor-analyst`;
- `MODEL_ROLE_AGENTS.SYSTEM_SERVICE`: `publisher`;
- `MODEL_ROLE_MODEL_REQUIRED.SYSTEM_SERVICE = false`;
- `SYSTEM_SERVICE` добавлен в technical roles, labels, purposes, statuses и recommendations; в UI он не считается служебной модельной ролью;
- новый статус `SERVICE_ONLY`;
- `resolveEffectiveRouting` не выбирает модель для `SYSTEM_SERVICE`;
- `saveRoleConfiguration` разрешает enabled `SYSTEM_SERVICE` без primary model и отклоняет назначение модели;
- UI разделяет 7 основных, 2 служебные модельные и 1 техническую роль; `SYSTEM_SERVICE` показан отдельно, banner `NO MODEL REQUIRED`, выбор модели заблокирован.

Новые taskTypes:

- `COMPETITOR_RESEARCH` → `RESEARCH_MODEL`;
- `CONTENT_PERFORMANCE_ANALYSIS` → `RESEARCH_MODEL`;
- `PUBLICATION_METADATA_PREPARATION` → `WRITER_MODEL`.

`SYSTEM_SERVICE` не имеет собственных taskTypes. LLM для publisher допускается только через `PUBLICATION_METADATA_PREPARATION`.

## 5. Performance Analyst и Preference Learning

`performance-analyst`:

- роль `RESEARCH_MODEL`;
- taskType `CONTENT_PERFORMANCE_ANALYSIS`;
- анализирует только реально подключённые метрики;
- отсутствующие метрики помечает `TODO`, не имитирует;
- является вторичным сигналом Preference Learning;
- не изменяет `PreferenceProfile` и preference events;
- не имеет `websearch` и общего `webfetch https://*`;
- работает только с локальным экспортом Content Factory, публикациями и analytics.

## 6. Publisher

`publisher`:

- `SYSTEM_SERVICE`;
- `modelRequired=false`;
- не имеет browser, shell и webfetch;
- не имеет прямого CMS API;
- проверяет Publication Readiness;
- готовит payload;
- CMS-мутацию выполняет код приложения через CMS-адаптер;
- возвращает `blocked` при непройденном readiness;
- LLM используется только через `PUBLICATION_METADATA_PREPARATION`;
- не может обходить `PUBLISH` и `publish.real_enabled`.

`cms-draft` и `cms-publishing` обновлены: это подготовка payload/handoff, а не сетевая CMS-мутация агентом.

## 7. Article Taxonomy

Создан `src/lib/article-taxonomy.ts`.

Пять независимых измерений:

- `articleType` — 10 существующих типов;
- `format` — `TOPIC_FORMATS`;
- `searchIntent` — `informational`, `commercial`, `transactional`, `navigational`;
- `funnelStage` — `awareness`, `consideration`, `decision`, `retention`;
- `contentPurpose` — `EDUCATE`, `COMPARE`, `SOLVE_PROBLEM`, `PROVE_EXPERTISE`, `CONVERT`, `RETAIN`.

Совместимость калибровки:

- `CALIBRATION_ARTICLE_TYPES` теперь alias `ARTICLE_TYPES`;
- `CalibrationArticleType` = `ArticleType`;
- `CALIBRATION_ARTICLE_TYPE_LABELS` = `ARTICLE_TYPE_LABELS`;
- `calibration-generator` импортирует общий список из `article-taxonomy`;
- `validation.ts` использует общий `ARTICLE_TYPES` и `funnelStageSchema`.

Prisma enum и миграция **не создавались**: существующие поля уже строковые, добавлена Zod-валидация и TypeScript source of truth.

## 8. Browser Consolidation

Создан `.opencode/skills/web-evidence-acquisition/SKILL.md`.

Он содержит общую механику:

- fetch/browser selection;
- provenance и timestamp;
- extraction и screenshot;
- retry;
- authentication, CAPTCHA, waiting-user;
- deduplication;
- storage format.

Переработаны:

- `browser-research`;
- `wordstat-browser-research`;
- `search-results-research`;
- `competitor-research`;
- `source-research`.

В них оставлены предметные правила. Авторизованный Wordstat workflow сохранён: `scripts/wordstat-api.mjs`, `state`, `next`, `complete`, `manual`, `waiting_manual`, `sourceExpression` и правила частотности не менялись.

`competitor-research` теперь собирает факты и provenance; стратегические выводы вынесены в `competitor-solution-analysis` и `competitor-analyst`.

## 9. Изменённые файлы

### Agents

- `.opencode/agents/competitor-researcher.md` — новый;
- `.opencode/agents/content-director.md`;
- `.opencode/agents/competitor-analyst.md`;
- `.opencode/agents/performance-analyst.md`;
- `.opencode/agents/publisher.md`;
- `.opencode/agents/wordstat-researcher.md`;
- `.opencode/agents/audience-researcher.md`;
- `.opencode/agents/fact-checker.md`;
- `.opencode/agents/seo-reviewer.md`;
- `.opencode/agents/serp-researcher.md`.

### Skills

- `.opencode/skills/web-evidence-acquisition/SKILL.md` — новый;
- `.opencode/skills/browser-research/SKILL.md`;
- `.opencode/skills/wordstat-browser-research/SKILL.md`;
- `.opencode/skills/search-results-research/SKILL.md`;
- `.opencode/skills/competitor-research/SKILL.md`;
- `.opencode/skills/source-research/SKILL.md`;
- `.opencode/skills/cms-draft/SKILL.md`;
- `.opencode/skills/cms-publishing/SKILL.md`.

### Code

- `src/lib/article-taxonomy.ts` — новый;
- `src/lib/calibration-types.ts`;
- `src/lib/calibration-generator.ts`;
- `src/lib/validation.ts`;
- `src/lib/model-routing-types.ts`;
- `src/lib/model-routing-service.ts`;
- `src/lib/model-routing-admin.ts`;
- `src/lib/preference-types.ts`;
- `src/app/settings/models/page.tsx`;
- `src/app/token-efficiency/page.tsx`;
- `src/app/preferences/page.tsx`.

### Tests

- `tests/model-routing.test.ts`;
- `tests/local-stabilization.test.ts` — новый;
- `tests/article-taxonomy.test.ts` — новый;
- `tests/documentation-inventory.test.ts` — новый.

### Documentation

- `README.md`;
- `docs/content-agents.md`;
- `docs/content-skills.md`;
- `docs/model-routing.md`;
- `docs/preference-learning.md`;
- `docs/token-efficiency.md`;
- `docs/github-publication-manifest.md`;
- `docs/audit/local-stabilization-report.md` — новый.

## 10. Результаты проверок

| Проверка | Exit code | Результат |
|---|---:|---|
| `npm run typecheck` | 0 | ошибок нет |
| `npm run lint` | 0 | ошибок нет |
| `npm test` | 0 | 32 файла, 246 тестов passed |
| `npm run build` | 0 | Next.js 16.4.6 production build завершён |
| `npm run test:e2e:safe` | 0 | mock CMS; draft создан, публикация не выполнялась, тестовые данные очищены |
| `npm run test:e2e:model-routing` | 0 | mock provider; 2 mock calls; TEST/PRODUCTION separation; cleanup; publications=0 |

Дополнительно проверено:

- `PRODUCTION` role configurations основного проекта: **0**;
- E2E-проект `model-routing-e2e-*` после cleanup: **0**;
- реальные model calls: **0**;
- внешние skills/MCP: **не добавлялись**.

## 11. Ограничения

- Проверки permissions статические: тесты читают frontmatter, runtime enforcement OpenCode отдельно не прогонялся.
- UI проверен production build, но без ручного browser smoke.
- Prisma-миграция не создавалась: строковое хранение уже поддерживает taxonomy, добавлена Zod-валидация.
- Publisher использует существующий CMS-адаптер кода; новый транспорт CMS не добавлялся.
- E2E model routing использует mock provider; это не реальная диагностика моделей.
- PRODUCTION routing не изменялся; E2E работал в отдельном TEST-проекте и очистил его.
- Исторические implementation reports (`preference-learning-implementation-report.md`, `token-efficiency-implementation-report.md`) сохраняют старые counts как историю; актуальные counts — в README и `docs/content-*.md`.
- `docs/github-publication-manifest.md` обновлён по counts, но перед следующей публикацией его file count и secret scan нужно пересчитать заново.

## 12. Статус

```text
LOCAL_STABILIZATION_ACCEPTED
```

Post-acceptance checks implemented: SYSTEM_SERVICE UI grouping and read-only project-context. The next gate is the static human-editing benchmark review:

```text
waitingFor = HUMAN_EDITING_BENCHMARK_REVIEW
```
