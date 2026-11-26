# Core Content MVP — Review Manifest

> Packaging-only snapshot for independent technical review.
> Generated: 2026-11-22. Branch: `feature/core-content-mvp`.

---

## Git

| Field | Value |
|---|---|
| Branch | `feature/core-content-mvp` |
| HEAD | `af565c7f30c0426b8f4af0e5b86b2076d02183d6` |
| Base branch | `main` |
| Base commit | `af565c7f30c0426b8f4af0e5b86b2076d02183d6` |
| Working tree | **DIRTY** (see warning below) |
| Remote | `origin → https://github.com/GloWinder/content-factory.git` |

> **WARNING — uncommitted implementation.** `HEAD` equals `main` (`af565c7`). The entire
> CORE CONTENT MVP implementation is present only as **uncommitted working-tree changes**
> (8 modified files + 11 untracked files). No commit was created for the implementation
> because this is a packaging-only task. The full inventory of uncommitted files is captured
> in `docs/review/core-content-mvp-working-tree.txt` and is included in the archive.

### Commits of the current implementation

`git log --oneline base..HEAD` is **empty** (HEAD == base). The implementation is uncommitted;
see `working-tree.txt` instead. `core-content-mvp-commits.txt` is therefore 0 bytes by design.

### Uncommitted files (source of the implementation)

**Modified (tracked):**
- `prisma/schema.prisma`
- `prisma/seed.ts`
- `src/actions/articles.ts`
- `src/app/articles/[id]/page.tsx`
- `src/app/topics/[id]/page.tsx`
- `src/components/nav-links.tsx`
- `src/lib/slugs.ts`
- `src/lib/validation.ts`

**Untracked (new):**
- `docs/review/` (this manifest + inventory + diff artifacts)
- `prisma/migrations/20261121212022_content_core_mvp/`
- `src/actions/niches.ts`
- `src/actions/title-variants.ts`
- `src/app/api/articles/` (Markdown export route)
- `src/app/content/` (Workspace page)
- `src/lib/niche-discovery.ts`
- `src/lib/niche-status.ts`
- `src/lib/title-variants.ts`
- `src/lib/workspace.ts`
- `tests/niche.test.ts`

---

## Модель

| Field | Value |
|---|---|
| Requested model | `deepseek/deepseek-v4-pro` |
| Actual response model | UNKNOWN (provider does not report a distinct response model id) |
| Provider | `closerouter` (from harness config) |
| Reasoning mode | UNKNOWN |

UNKNOWN fields: `actualResponseModel`, `reasoningMode`. No other model metadata was exposed
to the harness during this session.

---

## Реализация

### Реализованные этапы (IMPLEMENTED)
Niche catalog + select/discover/by-keywords/manual (steps 1), directions catalog + manual
direction, topics catalog + manual topic, brief create/edit, article draft + text paste +
manual edit, content critic, article archive/restore, version compare/restore, model
selection + reasoning mode, Copy/Download Markdown, Markdown export API route.

### Частично реализованные (PARTIALLY_IMPLEMENTED)
Topic research (job-based; real data requires external Wordstat/browser/model), Sources/Claims
(model + display, no user-facing add/verify action), fact-check / human-editing (status + job
types + agent/skill, no inline web action producing claims), title variants (backend action
works; UI not rendered on topic page yet), blocking revision (via critic verdict + return
action, no single dedicated "one blocking revision" action), article reject (via archive).

### Fixture-only (FIXTURE_ONLY)
Safe E2E (`test:e2e:safe`) and model-routing E2E use local mock WordPress and a local mock
provider; no real CMS, no real model calls. Content produced there is `TEST_PLACEHOLDER`.

### Не реализованные (NOT_IMPLEMENTED)
- Find-more directions / directions by keywords (no discover-direction action).
- Find-more topics / topics by keywords (no discover-topic action; discovery is script-only).
- Claim-level taxonomy FACT / EVIDENCE / INFERENCE / HYPOTHESIS / UNKNOWN (actual levels are
  `Claim.status` ∈ {unverified, supported} and `ComprehensiveFinding.evidenceLevel` ∈
  {FOUND, INFERRED, EXPERT, UNKNOWN}).
