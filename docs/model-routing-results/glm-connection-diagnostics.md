# GLM Model Connection Diagnostics

Дата: 2026-11-21T09:16:47.249Z
Endpoint: `https://opencode.ai/inference/go/v1`

| Модель | Provider | Configured | CONNECTION_OK | MODEL_ID | ACTUAL_MODEL | FALLBACK | STRUCTURED | RU | TOKENS | REASONING | LATENCY | LIST_COST | GO_ALLOWANCE | MAX_CONTEXT | ERROR |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GLM-5.3 | opencode-go | CONFIGURED | YES | `glm-5.3` | glm-5.3 | NO | YES | YES | 408 | 226 | 2948 ms | 0.0015042 | 0.0001805 | 1000000 | — |
| GLM-5.3 Flash | opencode-go | CONFIGURED | YES | `glm-5.3-flash` | glm-5.3-flash | NO | YES | YES | 126 | 0 | 1341 ms | 0.00004025 | 0.00004025 | 1000000 | — |

## Token usage и квота Go

| Модель | Prompt | Completion | Total | Reasoning | list_cost USD | Go allowance USD | Billing | Monthly Go limit USD |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GLM-5.3 | 97 | 311 | 408 | 226 | 0.0015042 | 0.0001805 | go | {"go":500,"go-plus":1000,"go-teams":505} |
| GLM-5.3 Flash | 65 | 61 | 126 | 0 | 0.00004025 | 0.00004025 | go | {"go":60,"go-plus":180,"go-teams":65} |

## CODING_AGENT cheap smoke: GLM-5.3 Flash

HTTP 200, 884 ms, tokens 60, reasoning 4, list_cost 0.00001705, Go allowance 0.00001705, structured YES, actual glm-5.3-flash.

ACTUAL_RESPONSE_MODEL взят из заголовка `x-zen-model`; поле `model` в теле сохранено отдельно и не используется как доказательство.

Полные provider response metadata: `docs/model-routing-results/glm-connection-diagnostics.json`.
