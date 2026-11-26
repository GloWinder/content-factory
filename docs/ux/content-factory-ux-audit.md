# Content Factory UX Audit

## Scope

Read-only audit of the current Content Factory interface. No model calls, no data changes, no cleanup.

## Overall assessment

The product already has strong functional coverage: research, topics, titles, concepts, briefs, articles, writer profiles, style references, models, budgets, prompts, publications, jobs and settings. The main UX risk is technical leakage: internal IDs, raw enums, technical statuses, long forms, missing help, missing breadcrumbs and unclear scope.

## Audit summary

| Route | Purpose | Primary user | Primary action | Current issues | Risk |
|---|---|---|---|---|---|
| `/` | Home / next steps | Content operator | Continue workflow | Technical status leakage possible | Medium |
| `/content/workspace` | Article workspace | Content operator | Create article | Dense technical controls | Medium |
| `/settings` | Global settings | Operator / expert | Find and change setting | Long form, weak grouping, no search synonyms | High |
| `/writer-profile` | Writer rules | Editor | Save profile | Improved, but raw enums remain in expert details | Medium |
| `/style-references` | Style examples | Editor | Add/confirm reference | Good flow, needs breadcrumbs/help polish | Medium |
| `/token-efficiency` | Budgets and traces | Expert / admin | Edit budget | Technical composite key now protected, but cost unknown handling needs care | Medium |
| `/models` and `/settings/models` | Model configuration | Expert | Configure model | Provider/model terminology needs human labels | Medium |
| `/model-review/[id]` | Retained artifact review | Reviewer | Review article | Fixed full text display; needs version/diff clarity | Medium |
| `/jobs`, `/log` | Technical operations | Expert / support | Diagnose | Should stay expert-only | Low |

## Common issues

1. Technical identifiers are visible in simple flows.
2. Raw enums are not consistently mapped to Russian.
3. Settings are grouped by implementation rather than user intent.
4. Advanced fields lack concise help.
5. Some empty states do not explain the next action.
6. Scope is not always explicit.
7. Cost status `UNKNOWN` must not be shown as zero.
8. Mobile and keyboard behavior needs systematic verification.
9. Context loss is possible between pages.
10. Deep links and breadcrumbs are inconsistent.

## Recommended first phase

Implement UX Foundation before changing product logic:

- Settings Hub;
- contextual help;
- documentation links;
- breadcrumbs;
- Russian labels and enum mapping;
- advanced/expert disclosure;
- unsaved changes warning;
- page action hierarchy;
- prompt preview entry point.

## Deferred

Full visual redesign, all page rewrites, notifications, health center, backup/restore and configuration snapshots are deferred to later phases.