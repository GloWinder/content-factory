# Content Factory UX System — Implementation Plan

## Phase A. UX Foundation

Scope:

- Settings Hub
- Author and Style navigation
- Prompts navigation
- contextual help
- help registry
- FieldHelp
- documentation links
- breadcrumbs
- advanced settings pattern
- expert details pattern
- page action hierarchy
- prompt preview entry point
- human-readable status mapping
- human-readable enum mapping
- Russian validation errors
- settings search synonyms
- inline edit pattern
- unsaved changes warning

Only Phase A is implemented in this iteration.

## Exact base

- Base commit: `3656144795035dacfc60aef1ece7bf47eeeb0364`
- Branch: `feature/content-factory-ux-system`
- Worktree: `C:\Users\ADMIN\Desktop\content-factory-ux-system`

## Route availability

- `/writer-profile`: available.
- `/style-references`: missing in this base.
- `/prompts`: missing; Prompt Registry exists in code, but management UI is added as a read-only registry page.

## Integration note

Style References and Writer Prompt Modifiers live in separate accepted worktrees. If UX Foundation needs their routes, prepare an exact integration plan before merge or cherry-pick. Do not merge automatically.

## Manual acceptance

- Integrated in `feature/content-factory-integration`, HEAD `68547f9d5b45131ec7fc261983e81ccd87446313`.
- Manual review passed on that commit.
- UX SETTINGS FOUNDATION = ACCEPTED.
- SETTINGS HUB = ACCEPTED.
- AUTHOR AND STYLE NAVIGATION = ACCEPTED.
- CONTEXTUAL HELP = ACCEPTED.
- SETTINGS HELP REGISTRY = ACCEPTED.
- FIELD TOOLTIPS = ACCEPTED.
- MOBILE HELP POPOVERS = ACCEPTED.
- ACCESSIBLE HELP = ACCEPTED.
- RUSSIAN SETTINGS UX = ACCEPTED.
- HUMAN-READABLE ENUMS = ACCEPTED.
- RUSSIAN VALIDATION ERRORS = ACCEPTED.
- SETTINGS SEARCH = ACCEPTED.
- BREADCRUMBS = ACCEPTED.
- DOCUMENTATION LINKS = ACCEPTED.
- ADVANCED SETTINGS = ACCEPTED.
- EXPERT DETAILS = ACCEPTED.
- UNSAVED CHANGES = ACCEPTED.
- MOBILE 390 PX = ACCEPTED.
- Only Phase A is accepted so far. Phase B and later phases are deferred.
- Full integration report: `docs/content-factory-integration/implementation-report.md`.
- waitingFor = `CONTENT_FACTORY_NEXT_PHASE_SELECTION`.