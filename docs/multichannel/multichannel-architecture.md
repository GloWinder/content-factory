# Multichannel Architecture

Дата: 2026-11-21
Статус: proposed architecture, not implemented.
Prisma migration: not applied.
Real platform integrations: not connected.

## 1. Архитектурный инвариант

```text
ArticleVersion
  → ChannelContentVariant
    → Publication
      → DeliveryAdapter
        → RemotePublication
```

- `ArticleVersion` — immutable canonical source.
- `ChannelContentVariant` — platform/format adaptation.
- `Publication` — единственный факт доставки и её lifecycle.
- `DeliveryAdapter` — code-level transport contract.
- `RemotePublication` — snapshot remote identity/status.

Запрещено создавать второй publication lifecycle, второй readiness, второй Job queue, второй preference store или второй image registry.

## 2. Границы доменов

| Домен | Ответственность |
|---|---|
| Canonical content | Article, ArticleVersion, Brief, Source, Claim |
| Adaptation | ChannelContentVariant |
| Delivery | Publication, RemotePublication, DeliveryAdapter |
| Channel policy | Channel, ChannelDeliveryPolicy |
| Platform reference | PlatformCapabilities |
| Rights | ImageAsset, ImageRightsManifest |
| Execution | Job, JobLog |
| Audit | AuditLog, StatusHistory |
| Test isolation | TestRun |
| Learning | HumanPreferenceEvent, PreferenceProfile |
| Cost/context | ModelCallTrace, ContextManifest, TokenBudget |

## 3. ChannelContentVariant

### Роль

Хранит адаптированный материал для одной площадки и одного формата. Не является новой статьёй и не заменяет ArticleVersion. Содержит `contentRisk` (`STANDARD`/`SENSITIVE`/`HIGH_RISK`) для effective policy resolver.

### Инварианты

- принадлежит одному Project, Article, ArticleVersion, Channel;
- `articleVersionId` immutable;
- один и тот же ArticleVersion может иметь несколько variants;
- variant не изменяет ArticleVersion;
- variant не публикуется автоматически после adaptation;
- `inputFingerprint` фиксирует source + context + capabilities + prompt version;
- `adaptationVersion` позволяет воспроизвести адаптацию;
- при изменении ArticleVersion непубликованные variants становятся `OUTDATED`;
- опубликованные variants не переписываются.

### Статусы

```text
NOT_ADAPTED
  → ADAPTING
    → DRAFT
      → AWAITING_REVIEW
        → APPROVED
          → SCHEDULED
            → PUBLISHING
              → PUBLISHED

Любой рабочий статус → FAILED
APPROVED/SCHEDULED/DRAFT → OUTDATED при изменении ArticleVersion
PUBLISHED → UNPUBLISHED при поддерживаемом unpublish
```

`FAILED` хранит `failureCode` и `failureMessage`. `UNPUBLISHED` не удаляет remote history.

`ChannelContentVariant.remoteId`/`remoteUrl` — только latest cache для UI. Источник истины о remote identity — `RemotePublication`; variant-поля не должны становиться вторым remote registry.

### Формат и платформа

Один variant = одна platform + один format. Форматы:

- WORDPRESS: `ARTICLE`;
- DZEN: `ARTICLE`, `POST`;
- VK: `POST`, `ARTICLE`/`LINK_POST` только при capability;
- OK: `MEDIATOPIC`.

## 4. DeliveryAdapter

### Интерфейс

```ts
type DeliveryCapability =
  | "VALIDATE_CONFIGURATION"
  | "VALIDATE_VARIANT"
  | "BUILD_PREVIEW"
  | "CREATE_DRAFT"
  | "SCHEDULE"
  | "PUBLISH"
  | "GET_STATUS"
  | "UPDATE"
  | "UNPUBLISH";

interface DeliveryAdapter {
  platform: Platform;
  transport: Transport;
  version: string;
  capabilities: Set<DeliveryCapability>;

  validateConfiguration(): Promise<AdapterResult<void>>;
  validateVariant(variant: ChannelContentVariant): Promise<ValidationResult>;
  buildPreview(variant: ChannelContentVariant): Promise<PreviewResult>;
  createDraft(variant: ChannelContentVariant): Promise<RemoteResult>;
  schedule(variant: ChannelContentVariant, at: Date): Promise<RemoteResult>;
  publish(variant: ChannelContentVariant): Promise<RemoteResult>;
  getStatus(remoteId: string): Promise<RemoteResult>;
  update(variant: ChannelContentVariant, remoteId: string): Promise<RemoteResult>;
  unpublish?(remoteId: string): Promise<RemoteResult>;
}
```

Правила:

