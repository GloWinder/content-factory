# Writer Prompt Modifiers and Style References — Implementation Plan

## Status

Planning only. No implementation started. No model calls. No artifact changes. No cleanup.

## Recommended worktree and branch

- Worktree: `content-factory-writer-prompt-modifiers`
- Branch: `feature/writer-prompt-modifiers`
- Base: current accepted model-backed branch after manual review readiness work.

Do not implement in the fixture worktree or on the accepted model-backed branch until this plan is approved.

## Phase 0 — Read-only audit and contracts

Deliverables:

- `docs/writer-prompt-modifiers/audit.md`
- `docs/writer-prompt-modifiers/architecture.md`
- this plan

Tasks:

1. Confirm Prompt Registry keys and prompt hashes.
2. Confirm BrandProfile fields and usage.
3. Confirm Audience and Channel fields.
4. Confirm ArticleVersion and trace provenance.
5. Confirm Preference Learning boundaries.
6. Confirm Source/Claim separation.
7. Confirm ingestion capabilities for text, URL, PDF, DOCX.

Exit criteria:

- Audit document approved.
- No code changes.

## Phase 1 — Data model

Add or extend:

- `WriterProfile`
- `PromptModifier`
- `Reference`
- `ReferenceStyleProfile`
- `CompiledWriterPrompt`

Migration rules:

- Additive migrations only.
- No changes to existing model-backed artifacts.
- Preserve existing Title/Concept/Brief/Article generation.

Tasks:

1. Create Prisma models.
2. Add relations to Project.
3. Add unique constraints per project/profile/name.
4. Add version fields.
5. Add audit events for profile/modifier/reference changes.

Exit criteria:

- `prisma migrate dev` passes.
- `npm run typecheck` passes.

## Phase 2 — PromptModifier service

Implement deterministic CRUD:

- create modifier;
- update modifier;
- enable/disable;
- delete only if safe;
- change strength;
- change priority;
- change scope;
- apply article-only override.

Rules:

- No automatic profile mutation.
- All changes audited.
- Forbidden cannot be silently downgraded.

Exit criteria:

- service tests for CRUD and priority.

## Phase 3 — Presets

Implement presets:

- conversational;
- calm expert;
- practical helper;
- soft;
- not too strict;
- Dzen.

Each preset creates visible modifiers. User can edit each modifier.

Exit criteria:

- preset creates expected modifiers;
- modifiers are editable.

## Phase 4 — Reference ingestion and style extraction

Implement:

- text reference;
- existing ArticleVersion reference;
- optional URL/PDF/DOCX only if existing ingestion supports it;
- Reference allowed use;
- negative reference.

Style extraction:

- deterministic/manual form first;
- optional reuse of existing skills;
- no automatic author imitation.

Exit criteria:

- reference can be added;
- style profile can be viewed and edited;
- negative reference does not become positive prompt.

## Phase 5 — Prompt compiler

Implement `compileWriterPrompt`:

- ordered layers;
- deterministic output;
- checksum;
- modifier IDs;
- reference profile IDs;
- conflict decisions;
- user overrides.

Store compiled prompt and provenance.

Exit criteria:

- compiler tests for order, conflict, checksum.

## Phase 6 — Preview UI

Implement "How the article will be written":

- tone;
- audience;
- structure;
- opening;
- examples;
- CTA;
- length;
- forbidden patterns;
- reference influence.

Show source of each item.

Exit criteria:

- preview renders without model call;
- no secrets exposed.

## Phase 7 — Integration with model-backed generation

Integrate compiler into:

- `FACTORY_ARTICLE` first;
- later `FACTORY_BRIEF`;
- later `FACTORY_CONCEPTS` and `FACTORY_TITLES`.

Store in `ModelCallTrace`:

- prompt version;
- writer profile version;
- modifier IDs;
- reference profile IDs;
- compiled prompt hash.

Do not change existing artifacts retroactively.

Exit criteria:

- model-backed E2E still passes;
- trace attribution includes prompt provenance.

## Phase 8 — Feedback

Implement feedback labels and modifier proposals:

- too strict;
- too dry;
- too verbose;
- too few examples;
- too many lists;
- weak opening;
- audience not considered;
- artificial language;
- good tone;
- good structure;
- save this style.

Proposal requires user confirmation.

Exit criteria:

- feedback creates proposal only;
- no automatic profile mutation.

## Phase 9 — Local revision command

Implement "rewrite softer" as temporary `ARTICLE_VERSION` modifier.

After revision, user chooses whether to save.

Exit criteria:

- temporary modifier is visible;
- saved only after confirmation.

## Phase 10 — Tests

Add tests:

- modifier priority;
- required conflict;
- forbidden override;
- article modifier;
- project modifier;
- channel override;
- audience preservation;
- reference profile;
- negative reference;
- compiled prompt checksum;
- prompt provenance;
- no copied long phrases;
- feedback proposal;
- no automatic profile mutation;
- selected Concept preservation;
- Brief parameter preservation;
- CTA preservation;
- DZEN target;
- preview without model call;
- secrets absent.

## Phase 11 — UX and documentation

- update docs;
- add manual review instructions;
- add cleanup-safe E2E;
- add browser walkthrough.

## Proposed commits

1. `docs: audit writer prompt modifiers and style references`
2. `docs: add writer prompt modifiers architecture`
3. `docs: add writer prompt modifiers implementation plan`
4. `feat: add WriterProfile and PromptModifier data model`
5. `feat: add PromptModifier CRUD service`
6. `feat: add writer profile presets`
7. `feat: add text and ArticleVersion references`
8. `feat: add ReferenceStyleProfile extraction`
9. `feat: add deterministic prompt compiler`
10. `feat: add compiled prompt preview`
11. `feat: integrate compiled prompt into model-backed article generation`
12. `feat: add feedback-to-modifier proposals`
13. `feat: add temporary local revision modifier`
14. `test: cover writer prompt modifiers`

## Complexity estimate

- Phase 0: low
- Phase 1: medium
- Phase 2: medium
- Phase 3: low
- Phase 4: medium to high
- Phase 5: high
- Phase 6: medium
- Phase 7: medium
- Phase 8: medium
- Phase 9: low
- Phase 10: medium
- Phase 11: low

## Approval gate

Implementation must not start until this plan is approved.

No model calls, no cleanup, no artifact changes, and no push/merge are performed during planning.
'@
Set-Content -Path $path -Value $content -Encoding UTF8