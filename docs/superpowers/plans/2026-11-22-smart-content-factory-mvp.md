# Smart Content Factory MVP — implementation plan

> **Plan status:** PREPARED / BLOCKED until `waitingFor = SIMPLE_UX_MANUAL_REVIEW` is explicitly accepted. No implementation task may start until gate cleared and clean-worktree/status is revalidated.

**Goal:** Extend the accepted CORE CONTENT/SIMPLE UX workflow into a controlled Factory: evidence-honest topic opportunities, competitor gap analysis, distinct concepts, per-concept article variants, channel-aware review, comparison and Markdown—reusing existing research/content/gates/model infrastructure.

**Architecture:** `docs/smart-content-factory/architecture.md`. Worktree/branch: `C:\Users\ADMIN\Desktop\content-factory-smart-factory` / `feature/smart-content-factory-mvp`, base `906f32968d11e2863337a12f1fe5d09137136f90`. All implementation items gated on UX acceptance.

**Scope:** No rewrite/duplication of Project/Topic/Research/Source/Claim/ArticleVersion/Fact-check/Human Editing/Critic/approval/Jobs/routing/tracing/usage/budget/preferences. No external calls in Safe E2E. No publication, Analyzer, automatic policy correction, legal ad determination or real integrations where not configured.

## Gate 0 — revalidation (before any code)

1. Obtain user confirmation that SIMPLE UX manual acceptance is complete. If not, do not code.
2. Run `git status --short`, `git branch --show-current`, `git rev-parse HEAD`, `git worktree list`; confirm current branch is `feature/smart-content-factory-mvp`, base is accepted SIMPLE UX HEAD, worktree is clean, protected worktrees not checked out for editing.
3. Run full read-only schema/migrations/provider audit. Inspect every remaining field/relation for Project/Channel/Topic/Wordstat/Research/Source/Claim/Competitor/Brief/Article/Version/Job/model traces/usage/budget/TestRun and existing seed/config/test cleanup. Document actual runtime integrations before asserting REAL status.
4. Read relevant installed Next.js docs under `node_modules/next/dist/docs/` before any Next API/UI changes.
5. Refine architecture/plan and migration strategy based on evidence. Preserve user’s explicit requirements and gate rules.

## Milestone A — pure contracts, source statuses and channel profiles (TDD)

1. Add unit tests first for evidence status semantics (`UNKNOWN`, `NOT_COLLECTED`, `UNAVAILABLE`, `FIXTURE`, real), demand categories and confidence; explicitly prove unknown is not zero and fixture never qualifies as real top demand.
2. Add pure domain contracts/resolvers for ContentGoal snapshot validation, DZEN/WEBSITE ChannelProfile version/status/target policy and topic rank breakdown+explanation+algorithm version.
3. Default DZEN target to 3700 with `EMPIRICAL_EDITORIAL_STANDARD`, not platform limit; no inherited target for WEBSITE; missing soft/hard range stays unspecified/configurable.
4. Verify manual audience/context override affects only the run snapshot; saved Project fields remain unchanged.
5. Add tests for goal/channel effects, unsupported channel safe unknown, valid overrides, and explainable rank components.

**Acceptance:** pure deterministic contracts; no DB writes/provider/model calls; tests prove provenance and profile semantics.

## Milestone B — minimum persistent snapshots and opportunities

1. Decide schema based on Gate 0: reuse existing Topic/ResearchRun/Wordstat/Source/Claim/CompetitorSolution/ContentGap; add only minimal models/fields for immutable `FactoryRun`/goal+channel snapshot, TopicOpportunity/evidence+ranking snapshot, and test isolation if existing records cannot represent it safely.
2. Write migration tests/constraints/relations/indexes; verify project ownership and deletion lifecycle. No duplicate Source/Claim/ArticleVersion or second research entity.
3. Store evidence status, source/provenance, collectedAt/freshness/region/device, testRunId and ranker version. Fixture provenance cannot be omitted.
4. Implement service to aggregate only actually available Wordstat/project/research signals. If actual runtime provider absent, return NOT_COLLECTED/UNAVAILABLE; never fabricate values. Keep acquisition interface separate from Safe fixture provider.
5. Implement opportunity categories TOP/PROSPECTIVE/PROJECT_IDEA/USER_CREATED, user topic creation, component ranking and explanation. Add fixtures isolated by testRunId.
6. Add action authorization/validation and tests for project scoping, override precedence, persisted status, top-topic evidence thresholds and fixture exclusion.

