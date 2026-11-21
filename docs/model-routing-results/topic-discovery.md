# Model Routing Results — TOPIC_DISCOVERY

## Routing rule

- status: `ACTIVE_USER_APPROVED`
- primary: **Qwen4 Max**
- fallback: **GPT-6 Luna**
- budget fallback: **DeepSeek Flash**
- challenger: **Kimi K3.1 Pro**

Routing не изменялся после добавления GLM-моделей. Правило действует только для `TOPIC_DISCOVERY`.

## Human evaluation A–D

Источник: `docs/topic-discovery/smoke-test-result.json`

| Variant | Model | Total |
|---|---|---:|
| A | Qwen4 Max | 38/40 |
| B | DeepSeek Flash | 28/40 |
| C | GPT-6 Luna | 33/40 |
| D | Kimi K3.1 Pro | 38/40 |

Best: **A — Qwen4 Max**.

## Variant E — pending human evaluation

- Добавлен на том же input package: `docs/topic-discovery/input-package.json`
- packageHash: `a7c1110cd7178eac5c602dc629a54ce04d81a5f5300fe6b99deebbe29a3bd509`
- Использованы те же инструкции, что для A–D.
- A–D не пересчитывались.
- Модель Variant E не раскрывается до человеческой оценки.
- Blind results: `docs/topic-discovery/smoke-test-blind.md`
- E: 10 тем, 0 invalid evidence IDs.

После оценки E добавить сюда сравнение по тем же 8 критериям, latency, tokens, list_cost и Go allowance. Единый общий рейтинг не создаётся.
