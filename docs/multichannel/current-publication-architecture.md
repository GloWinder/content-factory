# Current Publication Architecture

Дата: 2026-11-21
Ветка: `feature/multichannel-architecture`
Статус: architecture baseline, код не изменялся.

## 1. Назначение

Зафиксировать текущий контур публикации Content Factory до мультиканального расширения: какие сущности уже есть, как проходит WordPress workflow, где WordPress встроен напрямую и что нельзя дублировать.

## 2. Существующие сущности

### Project

`Project` — корневая граница данных. Содержит `environment` (`TEST` / `STAGING` / `PRODUCTION`), `activeTestRunId`, связи с контентом, каналами, публикациями, заданиями, аудитом, настройками, ModelConfiguration, benchmark и preference-сущностями.

Мультиканальные сущности должны оставаться project-scoped.

### BrandProfile и BrandVersion

`BrandProfile` — project-scoped бренд-профиль (`projectId @unique`): бизнес, аудитория, tone of voice, CMS, частота публикаций, approval workflow, restricted topics.

`BrandVersion` — версия бренд-снимка (`projectId`, `version`, `snapshot`, `markdown`, `actor`, `changeNote`). Версия фиксирует состояние бренда, но не содержит publication policy.

В текущей модели нет `BrandPublicationPolicy`, `ProjectPublicationPolicy` и channel policy override. Их нельзя подменять настройками в `Setting` без явной модели и resolver.

### Channel

`Channel` уже существует, но фактически не участвует в публикации:

- `id`, `projectId`, `name`, `type`, `url`, `platform`, `description`, `audience`, `status`, `priority`;
- `Article.channelId` и `Topic.channelId` могут ссылаться на канал;
- нет transport, delivery policy, autopublish, форматов, variant relation и publication relation.

`Channel` — правильная точка расширения, а не новая параллельная сущность.

### Article

`Article` — канонический материал проекта:

- `title`, `slug`, `excerpt`, `markdown`, `status`, `language`;
- SEO-поля, `readinessJson`, `productionReady`, `publishedAt`;
- связи с `Topic`, `Brief`, `Channel`, `ArticleVersion`, `ImageAsset`, `Publication`, `Source`, `Claim`, `ContentCriticReport`.

`Article` не должен хранить платформенную адаптацию.

### ArticleVersion

`ArticleVersion` — версия канонического текста:

- `articleId`, `version`, `title`, `markdown`, `status`, `changeNote`, `createdBy`;
- уникальность `(articleId, version)`;
- используется Critic и калибровкой.

`ArticleVersion` — immutable-основа для адаптации. Мультиканальный вариант должен ссылаться на конкретную версию и не менять её.

### Publication

`Publication` — текущая центральная сущность факта доставки:

- `projectId`, `articleId`;
- `provider` (по умолчанию `wordpress`);
- `channel` (строкой, по умолчанию `cms`);
- `mode` (`draft` / `publish`);
- `status` (`draft`, `pending_confirmation`, `ready_to_publish`, `scheduled`, `published`, `failed`, `cancelled`);
- `scheduledAt`, `publishedAt`;
- `externalId`, `externalSlug`, `externalUrl`, `previewUrl`, `remoteStatus`;
- `responseJson`, `lastCheckedAt`, `readinessJson`, `productionReady`;
- `testRunId`, `confirmationNote`, `confirmedBy`, `confirmedAt`.

Publication уже содержит lifecycle доставки, readiness snapshot, remote identity и audit-friendly confirmation fields. Его нельзя заменять вторым независимым publication-контуром.

### ImageAsset

`ImageAsset` уже хранит изображение и часть правовых полей:

- `sourceType` (`GENERATED`, `UPLOADED`, `STOCK`, `SCREENSHOT`, `TEST_PLACEHOLDER`);
- `sourceUrl`, `license`, `filePath`, `webFile`, `previewUrl`;
- `status` (`planned`, `prompt_ready`, `search_requested`, `generated`, `ready`, `approved`, `rejected`);
- `productionReady`, `approvedAt`, `approvedBy`;
- variants through `variantOfId`.

Не хватает нормализованного `ImageRightsManifest`: автора, licenseUrl, commercial/derivatives, attribution, watermark/logo detection, personal-data risk, rightsStatus и checkedAt/checkedBy.

### CMS Adapter

Текущий `CmsAdapter` (`src/lib/cms/types.ts`) описывает WordPress-подобный CMS:

- `testConnection`, `getCategories`, `getTags`, `findBySlug`;
- `uploadImage`, `createDraft`, `updateDraft`, `schedule`, `publish`;
- `getPreviewLink`, `getStatus`.

`getCmsAdapter` (`src/lib/cms/index.ts`) принимает только `provider === "wordpress"` и требует WordPress base URL, username и Application Password из env.

`WordPressAdapter` (`src/lib/cms/wordpress.ts`) реализует WordPress REST API и Basic Auth.

### Mock WordPress

`scripts/mock-wordpress.mjs` — локальный HTTP mock:

- проверяет наличие Authorization;
- отдаёт users/me, categories, tags, posts, media;
- создаёт drafts, обновляет posts, принимает media;
- возвращает `http://localhost:3999/?p=<id>`;
- хранит состояние in-memory;
- не выполняет внешних network calls.

### Publication Readiness

`src/lib/readiness.ts` содержит:

- `evaluateArticleReadiness` — brief, content, comments, review, images, Critic, production-only checks;
- `evaluatePublicationReadiness` — article readiness, article status, CMS configured, draft external ID, preview URL, productionReady, testRunId, confirmation required.

`src/lib/readiness-service.ts` собирает readiness из Prisma и CMS settings; `refreshPublicationReadiness` сохраняет `productionReady` и `readinessJson` в Publication.

Readiness — переиспользуемый фреймворк, но текущая publication readiness WordPress-специфична через `settings.wordpress.connected`.

### SYSTEM_SERVICE publisher

`publisher` — технический сервис `SYSTEM_SERVICE` с `modelRequired=false`:

- не имеет browser, shell, webfetch и прямого CMS API;
- проверяет Publication Readiness;
- готовит payload;
- CMS-мутацию выполняет код приложения;
- LLM допускается только через `PUBLICATION_METADATA_PREPARATION` (`WRITER_MODEL`).

Мультиканальный publisher не должен получить универсальный browser или API-доступ. Он остаётся orchestration/readiness/payload-сервисом, а delivery выполняет DeliveryAdapter в коде.

### Job

`Job` — существующая очередь длительных операций:

- `type`, `status`, `payload`, `progress`, `currentStage`, `result`, `error`;
- `attempts`, `maxAttempts`, `dedupeKey`, `relatedType`, `relatedId`;
- `requestedModelId`, `actualResponseModel`, `fallbackReason`, `routingSnapshotJson`;
- `preferenceProfileVersion`, `preferenceContextHash`, `preferenceContextJson`;
- `contextPackageId`, `contextPackageVersion`;
- `testRunId`, `waitingFor`, timestamps.

`DANGEROUS_JOB_TYPES` сейчас: `cms-draft`, `cms-publish`, `content-refresh`. Для каналов нужны новые job types и delivery snapshot.

### AuditLog

`AuditLog` — project-scoped журнал действий: `actor`, `action`, `entityType`, `entityId`, `summary`, `details`, `createdAt`.

Любая мультиканальная mutation: создание variant, approval, rights review, schedule, publish, auto-publish toggle, adapter error — должна писаться в AuditLog.

### TestRun

`TestRun` — граница тестовых данных. `cleanupTestRunData` удаляет project-scoped test data по `testRunId`.

Новые таблицы обязаны иметь `testRunId` и участвовать в cleanup, иначе TEST/STAGING загрязнят проект.

### expectedStatus/version

Publication actions используют `expectedStatus`; role/model configuration использует `expectedVersion`/`status` guards. Это защита от stale UI и параллельных изменений.

Мультиканальные variants и delivery policies должны иметь `version` и `expectedVersion`/`expectedStatus` в mutation API.

### Model Routing

`src/lib/model-routing-types.ts`:

- 7 основных ролей, 2 служебные модельные, 1 техническая (`SYSTEM_SERVICE`);
- `MODEL_ROLE_AGENTS`, `TASK_TYPES_BY_ROLE`, `SUGGESTED_AGENT_ROLE`;
- `WRITER_MODEL` — адаптация и текст;
- `EDITOR_MODEL` — fact-check, SEO, human editing;
- `CRITIC_MODEL` — Critic;
- `SYSTEM_SERVICE` — publisher без модели.

Новый taskType `CHANNEL_CONTENT_ADAPTATION` должен относиться к `WRITER_MODEL`; новые проверки используют существующие роли, а не новую систему моделей.

### Preference Learning

`HumanPreferenceEvent` уже project/environment/testRun-scoped, с `eventType`, `entityType`, `entityId`, `comparisonGroupId`, selected/rejected candidates, model/agent/task metadata, reason, source, confidence, weight, dedupeKey.