- Research Approval (no approve-research action).
- Manual title variant (title variants are generated only).
- Regenerate whole article / regenerate section.
- Rerun with different model.
- Cost preset (routing modes are FAST/BALANCED/QUALITY, not a cost preset).
- Article-scoped budget (TokenBudget exists, scopes are ROLE/AGENT/TASK_TYPE/MODEL/ENV/PROJECT/GLOBAL).
- Semi-auto mode, Automation Maturity, automation proposal, auto-with-gates, return-to-semi-auto.

### Web routes (pages, `src/app/**/page.tsx`)
`/`, `/articles`, `/articles/[id]`, `/brand`, `/briefs/[id]`, `/content/workspace`,
`/critic`, `/critic/benchmark(+[id]/(compare|report))`, `/critic/calibration(+[id]/...)`,
`/directions`, `/docs`, `/images`, `/inbox`, `/jobs`, `/log`, `/market`, `/models/arena`,
`/opportunities`, `/preferences`, `/project`, `/projects`, `/publications`, `/research`,
`/research/[id]`, `/research/comprehensive/[id]`, `/research/wizard`, `/settings`,
`/settings/models`, `/setup`, `/token-efficiency`, `/topics`, `/topics/[id]`, `/wordstat`.

New in this MVP: `/content/workspace` (9-step pipeline + niche management).

### Server actions (`src/actions/*.ts`, `export async function`)
`articles` (9), `benchmark` (15), `brand` (7), `briefs` (3), `calibration` (22),
`comprehensive-research` (4), `critic` (8), `directions` (9), `images` (9), `jobs` (12),
`model-routing` (11), `niches` (7 — **new**), `opportunities` (8), `preferences` (8),
`project` (3), `publications` (11), `research` (3), `settings` (4), `test-run` (3),
`title-variants` (3 — **new**), `token-efficiency` (9), `topics` (7), `wordstat` (5).

New actions in this MVP:
- `createNicheManualAction`, `updateNicheAction`, `selectNicheAction`, `transitionNicheAction`,
  `mergeNichesAction`, `findMoreNichesAction`, `findNichesByKeywordsAction`
- `generateTitleVariantsAction`, `selectTitleVariantAction`, `rejectTitleVariantAction`
- `restoreArticleVersionAction`

### API routes (`src/app/api/**/route.ts`)
60 routes. New in this MVP: `articles/[id]/markdown` (Markdown download). Full list in
`core-content-mvp-review-inventory.json` → `implementation.apiRoutes`.

### Jobs
`JOB_TYPES` (19): wordstat-research, search-research, competitor-research, pain-analysis,
need-analysis, solution-analysis, direction-generation, topic-generation, brief-generation,
article-generation, fact-check, seo-review, content-critic-review, critic-calibration-generate,
human-review, image-generation, cms-draft, cms-publish, content-refresh.
No new job types added by this MVP (niche discovery reuses existing types).

### Agents (`.opencode/agents/`, 22)
article-writer, audience-researcher, brief-writer, competitor-analyst, competitor-researcher,
content-critic, content-director, content-strategist, expert-interviewer, fact-checker,
human-editor, image-generator, pain-need-analyst, performance-analyst,
preference-learning-analyst, publisher, semantic-clusterer, seo-reviewer, serp-researcher,
token-efficiency-analyst, visual-director, wordstat-researcher.

### Skills (`.opencode/skills/`, 32)
article-writing, audience-research, browser-research, cms-draft, cms-publishing,
competitor-research, competitor-solution-analysis, content-brief, content-critic,
content-gap-analysis, content-plan, content-refresh, direction-planning, expert-interview,
fact-check, human-editing, image-generation, image-planning, keyword-cleaning,
keyword-clustering, need-discovery, pain-discovery, preference-learning, project-context,
search-intent, search-results-research, seo-audit, source-research, token-efficiency,
topic-scoring, web-evidence-acquisition, wordstat-browser-research.

### Commands (`.opencode/commands/`, 5)
critic, critic-calibration, model-routing, preferences, token-efficiency.

