# Writer Prompt Modifiers and Style References — Read-only Audit

## Scope

This audit is read-only. No model calls, no artifact changes, no cleanup, no budget changes.

## Existing skills and components reviewed

### OpenCode skills found

- `.opencode/skills/human-editing/SKILL.md` — useful for removing template AI style, but it is an editing aid, not a product-level prompt personalization system.
- `.opencode/skills/article-writing/SKILL.md` — article drafting workflow after approved brief/expert data.
- `.opencode/skills/content-critic/SKILL.md` — quality review, not prompt composition.
- `.opencode/skills/audience-research/SKILL.md` — audience discovery, can inform audience rules.
- `.opencode/skills/preference-learning/SKILL.md` — human choice learning, can inform feedback proposals.
- `.opencode/skills/seo-audit/SKILL.md`, `.opencode/skills/fact-check/SKILL.md` — downstream quality controls, not prompt composition.

No dedicated `writing-style`, `brand-voice`, `tone`, `copy-editing`, `prompt-composition`, `reference-analysis`, `style-guide`, `humanize-writing`, or `audience-adaptation` skill exists in `.opencode/skills`. A project skill `.opencode/skills/writer-style-profile/SKILL.md` may be added later only if it simplifies repeated editorial rules; it must not replace user-configurable product settings.

### MCP / plugins

No project-specific plugin or MCP server was found for style analysis or prompt composition. Existing style-related behavior is embedded in application code and prompts.

## Existing prompt system

### Prompt Registry

File: `src/lib/model-backed/prompt-registry.ts`

Existing task types:

- `FACTORY_TITLES`
- `FACTORY_CONCEPTS`
- `FACTORY_BRIEF`
- `FACTORY_ARTICLE`

Each prompt has:

- `id`
- `version`
- `taskType`
- `system`
- `buildUser`
- `schema`

Current Writer prompt is the `FACTORY_ARTICLE` system prompt:

> Ты автор практических статей. ... Верни {"sections":[{"heading","paragraphs"}]}.

There is no separate `WriterProfile`, no Modifier entity, no compiled prompt record, and no prompt provenance beyond `promptHash(taskType)`.

### Prompt versioning

- Prompt identity is derived from `PROMPT_REGISTRY[taskType]`.
- `promptHash` hashes `id@version\nsystem`.
- `ModelCallTrace` stores requested/actual model, usage, cost, latency, prompt hash indirectly through generation metadata.
- There is no versioned compiled prompt artifact for project-specific Writer personalization.

### Prompt composition utilities

No generic prompt composition utility exists. Prompts are static strings plus `variablesBlock`. There is no ordered modifier compiler, conflict resolver, or checksummed compiled prompt.

## Existing profile and context entities

### BrandProfile

File: `src/lib/brand-profile.ts`, schema model `BrandProfile`.

Useful existing fields:

- `desiredTone`
- `targetAudience`
- `clientProblems`
- `clientNeeds`
- `advantages`
- `expertiseAreas`
- `forbiddenTopics`
- `primaryCta`
- `approvalWorkflow`

This is a natural source for brand voice and forbidden topics, but it is a single profile per project and has no modifier-level versioning.

### Audience

Schema model `Audience` is minimal:

- `name`
- `segment`
- relations to pain points and needs.

It can be extended, but currently it does not store age range, experience level, fears, constraints, vocabulary, or tone preferences.

### Channel

Schema model `Channel` has:

- `name`
- `type`
- `audience`
- `description`
- `priority`

It can support channel-specific Writer overrides, but there is no structured channel writing profile.

### Content Goal

`ContentGoal` is currently an application-level enum in `src/lib/smart-content-factory.ts`, not a persisted profile. Goals include practical solution, comparison, review, trend, etc.

### ArticleConcept and Brief

- `ArticleConcept` is produced by model-backed generation and stored in `FactoryRun.conceptsJson`.
- `Brief` stores title, outline, expected result, unique angle, CTA, claims, audience, goal, channel.
- These are good inputs to prompt compilation, but they are not prompt modifier entities.

### Article and ArticleVersion

- `Article` stores title, markdown, excerpt, SEO fields, reading time, workflow JSON.
- `ArticleVersion` stores versioned markdown and change note.
- This supports editorial provenance and manual revisions, but not prompt modifier provenance.

### Preference Learning

Files: `src/lib/preference-service.ts`, `src/lib/preference-analysis.ts`, `src/lib/preference-context.ts`.

Existing concepts:

- human preference events;
- hypotheses;
- preference profiles;
- effectiveness tests;
- context preview.

This can inform feedback proposals, but current implementation is not a prompt modifier system and should not be replaced.

## Existing references and ingestion

### Sources and Claims

Schema models:

- `Source` with title, URL, publisher, author, type, credibility, notes, testRunId.
- `Claim` linked to Source.

These can represent factual sources. They must not be treated as style references.

### Article references

No dedicated `ArticleReference` or `ReferenceStyleProfile` entity exists.

### URL / file ingestion

Existing ingestion-related code:

- `src/lib/brand-import.ts`
- `src/lib/brand-files.ts`
- `src/lib/brand-export.ts`
- `src/app/api/research/import/route.ts`
- comprehensive research ingestion.

These may be reusable for reference text extraction, but there is no unified reference ingestion pipeline for Writer style analysis.

## Existing feedback storage

- Manual edits are stored as `ArticleVersion`.
- Brief approval and article status transitions are stored.
- Preference learning stores human choices.
- AuditLog stores actions and summaries.

There is no dedicated feedback label storage such as "too strict", "too dry", or "too many lists".

## Reusable components

- `Prompt Registry` for prompt identity and schema validation.
- `ModelCallTrace` for attribution and usage.
- `BrandProfile` for brand voice and forbidden topics.
- `Audience` / `Channel` for context.
- `ArticleConcept` / `Brief` for article-specific instructions.
- `ArticleVersion` for revision provenance.
- `Preference Learning` for feedback proposals.
- `AuditLog` for change history.
- `react-markdown` / existing article UI for preview.

## Gaps

- No `WriterProfile`.
- No `PromptModifier`.
- No `Reference` / `ReferenceStyleProfile`.
- No compiled prompt artifact.
- No conflict resolver.
- No modifier precedence model.
- No preview of compiled editorial instructions.
- No feedback-to-modifier proposal flow.
- No deterministic "rewrite softer" temporary modifier.
- No explicit forbidden phrase list separate from BrandProfile.
- No reference ingestion policy separating style from facts.

## Audit conclusion

The project already has enough building blocks to implement Writer Prompt Modifiers without creating a new model or router. The main missing layer is a deterministic prompt composition and provenance layer on top of existing profiles, briefs, concepts, and traces.
'@
Set-Content -Path $path -Value $content -Encoding UTF8