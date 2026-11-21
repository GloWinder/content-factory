# Core Content MVP — Review Manifest

> Packaging-only snapshot for independent external review.
> Generated: 2026-11-21 (local time). No production code changed during packaging.

---

## Git

| Поле | Значение |
|------|----------|
| branch | `feature/vk-mock-vertical-slice` |
| HEAD | `40b1783e37614494eaf1ea98e3af1d321f8514a4` |
| base branch | `main` |
| base commit | `af565c7f30c0426b8f4af0e5b86b2076d02183d6` |
| working tree | **NOT CLEAN** (см. ниже) |

> ⚠️ Ожидаемая рабочая ветка `feature/core-content-mvp` **отсутствует** в репозитории.
> Фактическая ветка — `feature/vk-mock-vertical-slice`. Ветка не переключалась автоматически;
> упаковано фактическое текущее состояние. Ветки в репозитории:
> `feature/multichannel-architecture`, `feature/vk-mock-vertical-slice`, `main`,
> `review/kimi-architecture-audit`, `review/p0-finding-validation`.

### Commits текущей реализации (log —oneline, 15 последних)

```
40b1783 feat: add multichannel publication data foundation
af565c7 merge: accept multichannel publishing architecture
d7f4c26 ci: publish public read-only source mirror via GitHub Pages
1e4bcca docs: align brand model and publication policy hierarchy
a966b52 docs: add VK mock vertical slice implementation plan
a15b08d docs: finalize multichannel architecture decisions
dc5ce7e docs: design multichannel publishing architecture
1a72a33 docs: design multichannel publishing architecture
985bb27 Prepare human editing benchmark and role UI grouping
331acd6 Add GitHub publication report
bc3fb1d Initial Content Factory repository
```

### Commits относительно base (`af565c7..HEAD`)

```
40b1783 feat: add multichannel publication data foundation
```

### Working tree (НЕ clean)

**Изменённые (tracked):**

```
 M src/components/nav-links.tsx
 M src/components/ui.tsx
 M src/lib/validation.ts
```

**Незакоммиченные (untracked):**

```
 src/actions/channel-image-rights.ts
 src/actions/channel-variants.ts
 src/actions/publication-policy.ts
 src/app/settings/publication/page.tsx
 src/app/variants/page.tsx
 src/app/variants/[id]/page.tsx
 src/components/channel-publication.tsx
 src/components/channel-variant-create-form.tsx
 src/lib/channel-job-service.ts
 src/lib/channel-preference.ts
 src/lib/channel-variant-context.ts
 src/lib/channel-variant-readiness.ts
 src/lib/channel-variant-service.ts
 src/lib/publication-policy.ts
 src/lib/vk/{types,mock-adapter,rules,export}.ts
```

> ⚠️ В архив включены как committed (HEAD), так и незакоммиченные исходные файлы
> (работающий срез VK mock/export vertical slice). Незакоммиченные файлы перечислены выше
> и отражены в `core-content-mvp-working-tree.txt`.

---

## Модель

| Поле | Значение |
|------|----------|
| requested model | `deepseek/deepseek-v4-pro` (DeepSeek V4 Pro) |
| provider | `closerouter` |
| actual response model | **UNKNOWN** (provider не сообщает) |
| reasoning mode | **UNKNOWN** (provider не сообщает явное значение) |

---

## Реализация

### Реализованные / частично реализованные этапы

Полная пофункциональная таблица из 54 пунктов — в разделе «Web acceptance» и в
`core-content-mvp-review-inventory.json`. Краткая сводка:

- **Полностью реализованы (IMPLEMENTED):** направления, ручное направление, ручная тема,
  исследование темы, Sources, Claims, Content Brief + ручное редактирование, Brief Approval,
  Article Draft, вставка/ручное редактирование статьи, Fact-check, Human Editing, Content Critic,
  архивирование/восстановление, сравнение версий, выбор модели, Reasoning mode.
- **Частично (PARTIALLY_IMPLEMENTED):** поиск направлений/тем, топовые темы, evidence-уровни
  (FOUND/INFERRED/EXPERT вместо FACT/INFERENCE/HYPOTHESIS), Research Approval, отказ от статьи,
  повтор с другой моделью, budget, Copy/Download Markdown.
- **Не реализованы (NOT_IMPLEMENTED):** сущность «ниши», варианты/перегенерация заголовка,
  одна blocking revision, перегенерация статьи/раздела, восстановление версии статьи,
  cost preset, полуавтомат / Automation Maturity / автомат с контрольными точками.

### Web routes (page.tsx)