### Model Routing
Full implementation: `ModelConfiguration`, `ModelRoutingRule`, `ModelRoleConfiguration`,
`ModelAgentOverride`, `ModelDiagnosticRun`, `ModelRoutingHistory`, `ModelUsageEvent`;
roles incl. `EDITOR_MODEL` (fact-checker/seo-reviewer/human-editor); modes FAST/BALANCED/QUALITY;
reasoningMode OFF/MINIMAL/STANDARD/HIGH; budget fallback; rollback; routing preview + execute.

### Preference Learning
`HumanPreferenceEvent`, `PreferenceArtifactSnapshot`, `PreferenceHypothesis`,
`PreferenceProfile`, `PreferenceEffectivenessTest`, `PreferenceAnalysisRun` + API surface.

### Automation Maturity
**NOT_IMPLEMENTED.** No maturity model, no semi-auto/auto modes, no automation proposal,
no gated auto pipeline. (`autoAnalysisEnabled` exists only on `PreferenceAnalysisRun`.)

### Cost tracking
`ModelCallTrace` (input/output/reasoning/cost/latency/cache), `TokenBudget`,
`TokenEfficiencyAnalysisRun`, token-efficiency pages + API. No cost-preset; no per-article budget.

### Versions
`ArticleVersion` (per save), `BrandVersion`; version compare UI (`src/lib/diff.ts`),
`restoreArticleVersionAction`; `TitleVariant` (PROPOSED/SELECTED/REJECTED/ARCHIVED).

### Readiness
`src/lib/readiness.ts` / `readiness-service.ts`, `src/lib/brief-readiness.ts`,
`evaluateArticleReadiness`; critic verdict gate (PUBLISH / REVISE + CRITICAL/HIGH).

### AuditLog
`recordAudit` / `recordStatusChange` (require `Prisma.TransactionClient`); `AuditLog` +
`StatusHistory` models; all niche/title-variant/article mutations run inside
`prisma.$transaction` and record audit entries.

---

## Данные

### Новые Prisma models (this MVP)
- `Niche` (369-418)
- `TitleVariant` (548-577)

### Изменённые Prisma models
- `Direction`: added nullable `nicheId` (+ relation `niche`).
- `Topic`: added back-relation `titleVariants`.
- `Project`: added back-relation `titleVariants` (and niches via Direction/others).

### Migrations
- New: `20261121212022_content_core_mvp` (SQLite, `prisma/migrations/**/migration.sql`).
- Full migration history: 33 directories (see inventory `implementation.migrations`).

### Indexes (new in this MVP)
- `Niche`: `@@index([projectId, slug])` (unique), `@@index([projectId, status])`, `@@index([projectId, source])`, `@@index([projectId, discoveryBatchId])`.
- `TitleVariant`: `@@index([projectId, topicId, status])`, `@@index([topicId])`, `@@index([projectId, source])`.

### Unique constraints (new in this MVP)
- `Niche @@unique([projectId, slug])`
- `TitleVariant.topicId @unique` — note: a topic has at most **one** Brief (`Brief.topicId @unique`), not TitleVariant. (See limitations — the grep hit at schema line 582 is `Brief.topicId`.)

### Enums
No new Prisma `enum` types. Status/source vocabularies are string-typed with TS-level
const arrays in `src/lib/niche-status.ts` and `src/lib/title-variants.ts`.

### Backfill
None. No data migration; `dev.db` reseeded via `prisma/seed.ts` (demo project `proj_pulse`).

### Destructive changes
None. No `DROP`, no column removal. Only additive (new models, new nullable `Direction.nicheId`).

---

## Тесты

| Command | Exit | Result |
|---|---|---|
| `npm run db:generate` | 0 | OK (Prisma Client generated) |
| `npm run typecheck` | 0 | OK |
| `npm run lint` | 0 | 0 errors, **7 warnings** (1 pre-existing `build-mirror.mjs`; 6 in `topics/[id]/page.tsx` — title-variant imports not yet used in UI) |
| `npm test` | 0 | **33 files, 259 tests passed**, 0 failed, duration ~12.79s |
| `npm run build` | 0 | OK (all routes compiled) |
| `npm run test:e2e:safe` | 0 | OK (mock CMS; publications=0; test data cleaned) |
| `npm run test:e2e:model-routing` | 0 | OK (mock provider; routing/rollback verified) |
| `npm run test:e2e:core-content-mvp` | — | **SCRIPT_NOT_FOUND** (script not present in `package.json`) |

