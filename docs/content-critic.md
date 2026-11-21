# Content Critic

## Назначение

Content Critic — единый редакционный модуль оценки статьи по четырём направлениям:

1. Originality
2. AI-style patterns
3. Added Value
4. Competitor Challenge

Он помогает повысить оригинальность, полезность, доказательность и естественность текста. Он **не является AI-detector**, не определяет авторство, не заменяет юридическую проверку плагиата и не прогнозирует поисковые позиции.

## Режимы

- `originality` — сходство с конкурентами, своими статьями и источниками; информационная уникальность.
- `ai-style` — шаблонные стилистические признаки.
- `added-value` — прямой ответ, экспертный вклад, практическая польза.
- `competitor-challenge` — почему статья заслуживает публикации рядом с выдачей.
- `full-review` — все четыре раздела.

Каждый режим создаёт раздел отчёта. Отчёт привязан к конкретной `ArticleVersion`.

## Показатели

| Показатель | Направление |
| --- | --- |
| Original Value | больше лучше |
| Competitor Similarity Risk | больше хуже |
| Internal Similarity Risk | больше хуже |
| Source Derivation Risk | больше хуже |
| Template Style Risk | больше хуже |
| Expert Contribution | больше лучше |
| Practical Value | больше лучше |
| Competitor Advantage | больше лучше |
| Source Coverage | больше лучше |
| Critic Completeness | больше лучше |

Уровни: `GREEN`, `YELLOW`, `RED`, `GRAY`. `GRAY` — недостаточно данных. Пороги задаются в `/settings` и являются внутренними эвристиками.

## Evidence-first

Каждое существенное замечание содержит evidence: фрагмент статьи, диапазон символов (если возможно), источник, конкурента, тип сходства, объяснение и уверенность. Finding без достаточного evidence не может быть `HIGH` или `CRITICAL`. Score рассчитывается из findings, а не наоборот.

## Ограничения оценок

- Высокая формальная уникальность не гарантирует содержательную ценность.
- Низкое сходство не гарантирует качество.
- `COMMON_DOMAIN_KNOWLEDGE` и `REQUIRED_TERMINOLOGY` не считаются автоматическим плагиатом.
- Отчёт не является юридическим заключением.
- Формулировки «процент текста ИИ», «вероятность ИИ», «гарантированно человеческий текст» запрещены.

## Интеграция со статусами

Маршрут статьи:

`draft → fact-check → seo-review → content-critic → human-review → approved`

Статус `content-critic` добавлен в существующую state machine. Все переходы используют `expectedStatus`.

## Article Readiness

Critic Readiness проверяет:

- завершённый full-review текущей версии;
- соответствие `inputFingerprint`;
- completeness;
- открытые CRITICAL/HIGH;
- verdict;
- принятые риски с `resolutionNote`;
- отсутствие superseded/outdated.

Правила:

- TEST: PARTIAL допустим; findings не блокируют safe E2E; productionReady всегда false для тестовых признаков.
- STAGING: PARTIAL с предупреждением; CRITICAL блокирует; HIGH требует решения/риска.
- PRODUCTION: COMPLETE, REAL expertDataKind (если экспертный вклад обязателен), verdict PUBLISH, без открытых CRITICAL/HIGH и без рисков без объяснения.

## Publication Readiness

Publication Readiness использует Article Readiness, поэтому Critic влияет на возможность production-публикации. В `PRODUCTION` публикация блокируется, если Critic не даёт productionReady. Тестовая публикация не выполняется.

## Operator Inbox

`/inbox` показывает:

- отчёт ждёт данных;
- CRITICAL/HIGH findings;
- требуется эксперт;
- требуется исследование;
- требуется решение по принятому риску;
- статья требует переработки;
- отчёт устарел;
- статья готова после Critic.

Используются существующие `waiting-user` и `waitingFor`:
`CRITIC_MISSING_SOURCES`, `CRITIC_EXPERT_INPUT`, `CRITIC_CRITICAL_FINDINGS`, `CRITIC_HIGH_FINDINGS`, `CRITIC_RESEARCH_REQUIRED`, `CRITIC_RISK_ACCEPTANCE`, `CRITIC_REVIEW_APPROVAL`.

## Повторные проверки

`inputFingerprint` учитывает статью, версию, содержимое, ТЗ, экспертные ответы, источники, конкурентные материалы, режим и версию правил.

- Одинаковый fingerprint — возвращается существующий отчёт.
- Данные изменились — создаётся новый отчёт, старый получает `superseded`.
- Явная перепроверка — `--force` / кнопка «Перепроверить».

## Автоисправление

Автоисправление:

- создаёт новую `ArticleVersion`;
- не меняет старую версию;
- не меняет факты, источники и экспертные данные;
- не закрывает finding автоматически;
- после правки требует повторной проверки.

Безопасно исправляются только шаблонные конструкции. Для остальных категорий нужна ручная правка.

## Принятие риска и false positive

Принятие риска требует `resolutionNote`. False positive и «не исправлять» также требуют объяснения. Все решения журналируются.

## TestRun и Safe-E2E

Отчёты, sections и findings получают `testRunId` и удаляются при очистке TestRun. `npm run test:e2e:critic` проверяет full-review, четыре раздела, evidence, verdict, productionReady=false в TEST, автоисправление, superseded, повторную проверку и CMS draft без publish.

## API и CLI

- `POST /api/critic/review` — `{ articleId, mode, force }`.
- `node scripts/critic-api.mjs <articleId> <mode> [--force]`.
- `/critic` — страница отчётов.
- Вкладка «Критик» на странице статьи.

## Калибровка

Для настройки эвристик используйте `/critic/calibration` и `docs/critic-calibration.md`. Калибровка работает только в TEST, создаёт синтетические статьи и не меняет PRODUCTION-пороги автоматически. Для чтения доступны отдельный reader и сравнение двух вариантов; Job проходит состояния `CALIBRATION_TOPIC_SELECTION` → `CALIBRATION_HUMAN_REVIEW` → `CALIBRATION_FINDING_REVIEW` → `CALIBRATION_READY_TO_COMPLETE` → `CALIBRATION_RECOMMENDATION_REVIEW`.

## Ground Truth Benchmark

`/critic/benchmark` — отдельный диагностический стенд с известным Ground Truth. Он не меняет Critic и не калибрует пороги: сначала проверяется, находит ли Critic заранее внесённые дефекты, какие даёт false positives/negatives и как это зависит от writer model. Writer Arena использует blind review и `ModelConfiguration`; Gold утверждается только вручную. Подробно: `docs/critic-ground-truth-benchmark.md`.

## Как интерпретировать

1. Сначала смотрите verdict и completeness.
2. Затем CRITICAL/HIGH findings и evidence.
3. Затем показатели с направлением шкалы.
4. Не используйте score как обещание позиции или доказательство авторства.
5. Для production нужен актуальный COMPLETE full-review.
