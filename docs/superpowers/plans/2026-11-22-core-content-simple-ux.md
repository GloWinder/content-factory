# CORE CONTENT Simple UX Implementation Plan

> **For agentic workers:** Use this plan task-by-task with TDD; preserve all global constraints and stop at local manual review.

**Goal:** Deliver a controlled, intuitive article-creation workspace over the existing CORE CONTENT MVP without changing business workflow rules.

**Architecture:** A client workspace flow renders server-loaded existing entities/actions. Pure presentation helpers map existing snapshot state to five user stages, next action, provenance/confidence, blockers, and inert automation copy. Existing expert routes remain available. UI preference is browser-local only.

**Tech Stack:** Next.js 16.4.6 (read the installed `node_modules/next/dist/docs/` guides before implementation), React 19, TypeScript, Prisma 6, Vitest, existing server actions and CSS utilities.

**Spec:** `docs/ux/core-content-simple-flow.md`; baseline `docs/ux/core-content-ux-audit.md`.

## Global Constraints

- Base commit is `52071a0caf948910ef962137499ba486a05baa42`; work only in `feature/core-content-simple-ux` worktree.
- Do not change MVP, optimizer, main, existing business logic, gates, readiness, approvals, critic thresholds/calibration, model-call limits, publication policy or existing E2E behavior.
- Preserve manual Research, Brief and Final Article approvals; no publication; no real model or external network calls in UX fixtures/E2E.
- No new Prisma field/table/migration and no new UI dependency.
- No push or merge; leave dev server running for human review.
- UI defaults to SIMPLE and only presentation state is browser-local; never equate UI mode with automation mode.
- Final report must say `AUTOMATION MATURITY = DEFERRED` and accurately classify automation UI as presentation-only/fixture-only.

## Review Focus

- Unapproved/stale/missing data must never resolve to an approval action; test resolver across each gate.
- `UNKNOWN` frequency and project-derived/model-derived ideas must not appear as zero/confirmed; test provenance/confidence boundaries.
- Existing Jobs and async action completion must not create duplicates or compound unsafe mutations; test presentation and verify actions remain discrete.
- Client mode hydration must default to SIMPLE without hydration mismatch and never mutate workflow; test mode persistence and use route/browser verification.
- DEMO and final approval/publication invariants must remain visible/unchanged across route states; verify UX E2E and existing MVP E2E.

---

### Task 1: Pure presentation contracts

**Files:**
- Create `src/lib/core-content-ux.ts`
- Create `tests/core-content-ux.test.ts`
- Create/update `docs/ux/core-content-ux-implementation-report.md`

**Interfaces:**
- Produce `deriveEvidenceConfidence(input): EvidenceConfidence`, `mapNicheProvenance(source): ProvenanceSummary`, `mapBlockingReasonToUserMessage(reason): UserFriendlyBlocker`, `resolveWorkspaceNextStep(snapshot): WorkspacePresentation`.
- Resolver is pure and accepts a plain snapshot adapter; it performs no Prisma/action/mutation calls.
- Define automation presentation union states; do not implement maturity computation or mutations.

- [ ] Write tests first for source mapping, unknown values, fixture badge, the five user stages, each control gate, article blocker/final approval, and deterministic no-side-effects resolver.
- [ ] Run `npm test -- tests/core-content-ux.test.ts`; expected initial failure is missing exports.
- [ ] Implement minimal pure types/functions; keep gate inputs explicit and conservatively return blocker/unknown where evidence is incomplete.
- [ ] Re-run focused tests and `npm run typecheck`.

### Task 2: User-facing workspace shell and UI modes

**Files:**
- Create `src/components/core-content-workspace.tsx` and small focused presentation components as needed.
- Create `src/components/ui-mode-switcher.tsx`.
- Modify `src/app/content/workspace/page.tsx` to load a scoped snapshot and render the shell.
- Create focused component tests.