`PreferenceProfile` уже имеет scope, taskType, articleType, audience, intent, rules, examples, counterexamples, approval status и drift.

Новая система обучения не нужна: добавляются event types и scope-поля для platform/format.

### Token Efficiency

`ModelCallTrace`, `ContextManifest`, `ContextPackage`, `TokenBudget` уже фиксируют model calls, context, cache, tokens, cost, latency, retries, routing и quality. Мультиканальная адаптация должна использовать эти же сущности с `taskType=CHANNEL_CONTENT_ADAPTATION` и channel/format metadata в context.

### Operator Inbox

`src/app/inbox/page.tsx` агрегирует waiting-user jobs, briefs, articles, images, publications, research, Wordstat, Critic, calibration и benchmark.

Новые waiting-user точки:

- missing adaptation approval;
- rights review required;
- platform constraint failure;
- auto-publish policy violation;
- remote status mismatch;
- schedule confirmation.

Они должны стать inbox items, а не отдельным inbox.

### Страницы публикаций и каналов

Сейчас есть `/publications`, WordPress-specific:

- настройки CMS;
- WordPress connection, categories/tags;
- создание локальной publication;
- draft, schedule, publish, return, cancel, status refresh;
- readiness display.

Отдельной страницы каналов нет. `Channel` редактируется через проект/бренд, но не управляет delivery.

## 3. Текущий workflow

1. Article проходит `idea → ... → approved`.
2. Пользователь создаёт `Publication` в `/publications`; provider берётся из CMS settings, channel = `wordpress`.
3. `createCmsDraftAction` проверяет slug через `findBySlug`, создаёт WordPress draft, сохраняет externalId/url/preview/remoteStatus.
4. `scheduleCmsPublicationAction` проверяет readiness и future date, вызывает adapter.schedule.
5. `publishCmsPublicationAction` требует confirmation phrase, проверяет readiness, вызывает adapter.publish.
6. `refreshPublicationStatusAction` синхронизирует remote status.
7. `returnPublicationAction` / `cancelPublicationAction` возвращают в draft или отменяют; опубликованное не удаляется автоматически.
8. Publication readiness и Article readiness отображаются в UI.
9. AuditLog и StatusHistory фиксируют действия.
10. Job-система используется для фоновых задач, но текущий WordPress publication flow в основном action-driven; `cms-draft`/`cms-publish` существуют как job types.

## 4. Где WordPress встроен напрямую

- `src/lib/cms/types.ts` — интерфейс заточен под WordPress terms/posts/media.
- `src/lib/cms/index.ts` — hard gate `provider === "wordpress"`.
- `src/lib/cms/settings.ts` — WordPress baseUrl/username/appPasswordEnv и `publishConfirmationRequired`.
- `src/lib/cms/rules.ts` — WordPress-style phrase `ПОДТВЕРЖДАЮ ПУБЛИКАЦИЮ: <slug>`.
- `src/lib/cms/wordpress.ts` — WordPress REST paths, Basic Auth, WP status mapping.
- `src/actions/publications.ts` — `createCmsDraftAction`, `scheduleCmsPublicationAction`, `publishCmsPublicationAction`, `refreshPublicationStatusAction` вызывают `CmsAdapter` напрямую.
- `src/app/publications/page.tsx` — WordPress settings, categories/tags, provider labels, CMS wording.
- `src/lib/readiness-service.ts` — `cmsConfigured: settings.wordpress.connected`.
- `Publication.provider` default `wordpress`, `Publication.channel` default `cms`.
- `scripts/mock-wordpress.mjs` — WP-specific mock.

## 5. Что можно переиспользовать

| Компонент | Переиспользование |
|---|---|
| Project/environment | граница данных и политика TEST/STAGING/PRODUCTION |
| BrandProfile/BrandVersion | существующий бренд-контур; к нему привязать BrandPublicationPolicy |
| Channel | расширить platform/transport/policy, не создавать второй Channel |
| Article | canonical content |
| ArticleVersion | immutable source для adaptation |
| Publication | центральный факт доставки; добавить variant/channel/remote relation |
| ImageAsset | asset registry; добавить rights manifest |
| Job queue | новые channel job types и delivery snapshot |
| AuditLog | все mutations и delivery events |
| TestRun cleanup | новые таблицы с testRunId |
| expectedStatus/version | stale guards для variant, policy, publication |
| readiness framework | расширить channel variant readiness |
| Model Routing | taskType `CHANNEL_CONTENT_ADAPTATION` в WRITER_MODEL |
| Preference Learning | новые event types и platform/format scope |
| Token Efficiency | traces/context/budgets для adaptation calls |
| Operator Inbox | новые waiting-user items |
| Mock WordPress | заменить/дополнить общим mock adapter contract |

