# Preference Learning: обучение на человеческом выборе

## 1. Что это и чем не является

Это **не fine-tuning** и не «обучение модели». Модель не переобучается. Контур работает с:

- preference capture;
- preference profile;
- prompt adaptation;
- few-shot examples;
- routing recommendation;
- editorial policy recommendation.

Изменение промпта, контекста, примеров или routing не называется «обучением модели».

## 2. Отдельный агент

`preference-learning-analyst` — **Редактор предпочтений**.

Ответственность:

- фиксация человеческого выбора;
- анализ `HumanPreferenceEvent`;
- сравнительный анализ выбранных и отклонённых вариантов;
- `PreferenceHypothesis`;
- проверка устойчивости и drift;
- подготовка версий `PreferenceProfile`;
- рекомендации другим агентам;
- аудит изменений.

Ответственность не добавлена напрямую `content-director`, `performance-analyst`, `content-strategist`, `article-writer` или `content-critic`.

- `content-director` использует утверждённые предпочтения для workflow.
- `performance-analyst` анализирует результат после публикации как **вторичный сигнал** и не меняет `PreferenceProfile`.
- `preference-learning-analyst` не публикует и не меняет production.

## 3. PREFERENCE_MODEL

Одна из трёх служебных ролей:

```text
Основные роли: 7
Служебные модельные роли: 2 — PREFERENCE_MODEL, TOKEN_OPTIMIZER_MODEL; техническая: 1 — SYSTEM_SERVICE
```

Поля роли: primary, fallback, reasoning, maxOutputTokens, batchSize, minimumEvidence, autoAnalysisEnabled, humanApprovalRequired. По умолчанию `humanApprovalRequired=true`. Модель не назначается автоматически; по умолчанию `NOT_CONFIGURED`.

Анализ работает и без назначенной модели: используется детерминированный разбор структурированных признаков. PREFERENCE_MODEL нужен для более глубокого объяснения и сравнения, но не заменяет семь рабочих ролей.

## 4. HumanPreferenceEvent

Единый журнал фиксирует:

- темы: `TOPIC_SELECTED`, `TOPIC_REJECTED`, `TOPIC_EDITED`;
- направления: `DIRECTION_SELECTED`, `DIRECTION_REJECTED`;
- статьи: `ARTICLE_PREFERRED`, `ARTICLE_SECOND_PLACE`, `ARTICLE_REJECTED`, `ARTICLE_APPROVED`, `ARTICLE_RETURNED`, `ARTICLE_PUBLISHED`, `ARTICLE_UNPUBLISHED`;
- секции: `ARTICLE_SECTION_APPROVED`, `ARTICLE_SECTION_REWRITTEN`, `ARTICLE_SECTION_REMOVED`;
- заголовки/CTA: `TITLE_SELECTED`, `TITLE_REJECTED`, `CTA_SELECTED`, `CTA_REJECTED`;
- Critic: `CRITIC_FINDING_USEFUL`, `CRITIC_FINDING_PARTIAL`, `CRITIC_FINDING_FALSE_POSITIVE`, `CRITIC_FINDING_NOISY`;
- правки: `EDIT_ACCEPTED`, `EDIT_REJECTED`;
- изображения: `IMAGE_SELECTED`, `IMAGE_REJECTED`;
- модели: `MODEL_VARIANT_SELECTED`, `MODEL_VARIANT_REJECTED`;
- routing: `ROUTING_ACCEPTED`, `ROUTING_REJECTED`.

Поля: projectId, environment, testRunId, actorId, eventType, entityType/entityId/entityVersionId, comparisonGroupId, selectedCandidateId, rejectedCandidateIds, modelConfigurationId, agentId, modelRole, taskType, timestamp, reason, structuredReason, source, confidence, metadata, learningExcluded, weight, temporary.

### Источники и вес

| Источник | Вес |
| --- | ---: |
| `EXPLICIT_USER` | 1.0 |
| `BENCHMARK` | 0.8 |
| `WORKFLOW` | 0.7 |
| `IMPORT` | 0.6 |
| `PUBLICATION` | 0.5 |
| `ANALYTICS` | 0.4 |