- adapter обязан объявить capability;
- вызов неподдерживаемой capability возвращает `UNSUPPORTED_CAPABILITY`;
- adapter не имитирует API, которого нет;
- `BROWSER_ASSISTED` не получает доступ к браузеру автоматически; это отдельный транспорт с human-in-the-loop;
- `EXPORT` возвращает файл/пакет, а не remoteId;
- `MOCK` не делает network calls;
- adapter version входит в Job snapshot и AuditLog.

### WordPress

- transports: `API`, `MOCK`;
- текущий `CmsAdapter`/`WordPressAdapter` переиспользуется как основа;
- `WordPressDeliveryAdapter` реализует новый контракт;
- старые `CmsAdapter` методы могут оставаться transitional wrappers.

### DZEN

- transports: `EXPORT`, `BROWSER_ASSISTED`, `MOCK`;
- официальный API не предполагается;
- `BROWSER_ASSISTED` требует human login/CAPTCHA и не запускается автоматически;
- `EXPORT` формирует пакет и инструкцию.

### VK

- transports: `API`, `EXPORT`, `MOCK`;
- API только если интеграция подтверждена и настроена;
- `ARTICLE`/`LINK_POST` — capability-gated, не обязательны;
- без API — export/manual.

### OK

- transports: `OFFICIAL_WIDGET_OR_API`, `EXPORT`, `MOCK`;
- `MEDIATOPIC`;
- официальный widget/API — только при подтверждённой возможности;
- иначе export/manual.

## 5. PlatformCapabilities

Версионированный справочник:

```text
platform
format
capability
value
valueType
kind = HARD_LIMIT | RECOMMENDED_RANGE | INTERNAL_POLICY | UNKNOWN
sourceUrl
verifiedAt
confidence
notes
```

Правила:

- `HARD_LIMIT` только при официальном sourceUrl и verifiedAt;
- без подтверждения `value = null`, `kind = UNKNOWN`;
- `INTERNAL_POLICY` — наше ограничение, не утверждение платформы;
- числа из эксперимента Qwen не используются;
- UI показывает unknown как unknown, не подставляет default.

## 6. ChannelDeliveryPolicy

Настройка отдельно по Channel и environment:

- platform;
- default format(s);
- allowed transports;
- delivery mode `DISABLED` / `MANUAL` / `ASSISTED` / `AUTOMATIC`;
- `autopublishEnabled`;
- schedule window;
- retry/rate limit policy;
- required validation profile;
- confirmation policy;
- version/testRunId.

Политика не является глобальным toggle. `AUTOMATIC` в PRODUCTION выключен по умолчанию.

## 6.1. Publication policy inheritance

Политика публикации разрешается по цепочке:

```text
System default
→ ProjectPublicationPolicy
→ Channel overrides
```

- nullable-поле = `INHERIT` от System default;
- System default не копируется в проект;
- явные настройки проекта не меняются при изменении System default;
- channel override не может ослабить system safety;
- resolver `resolveEffectivePublicationPolicy()` возвращает значение и источник каждого параметра;
- effective mode: `DISABLED` / `MANUAL` / `ASSISTED` / `AUTOMATIC`;
- policy version входит в Publication Job snapshot;
- изменение policy не меняет уже запущенный Job.

BrandProfile — паспорт бренда проекта; в Prisma `Project.brandProfile = BrandProfile?` и `BrandProfile.projectId @unique` (`prisma/schema.prisma`: `model Project`, `model BrandProfile`), то есть один проект имеет максимум один профиль. `BrandVersion[]` — история версий этого профиля, не набор брендов. Publication policy к бренду не привязывается. В интерфейсе допустимые подписи: «Бренд проекта» / «Паспорт бренда».