## 6. Что требует расширения

1. `BrandPublicationPolicy`: brand default mode, platforms, approvals, rights, HIGH_RISK, rate limits.
2. `ProjectPublicationPolicy`: nullable overrides + `inheritsBrandPolicy`.
3. `Channel`: platform, transport, delivery mode overrides, autopublish policy, format set, environment policy, rate limits.
4. `ChannelContentVariant`: адаптированный контент, contentRisk, version, fingerprint, status, approval, schedule, remote identity, failure.
5. `DeliveryAdapter`: capabilities, draft/schedule/publish/status/update/unpublish, explicit unsupported operations.
6. `PlatformCapabilities`: versioned limits/recommendations/policy/unknown.
7. `ImageRightsManifest`: rights source of truth.
8. `Publication`: link to variant/channel/articleVersion, delivery mode/transport/adapter version, idempotency key.
9. `RemotePublication`: remote identity snapshot, separated from local Publication lifecycle.
10. `PublicationPolicyHistory`: before/after/source/rollback.
11. `Job`: channel delivery and policy snapshot, new job types.
12. Readiness: Channel Variant Readiness and validation profiles.
13. UI: channels, variants, preview, rights review, scheduling, publish, auto-publish, effective policy, history.
14. Preference event types and platform/format scope.
15. TestRun cleanup for new tables.

## 7. Какие дубли нельзя создавать

- Нельзя создавать `ChannelPublication`, `PlatformPublication` или второй publication lifecycle. Только `Publication` + relation.
- Нельзя создавать второй readiness-сервис. Расширяется существующий readiness framework.
- Нельзя создавать вторую Job-систему. Новые операции идут через `Job`.
- Нельзя создавать второй AuditLog/StatusHistory.
- Нельзя создавать вторую Preference Learning систему.
- Нельзя создавать второй ImageAsset registry.
- Нельзя создавать глобальный auto-publish toggle вместо channel policy.
- Нельзя создавать фиктивный DZEN API.
- Нельзя хранить platform limits как HARD_LIMIT без официального sourceUrl/verifiedAt.
- Нельзя делать `ArticleVersion` mutable под площадку.
- Нельзя смешивать canonical Article content и platform variant в одном поле.

## 8. Что уже защищено тестами

| Защита | Где |
|---|---|
| Article status transitions | `tests/statuses.test.ts` |
| Publication transition guard (`draft → pending_confirmation → ready_to_publish`, без прыжка в published) | `tests/statuses.test.ts` |
| Job transition guard | `tests/statuses.test.ts` |
| Article readiness (brief, SEO, images, Critic, TEST productionReady) | `tests/readiness.test.ts`, `tests/content-critic.test.ts` |
| Publication readiness (draft/preview/production/testRun) | `tests/readiness.test.ts` |
| Image production readiness (stock license, screenshot source, test placeholder) | `tests/readiness.test.ts` |
| WordPress publish/update confirmation phrase | `tests/cms.test.ts` |
| WordPress draft/publish/status adapter behavior | `tests/cms.test.ts` |
| CMS secret not echoed in error | `tests/cms.test.ts` |
| Job dedupe key for CMS | `tests/jobs.test.ts` |
| Publication input/confirmation schema | `tests/validation.test.ts` |
| Preference PRODUCTION approval confirmation | `tests/preference-learning.integration.test.ts` |
| Model routing PRODUCTION confirmation | `tests/model-routing.test.ts` |
| SYSTEM_SERVICE publisher without model | `tests/local-stabilization.test.ts`, `tests/model-routing.test.ts` |
| TestRun cleanup removes test data | `tests/preference-learning.integration.test.ts`, `tests/token-efficiency.integration.test.ts` |
| AuditLog does not contain full prompt | `tests/token-efficiency.integration.test.ts` |

Эти тесты являются regression baseline: мультиканальные изменения не должны ослаблять существующие publication guards.

## 9. Вывод

Текущий WordPress-контур уже содержит правильные строительные блоки: Publication lifecycle, readiness, Job, AuditLog, TestRun, expectedStatus/version, Model Routing, Preference Learning и Token Efficiency. Мультиканальность должна быть расширением этих сущностей, а не вторым publication-контуром.
