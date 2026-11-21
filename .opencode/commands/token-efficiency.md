---
description: Token Efficiency — traces, context manifests, cache, recommendations, budgets и A/B experiments
---

# /token-efficiency

Аргументы: `$ARGUMENTS`.

Команды:

- `/token-efficiency status` — overview по calls, tokens, cache, latency, cost, recommendations.
- `/token-efficiency analyze` — анализ накопленных traces; создаёт recommendations и Inbox item.
- `/token-efficiency calls` — последние ModelCallTrace.
- `/token-efficiency agent <agent-id>` — расход и рекомендации по агенту.
- `/token-efficiency role <role>` — расход по роли.
- `/token-efficiency recommendations` — рекомендации.
- `/token-efficiency experiment <recommendation-id>` — A/B experiment.
- `/token-efficiency budgets` — бюджеты.
- `/token-efficiency history` — аудит.

Правила:

1. UNKNOWN не равен нулю.
2. Не применяй оптимизации автоматически.
3. CHANGE_MODEL допускается только с benchmark evidence по тому же taskType.
4. Не удаляй safety/evidence/expert data/provenance.
5. Не меняй routing, PreferenceProfile, Critic thresholds и production settings.
6. Не публикуй.
7. PRODUCTION требует `APPLY TOKEN OPTIMIZATION: <recommendationId>`.
8. Rollback: `ROLLBACK TOKEN OPTIMIZATION: <recommendationId>`.
9. Mock E2E не является доказательством реальной экономии.

CLI:

```bash
node scripts/token-efficiency-api.mjs <command> [args]
```