**Interfaces:**
- Consume Task 1 resolver and provenance types.
- UI modes are `SIMPLE | MANAGED | EXPERT`, default SIMPLE, localStorage only after hydration; never submit a Server Action on mode switch.
- Workspace gets query/route state for entry, ideas, topics and current material; route state carries no authority for approvals.

- [ ] Write tests for entry copy/primary CTA, five-stage progress, collapsed secondary actions, mode persistence/no mutation, and demo banner presence.
- [ ] Verify focused tests fail before implementation.
- [ ] Implement responsive workspace shell with entry/continuation card, route-state handling, simple progress, one primary action, and collapsed “Другие действия”.
- [ ] Read Next.js 16 installed docs for Server/Client Components, forms/server actions, and navigation before coding.
- [ ] Verify tests, typecheck, and route HTML through local dev server.

### Task 3: Provenance ideas, topic choice, and why panel

**Files:**
- Create/update focused provenance/evidence UI components.
- Modify workspace data loading/query state.
- Add tests for source/evidence sections and max-three topic recommendations.

**Interfaces:**
- Consume `mapNicheProvenance` and `deriveEvidenceConfidence`.
- Use existing Niche/Direction/Topic read data and existing selection/create actions only; no new business mutations.
- Why panel separates used/confirmed/assumed/unknown and expert details.

- [ ] Add failing tests for MODEL_HYPOTHESIS, project-derived, USER_CREATED, real evidence/UNKNOWN, hypotheses excluded from confirmed section, fixture marking, and accessible why panel.
- [ ] Implement ideas grouped as confirmed (only if evidence proof exists), project ideas, user-created and research-needed.
- [ ] Implement topic selection UI with max 3 recommended items and progressive disclosure.
- [ ] Verify focus tests and typecheck.

### Task 4: Controlled next-step workspace path

**Files:**
- Modify workspace shell and add step presentation components (ResearchSummary, TitleBriefStep, ArticleReviewSummary, UserFriendlyBlocker as needed).
- Add tests for step transitions and action availability.

**Interfaces:**
- Consume resolver and existing actions; never combine several dangerous mutations in a new Server Action.
- Revalidate server state after each existing action; approvals remain independent.
- Any step whose action cannot safely be invoked in workspace links to existing expert detail as “Открыть подробности”.

- [ ] Add failing tests for prepared research→manual approval, title selection→brief readiness/approval, draft→editorial checks, blocking fix, final manual approval and markdown state.
- [ ] Implement each screen as controlled transition to the next required human checkpoint, with one primary action and available intervention menu.
- [ ] Keep Research/Brief approvals manual and individually enforced.
- [ ] Verify focused tests, existing relevant unit tests and typecheck.

### Task 5: UX E2E, verification, report, local review server

**Files:**
- Create `scripts/e2e-core-content-ux.ts`
- Add `test:e2e:core-content-ux` in `package.json`
- Create/update `docs/ux/core-content-ux-implementation-report.md`

**Interfaces:**
- E2E uses existing isolated fixture/test-run mechanisms and cleanup; no external network, model calls, publication or production mutations.
- Report records branch/base/worktree/final HEAD and implemented/partial/presentation-only/fixture-only/deferred states.

- [ ] Add fixture E2E assertions for entry, provenance, topic, approvals, title/plan, article review/final approval, markdown, intervention menu, mode switch invariant and DEMO banner.
- [ ] Run existing verification commands: `npm run db:generate`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run test:e2e:safe`, `npm run test:e2e:model-routing`, `npm run test:e2e:core-content-mvp`, and new UX E2E.
- [ ] Verify `/api/health`, `/content/workspace` and major workspace states locally; inspect startup, Prisma and hydration errors.
- [ ] Start/leave dev server running; record URL/port/PID/branch/HEAD and manual acceptance path. Do not push or merge.

## Completion contract

Stop at `waitingFor = SIMPLE_UX_MANUAL_REVIEW`. Completion claims require actual outputs for all verification commands and a clean UX worktree after local commits. Optimizer's pre-existing dirty worktree and MVP worktree must remain untouched.