Принятые решения (Decision #1):

- владелец policy — администратор проекта; RBAC сейчас через `updatedBy/approvedBy/approvalReason/confirmation/approvedAt` + AuditLog;
- PRODUCTION AUTOMATIC требует exact confirmation phrase + записи подтверждения.

Принятые решения (Decision #6):

- внутренние лимиты как INTERNAL_POLICY: проект 10 публикаций/день, канал 3/день, минимальный интервал 60 минут — configurable defaults; UI показывает источник INTERNAL_POLICY.

Принятые решения (Decision #2):

- HIGH_RISK по умолчанию: AUTOMATIC запрещён, fact-check + STRICT + human approval; HIGH_RISK не понижается автоматически.

Подробно: [`publication-policy-inheritance.md`](publication-policy-inheritance.md).

## 7. Publication и RemotePublication

### Publication

Остаётся центральной сущностью факта доставки. Добавляются:

- `channelId`;
- `channelContentVariantId`;
- `articleVersionId`;
- `platform`, `format`;
- `transport`, `deliveryAdapter`, `deliveryAdapterVersion`;
- `deliveryMode` (`DISABLED`/`MANUAL`/`ASSISTED`/`AUTOMATIC`);
- `idempotencyKey`;
- `failureCode`, `failureMessage`;
- `attempt`, `maxAttempts`;
- `remotePublicationId`.

Существующие `externalId`, `externalUrl`, `remoteStatus` остаются transitional/legacy и постепенно заменяются `RemotePublication`.

### RemotePublication

1:1 snapshot внешней публикации:

- `publicationId`;
- `platform`;
- `remoteId`;
- `remoteUrl`;
- `remoteStatus`;
- `remoteVersion`;
- `lastSyncedAt`;
- `responseJson`;
- `rawStatusJson`;
- `deletedAt` (если remote удалён);
- `testRunId`.

`Publication.status` — локальный lifecycle. `RemotePublication.remoteStatus` — внешний snapshot. Их нельзя смешивать.

## 8. Adaptation flow

1. Пользователь выбирает ArticleVersion, Channel, format.
2. Создаётся `ChannelContentVariant` status `NOT_ADAPTED`.
3. Job `CHANNEL_ADAPTATION` собирает snapshot: ArticleVersion, Brand, Preference, Channel, Capabilities, images, constraints.
4. `WRITER_MODEL` taskType `CHANNEL_CONTENT_ADAPTATION` создаёт body/title/excerpt/CTA/hashtags/media manifest.
5. Variant status → `AWAITING_REVIEW`; автопубликация не запускается.
6. Проверки: fact-check, Critic (по профилю), brand compliance, platform constraints, image rights.
7. Variant readiness; human approval.
8. Только после approval допустимы schedule/publish.

## 9. Validation profiles

| Profile | Когда | Проверки |
|---|---|---|
| LIGHT | короткий пост, низкий риск | required fields, platform constraints, facts smoke, image rights |
| STANDARD | обычная статья/пост | fact-check + Critic/CONTENT_CRITIC + brand + constraints + rights |
| STRICT | медицина, финансы, юристы, внешние факты, auto-publish | полный fact-check, Critic, brand, constraints, rights, human approval |

`STRICT` — default для рискованных тем и auto-publish. Профиль хранится в variant/policy snapshot.

## 10. Readiness

Readiness возвращает checks с `key`, `ok`, `detail`, `blocking`, `productionOnly`, `source`.

Обязательные проверки:

- source ArticleVersion current;
- adaptation completed;
- facts preserved;
- platform constraints passed;
- required fields;
- images approved;
- image rights passed;
- preview generated;
- human approval if required;
- transport configured;
- environment policy;
- schedule valid;
- variant not OUTDATED.

При изменении ArticleVersion:

- unpublished variants → `OUTDATED`;
- published variants не меняются;
- Inbox item `CHANNEL_VARIANT_OUTDATED`;
- повторная адаптация создаёт новый variant или новую adaptationVersion, не перезаписывая approved.

## 11. Image rights

`ImageRightsManifest` — source of truth. `ImageAsset` — asset.

Правила:

- `UNKNOWN` блокирует auto-publish;
- `REJECTED` блокирует любую публикацию;
- `ATTRIBUTION_REQUIRED` добавляет attribution в manifest/preview/payload;
- watermark/logo detection — сигнал, не разрешение;
- clipboard paste создаёт ImageAsset + source declaration;
- base64 в HTML не хранится;
- исходный URL/license сохраняются.

## 12. Preview

### CONTENT VIEW

Markdown/structured content, editing, constraints, warnings.

### PLATFORM PREVIEW

Имитация карточки/статьи/поста:

- explicit label `DEMO / NOT OFFICIAL PREVIEW`;
- platform/format;
- title/body/images/CTA/hashtags;
- platform limits and warnings;
- readiness;
- diff from canonical ArticleVersion.

Pixel-perfect не обещается без официального preview.

## 13. Environments and publication modes

| Environment | Allowed transports | Allowed modes | Real publish |
|---|---|---|---|
| TEST | MOCK | MANUAL default (DISABLED/MANUAL/ASSISTED); AUTOMATIC только как mock simulation | forbidden |
| STAGING | MOCK, EXPORT | ASSISTED; DISABLED/MANUAL/ASSISTED | forbidden |
| PRODUCTION | real configured transport only | MANUAL by default; AUTOMATIC after explicit confirmation phrase + record | allowed |

Новый vertical slice (Decision #4): VK POST — первый вертикальный срез — transports MOCK/EXPORT, без VK API.

`AUTOMATIC` требует channel policy + readiness + rights + no blocking findings + budget + schedule + audit snapshot + confirmation policy.

## 14. Confirmations

Manual publish:

```text
PUBLISH CHANNEL VARIANT: <variantId>:<platform>
```

Enable AUTOMATIC:

```text
ENABLE PROJECT AUTO PUBLISH: <projectId>:<environment>
ENABLE CHANNEL AUTO PUBLISH: <channelId>:<platform>:<environment>
```

Disable AUTOMATIC logs only, immediately blocks new publish Jobs, and pauses waiting Jobs where safe. A running Job is not unsafely interrupted.

## 15. Job types and snapshot

```text
CHANNEL_ADAPTATION
CHANNEL_PREVIEW
CHANNEL_DRAFT_CREATION
CHANNEL_SCHEDULE
CHANNEL_PUBLISH
CHANNEL_STATUS_SYNC
CHANNEL_ANALYTICS_SYNC
```

Job snapshot:

- ArticleVersion id/version/hash;
- variant id/version/fingerprint;
- BrandVersion;
- PreferenceProfile version/hash;
- PlatformCapabilities versions;
- DeliveryAdapter name/version;
- Model Routing snapshot;
- ImageRightsManifest ids/statuses;
- ProjectPublicationPolicy version;
- Channel policy version;
- effective publication policy and source of each value;
- readiness snapshot;
- environment/testRunId;
- confirmation and schedule intent.

Изменение policy после старта Job не меняет уже сохранённый snapshot.

Idempotency: `dedupeKey` = job type + variant + platform + transport + schedule/publish intent. Retry only for transient errors; permanent errors stop.

## 15.1. Rate limits и schedule

До создания publish Job проверяются project/channel daily limits, minimum interval, allowed time window, scheduledAt, transport capabilities, уже запланированные Jobs и idempotency key. При лимите Job не создаётся, а в Operator Inbox появляется причина и следующий допустимый момент, если он известен. Platform rate limits не выдумываются.

## 15.2. Policy history и rollback

Каждое изменение policy сохраняет before/after, effective diff, actor, project/channel, environment, reason, confirmation, timestamp и version. Rollback создаёт новую версию, не удаляет историю, не меняет завершённые публикации и выполняющиеся Jobs. Отключение AUTOMATIC всегда доступно.

## 16. Model Routing

- `CHANNEL_CONTENT_ADAPTATION` → `WRITER_MODEL`;
- `FACT_CHECK` → `EDITOR_MODEL`;
- `CONTENT_CRITIC` → `CRITIC_MODEL`;
- brand compliance — existing editor/policy check or deterministic rules; no new model role;
- platform constraints and image rights — deterministic code, not LLM;
- publisher remains `SYSTEM_SERVICE`, `modelRequired=false`.

`PUBLICATION_METADATA_PREPARATION` remains `WRITER_MODEL` only for missing metadata, not for delivery.

Next-phase proposal: `PLATFORM_TREND_RESEARCH` → `RESEARCH_MODEL`. It is not added to current task types in this architecture phase; sources must be verified before implementation.

## 17. Preference Learning

Event types:

```text
CHANNEL_VARIANT_SELECTED
CHANNEL_VARIANT_REJECTED
CHANNEL_VARIANT_EDITED
CHANNEL_VARIANT_APPROVED
CHANNEL_VARIANT_PUBLISHED
CHANNEL_FORMAT_SELECTED
CHANNEL_TITLE_SELECTED
CHANNEL_CTA_SELECTED
CHANNEL_IMAGE_SELECTED
```

Profile scope may include platform, format, audience, articleType, taskType. Existing approval flow remains. No auto-apply.

## 18. Token Efficiency

Every adaptation call records ModelCallTrace/ContextManifest with:

- taskType `CHANNEL_CONTENT_ADAPTATION`;
- platform/format/variant metadata;
- static prefix and dynamic context hashes;
- input/output/reasoning/cached tokens;
- latency, list/provider cost, retries;
- quality/validation outcome.

Budgets can be channel/format scoped. No optimization auto-apply.

## 19. AI detector

No blocking detector. Optional future `externalAiDetectorResult` is informational only, not authorship proof, not readiness input, no automatic rewrite. No external integration now.

## 20. Platform trends

Next phase `PLATFORM_TREND_RESEARCH`: Wordstat, SERP, VK/DZEN/OK signals, seasonal calendar, historical performance. No fake APIs now.

## 21. Security boundaries

- no real accounts/secrets in this phase;
- adapters never read `.env` directly; configuration resolution is centralized;
- publisher has no browser/shell/CMS API;
- browser-assisted flow is human-in-the-loop, never headless auto-login;
- mock adapters have no network;
- rights `UNKNOWN`/`REJECTED` block auto-publish;
- TEST cannot use real transport;
- PRODUCTION auto-publish disabled by default;
- all mutations delete/update with expectedStatus/version and AuditLog;
- TestRun cleanup includes new tables.

## 22. Non-goals

- no second publication system;
- no real VK/OK/DZEN integration;
- no fake DZEN API;
- no global auto-publish;
- no new MCP;
- no new secrets;
- no new image providers;
- no full production UI in this phase;
- no Prisma migration in this phase.