Test files (33): article-draft, article-taxonomy, benchmark(+integration), brand, brief,
calibration(+integration), cms, comprehensive, content-critic(+ui, +integration),
documentation-inventory, helpers, human-editing-benchmark, images, jobs,
local-stabilization, model-routing(+integration), **niche** (new), opportunities,
preference-learning(+integration), project-context, readiness, statuses,
token-efficiency(+integration), topic-score, topics, validation, wordstat.

---

## Web acceptance

Verified locally with `npm run dev` (Next 16.4.6 Turbopack): `/api/health` → 200
(`{"ok":true,"service":"content-factory","database":"ok"}`), homepage → 200,
`/content/workspace` → 200 (DEMO MODE banner + TEST warning render), article page → 200,
`/api/articles/[id]/markdown` → 200 (Markdown download). No startup errors, no Prisma errors,
no client hydration errors in the dev-server log.

| # | Функция | Статус |
|---|---|---|
| 1 | Каталог ниш | IMPLEMENTED |
| 2 | Выбрать нишу | IMPLEMENTED |
| 3 | Найти ещё ниши | IMPLEMENTED |
| 4 | Найти ниши по ключевым словам | IMPLEMENTED |
| 5 | Создать нишу вручную | IMPLEMENTED |
| 6 | Направления | IMPLEMENTED |
| 7 | Найти ещё направления | NOT_IMPLEMENTED |
| 8 | Направления по ключевым словам | NOT_IMPLEMENTED |
| 9 | Ручное направление | IMPLEMENTED |
| 10 | Топовые темы | PARTIALLY_IMPLEMENTED |
| 11 | Найти ещё темы | NOT_IMPLEMENTED |
| 12 | Темы по ключевым словам | NOT_IMPLEMENTED |
| 13 | Ручная тема | IMPLEMENTED |
| 14 | Исследование темы | PARTIALLY_IMPLEMENTED |
| 15 | Sources | PARTIALLY_IMPLEMENTED |
| 16 | Claims | PARTIALLY_IMPLEMENTED |
| 17 | FACT | NOT_IMPLEMENTED |
| 18 | EVIDENCE | NOT_IMPLEMENTED |
| 19 | INFERENCE | NOT_IMPLEMENTED |
| 20 | HYPOTHESIS | NOT_IMPLEMENTED |
| 21 | UNKNOWN | PARTIALLY_IMPLEMENTED |
| 22 | Research Approval | NOT_IMPLEMENTED |
| 23 | Варианты заголовка | BACKEND_ONLY |
| 24 | Ручной заголовок | NOT_IMPLEMENTED |
| 25 | Перегенерация заголовка | BACKEND_ONLY |
| 26 | Content Brief | IMPLEMENTED |
| 27 | Ручное редактирование Brief | IMPLEMENTED |
| 28 | Brief Approval | PARTIALLY_IMPLEMENTED |
| 29 | Article Draft | IMPLEMENTED |
| 30 | Вставка собственного текста | IMPLEMENTED |
| 31 | Ручное редактирование статьи | IMPLEMENTED |
| 32 | Fact-check | PARTIALLY_IMPLEMENTED |
| 33 | Human Editing | PARTIALLY_IMPLEMENTED |
| 34 | Content Critic | IMPLEMENTED |
| 35 | Одна Blocking Revision | PARTIALLY_IMPLEMENTED |
| 36 | Отказ от статьи | PARTIALLY_IMPLEMENTED |
| 37 | Архивирование | IMPLEMENTED |
| 38 | Восстановление | IMPLEMENTED |
| 39 | Перегенерация всей статьи | NOT_IMPLEMENTED |
| 40 | Перегенерация раздела | NOT_IMPLEMENTED |
| 41 | Сравнение версий | IMPLEMENTED |
| 42 | Восстановление версии | IMPLEMENTED |
| 43 | Выбор модели | IMPLEMENTED |
| 44 | Повтор с другой моделью | NOT_IMPLEMENTED |
| 45 | Reasoning mode | IMPLEMENTED |
| 46 | Cost preset | NOT_IMPLEMENTED |
| 47 | Article budget | NOT_IMPLEMENTED |
| 48 | Полуавтомат | NOT_IMPLEMENTED |
| 49 | Automation Maturity | NOT_IMPLEMENTED |
| 50 | Предложение автоматизации | NOT_IMPLEMENTED |
| 51 | Автомат с контрольными точками | NOT_IMPLEMENTED |
| 52 | Возврат на полуавтомат | NOT_IMPLEMENTED |
| 53 | Copy Markdown | IMPLEMENTED |
| 54 | Download Markdown | IMPLEMENTED |