**Acceptance:** TOP list contains only configured sufficient fresh real evidence; project-derived uncorroborated topics stay hypothesis; NOT_COLLECTED is not “no demand”; ranking reproducible/explained.

## Milestone C — competitor observations, inference and Opportunity Map

1. Re-audit existing competitor code at Gate 0 and reuse current models when sufficient. Add observation/analysis snapshot only for missing versioning/provenance requirements.
2. Model observed facts separately from INFERENCE, including missing values UNKNOWN and approximate length/search position timestamps.
3. Implement pure map aggregation: repeated coverage, gaps/questions, surface/stale material, missing audience/examples, unsupported claims to verify, promise fulfillment, originality opportunities.
4. Add a deterministic fixture-only analysis provider for tests; no live network in safe paths. Confirm there are no website reads in default E2E.
5. Tests: observations vs inference, no invented views/causality, gaps persisted, freshness, content-copy risk, concepts reference improvements.

**Acceptance:** every analytical cause is qualified as possible/inference; no absent metric converted to zero; map drives concept inputs without copying competitor expression.

## Milestone D — title candidates and distinct concepts (TDD)

1. Extend—not replace—existing `TitleVariant` flow to support typed options, promise/evidence/channel fit/honesty/risk/explanation/provenance and manual title choices.
2. Add pure title safety/review contract: fabricated facts and unsupported promises flagged; brightness alone not clickbait; later full-text promise check.
3. Add ArticleConcept (or minimal concept snapshot) with goal, pain/need, angle, format, hook, opening, structure, retention plan, gap/difference, evidence plan, channel target, CTA, cost/status and user decision.
4. Generate 3–5 deterministic fixture concepts with distinct angle + structure + retention (not title-only differences); support explicit user counts and choose 1–3.
5. Implement cost preview interface and KNOWN/PARTIAL/UNKNOWN with zero model calls in Safe E2E; unknown never renders zero. Use existing prices/budget only after verified.
6. Tests for title types/honesty/manual selection, distinctness, count bounds, user selection/rejection/reason, goal/channel effects and unselected concept non-generation.

**Acceptance:** concept selection remains explicit; default strategy concepts-then-articles; safe fixtures are labeled and deterministic.

## Milestone E — per-concept Article variants on existing pipeline

1. Design minimal ArticleVariant grouping/relationship to existing Article, Brief, TitleVariant, Research, ArticleVersion and sources/claims; each full variant needs distinct Brief/title/outline/version. Do not duplicate text/version store.
2. Create only selected variants (1–3) by default. Run through existing Article creation/draft model routing, trace/usage/token budget and Source/Claim provenance. Actual-model attribution must remain UNKNOWN if unavailable.
3. Add variant navigation/comparison metadata and user primary/save/reject actions without deleting rejected variants. Preserve manual Research/Title/Brief/Final approvals and readiness checks.
4. Merge creates a new variant with source-version provenance and triggers all existing and new checks; no mutation of source variants.
5. Add tests: separate brief/title/version for each; shared source base; distinctness beyond paragraph reorder; existing fact-check/edit/critic/final approval per variant; rejection immutability, merge provenance/rechecks.

**Acceptance:** no unselected concept produces a full article; every selected variant is independent and goes through current safety pipeline; Critic thresholds unchanged.

## Milestone F — channel reviews, length and comparison/export

1. Add additive persisted/versioned review contracts for Channel, Headline Promise, Retention, Length and Originality; reuse existing fact-check/edit/critic instead of duplicates.
2. DZEN checks target 3700 as project empirical norm, first screen, hook, density, flow, useful blocks, honest fulfillment and natural ending. Explain deviations; do not auto-trim/expand. Blocking only on substantive harm per architecture.
3. WEBSITE checks search intent/completeness/SEO coverage/links/CTA/factual depth; no DZEN 3700 inheritance.
4. Comparison shows actual differences, text, sources/claims, checks/risks, target vs actual, actual cost status; forecasts labeled forecasts. Primary selection and multiple saved variants supported.
5. Implement/download Markdown for selected approved/explicitly selected version using existing export pattern. No CMS/publication action.
6. Tests for both channel profile versioning, length non-blocking/blocking boundaries, no mechanical truncation, comparative explanations based on fields, markdown version identity.

