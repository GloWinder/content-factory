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