`EXPLICIT_USER` имеет наибольший вес. Публикация сама по себе не равна качеству.

### Причины

Причины: лучше соответствует задаче, конкретнее, полезнее, меньше воды, естественнее, лучше использует источники, лучше раскрывает боль/потребность, сильнее угол, меньше неподтверждённых утверждений, лучше структура, заголовок, коммерческий потенциал, tone of voice, другое.

Причина обязательна при:

- принятии риска;
- отклонении всех вариантов;
- публикации варианта с HIGH finding;
- изменении routing;
- отклонении рекомендации preference-learning-analyst.

## 5. PreferenceArtifactSnapshot

Для выбранной/опубликованной статьи хранится immutable snapshot: articleId, articleVersionId, title, briefId, topicId, directionId, fullTextHash, structuredFeatures, sourceIds, expertDataKind, writerModelId, criticModelIds, editorModelId, selectedAt, publishedAt, publicationId, preferenceEventId.

Полный текст не копируется: хранится ссылка на `ArticleVersion` и SHA-256 hash.

`exampleStatus`: `PENDING_REVIEW`, `POSITIVE_EXAMPLE`, `ACCEPTABLE_EXAMPLE`, `NEGATIVE_EXAMPLE`, `EXCLUDE`.

## 6. Признаки

Извлекаются articleType, length, sections, paragraph length, lists, tables, examples, expert statements, sources, practical steps, limitations, CTAs, title/intro/conclusion pattern, tone, reading complexity, keyword usage, originality signals, critic scores/findings, human scores, topic, audience, pain, need, intent, funnelStage.

Один признак не является правилом. Выбранная длинная статья не означает предпочтение длинных статей. Публикация не означает «идеальный положительный пример».

## 7. Сравнительный анализ и гипотезы

Основной сигнал — `Candidate A выбран вместо B/C/D`, а не одиночный материал.

`PreferenceHypothesis`:

- scope: `PROJECT`, `TASK_TYPE`, `ARTICLE_TYPE`, `AUDIENCE`, `INTENT`, `AGENT`, `MODEL_ROLE`;
- taskType/articleType/audience/intent/modelRole;
- feature, preferredValue, avoidedValue;
- confidence, supportCount, contradictionCount;
- evidenceEventIds;
- status: `OBSERVED_ONCE`, `EMERGING`, `CONSISTENT`, `CONFLICTING`, `DEPRECATED`;
- expiresAt, reviewedBy/reviewedAt.

Пороги вынесены в настройки:

- `preferences.analysis_event_threshold` — 8;
- `preferences.emerging_min_support` — 2;
- `preferences.consistent_min_support` — 3;
- `preferences.conflict_min_contradictions` — 2.

Одно событие даёт `OBSERVED_ONCE`, не `CONSISTENT`. `CONSISTENT` требует разных тем/форматов. Противоречия дают `CONFLICTING`. Автоматически профиль не переписывается.

## 8. PreferenceProfile

Поля: projectId, environment, version, status, scope, profile, positiveRules, negativeRules, examples, counterExamples, evidenceSummary, approvedAt/approvedBy, supersededAt.

Статусы: `DRAFT`, `PROPOSED`, `APPROVED_TEST`, `APPROVED_STAGING`, `APPROVED_PRODUCTION`, `SUPERSEDED`, `REJECTED`.

- `PROPOSED` создаётся анализом.
- `APPROVED_PRODUCTION` никогда не создаётся автоматически.
- PRODUCTION требует точную фразу:

```text
APPROVE PREFERENCE PROFILE: <profileId>:<version>
```

- Новая утверждённая версия supersedes старую.
- Rollback создаёт новую версию, не удаляя историю.
- Утверждённый используемый профиль нельзя отклонить/удалить; только rollback или новая версия.

## 9. Preference Context Builder

Перед заданием формируется ограниченный блок:

```text
PROJECT PREFERENCES
Task: ...
Use:
- ...
Preferred examples:
- ...
Counterexamples:
- ...
Constraints:
- ...
```

Свойства:

- фильтр по taskType/articleType/audience/intent;
- только approved профиль;
- максимум `preferences.context_max_chars` (по умолчанию 2400);
- SHA-256 `contextHash`;
- версия профиля;
- список переданных правил/примеров;
- воспроизводимость через Job snapshot.

Не передаётся весь журнал событий.

### Ограничения контекста

- не менять факты;
- не отменять fact-check;
- не понижать severity;
- не разрешать скрывать ограничения;
- не подменять compliance/safety;
- не заставлять Critic считать выбранную статью идеальной.

### Агенты

- RESEARCH_MODEL: audience-researcher, competitor-researcher, performance-analyst, serp-researcher (релевантные предпочтения формата анализа).
- STRATEGY_MODEL: pain-need-analyst, competitor-analyst, content-strategist, content-director.
- WRITER_MODEL: brief-writer, expert-interviewer, article-writer.
- CRITIC_MODEL: content-critic как дополнительный editorial context.
- EDITOR_MODEL: fact-checker, seo-reviewer, human-editor.
- VISUAL_MODEL: visual-director; будущие visual-researcher/visual-critic.

## 10. Примеры

- `POSITIVE_EXAMPLE`, `ACCEPTABLE_EXAMPLE`, `NEGATIVE_EXAMPLE`, `EXCLUDE` выбирает человек.
- Публикация создаёт `ARTICLE_PUBLISHED`, но статус примера — `PENDING_REVIEW`.
- Negative examples передаются как counterexamples, а не как “запрещённые факты”.

## 11. Результаты после публикации

`performance-analyst` работает в `RESEARCH_MODEL` с taskType `CONTENT_PERFORMANCE_ANALYSIS` и собирает показы, клики, CTR, позиции, конверсии, глубину/время чтения только если данные реально подключены. Preference Learning использует их как **вторичный сигнал**:

- human explicit > analytics;
- публикация ≠ качество;
- высокий трафик ≠ редакционное качество;
- сезонность и объём выборки указываются;
- профиль не меняется по одному материалу;
- `performance-analyst` не изменяет `PreferenceProfile` и preference events;
- отсутствующие метрики помечаются `TODO`, а не имитируются.

## 12. Эффективность

Для задания сохраняются preferenceProfileVersion, preferenceContextHash, rules, positive examples, counterexamples, modelId, agentId, taskType.

Сравнение: `WITHOUT_PROFILE` vs `WITH_PROFILE`, blind human review.

Метрики: acceptance rate, human score, доработки, отклонённые варианты, false-positive Critic findings, время до утверждения, стоимость.

При sampleSize < 5 — `INSUFFICIENT_DATA`; улучшение не заявляется.

## 13. Drift и противоречия

Проверяется:

- новые выборы противоречат профилю;
- разные articleType/audience требуют разных правил;
- правило перестало улучшать результат;
- модель/тон/продукт/стратегия изменились.

Статусы: `STABLE`, `DRIFT_DETECTED`, `CONFLICTING`, `NEEDS_REVIEW`, `DEPRECATED`.

При drift создаётся Inbox item `PREFERENCE_DRIFT_REVIEW`, профиль автоматически не переписывается.

## 14. Operator Inbox

Используется существующий Inbox. `waitingFor`:

- `PREFERENCE_EVENTS_READY`;
- `PREFERENCE_HYPOTHESIS_REVIEW`;
- `PREFERENCE_PROFILE_APPROVAL`;
- `PREFERENCE_CONFLICT_REVIEW`;
- `PREFERENCE_DRIFT_REVIEW`;
- `PREFERENCE_EXAMPLE_REVIEW`;
- `PREFERENCE_EFFECTIVENESS_REVIEW`.

## 15. Анализ

Job: `preference-learning-analysis`.

Запуск:

- вручную;
- после накопления `preferences.analysis_event_threshold` событий;
- после Model Arena/Critic Benchmark — через явный вызов;
- после серии публикаций — через явный вызов;
- по расписанию, если scheduler существует.

Автоматически после каждого клика анализ не запускается. По умолчанию: накопить пакет → DRAFT hypotheses → PROPOSED profile → Inbox → ждать человека. Если у `PREFERENCE_MODEL` включён `autoAnalysisEnabled`, пакетный анализ запускается автоматически после достижения порога; `humanApprovalRequired` всё равно оставляет профиль в `PROPOSED`.

## 16. Применение и безопасность

После утверждения:

- Context Builder доступен агентам;
- существующие `ArticleVersion` не меняются;
- текущие Job не получают профиль задним числом;
- новые Job сохраняют `preferenceProfileVersion`, `preferenceContextHash`, `preferenceContextJson`;
- результат воспроизводим.

Не переписываются автоматически:

- `.opencode/agents/*.md`;
- `SKILL.md`;
- `editorial-policy.md`.

Экспорт в редакционную политику — отдельное действие с diff, новой версией и подтверждением.

## 17. UI

`/preferences`:

1. События.
2. Выбранные материалы.
3. Опубликованные материалы.
4. Гипотезы.
5. Профили.
6. Примеры.
7. Влияние на агентов.
8. История.
9. Эффективность.

Dashboard: явные/сравнительные выборы, опубликованные версии, отклонённые варианты, активные/конфликтующие гипотезы, текущий профиль, агенты, последний анализ, `INSUFFICIENT_DATA`, drift.

`/settings/models` → служебные роли → `PREFERENCE_MODEL`.

## 18. API

- `GET/POST /api/preferences`, `/api/preferences/events`;
- `PATCH /api/preferences/events/:id`;
- `POST /api/preferences/analyze`;
- `GET /api/preferences/hypotheses`;
- `PATCH /api/preferences/hypotheses/:id`;
- `GET /api/preferences/profiles`;
- `POST /api/preferences/profiles/:id/approve`;
- `POST /api/preferences/profiles/:id/reject`;
- `GET /api/preferences/context-preview`;
- `POST /api/preferences/effectiveness-test`;
- `POST /api/preferences/drift`;
- `GET /api/preferences/history`.

Все mutating endpoints валидируются, журналируются, проверяют environment/version и не раскрывают секреты.

## 19. Команда

`.opencode/commands/preferences.md`:

```text
/preferences status
/preferences analyze
/preferences events
/preferences hypotheses
/preferences profile
/preferences context <agent-id> <task-type>
/preferences effectiveness-test
/preferences drift
/preferences history
```

CLI: `node scripts/preferences-api.mjs <command>`.

## 20. Текущий импорт

Импортированы существующие явные результаты Topic Discovery Smoke Test:

- `MODEL_VARIANT_SELECTED`: Variant A выбран вместо B/C/D;
- `ROUTING_ACCEPTED`: Qwen4 Max только для `TOPIC_DISCOVERY`;
- draft hypothesis: конкретная боль + evidence IDs + конкурентный пробел + явный missingData;
- статус гипотезы: `OBSERVED_ONCE`;
- `PreferenceProfile` v1: `PROPOSED`, TEST;
- `waitingFor=PREFERENCE_PROFILE_APPROVAL`.

PRODUCTION не создавался. Гипотеза не повышена до `CONSISTENT`.

## 21. Проверка

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e:model-routing
npm run test:e2e:preferences
npm run test:e2e:token-efficiency
```

E2E использует Mock CMS и mock fixtures. Он не считается реальной публикацией или реальной диагностикой модели.

## 22. Связь с Token Efficiency

PreferenceProfile и preference context являются частью context package. Token Efficiency может предлагать сокращение optional context, но не имеет права удалять approved preference rules, менять PreferenceProfile или отменять preference evidence. Изменение профиля инвалидирует exact response cache.

Подробно: [`docs/token-efficiency.md`](token-efficiency.md).
