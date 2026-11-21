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

## 3. Phase 1 — Additive schema

Добавить:

- `BrandPublicationPolicy` (1:1 to existing BrandProfile per environment);
- `ProjectPublicationPolicy`;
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
2. Для каждого существующего BrandProfile создать BrandPublicationPolicy с безопасными defaults.
3. Для каждого Project создать ProjectPublicationPolicy с `inheritsBrandPolicy=true`; не копировать значения бренда.
4. Для каждого Channel создать ChannelDeliveryPolicy/overrides только если есть явные настройки; иначе null/inherit.
5. Записать PublicationPolicyHistory с источником и версией.
6. Проверить resolver: project без override наследует brand default, project с override не меняется при изменении brand.
7. Не включать AUTOMATIC.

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

## 9. Phase 7 — Preference/Token/Audit integration

- new preference event types;
- platform/format scope;
- ModelCallTrace/ContextManifest metadata;
- budgets by channel/format;
- Job snapshots;
- TestRun cleanup.

## 10. Phase 8 — STAGING/PRODUCTION policy

- TEST: MOCK only;
- STAGING: MOCK/EXPORT;
- PRODUCTION: MANUAL; AUTOMATIC disabled;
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
- project без override наследует Brand default;
- project с override не меняется при изменении Brand default;
- channel override не ослабляет system safety;
- variant links корректны;
- remote snapshots созданы;
- TEST mock не делает network;
- STAGING не публикует реально;
- PRODUCTION auto-publish off;
- TestRun cleanup удаляет новые test rows;
- AuditLog содержит migration actions.

## 15. Не делать в этой ветке

- не применять migration;
- не менять production data;
- не включать real VK/OK/DZEN;
- не добавлять secrets/MCP;
- не делать destructive rename/drop.
