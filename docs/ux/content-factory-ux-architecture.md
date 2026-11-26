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