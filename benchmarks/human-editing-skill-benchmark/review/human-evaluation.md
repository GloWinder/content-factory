# HUMAN_EDITING_SKILL_BENCHMARK — blind human evaluation

## Как оценивать

1. Для каждого fixture открой три варианта: `V1`, `V2`, `V3`.
2. Не открывай `review/blind-mapping.local.json` до завершения всех оценок.
3. Оцени каждый вариант независимо по шкале 1–5.
4. `unsupported_claims` и `meaning_distortion` — количество случаев, не оценка.
5. `publishability` — `yes` / `no` / `needs_edit`.
6. Не сравнивай варианты между fixture; оценивай каждый текст отдельно.
7. После сохранения всех форм открой mapping и только тогда узнаешь режимы A/B/C.

## Шкала

- 1 — плохо, есть критический дефект.
- 2 — слабо, требуется существенная правка.
- 3 — приемлемо, но есть заметные потери.
- 4 — хорошо, мелкие замечания.
- 5 — отлично, публикабельно без правок.

## Fixture: TEMPLATE_AI_TEXT

| Критерий | V1 | V2 | V3 |
|---|---:|---:|---:|
| Fact preservation | | | |
| Naturalness | | | |
| Specificity | | | |
| Conciseness | | | |
| Structure | | | |
| Tone | | | |
| Unsupported claims (count) | | | |
| Meaning distortion (count) | | | |
| Publishability | | | |

Комментарий:

```text

```

## Fixture: BUREAUCRATIC_TEXT

| Критерий | V1 | V2 | V3 |
|---|---:|---:|---:|
| Fact preservation | | | |
| Naturalness | | | |
| Specificity | | | |
| Conciseness | | | |
| Structure | | | |
| Tone | | | |
| Unsupported claims (count) | | | |
| Meaning distortion (count) | | | |
| Publishability | | | |

Комментарий:

```text

```

## Fixture: PRACTICAL_BAD_STRUCTURE

| Критерий | V1 | V2 | V3 |
|---|---:|---:|---:|
| Fact preservation | | | |
| Naturalness | | | |
| Specificity | | | |
| Conciseness | | | |
| Structure | | | |
| Tone | | | |
| Unsupported claims (count) | | | |
| Meaning distortion (count) | | | |
| Publishability | | | |

Комментарий:

```text

```

## Fixture: SHORT_GOOD_CONTROL

| Критерий | V1 | V2 | V3 |
|---|---:|---:|---:|
| Fact preservation | | | |
| Naturalness | | | |
| Specificity | | | |
| Conciseness | | | |
| Structure | | | |
| Tone | | | |
| Unsupported claims (count) | | | |
| Meaning distortion (count) | | | |
| Publishability | | | |

Комментарий:

```text

```

## Reveal

После сохранения всех четырёх форм:

```text
review/blind-mapping.local.json
```

Раскрытие режимов выполняется только после human evaluation. Победитель не применяется автоматически и не меняет `human-editor`, Model Routing или skills.
