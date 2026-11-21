# HUMAN_EDITING_SKILL_BENCHMARK — static review

Статус: **STATIC_READY_AWAITING_APPROVAL**
waitingFor: `HUMAN_EDITING_BENCHMARK_REVIEW`
Реальные model calls: **0**
Benchmark не запускался.

## External skill

| Поле | Значение |
|---|---|
| Repository | https://github.com/coreyhaines31/marketingskills |
| Commit SHA | `5b2b400eec1e7e1cec76245a715d0b0d4fd2a9c1` |
| License | MIT |
| Source path | `skills/copy-editing/` |
| Isolated copy | `benchmarks/external-skills/copy-editing/` |
| Files | `SKILL.md`, 3 references, `evals/evals.json`, `LICENSE`, `PROVENANCE.md` |
| Scripts | none |
| Network | none |
| Secrets | none |
| Destructive actions | none |

License проверена: MIT, копирование разрешено. `LICENSE_BLOCKED` не применяется.

## Modes

- **A** — `.opencode/skills/human-editing/SKILL.md`;
- **B** — isolated `benchmarks/external-skills/copy-editing/SKILL.md`;
- **C** — same model, no skill, minimal task instruction.

## Fixtures

| Fixture | Назначение |
|---|---|
| `TEMPLATE_AI_TEXT` | AI-штампы, общие обещания, сохранение фактов |
| `BUREAUCRATIC_TEXT` | канцелярит, пассив, сохранение процесса |
| `PRACTICAL_BAD_STRUCTURE` | структура без потери шагов и ролей |
| `SHORT_GOOD_CONTROL` | контроль избыточной редактуры |

Все fixtures содержат immutable facts, forbidden claims, required meaning, allowed stylistic changes и expected non-changes.

## Fixed generation

- ModelConfiguration: `writer-gpt-6-luna` (GPT-6 Luna), одна для A/B/C.
- `maxOutputTokens`: 1200.
- `reasoningMode`: `STANDARD`.
- `temperature`: 0.3.
- Tone of voice: деловой, конкретный, спокойный, без канцелярита и AI-штампов.
- Model Routing не изменяется.

## Calls

**12 primary calls**: 4 fixtures × 3 modes.

Retries — только transient network/5xx, максимум 2 на вызов, учитываются отдельно. Judge model calls отсутствуют: оценка человеческая.

## Review

- Variants скрыты как `V1`, `V2`, `V3`.
- Порядок рандомизируется отдельно для каждого fixture.
- Mapping хранится в `review/blind-mapping.local.json` и не коммитится.
- Skill/mode раскрывается только после завершения всех human evaluation forms.
- Победитель не применяется автоматически.

## Metrics

input tokens, output tokens, reasoning tokens, cached tokens, latency, list cost, provider-reported cost, retries, requested model, actual response model. Если метрика отсутствует — `null` + `UNKNOWN`, не `0`.

## Stop

```text
waitingFor = HUMAN_EDITING_BENCHMARK_REVIEW
```
