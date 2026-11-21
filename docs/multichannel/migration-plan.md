# Multichannel Migration Plan

Дата: 2026-11-21
Статус: proposed plan.
Migration applied: **no**.
Production data changed: **no**.

## 1. Принципы

- только additive changes;
- Publication остаётся центральной сущностью;
- WordPress flow продолжает работать;
- новые таблицы project-scoped и testRun-scoped;
- destructive rename/drop откладываются;
- backfill выполняется отдельным job с dry-run;
- production auto-publish не включается миграцией.

## 2. Phase 0 — Architecture freeze

- утвердить `ChannelContentVariant`, `RemotePublication`, `DeliveryAdapter`, `ChannelDeliveryPolicy`, `PlatformCapabilities`, `ImageRightsManifest`;
- подтвердить platform unknowns;
- подтвердить UX и validation profiles;
- не менять Prisma.
- текущая связь в `prisma/schema.prisma`: `Project.brandProfile = BrandProfile?`, `BrandProfile.projectId @unique`; `BrandVersion[]` — история версий одного профиля;
- будущий migration path (только при подтверждённом сценарии «один бренд → несколько проектов»): `Brand` → `BrandVersion` → `BrandPublicationPolicy` → `Projects`; сейчас Project = одна рабочая область бренда, BrandProfile = паспорт бренда, общая Brand entity не создаётся, publication policy живёт в `ProjectPublicationPolicy`.

## 3. Phase 1 — Additive schema

Добавить:

- `ProjectPublicationPolicy` (общие настройки проекта; nullable = INHERIT от System default; ownership-поля `updatedBy/approvedBy/approvalReason/confirmation/approvedAt` — Decision #1);
- `ChannelDeliveryPolicy` + Channel policy overrides;
- `ChannelContentVariant` + `contentRisk`;
- `PlatformCapability`;
- `ImageRightsManifest`;
- `RemotePublication`;
- `PublicationPolicyHistory`;
- поля Publication: `channelId`, `channelContentVariantId`, `articleVersionId`, `platform`, `format`, `transport`, `deliveryAdapter`, `deliveryAdapterVersion`, `deliveryMode`, `idempotencyKey`, `failureCode`, `failureMessage`, `remotePublicationId`;
- `Job` delivery/policy snapshot fields.

Не удалять:

- `Publication.provider`, `channel`, `externalId`, `externalUrl`, `remoteStatus`, `responseJson`;
- `Channel.platform` (строковый, можно использовать как legacy/base).

Индексы:

- variant unique `(articleVersionId, channelId, platform, format)`;
- variant index `(projectId, status)`, `(channelId, status)`, `(articleId)`, `(testRunId)`;
- publication unique idempotency `(projectId, idempotencyKey)` where non-null (implementation-specific);
- remote unique `(platform, remoteId)` per project;
- rights manifest index `(imageAssetId, version)`, `(projectId, rightsStatus)`;
- capability unique `(platform, format, capability, version)`.

## 4. Phase 2 — Backfill WordPress

Dry-run:

1. Для каждой существующей Publication найти ArticleVersion:
   - если publication хранит articleVersionId — использовать;
   - иначе взять последнюю ArticleVersion на момент publication.publishedAt/createdAt;
   - если версий нет — создать legacy snapshot variant со статусом `PUBLISHED`/`FAILED` по publication.status.
2. Создать `ChannelContentVariant` platform `WORDPRESS`, format `ARTICLE`, status mapping:
   - publication published → `PUBLISHED`;
   - scheduled → `SCHEDULED`;
   - failed → `FAILED`;
   - остальные → `DRAFT`.
3. Создать/найти Channel platform `WORDPRESS`.
4. Привязать Publication к variant/channel/articleVersion.
5. Создать `RemotePublication` из externalId/externalUrl/remoteStatus.
6. Записать AuditLog `migration.multichannel.backfill`.
7. Повторить dry-run и сравнить counts.

Backfill не должен менять ArticleVersion и содержимое статьи.

## 4.1 Phase 2.5 — Policy backfill

1. Создать system default policy (in code/seeds, not per project copy).
2. Для каждого Project создать ProjectPublicationPolicy: поля = null (INHERIT от System default); не копировать System default физически.
3. Для каждого Channel создать ChannelDeliveryPolicy/overrides только если есть явные настройки; иначе null/inherit.
4. Записать PublicationPolicyHistory с источником и версией.
5. Проверить resolver: project без настроек наследует System default; project с настройкой не меняется при изменении System default.
6. Не включать AUTOMATIC.

## 5. Phase 3 — Adapter abstraction

- ввести `DeliveryAdapter` interface;
- обернуть `WordPressAdapter` в `WordPressDeliveryAdapter`;
- сохранить transitional `CmsAdapter` wrapper;
- добавить capability registry;
- `getCmsAdapter` заменить на `getDeliveryAdapter` с backward-compatible WordPress path;
- mock adapters для VK/DZEN/OK в TEST.

Старый WordPress flow должен продолжать работать до полного переключения.

## 6. Phase 4 — Variant workflow

- создание variant;
- Job `CHANNEL_ADAPTATION`;
- `CHANNEL_CONTENT_ADAPTATION` taskType;
- validation profiles;
- variant readiness;
- UI variants/preview/rights;
- OUTDATED propagation;
- Inbox items.

## 7. Phase 5 — Image rights and clipboard

- ImageRightsManifest;
- clipboard upload;
- source declaration;
- rights review UI;
- auto-attribution;
- readiness block for UNKNOWN/REJECTED;
- AuditLog.

## 8. Phase 6 — Mock multi-platform

- mock WordPress/VK/DZEN/OK;
- TestRun storage;
- `mock://` URLs;
- transient/permanent/rate-limit modes;
- status sync;
- retry/idempotency tests.

### 8.1 Phase 6.1 — VK POST first vertical slice (Decision #4)

- VK channels → VK transport: MOCK, EXPORT (VK API не подключен);
- VK formats: [POST];
- VK mode default: ASSISTED (MOCK/EXPORT; AUTOMATIC только как mock simulation);
- VK PlatformCapability: UNKNOWN для VK API scopes и numeric limits (по правилам, без sourceUrl/verifiedAt);
- VK internal limits (INTERNAL_POLICY): maxPublicationsPerChannelPerDay=3, minimumIntervalMinutes=60;
- VK HIGH_RISK rules: AUTOMATIC forbidden; STRICT + fact-check + human approval (Decision #2);
- MOCK adapter: success/transient/permanent/rate_limit modes; `mock://` remoteId; no network calls;
- EXPORT service: пакет + инструкция.

## 9. Phase 7 — Preference/Token/Audit integration

- new preference event types;
- platform/format scope;
- ModelCallTrace/ContextManifest metadata;
- budgets by channel/format;
- Job snapshots;
- TestRun cleanup.

## 10. Phase 8 — STAGING/PRODUCTION policy (Decisions #1, #2, #3, #6)

- TEST: MOCK only (mode MANUAL default; DISABLED/MANUAL/ASSISTED; AUTOMATIC mock-only);
- STAGING: MOCK/EXPORT (mode ASSISTED; real publish forbidden);
- PRODUCTION: MANUAL by default; AUTOMATIC только после exact confirmation phrase + записи;
- HIGH_RISK: AUTOMATIC запрещён по умолчанию; STRICT + fact-check + human approval;
- internal limits defaults: project 10/day, channel 3/day, minimum interval 60 min;
- per-channel policy;
- confirmations;
- audit snapshots.

## 11. Rollback

- schema changes additive; rollback = disable feature flag + stop using new tables;
- Publication legacy fields remain;
- WordPress adapter path remains;
- no destructive migration;
- if backfill fails, delete only migration-created rows by `migrationRunId`/testRunId and restore Publication legacy fields.

## 12. TestRun cleanup

Добавить в `cleanupTestRunData`:

- ChannelContentVariant;
- ImageRightsManifest;
- RemotePublication;
- ChannelDeliveryPolicy (test-scoped);
- channel jobs/audit if testRun-scoped.

PlatformCapability global records не удаляются.

## 13. Feature flags

- `multichannel.enabled`;
- `multichannel.adaptation.enabled`;
- `multichannel.preview.enabled`;
- `multichannel.rights.enabled`;
- `multichannel.mock.enabled`;
- per-channel `deliveryMode`.

Feature flags не заменяют permissions/readiness.

## 14. Migration acceptance

- WordPress existing publications сохранены;
- backfill counts совпадают;
- project без настроек наследует System default;
- project с настройкой не меняется при изменении System default;
- channel override не ослабляет system safety;
- variant links корректны;
- remote snapshots созданы;
- TEST mock не делает network;
- STAGING не публикует реально;
- PRODUCTION auto-publish off;
- PRODUCTION AUTOMATIC — только после exact confirmation phrase + записи (Decision #1, #3);
- project policy ownership recorded (Decision #1);
- HIGH_RISK — AUTOMATIC запрещён изменениями migration (Decision #2);
- internal limits enforced as INTERNAL_POLICY (Decision #6);
- TestRun cleanup удаляет новые test rows;
- AuditLog содержит migration actions.

## 15. Не делать в этой ветке

- не применять migration;
- не менять production data;
- не включать real VK/OK/DZEN;
- не добавлять secrets/MCP;
- не делать destructive rename/drop.
