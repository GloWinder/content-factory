---
description: Управление калибровкой Content Critic в TEST
---

# /critic-calibration

Аргументы: `$ARGUMENTS`.

Команды:

- `/critic-calibration create` — создать TestRun (если нужно) и CalibrationRun, вернуть ссылку `/critic/calibration/<run-id>`.
- `/critic-calibration topics <run-id>` — показать предложенные темы.
- `/critic-calibration generate <run-id>` — сгенерировать варианты и запустить Critic.
- `/critic-calibration review <run-id>` — открыть страницу blind review.
- `/critic-calibration analyze <run-id>` — рассчитать метрики и рекомендации.
- `/critic-calibration report <run-id>` — получить отчёт.
- `/critic-calibration cleanup <run-id>` — получить testRunId и фразу `CLEANUP <testRunId>`.

Используй CLI из корня проекта:

```bash
node scripts/critic-calibration-api.mjs <command> [run-id]
```

Правила:

1. Работать только в TEST.
2. Не публиковать статьи и не создавать production CMS-записи.
3. Не выбирать темы от имени пользователя.
4. Рекомендации не применять автоматически к PRODUCTION.
5. Cleanup выполнять существующим механизмом `/settings` с фразой `CLEANUP <testRunId>`.
6. После `create` вернуть ссылку на выбор тем и остановиться на `CALIBRATION_TOPIC_SELECTION`.
