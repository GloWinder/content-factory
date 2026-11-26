# Content Factory UX Audit

## Scope

Read-only audit. No model calls, no data changes, no cleanup.

## Findings

- The product has broad functional coverage, but technical terms leak into simple flows.
- Settings is long and grouped by implementation rather than user intent.
- Writer Profile and Style References need a clear path from Settings.
- Prompt management currently exists as code-level Prompt Registry, not as a user-facing management screen.
- Advanced and expert details should be collapsed by default.
- Context help, documentation links, breadcrumbs and status mapping need a shared contract.
- Raw IDs, enums, hashes and traces must remain expert-only.

## Route availability in this worktree

- `/writer-profile`: available.
- `/style-references`: missing. This branch is based on `3656144795035dacfc60aef1ece7bf47eeeb0364`, before Style References Core.
- `/prompts`: missing. Prompt Registry exists in code, but no management page exists.

## Recommended implementation

Implement UX Foundation without merging other feature branches. Add navigation only to available routes. Document missing routes and integration plan separately.