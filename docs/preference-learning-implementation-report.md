# Preference Learning Implementation Report

Дата: 2026-11-21
Scope: контур обучения на человеческом выборе без fine-tuning.

## 1. Модели и миграции

Миграции:

- `20261121101747_preference_learning` — базовые preference-модели.
- `20261121101931_preference_versions` — версии событий/гипотез.
- `20261121102817_preference_hypothesis_testrun` — `PreferenceHypothesis.testRunId`.

Добавлены:

- `HumanPreferenceEvent`;
- `PreferenceArtifactSnapshot`;
- `PreferenceHypothesis`;
- `PreferenceProfile`;
- `PreferenceEffectivenessTest`;
- `PreferenceAnalysisRun`.

Расширены:

- `ModelRoleConfiguration`: `batchSize`, `minimumEvidence`, `autoAnalysisEnabled`, `humanApprovalRequired`.
- `Job`: `preferenceProfileVersion`, `preferenceContextHash`, `preferenceContextJson`.

## 2. События

Единый журнал `HumanPreferenceEvent` поддерживает все 31 тип событий из ТЗ. Источники: `EXPLICIT_USER`, `WORKFLOW`, `PUBLICATION`, `ANALYTICS`, `BENCHMARK`, `IMPORT`. Веса: explicit 1.0, benchmark 0.8, workflow 0.7, import 0.6, publication 0.5, analytics 0.4.

Причины выбора сохраняются как enum + structuredReason. Событие можно исключить из обучения, изменить вес, пометить temporary, исправить причину. Все изменения журналируются.

## 3. Агент

Создан `.opencode/agents/preference-learning-analyst.md` — отображаемое имя **Редактор предпочтений**. Ответственность не добавлена в `content-director`, `performance-analyst`, `content-strategist`, `article-writer` или `content-critic`.

## 4. Skill и команда

- `.opencode/skills/preference-learning/SKILL.md`.
- `.opencode/commands/preferences.md`.
- `scripts/preferences-api.mjs`.

Команды: status, analyze, events, hypotheses, profile, context, effectiveness-test, drift, history.

## 5. PREFERENCE_MODEL

Добавлена восьмая служебная роль. UI показывает «7 основных + 1 служебная». Поля: primary, fallback, reasoning, maxOutputTokens, batchSize, minimumEvidence, autoAnalysisEnabled, humanApprovalRequired. По умолчанию `humanApprovalRequired=true`, модель не назначена, роль `NOT_CONFIGURED`.

Анализ работает детерминированно и без вызова модели. PREFERENCE_MODEL не заменяет рабочие роли.

## 6. UI

- `/preferences` — 9 вкладок: события, выбранные материалы, опубликованные, гипотезы, профили, примеры, влияние на агентов, история, эффективность.
- Dashboard: explicit/comparative counts, published versions, rejected candidates, active/conflicting hypotheses, current profile, agents, last analysis, INSUFFICIENT_DATA, drift.
- Карточка события: selected/rejected, тема, taskType, модель, роль, дата, пользователь, причина, ключевые отличия, связанная статья; действия исправления/исключения/веса/temporary.
- Выбранные/опубликованные статьи: `PENDING_REVIEW`, positive/acceptable/negative/exclude.
- `/settings/models` — служебные роли, `PREFERENCE_MODEL`.
- Скриншоты: `docs/screenshots/28-preference-events.png` … `34-preference-drift.png`.

## 7. API

- `GET /api/preferences`
- `GET/POST /api/preferences/events`
- `PATCH /api/preferences/events/:id`
- `POST /api/preferences/analyze`
- `GET /api/preferences/hypotheses`
- `PATCH /api/preferences/hypotheses/:id`
- `GET /api/preferences/profiles`
- `POST /api/preferences/profiles/:id/approve`
- `POST /api/preferences/profiles/:id/reject`
- `GET /api/preferences/context-preview`
- `POST /api/preferences/effectiveness-test`
- `POST /api/preferences/drift`
- `GET /api/preferences/history`

Все mutating endpoints используют Zod, проверяют version/status/environment, журналируются и не раскрывают секреты.

## 8. Profile Context Builder

`src/lib/preference-context.ts` формирует ограниченный блок по agent/taskType/articleType/audience/intent. Использует только approved профиль, ограничивает размер (`preferences.context_max_chars`, default 2400), считает SHA-256 hash, возвращает правила, positive examples, counterexamples и constraints.

Job получает `preferenceProfileVersion`, `preferenceContextHash`, `preferenceContextJson`. Изменение профиля не меняет уже созданный Job.

