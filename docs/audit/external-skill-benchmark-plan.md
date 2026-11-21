# External Skill Benchmark Plan

Дата: 2026-11-21
Статус: PLAN ONLY. Реальные benchmarks не запускались. Внешние skills не установлены, MCP не подключены.

## 1. Общие правила

- Identical inputs для baseline и candidate.
- Blind outputs: evaluator не видит название модели/skill; labels A/B рандомизируются.
- Один evaluator rubric, один набор quality gates.
- Сначала static dry run на сохранённых TEST-материалах; real API calls — только после отдельного подтверждения.
- Не сравнивать по stars, возрасту репозитория или README.
- Любая замена допустима только при отсутствии quality/evidence regression и наличии измеримой выгоды.
- Для GPL-3.0 и no-license кандидатов benchmark не отменяет legal review.

## 2. Единая метрика

| Метрика | Шкала / формат |
|---|---|
| quality | 1–5, rubric |
| completeness | 0–1 или 1–5 |
| evidence coverage | % утверждений с evidence/source |
| false statements | count |
| missing required items | count |
| human preference | blind pairwise |
| tokens | input/output/total, UNKNOWN отдельно |
| latency | ms |
| integration complexity | 1–5 |
| security/license risk | LOW/MEDIUM/HIGH |
| operational risk | LOW/MEDIUM/HIGH |

Quality gates:

- нет новых CRITICAL/HIGH фактических ошибок;
- evidence coverage не ниже baseline;
- completeness не ниже baseline;
- quality не ниже baseline − 0.25;
- ECONOMIC PASS: tokens или latency улучшены без quality regression;
- REPLACE PASS: candidate лучше по quality или существенно лучше по tokens/latency при равном quality;
- иначе KEEP / MERGE_SELECTED_PARTS / DO_NOT_USE.

## 3. Обязательные comparisons

### #1. Наш content-strategy vs внешний content-strategy

- Наш: `direction-planning` + `topic-scoring` + `content-plan` + `content-gap-analysis`; агент `content-strategist`.
- Внешний: `coreyhaines31/marketingskills` `skills/content-strategy/SKILL.md`, SHA `5b2b400e...`, MIT.
- Inputs: `docs/topic-discovery/input-package.json` (packageHash `a7c1110...`) + 3 сохранённых research artifacts.
- Output: 10 тем/приоритетов, rationale, evidence IDs, missingData.
- Blind: A/B, 2 evaluators.
- Проверить: topic relevance, specificity, pain/need, evidence, duplication, practical value.
- Decision: `KEEP`, `MERGE_SELECTED_PARTS` (distribution/calendar), `BENCHMARK_AGAINST_EXTERNAL`, `REPLACE_AFTER_BENCHMARK`.
- Не использовать реальные дорогие генерации без approval.

### #2. Наш competitor analysis vs competitor-profiling

- Наш: `competitor-research` + `competitor-solution-analysis`, агент `competitor-analyst`.
- Внешний: marketingskills `skills/competitor-profiling/SKILL.md`, `skills/competitors/SKILL.md`, MIT.
- Inputs: 3 сохранённых competitor HTML/Markdown fixture + один public URL (только если разрешён).
- Output: профиль конкурента, pricing/claims/evidence, gaps.
- Проверить: dated facts, facts vs inference, evidence, unsupported claims, completeness.
- Особая проверка: внешний требует Firecrawl/DataForSEO; сравнить fallback WebFetch.
- Decision: selected parts (dated profiles, fair claims), не wholesale replacement.

### #3. Наш human-editor vs copy-editing

- Наш: `human-editing`, агент `human-editor`.
- Внешний: marketingskills `skills/copy-editing/SKILL.md`, MIT; альтернативный Brajesh skill — **не использовать** (нет LICENSE).
- Inputs: 2 сохранённых TEST article versions: один с AI-style, один с реальным голосом.
- Output: отредактированный текст + причины правок.
- Проверить: facts preserved, meaning preserved, AI-tells removed, structure, tone, point-edit discipline.
- Decision: `MERGE_SELECTED_PARTS` (seven sweeps, point edit, AI-tell list) или `KEEP`.

### #4. Наш Content Critic calibration vs evaluation methodology

- Наш: `tests/content-critic*`, `scripts/e2e-critic.ts`, `docs/critic-calibration.md`.
- Внешний: `NeoLabHQ/context-engineering-kit` `agent-evaluation`, GPL-3.0; alternative `design-testing-strategy`.
- Inputs: сохранённые Gold/mutations/known defects, 3 critic outputs, human labels.
- Проверить: non-determinism handling, blind protocol, rubric, judge bias, token usage, regression thresholds.
- Не копировать GPL-3.0 код; использовать только методологию после legal review.
- Decision: `MERGE_SELECTED_PARTS` (evaluation harness design), не замена нашего Ground Truth.