42 страницы. Основные: `/` (dashboard), `/market`, `/opportunities`, `/directions`, `/topics`,
`/topics/[id]`, `/research`, `/research/[id]`, `/research/comprehensive/[id]`, `/research/wizard`,
`/wordstat`, `/briefs/[id]`, `/articles`, `/articles/[id]`, `/images`, `/publications`, `/jobs`,
`/inbox`, `/settings`, `/settings/models`, `/settings/publication`, `/brand`, `/critic` (+
benchmark/calibration), `/models/arena`, `/preferences`, `/token-efficiency`, `/variants`,
`/variants/[id]`, `/setup`, `/project(s)`, `/log`, `/docs`.

### Server actions

26 файлов в `src/actions/` (~250 exported action-функций):
`articles, benchmark, brand, briefs, calibration, channel-image-rights, channel-variants,
comprehensive-research, critic, directions, images, jobs, model-routing, opportunities,
preferences, project, publication-policy, publications, research, settings, test-run,
token-efficiency, topics, wordstat` (+ `articles`, `brand` покрывают создание/переходы/архив).

### API routes

~60 route-файлов: `api/health`, `api/jobs/*`, `api/wordstat/runs/*`, `api/research/*`,
`api/preferences/*`, `api/settings/models*`, `api/settings/model-roles*`, `api/settings/model-agents*`,
`api/token-efficiency/*`, `api/critic/*`, `api/brand/export`, `api/images/[id]`, `api/topics/[id]/research`.

### Jobs

24 типа в `src/lib/job-types.ts` (включая 5 channel-типов: `channel-variant-create`, `channel-preview`,
`channel-export`, `channel-mock-publish`, `channel-status-sync`). Модель `Job`/`JobLog`,
endpoint `api/jobs/next` (claim/complete), страница `/jobs`, inbox-интерфейс `/inbox`.

### Agents

22 агента в `.opencode/agents/`: article-writer, audience-researcher, brief-writer,
competitor-analyst, competitor-researcher, content-critic, content-director, content-strategist,
expert-interviewer, fact-checker, human-editor, image-generator, pain-need-analyst,
performance-analyst, preference-learning-analyst, publisher, semantic-clusterer, seo-reviewer,
serp-researcher, token-efficiency-analyst, visual-director, wordstat-researcher.

### Skills

32 навыка в `.opencode/skills/` (article-writing, audience-research, browser-research, cms-draft,
cms-publishing, competitor-research, competitor-solution-analysis, content-brief, content-critic,
content-gap-analysis, content-plan, content-refresh, direction-planning, expert-interview, fact-check,
human-editing, image-generation, image-planning, keyword-cleaning, keyword-clustering, need-discovery,
pain-discovery, preference-learning, project-context, search-intent, search-results-research, seo-audit,
source-research, token-efficiency, topic-scoring, web-evidence-acquisition, wordstat-browser-research).

### Model Routing

Реализовано: `ModelConfiguration`, `ModelRoutingRule`, `ModelRoleConfiguration`, `ModelAgentOverride`,
`ModelRoutingHistory`, `ModelUsageEvent`, `ModelDiagnosticRun`. Роли: `RESEARCH_MODEL`, `STRATEGY_MODEL`,
`WRITER_MODEL`, `CRITIC_MODEL`, `EDITOR_MODEL`, `VISUAL_MODEL`, `CODING_MODEL`, `PREFERENCE_MODEL`,
`TOKEN_OPTIMIZER_MODEL`, `SYSTEM_SERVICE`. UI `/settings/models`, `/models/arena`.

### Preference Learning

Реализовано: `HumanPreferenceEvent`, `PreferenceProfile`, `PreferenceHypothesis`,
`PreferenceEffectivenessTest`, `PreferenceAnalysisRun`, `PreferenceArtifactSnapshot` + API
`/api/preferences/*`, UI `/preferences`.

### Automation Maturity

**НЕ реализовано.** Понятия «maturity», «полуавтомат», «автомат с контрольными точками»,
«предложение автоматизации» отсутствуют в коде. Публикационная автоматизация реализована частично
на уровне `ProjectPublicationPolicy`/`ChannelContentVariant` (режимы DISABLED/MANUAL/ASSISTED/AUTOMATIC,
только mock в TEST) — это отдельная ветка vertical slice, не «Automation Maturity» из чек-листа.

### Cost tracking

Реализовано частично: `ModelUsageEvent` (listCost, token usage), `/models/arena` метрики,
`TokenBudget`/`TokenEfficiencyAnalysisRun` (token-efficiency). Отдельного «cost preset» и
per-article budget нет.

### Versions

