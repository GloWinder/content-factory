---
description: Preference Learning — события, гипотезы, профиль, context preview, drift и effectiveness
---

# /preferences

Аргументы: `$ARGUMENTS`.

Команды:

- `/preferences status` — сводка: события, гипотезы, профиль, drift, Inbox.
- `/preferences analyze` — запустить анализ накопленных событий; создаёт DRAFT hypotheses и PROPOSED profile.
- `/preferences events` — последние HumanPreferenceEvent.
- `/preferences hypotheses` — гипотезы и их статусы.
- `/preferences profile` — версии PreferenceProfile.
- `/preferences context <agent-id> <task-type>` — предпросмотр ограниченного контекста.
- `/preferences effectiveness-test` — WITHOUT_PROFILE vs WITH_PROFILE.
- `/preferences drift` — проверка drift и противоречий.
- `/preferences history` — история изменений и версий.

Правила:

1. Не выполняй fine-tuning и не заявляй обучение модели.
2. Не утверждай PRODUCTION profile без точной фразы `APPROVE PREFERENCE PROFILE: <profileId>:<version>`.
3. Не публикуй статьи.
4. Не меняй `.opencode/agents/*.md`, `SKILL.md`, `editorial-policy.md` автоматически.
5. Не считай публикацию автоматическим положительным примером; статус `PENDING_REVIEW`.
6. Не заявляй улучшение при `INSUFFICIENT_DATA`.
7. Секреты не выводи.

CLI:

```bash
node scripts/preferences-api.mjs <command> [args]
```