**Acceptance:** channel policy version captured; website target not forced; no misleading performance score; Markdown download does not publish.

## Milestone G — SIMPLE workspace integration

1. Read Next.js guide and inspect current workspace components/server actions.
2. Add stages to `/content/workspace`: Project → Goal/Channel/context → Opportunities → Topic/competitors → Titles/concepts → selected variants → checks/comparison → Markdown.
3. One primary action per SIMPLE stage; visible provenance/demo/evidence status, cost estimate and clear blocker/remediation; hidden internals in EXPERT.
4. Allow user override/stop/reject/edit/regen/restore and continuation; do not persist overrides into Project without explicit action.
5. Add accessible responsive forms, loading/live states and hydration-safe server/client behavior.
6. Component and route tests cover stage transitions, no raw IDs/statuses in SIMPLE, mode presentation-only, stable user approval controls.

**Acceptance:** only one coherent workspace; existing detail/expert pages/routes and gates still authoritative.

## Milestone H — safe Factory E2E and regression proof

1. Add `scripts/e2e-smart-content-factory.ts`, package script and deterministic fixture TestRun. No external fetch except local app/mock; real Wordstat/SERP/competitor/model/analytics/publication/production mutation calls all zero.
2. Journey: select seeded test Project → DZEN/goal/audience override → opportunities and provenance → competitor map/inference → topic → title/types/concepts → select 1–3 → independent Article variants → current checks + channel/headline/length review → compare/select → Markdown → version assertion → cleanup by testRunId.
3. Assert status semantics, target 3700 and empirical label, website policy behavior at unit/integration level, no calls/publication, actual model/cost unknown semantics, cleanup completeness.
4. Add optional model E2E only if existing safe routing environment supports explicit opt-in; otherwise report NOT RUN/NOT CONFIGURED. Never make it default.
5. Run db generate, typecheck, lint, unit/integration tests, build, safe/model-routing/token-efficiency/preferences/MVP/UX/Factory E2E. Use isolated SQLite/test config; do not introduce secrets or touch port 3000.
6. Run `git diff --check`, migration review, secret scan, generated/untracked file review, ensure no DB/log/browser/profile/downloaded content committed.

**Acceptance:** existing suite passes; new Factory E2E passes with 0 external/model/publication/production effects; all TestRun records cleaned.

## Milestone I — docs, commits and manual handoff

1. Update architecture with evidence-derived integration statuses and create `docs/smart-content-factory/implementation-report.md` using exact status vocabulary and required status lines.
2. Commit logical boundaries: `docs: design smart content factory`; `feat: add demand and competitor research flow`; `feat: add article concepts and variants`; `feat: add channel-aware article production`; `test: cover smart content factory workflow` (adjust commit boundaries only if changes remain independently coherent).
3. Verify branch/worktree/status/log and no push/merge.
4. Start dev server in new worktree on free port; validate health/workspace/demo, network/model/publication behavior, hydration/Prisma/startup logs; leave server running.
5. Provide manual acceptance path, fixture/real integration/model status, demo Project and server details. Stop at `waitingFor = SMART_CONTENT_FACTORY_MANUAL_REVIEW`.

## Provisional commit boundaries

- `docs: design smart content factory` — audit/architecture/plan first (audit prep may be locally committed before acceptance; no product code).
- `feat: add demand and competitor research flow` — evidence/ranker/opportunities/competitor map.
- `feat: add article concepts and variants` — titles/concepts/cost/variant grouping.
- `feat: add channel-aware article production` — per-variant pipeline/channel reviews/comparison/export/workspace.
- `test: cover smart content factory workflow` — fixtures, Factory E2E and required report/verification docs.

Do not commit implementation while SIMPLE UX acceptance is pending. No push, merge or cherry-pick.
