# Content Factory UX Architecture

## Core principle

Simple by default. Powerful when needed.

All three modes work with the same data. Simple mode is a presentation of the same settings, not a separate configuration.

## Three levels

1. Decision level: result, status, warning, next action.
2. Reasoning/configuration level: parameters, choices, scope, impact.
3. Expert level: IDs, enums, traces, hashes, schemas, diagnostics.

## Page skeleton

Every important page uses:

- header with current stage;
- main result;
- next step;
- secondary actions;
- settings disclosure;
- expert details;
- contextual help;
- documentation link.

## Navigation

Simple navigation:

- Home
- Projects
- Research
- Topics
- Articles
- Results
- Settings

Expert tools remain in a separate collapsed group. New user-facing features must be reachable from Settings, not only by direct URL.

## Settings hub groups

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

## Progressive disclosure

- Advanced settings are collapsed by default.
- Expert details are collapsed by default.
- Raw JSON, IDs, enums and traces are expert-only.
- Simple labels are Russian and human-readable.

## Context resolution

Audience and Channel must be resolved from the correct entity, never from Project name or environment. Fallback must be explained.

## Effective settings

Show the effective value, its source, fallback, override and scope.

## Scope and impact

Every meaningful setting shows scope and impact before saving. Critical consequences are inline, not tooltip-only.

## Cost and budget

Cost status `UNKNOWN` is never shown as zero. Budget blockers link to the exact budget row. Preview does not call a model.

## Prompts

Prompt management is a real settings area with versions, preview, variables, validation, activation and restore. Safety layer remains locked.

## Help

Contextual help uses a centralized registry. Tooltip and documentation complement each other. Mobile uses tap.

## Accessibility and responsive

Keyboard, focus, Escape, ARIA, no color-only status, no horizontal overflow at 390 px.