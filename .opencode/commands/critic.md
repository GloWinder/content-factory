---
description: Запустить Content Critic для статьи и вернуть ссылку на отчёт
---

# /critic

Аргументы: `$ARGUMENTS`.

Формат:

- `/critic <article-id>` — full-review;
- `/critic <article-id> originality`;
- `/critic <article-id> ai-style`;
- `/critic <article-id> added-value`;
- `/critic <article-id> competitor-challenge`;
- `/critic <article-id> full-review`.

Что сделать:

1. Проверь, что `<article-id>` существует в Content Factory.
2. Не запускай повторно идентичную проверку без изменения входных данных. CLI сам вернёт существующий отчёт по `inputFingerprint`.
3. Выполни из корня проекта:

```bash
node scripts/critic-api.mjs <article-id> <mode>
```

4. Если нужна принудительная перепроверка, добавь `--force`.
5. Верни пользователю `reportId`, verdict, completeness и ссылку `/critic?report=<reportId>`.
6. Не публикуй статью, не меняй CMS и не утверждай статью.
7. Если API вернул ошибку, покажи её и не выдумывай результат.

Режимы: `full-review`, `originality`, `ai-style`, `added-value`, `competitor-challenge`.