Реализовано: `ArticleVersion` (+ diff сравнение), `BrandVersion`, `PreferenceProfile.version`,
`StatusHistory`. Восстановление версии есть только для бренда (`restoreBrandVersionAction`);
восстановление версии **статьи** не реализовано.

### Readiness

Реализовано: `readiness-service.ts` (article readiness, productionReady), `brief-readiness.ts`,
`channel-variant-readiness.ts` (готовность channel-варианта).

### AuditLog

Реализовано: модель `AuditLog` + `src/lib/audit.ts`; страница `/log`. События фиксируются в actions.

---

## Данные

### Новые Prisma модели (в текущем срезе, включая незакоммиченную ветку)

- `ChannelContentVariant` (platform/format, статусы DRAFT→…→PUBLISHED/FAILED/OUTDATED/EXPORTED)
- `ProjectPublicationPolicy` (unique `projectId+environment`)
- `ImageRightsManifest` (rightsStatus ALLOWED/ATTRIBUTION_REQUIRED/REVIEW_REQUIRED/REJECTED/UNKNOWN)

### Изменённые Prisma модели

- `Channel` — nullable override-поля публикации
- `Publication` — аддитивные поля (`channelId`, `channelContentVariantId`, `transport`, `mode`, …)
- `Job` — аддитивные поля для channel-снимков

### Migrations (всего 33 + migration_lock.toml)

```
20261120112528_init … 20261121110841_model_call_trace_cache_key_index
20261121195624_vk_mock_vertical_slice   ← текущая (незакоммичена в main, в HEAD ветки)
```

### Enums

**Нет.** Prisma использует `String` + zod-валидацию в `src/lib/statuses.ts` (SQLite без native enums).

### Indexes / unique constraints

~140 `@@index` / `@@unique` по всем моделям. Ключевые уникальные: `ArticleVersion(articleId,version)`,
`ChannelContentVariant(channelId,articleVersionId,platform,format)`, `ProjectPublicationPolicy(projectId,environment)`,
`ModelConfiguration(projectId,slot)`, `ModelRoleConfiguration(projectId,environment,role)` и др.

### Backfill

Бэкфиллы в исторических миграциях (например `image_source_backfill`). Текущий срез
`vk_mock_vertical_slice` — аддитивный (SQLite redefine-таблиц, данные Channel сохраняются),
не деструктивный.

### Destructive changes

В текущем срезе нет destructive-операций (drop данных/колонок с потерей). SQLite миграция использует
пересоздание таблиц с копированием — стандартный Prisma-подход для SQLite.

---

## Тесты

| command | exit | files | passed | failed | skipped | duration |
|---------|------|-------|--------|--------|---------|----------|
| `npm run db:generate` | 0 | — | — | — | — | ~0.5s |
| `npm run typecheck` | 0 | — | — | — | — | — |
| `npm run lint` | 0 (6 warnings) | — | — | — | — | — |
| `npm test` | **1** | 32 | 245 | **1** | 0 | 12.82s |
| `npm run build` | 0 | — | — | — | — | — |
| `npm run test:e2e:safe` | 0 | — | all ok | 0 | — | — |
| `npm run test:e2e:model-routing` | 0 | — | all ok (modelCalls=2, local mock) | 0 | — | — |
| `npm run test:e2e:core-content-mvp` | **SCRIPT_NOT_FOUND** | — | — | — | — | — |

### Упавший тест

```
FAIL tests/jobs.test.ts › типы фоновых заданий › содержит полный набор типов
AssertionError: expected [...] to have a length of 19 but got 24
```

Причина: `JOB_TYPES` расширен 5 новыми channel-типами (24 против ожидаемых 19 тестом).
Тест не обновлён — ожидаемая известная ошибка в текущем незакоммиченном срезе.

### E2E

- `test:e2e:safe` — mock CMS (localhost:3999), 0 реальных сетевых вызовов, публикация НЕ выполнялась
  (remote status=draft), данные TestRun очищены.
- `test:e2e:model-routing` — локальный mock provider (`127.0.0.1`), modelCalls=2, publications=0,
  реальные model calls = 0.

---

## Web acceptance

Проверено через запущенный `npm run dev` (localhost:3000). Health и основные страницы — 200,
без startup/Prisma/hydration ошибок (dev-лог чист).