### #5. Наш SEO audit vs selected claude-seo-workflows

- Наш: `seo-audit`, `seo-reviewer`, `search-intent`, `search-results-research`.
- Внешний: exact `claude-seo-workflows` repository **не подтверждён**. Closest verified: `AgriciDaniel/claude-seo`, SHA `468ed5b...`, MIT, `skills/seo/SKILL.md`, `skills/seo-audit/SKILL.md`.
- Inputs: 1 сохранённый HTML page + 1 TEST article + saved SERP; no live GSC.
- Проверить: intent, technical SEO, metadata, structure, cannibalization, accessibility, evidence.
- Отдельно проверить scripts/network/API key dependencies; не запускать install.sh/ps1.
- Decision: `INSUFFICIENT_DATA` for exact name; `BENCHMARK_AGAINST_EXTERNAL` for closest repo; only selected sections.

### #6. Наш research fetching vs MCP Fetch

- Наш: built-in `webfetch` + Browser skill + `source-research`.
- Внешний: `modelcontextprotocol/servers` `src/fetch`, SHA `c799c855...`, 1 tool, MIT/Apache-2.0/CC-BY-4.0 transition.
- Inputs: 3 сохранённых URL (HTML article, docs page, page with robots restriction).
- Проверить: readable markdown, robots behavior, chunking, redirects, size limit, token output, latency, failure modes.
- MCP Fetch не подключать в рамках планирования; benchmark только после approval.
- Decision: `KEEP` built-in if no measurable benefit; `AUGMENT_FROM_EXTERNAL` selected research profile; `BENCHMARK_AGAINST_EXTERNAL`.

### #7. Наш web collection vs candidate local crawler

- Наш: `browse` + Browser skill + webfetch.
- Внешний: **candidate не подтверждён**; нельзя назвать репозиторий без проверки. `MCP Fetch` — не crawler; `playwright` — browser automation, не crawl queue.
- Inputs: 3-page saved site fixture, links, robots.txt.
- Проверить: crawl depth, robots, dedup, pagination, extraction, prompt injection, rate limits, token output.
- Decision: `INSUFFICIENT_DATA` until a concrete repo/license/manifest is verified.

## 4. Дополнительные engineering comparisons

| Наш компонент | Кандидат | Что проверить | Решение |
|---|---|---|---|
| CODING_MODEL (manual) | typeweaver `review-it` + `nextjs-feature-architecture` | diff/caller tracing, security boundary, interface review | selected parts, no replacement |
| testing strategy | context-engineering-kit `design-testing-strategy` | gates, test matrix, property/contract tests | augment selected parts |
| debugging | context-engineering-kit `root-cause-tracing` | trace to origin, instrumentation | augment selected parts |
| accessibility | Microsoft `frontend-design-review` / Anthropic `frontend-design` | keyboard/focus/contrast/reduced motion | selected checklist |
| schema evolution | exact candidate not found | migration/rollback/schema compatibility | INSUFFICIENT_DATA; internal skill needed |
| security | MCP servers `security-advisory`, typeweaver `review-it` | secrets, input boundaries, destructive actions | selected parts, GPL/repo-specific review |

## 5. Execution order (после approval)

1. Freeze inputs and hashes.
2. Generate baseline and candidate outputs in isolated TEST.
3. Remove model/skill attribution.
4. Blind human review.
5. Compute metrics.
6. Apply gates.
7. Record decision in `docs/audit/` and `AuditLog`.
8. Do not apply routing/model/config changes automatically.

## 6. Cost guard

- No external installs in benchmark setup.
- No `curl | bash`.
- No real paid APIs until explicit approval.
- Prefer saved fixtures and mocks.
- Max one small pilot per comparison; stop if tokens/latency exceed agreed cap.
- Mock results are not evidence of real savings.

## 7. Decision matrix

| Gate | Result |
|---|---|
| quality/evidence regression | KEEP current / DO_NOT_USE candidate |
| equal quality, lower tokens/latency | MERGE_SELECTED_PARTS or REPLACE_AFTER_BENCHMARK |
| better quality, equal cost | MERGE_SELECTED_PARTS / candidate |
| insufficient sample or unverified repo | INSUFFICIENT_DATA |
| license/security failure | DO_NOT_USE |
