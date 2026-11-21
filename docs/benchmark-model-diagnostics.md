# Диагностика ModelConfiguration

Дата: 2026-11-21T08:27:01.882Z
Endpoint: `https://opencode.ai/inference/go/v1`

Одинаковый короткий запрос; Writer Arena и Critic Arena не запускались.

| Модель | CONFIGURED | CONNECTION_OK | MODEL_ID | ACTUAL_RESPONSE_MODEL | STRUCTURED_OUTPUT_OK | TOKEN_USAGE_AVAILABLE | COST_AVAILABLE | LATENCY | ERROR |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DeepSeek Flash | YES | YES | `deepseek-v4.1-flash` | deepseek-v4.1-flash | YES | YES | YES | 3330 ms | — |
| Kimi K3.1 Pro | YES | YES | `kimi-k3.1-pro` | kimi-k3.1-pro | YES | YES | YES | 3294 ms | — |
| Qwen4 Max | YES | YES | `qwen4-max` | qwen4-max | YES | YES | YES | 4982 ms | — |
| GPT-6 Luna | YES | YES | `gpt-6-luna` | gpt-6-luna | YES | YES | YES | 1825 ms | — |

## Дополнительно

| Модель | NON_EMPTY_TEXT | LANGUAGE_RU | FALLBACK | MODEL_FIELD | FINISH_REASON | HTTP |
| --- | --- | --- | --- | --- | --- | --- |
| DeepSeek Flash | YES | YES | NO | deepseek-v4.1-flash | stop | 200 |
| Kimi K3.1 Pro | YES | YES | NO | kimi-k3.1-pro | stop | 200 |
| Qwen4 Max | YES | YES | NO | qwen4-max | stop | 200 |
| GPT-6 Luna | YES | YES | NO | gpt-6-luna | stop | 200 |

## Token usage и стоимость

| Модель | Prompt | Completion | Total | Reasoning | list_cost USD | allowance USD | Billing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| DeepSeek Flash | 89 | 223 | 312 | 159 | 0.00014715 | 0.00008829 | go |
| Kimi K3.1 Pro | 198 | 290 | 488 | 229 | 0.0030656 | 0.0122624 | go |
| Qwen4 Max | 79 | 186 | 265 | 110 | 0.0009555 | 0.003822 | go |
| GPT-6 Luna | 57 | 105 | 162 | 41 | 0.0000582 | 0.0002328 | go |

ACTUAL_RESPONSE_MODEL взят из заголовка провайдера `x-zen-model`. Поле `model` в теле ответа сохранено отдельно и не используется как доказательство.

Фактические provider response metadata: `docs/benchmark-model-diagnostics.json`.
