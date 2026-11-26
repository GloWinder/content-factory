# Writer Prompt Modifiers and Style References — Architecture

## Design principle

This is prompt personalization, not fine-tuning. The model remains unchanged. The system compiles a deterministic Writer prompt from independent, inspectable layers.

No new model and no new Model Router are introduced. Existing routing, budget guard, traces, and audit mechanisms are reused.

## Core entities

### WriterProfile

One project may have multiple profiles, for example:

- calm expert;
- conversational Dzen;
- official website;
- practical helper;
- custom user profile.

Fields:

- `id`
- `projectId`
- `name`
- `description`
- `language`
- `active`
- `isDefault`
- `createdAt`
- `updatedAt`
- `version`

A profile aggregates modifiers, reference profiles, and overrides.

### PromptModifier

Fields:

- `id`
- `profileId`
- `category`
- `instruction`
- `strength`
- `priority`
- `enabled`
- `scope`
- `source`
- `provenance`
- `createdAt`
- `updatedAt`

Categories:

- `TONE`
- `AUDIENCE`
- `STYLE`
- `STRUCTURE`
- `VOCABULARY`
- `OPENING`
- `RETENTION`
- `CTA`
- `LENGTH`
- `FACTUALITY`
- `FORBIDDEN_PATTERN`
- `CUSTOM`

Strength:

- `REQUIRED`
- `PREFERRED`
- `OPTIONAL`
- `FORBIDDEN`

Scope:

- `PROJECT`
- `CHANNEL`
- `ARTICLE_TYPE`
- `ARTICLE`
- `MODEL`
- `CUSTOM`

Source:

- `USER_CREATED`
- `BRAND_PROFILE`
- `REFERENCE_ANALYSIS`
- `ACCEPTED_EDIT`
- `REJECTED_OUTPUT`
- `PROJECT_DEFAULT`
- `CHANNEL_PROFILE`

### Reference

Fields:

- `id`
- `projectId`
- `title`
- `sourceType`
- `url` or file reference
- `authorLabel`
- `ownershipStatus`
- `allowedUse`
- `notes`
- `extractedTextStatus`
- `provenance`
- `createdAt`

Allowed use:

- `STYLE_ANALYSIS_ONLY`
- `FACT_SOURCE`
- `STRUCTURE_REFERENCE`
- `TONE_REFERENCE`
- `NEGATIVE_REFERENCE`
- `PROJECT_EXAMPLE`

A style reference is never automatically treated as a factual source.

### ReferenceStyleProfile

Fields:

- `id`
- `referenceId` or profile-level aggregate
- `formality`
- `warmth`
- `sentenceLength`
- `paragraphLength`
- `dialogueLevel`
- `useOfQuestions`
- `useOfExamples`
- `useOfMetaphors`
- `listDensity`
- `openingPattern`
- `transitionStyle`
- `conclusionStyle`
- `ctaStyle`
- `vocabularyComplexity`
- `humorLevel`
- `directness`
- `rhythm`
- `repeatedPatterns`
- `patternsToAvoid`
- `allowedShortExcerpts`
- `forbiddenPhrases`
- `originalityRules`
- `confidence`
- `sourceCount`
- `analysisVersion`

The compiled instruction must describe observed style traits, not ask the model to imitate an author verbatim.

### CompiledWriterPrompt

Fields:

- `id`
- `projectId`
- `profileId`
- `taskType`
- `compiledSystemPrompt`
- `compiledUserSuffix`
- `checksum`
- `version`
- `modifierIds`
- `referenceProfileIds`
- `conflictDecisions`
- `userOverrides`
- `createdAt`

`ModelCallTrace` stores:

- prompt version;
- writer profile version;
- modifier IDs;
- reference profile IDs;
- compiled prompt hash.

No secrets are stored.

## Prompt compilation order

1. Safety Rules.
2. Factuality Rules.
3. Channel Profile.
4. Content Goal.
5. Audience.
6. Project / Brand Profile.
7. Required Modifiers.
8. Article-specific Modifiers.
9. Preferred Modifiers.
10. Reference Style Profile.
11. Optional Modifiers.
12. Forbidden Patterns.
13. Brief.
14. Sources and Claims.
15. Output Schema.

Compilation must be deterministic and produce a checksum.

## Conflict resolution

Priority:

1. Safety.
2. Factuality.
3. Channel Rules.
4. Explicit User Instruction.
5. Article-specific Modifier.
6. Project Writer Profile.
7. Brand Profile.
8. Reference Profile.
9. Model default.

Rules:

- `FORBIDDEN` always overrides `PREFERRED` and `OPTIONAL`.
- `REQUIRED` conflicts with `REQUIRED` block compilation and require user choice.
- Conflicts are never resolved silently.

## Multiple references

For 2–5 references:

- extract common traits;
- separate stable traits from accidental ones;
- show extracted profile;
- let user enable/disable each trait;
- show contradictions;
- require user choice for incompatible instructions.

Example conflict:

- Reference 1: short paragraphs.
- Reference 2: long connected narrative.

The UI must ask the user to choose rather than merge silently.

## Negative references

Negative references produce:

- unwanted tone;
- unwanted structure;
- template phrases;
- excessive categoricity;
- overly strict manner;
- officialese;
- verbosity;
- excessive lists;
- artificial questions.

Negative references are never used as positive examples.

## Reference style extraction

The system must not pass raw "write exactly like author N" to the model. It creates a `ReferenceStyleProfile` with observable traits and an originality guard.

Compiled instruction example:

> Use a calm, conversational tone. Alternate short and medium sentences. Start with a concrete situation. Include one everyday example per semantic block. Use few lists. Do not copy wording, metaphors, unusual comparisons, or structure from the reference article.

Forbidden:

> Imitate the author verbatim.

## Audience adaptation

Audience affects more than pronouns. The system considers:

- age range;
- experience level;
- professional context;
- life situation;
- goals;
- constraints;
- fears;
- available time;
- undesirable tone;
- acceptable complexity;
- familiar vocabulary.

Manual audience override has priority over project default.

## Preview

Before a model call, the user sees:

## How the article will be written

- Tone
- Audience
- Structure
- Opening
- Examples
- CTA
- Length
- Forbidden patterns
- Reference influence

Each item should explain its source:

- Project Profile;
- current article;
- reference;
- previous user edit;
- Channel Profile.

The UI may show "Show final instructions" without necessarily showing the entire system prompt.

## Feedback

After generation, the user can label:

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

The system creates a modifier proposal, but the user confirms it. No automatic profile mutation.

## Local revision command

A command such as "rewrite softer" is converted into a temporary modifier:

- category: `TONE`
- instruction: use softer wording and avoid categorical instructions
- strength: `REQUIRED`
- scope: `ARTICLE_VERSION`

After revision, the user decides whether to save it.

## MVP constraints

First iteration excludes:

- fine-tuning;
- embeddings style classifier;
- autonomous learning;
- automatic profile mutation;
- internet author search;
- mass scraping;
- publication;
- analyzer;
- statistical optimization;
- hidden prompt changes;
- automatic copying of author text.

## MVP includes

1. One Writer Profile per project.
2. Manual modifiers.
3. Presets.
4. Article-specific modifiers.
5. Text reference.
6. Existing ArticleVersion reference.
7. Reference style extraction through deterministic/manual form or existing skill.
8. Compiled Prompt Preview.
9. Prompt provenance.
10. Feedback as modifier proposal.

URL/PDF/DOCX are included only if existing ingestion already supports them without a large new subsystem. Otherwise they are `INTERFACE_ONLY` or `DEFERRED`.

## UI flow

Main screen: "Как писать статью"

Shows:

- profile;
- tone;
- audience;
- structure;
- references;
- forbidden patterns;
- additional instructions.

Primary action: "Сохранить профиль"

On a specific article: "Уточнить стиль этой статьи"

- softer;
- simpler;
- more conversational;
- fewer lists;
- more examples;
- custom text.

Reference action: "Добавить пример стиля"

After analysis: "Мы заметили такие особенности" with checkboxes.

Raw JSON is not shown to ordinary users.

## Risks

- Overloaded prompt can reduce model reliability.
- Conflicting modifiers can create vague instructions.
- Reference style can accidentally encourage copying.
- Automatic learning can drift from user intent.
- Hidden prompt changes reduce trust.
- Excessive modifiers can make preview unreadable.

Mitigations:

- deterministic compilation;
- checksum;
- provenance;
- explicit conflict resolution;
- user confirmation;
- originality guard.
'@
Set-Content -Path $path -Value $content -Encoding UTF8