| # | Функция | Статус |
|---|---------|--------|
| 1 | Каталог ниш | NOT_IMPLEMENTED (нет сущности «ниша»; ближайшее — /market, /opportunities, /directions) |
| 2 | Выбрать нишу | NOT_IMPLEMENTED |
| 3 | Найти ещё ниши | NOT_IMPLEMENTED |
| 4 | Ниши по ключевым словам | NOT_IMPLEMENTED (wordstat есть, но привязан к темам/исследованию, не к «нишам») |
| 5 | Создать нишу вручную | NOT_IMPLEMENTED (ручное направление — есть, «ниша» — нет) |
| 6 | Направления | IMPLEMENTED (/directions + createDirectionAction + approve/reject/merge/split) |
| 7 | Найти ещё направления | PARTIALLY_IMPLEMENTED (через research/wordstat, отдельной кнопки «найти ещё» нет) |
| 8 | Направления по ключевым словам | PARTIALLY_IMPLEMENTED |
| 9 | Ручное направление | IMPLEMENTED |
| 10 | Топовые темы | PARTIALLY_IMPLEMENTED (/topics + topic-score, без отдельного «топ») |
| 11 | Найти ещё темы | IMPLEMENTED (generateTopicsFromDirectionAction) |
| 12 | Темы по ключевым словам | PARTIALLY_IMPLEMENTED |
| 13 | Ручная тема | IMPLEMENTED (createTopicAction) |
| 14 | Исследование темы | IMPLEMENTED (паспорт темы + research runs) |
| 15 | Sources | IMPLEMENTED |
| 16 | Claims | IMPLEMENTED |
| 17 | FACT | NOT_IMPLEMENTED (таксономия FOUND/INFERRED/EXPERT/UNKNOWN) |
| 18 | EVIDENCE | PARTIALLY_IMPLEMENTED (evidence-блок, уровень FOUND) |
| 19 | INFERENCE | PARTIALLY_IMPLEMENTED (уровень INFERRED) |
| 20 | HYPOTHESIS | NOT_IMPLEMENTED |
| 21 | UNKNOWN | IMPLEMENTED (уровень UNKNOWN) |
| 22 | Research Approval | PARTIALLY_IMPLEMENTED (status-переходы, нет явного «approve») |
| 23 | Варианты заголовка | NOT_IMPLEMENTED |
| 24 | Ручной заголовок | IMPLEMENTED (brief title/metaTitle) |
| 25 | Перегенерация заголовка | NOT_IMPLEMENTED |
| 26 | Content Brief | IMPLEMENTED |
| 27 | Ручное редактирование Brief | IMPLEMENTED (updateBriefAction) |
| 28 | Brief Approval | IMPLEMENTED (status approved) |
| 29 | Article Draft | IMPLEMENTED |
| 30 | Вставка собственного текста | IMPLEMENTED (MarkdownEditor) |
| 31 | Ручное редактирование статьи | IMPLEMENTED (save/autosave) |
| 32 | Fact-check | IMPLEMENTED (claims + status fact-check) |
| 33 | Human Editing | IMPLEMENTED (human-review + human-editor agent/skill) |
| 34 | Content Critic | IMPLEMENTED (runCriticAction + полная система + тесты) |
| 35 | Одна Blocking Revision | NOT_IMPLEMENTED (есть returnArticleAction — ручной возврат, не формальный gate) |
| 36 | Отказ от статьи | PARTIALLY_IMPLEMENTED (archived статус, нет отдельного «reject») |
| 37 | Архивирование | IMPLEMENTED |
| 38 | Восстановление | IMPLEMENTED (archived → idea/draft) |
| 39 | Перегенерация всей статьи | NOT_IMPLEMENTED |
| 40 | Перегенерация раздела | NOT_IMPLEMENTED |
| 41 | Сравнение версий | IMPLEMENTED (diffLines/diffSummary) |
| 42 | Восстановление версии | NOT_IMPLEMENTED (только brand restoreBrandVersionAction) |
| 43 | Выбор модели | IMPLEMENTED (/settings/models + ModelConfiguration) |
| 44 | Повтор с другой моделью | PARTIALLY_IMPLEMENTED (routing/arena, нет явного «повторить той же prompt») |
| 45 | Reasoning mode | IMPLEMENTED (OFF/MINIMAL/STANDARD/HIGH) |
| 46 | Cost preset | NOT_IMPLEMENTED (есть listCost/token budget, пресетов нет) |
| 47 | Article budget | PARTIALLY_IMPLEMENTED (TokenBudget по slot, не per-article) |
| 48 | Полуавтомат | NOT_IMPLEMENTED |
| 49 | Automation Maturity | NOT_IMPLEMENTED |
| 50 | Предложение автоматизации | NOT_IMPLEMENTED |
| 51 | Автомат с контрольными точками | NOT_IMPLEMENTED |
| 52 | Возврат на полуавтомат | NOT_IMPLEMENTED |
| 53 | Copy Markdown | PARTIALLY_IMPLEMENTED (CopyButton есть, но не привязан к markdown статьи) |
| 54 | Download Markdown | NOT_IMPLEMENTED (brand export JSON есть; markdown-скачивание статьи нет) |