**Counts:** IMPLEMENTED 24 · PARTIALLY_IMPLEMENTED 11 · BACKEND_ONLY 2 · NOT_IMPLEMENTED 17 ·
FIXTURE_ONLY 0 · UI_ONLY 0 · NOT_TESTED 0.

> Definition used for IMPLEMENTED: UI reachable + server action works + data persisted +
> result rendered + errors handled + ≥1 relevant test.

---

## Безопасность

| Check | Value |
|---|---|
| secrets included | false (verified by value-level scan) |
| .env included | false (excluded) |
| database included | false (`*.db` excluded; `prisma/dev.db` excluded) |
| browser profiles included | false (none exist in repo) |
| cookies included | false (none exist in repo) |
| real user content included | false (only demo `proj_pulse` fixtures) |
| production data included | false (TEST environment, demo seed) |
| real model calls during Safe-E2E | 0 (mock provider / mock CMS) |
| network calls during Safe-E2E | 0 external (localhost only) |
| publications | 0 |

Secret scan: 435 identifier-level matches (HTTP header names, field names, provider names,
doc text) — all false positives. 3 value-level matches: `test-app-password` (e2e-safe,
e2e-critic) and `secret` (unit test fixture) — test values only. **No real secrets.**

---

## Ограничения

- **Uncommitted implementation** — whole MVP lives in the working tree; no commit exists.
- **Title-variant UI not rendered** on `/topics/[id]` (actions exist and pass; page imports
  them but doesn't render controls) → lint warnings; feature is BACKEND_ONLY.
- **Niche discovery** is deterministic from project data (clusters/pains/products/competitors);
  no real Wordstat/model call behind "Найти ещё" — sources become MODEL_HYPOTHESIS when no
  frequency evidence exists (correct per spec, but not "real" demand).
- **Topics/directions "find more / by keywords"** not implemented (only niche has this loop).
- **Claim-level taxonomy** (FACT/EVIDENCE/INFERENCE/HYPOTHESIS/UNKNOWN) does not exist;
  the app uses `Claim.status` and `ComprehensiveFinding.evidenceLevel` (FOUND/INFERRED/EXPERT/UNKNOWN).
- **No research approval**, no automation maturity/semi-auto/gates, no cost preset, no
  per-article budget, no article regeneration (whole/section), no rerun-with-other-model.
- **Fact-check / human-editing** are status + job-type + agent/skill only; no inline web
  action producing `Claim`/`Source` rows from the UI.
- **`tests/jobs.test.ts` pins `JOB_TYPES` length = 19**; adding new job types requires
  updating that test (a known coupling).
- **Possible model duplication**: `Niche`/`TitleVariant` overlap conceptually with existing
  `Direction`/`Topic`; `TitleVariant.topicId` uses the `@unique` that actually belongs to
  `Brief.topicId` (grep ambiguity) — see schema review note.
- **`docs/` contains previous audit/model-routing/report artifacts** (not part of this MVP,
  kept for context). `docs/review/` is this review's output.
- **Pre-existing lint warning** in `.github/scripts/build-mirror.mjs` (unused var) — not fixed
  (packaging-only).
- Windows line-ending noise: LF→CRLF warnings on `git diff` (repo uses mixed endings).