Context явно запрещает: менять факты, отменять fact-check, понижать severity, скрывать ограничения, подменять compliance/safety, заставлять Critic считать выбранную статью идеальной.

## 9. Approval flow

- Анализ создаёт `PROPOSED` профиль и Job `waiting-user` с `waitingFor=PREFERENCE_PROFILE_APPROVAL`.
- TEST/STAGING approval доступен без дополнительной фразы.
- PRODUCTION требует `APPROVE PREFERENCE PROFILE: <profileId>:<version>`.
- Новая approved version supersedes предыдущую.
- `REJECTED` профиль не используется.
- Утверждённый профиль нельзя отклонить; доступен rollback новой версией.
- Rollback не удаляет историю.

## 10. Effectiveness tests

`WITHOUT_PROFILE` vs `WITH_PROFILE` хранится в `PreferenceEffectivenessTest`. Blind human evaluation JSON сохраняется. Метрики: humanScore, edits, rejectedVariants, falsePositiveFindings, timeToApproveMinutes, costUsd. При sampleSize < 5 verdict `INSUFFICIENT_DATA`; улучшение не заявляется.

## 11. Drift

`detectPreferenceDrift` сравнивает recent events с approved profile. При конфликте:

- `profile.driftStatus = CONFLICTING`;
- создаётся Inbox item `PREFERENCE_DRIFT_REVIEW`;
- профиль не переписывается.

Также поддержаны `STABLE`, `DRIFT_DETECTED`, `NEEDS_REVIEW`, `DEPRECATED`.

## 12. Audit

Все действия пишутся в `AuditLog`: создание/изменение событий, анализ, обновление гипотез, approve/reject/rollback, effectiveness test, drift. История доступна на `/preferences` и через `/api/preferences/history`.

## 13. Тесты

Unit/integration: `tests/preference-learning.integration.test.ts` (16 сценариев, покрывают 25 обязательных случаев), `tests/model-routing.test.ts` обновлён на 7+1 роли.

E2E: `scripts/e2e-preferences.ts` — 26 шагов, Mock CMS, TEST-only, cleanup.

## 14. Результаты проверок

| Проверка | Результат |
| --- | --- |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| `npm test` | PASS — 25 files, 197 tests |
| `npm run build` | PASS |
| `npm run test:e2e:safe` | PASS |
| `npm run test:e2e:model-routing` | PASS |
| `npm run test:e2e:preferences` | PASS |
| `npm run test:e2e:critic-benchmark` | PASS |

## 15. Импорт существующих результатов

`npm run preferences:import` импортировал Topic Discovery Smoke Test:

- `MODEL_VARIANT_SELECTED`: Variant A выбран вместо B/C/D;
- `ROUTING_ACCEPTED`: Qwen4 Max только для `TOPIC_DISCOVERY`;
- hypothesis: конкретная боль + evidence IDs + конкурентный пробел + явный missingData;
- status: `OBSERVED_ONCE`;
- profile v1: `PROPOSED`, TEST;
- Job: `waitingFor=PREFERENCE_PROFILE_APPROVAL`.

PRODUCTION не изменялся. Гипотеза не повышена до `CONSISTENT`.

## 16. Ограничения

- PREFERENCE_MODEL не назначена; глубокий LLM-анализ не выполнялся. Работает детерминированный анализ.
- Автоматический scheduler не создавался; после накопления событий создаётся Inbox item, анализ запускается вручную. При `autoAnalysisEnabled=true` у PREFERENCE_MODEL пакетный анализ запускается автоматически; по умолчанию флаг выключен.
- Analytics-сигналы не имитируются; используются только при реально подключённых данных.
- Effectiveness tests требуют blind human evaluation fixture; автоматическое доказательство улучшения отсутствует.
- Экспорт в `editorial-policy.md` не реализован как отдельный diff-flow; профиль передаётся только через context builder.
- PRODUCTION profile не создавался.

## 17. Что требует ручной проверки

1. Открыть `/preferences` в TEST.
2. Проверить импортированные события и гипотезу `OBSERVED_ONCE`.
3. Проверить PROPOSED profile v1 и решить: approve TEST или reject.
4. Не утверждать PRODUCTION без отдельного решения.
5. Назначить `PREFERENCE_MODEL` вручную, если нужен LLM-анализ; по умолчанию роль NOT_CONFIGURED.
6. После approve проверить context-preview для content-strategist и article-writer.
7. При появлении реальных данных выполнить effectiveness test и blind review.

Текущее ожидание:

```text
waitingFor = PREFERENCE_PROFILE_APPROVAL
```
