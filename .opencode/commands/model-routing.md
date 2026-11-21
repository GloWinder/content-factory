---
description: Показать Model Routing, роли, диагностику, preview, историю и rollback
---

# /model-routing

Аргументы: `$ARGUMENTS`.

Команды:

- `/model-routing list` — список ModelConfiguration без секретов.
- `/model-routing role STRATEGY_MODEL` — карточка роли: primary, fallback, budget, reviewer, статус, evidence.
- `/model-routing diagnostics` — минимальная реальная проверка всех назначенных моделей.
- `/model-routing diagnostics TEST STRATEGY_MODEL` — диагностика одной роли.
- `/model-routing preview content-strategist TOPIC_DISCOVERY` — Routing Preview без вызова модели.
- `/model-routing execute content-strategist TOPIC_DISCOVERY` — ровно один минимальный тестовый вызов.
- `/model-routing history` — история изменений Model Routing.
- `/model-routing rollback <version-id>` — rollback; создаёт новую версию.
- `/model-routing rollback <version-id> PRODUCTION "APPLY MODEL ROUTING: <projectId>:PRODUCTION"` — rollback в PRODUCTION.

Порядок:

1. Сначала вызови read-only команду (`list`, `role`, `preview`, `history`).
2. Для изменения настроек открой `/settings/models` — CLI не обходит web-настройки.
3. `diagnostics` и `execute` выполняют реальные model calls. Не запускай их без необходимости и не считай mock-провайдера реальной диагностикой.
4. PRODUCTION mutation требует точную фразу `APPLY MODEL ROUTING: <projectId>:PRODUCTION`; без неё изменение не применяй.
5. Не публикуй статьи и не запускай Writer Arena / Critic Arena из этой команды.
6. Секреты не выводи: только имя переменной окружения и факт наличия.

CLI:

```bash
node scripts/model-routing-api.mjs <command> [args]
```

Если API вернул ошибку, покажи её пользователю. Не повторяй mutating-команду «на всякий случай» и не подставляй confirmation phrase автоматически.