### Проверка web-flow (живой dev-сервер)

- `/api/health` → 200 `{ok:true, database:"ok"}`
- `/` (Content Workspace / dashboard) → 200
- DEMO Project: засеян (`proj_pulse`), `/project` → 200
- Fixture mode: присутствует (benchmark fixtures, `MOCK_ADAPTATION` в channel-variants)
- 200: `/market`, `/directions`, `/topics`, `/inbox`, `/setup`, `/settings/publication`,
  `/variants`, `/articles`
- 404: `/briefs` (нет лист-страницы; briefs доступны через `/topics/[id]` и `/briefs/[id]`)
- startup errors / Prisma errors / hydration errors: **не обнаружены**

---

## Безопасность

| Проверка | Результат |
|----------|-----------|
| secrets included | **false** (0 реальных кандидатов; только документация/`.env.example`/model-ID) |
| .env included | **false** (исключён) |
| database included | **false** (`prisma/dev.db` исключён) |
| browser profiles included | **false** (профилей нет) |
| cookies included | **false** |
| real user content included | **false** (uploads исключены; brand/pulse — синтетический seed) |
| production data included | **false** |
| real model calls during Safe-E2E | **0** |
| network calls during Safe-E2E | **0** (mock CMS / mock provider, localhost) |
| publications | **0** |

Secret-scan: 431 сырых совпадений по keywords, все — проза документации (README/docs/skills),
шаблон `.env.example` (пустые значения), имена моделей (DEEPSEEK/KIMI/ANTHROPIC в diagnostics),
публичный endpoint `https://opencode.ai/inference/go/v1`. **Реальных значений секретов: 0**.
Проверялись PRIVATE_KEY-блоки, JWT-подобные, sk-ключи, Bearer-токены, непустые присваивания
`API_KEY/ACCESS_TOKEN/...`, long-hex key assignment.

---

## Ограничения

1. **Ветка не `feature/core-content-mvp`** — фактическая `feature/vk-mock-vertical-slice`.
2. **Working tree не clean** — 3 изменённых + ~24 untracked файла (VK mock/export vertical slice).
3. **1 упавший unit-тест** — `jobs.test.ts` ожидает 19 типов, стало 24.
4. **`test:e2e:core-content-mvp` не существует** — SCRIPT_NOT_FOUND.
5. **Таксономия evidence-уровней** — FOUND/INFERRED/EXPERT/UNKNOWN вместо FACT/EVIDENCE/INFERENCE/HYPOTHESIS.
6. **Нет сущности «ниши»** — каталог рынка представлен как /market, /opportunities, /directions.
7. **Нет «Автоматизации зрелости»** (maturity/полуавтомат/контрольные точки) — частично покрыто
   `ProjectPublicationPolicy` (mock-автопубликация в TEST) в незакоммиченной ветке.
8. **Нет cost preset и per-article budget** — только listCost и token-budgets по слотам.
9. **Нет восстановления версии статьи** и перегенерации статьи/раздела/заголовка.
10. **Copy/Download Markdown статьи не реализованы** — CopyButton есть, но не привязан к markdown.
11. **Fixture-only**: image-generation (TEST_PLACEHOLDER), публикация (mock CMS/VK mock),
    benchmark-fixtures — реальные внешние интеграции не подключены.
12. **Возможные дубли моделей**: `ContentCriticReport` vs `CriticFinding`/`CriticSection`;
    `BenchmarkCriticResult/Finding` vs основной critic-стек — пересекаются по назначению.
13. **Места без тестов**: channel-vertical-slice (VK mock/export) — тесты не дописаны (work in progress);
    часть UI-страниц settings/publication, variants не покрыты.
14. **Замечания lint (6 warnings, 0 errors)**: неиспользуемые импорты/переменные в
    `channel-variants.ts`, `publication-policy.ts`, `settings/publication/page.tsx`,
    `variants/[id]/page.tsx`, `build-mirror.mjs`.
15. **`next-env.d.ts`** генерируется и gitignored; `AGENTS.md` содержит nextjs-agent-rules.

---

## Файлы в архиве

См. `core-content-mvp-review-inventory.json` (machine-readable) и
`core-content-mvp-diff-stat.txt`, `core-content-mvp-name-status.txt`,
`core-content-mvp-commits.txt`, `core-content-mvp-working-tree.txt`.
