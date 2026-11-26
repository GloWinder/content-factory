# Content Factory UX Architecture

## Core principle

Simple by default. Powerful when needed. All modes use the same data.

## Three levels

1. Decision: result, status, warning, next action.
2. Reasoning/configuration: parameters, choices, scope, impact.
3. Expert: IDs, enums, traces, hashes, schemas, diagnostics.

## Page skeleton

- header;
- main result;
- next step;
- secondary actions;
- settings disclosure;
- expert details;
- contextual help;
- documentation link.

## Settings hub

Groups:

- Project
- Brand
- Author and Style
- Channels
- Models
- Limits and Cost
- Research
- Prompts
- Publication
- Expert settings

## Navigation

Simple navigation stays short. New user-facing functions are reachable from Settings. Breadcrumbs preserve Project context.

## Context resolution

Audience and Channel are resolved from the correct entity. Project name and environment are never shown as Audience or Channel.

## Prompt management

Prompt Registry is the source of task prompts. Management UI should expose versions, variables, preview and provenance without editing safety layer from Project UI.

## Status

- Phase A of this architecture is integrated and manually accepted in `feature/content-factory-integration`, HEAD `68547f9d5b45131ec7fc261983e81ccd87446313`.
- Implemented in Phase A: Settings Hub, Author and Style navigation, contextual help and help registry, FieldHelp, documentation links, breadcrumbs, advanced settings and expert details patterns, unsaved-changes guard, human-readable status/enum mapping, Russian validation errors, settings search synonyms, mobile 390px help popovers.
- Prompt Management exposes versions, variables, preview and provenance; the safety layer is not editable from Project UI.
- Three levels and page skeleton remain the contract for later phases.
- Full integration report: `docs/content-factory-integration/implementation-report.md`.
- waitingFor = `CONTENT_FACTORY_NEXT_PHASE_SELECTION`.