# VK POST — Mock Vertical Slice Implementation Plan

Дата: 2026-11-21
Статус: implementation plan, not implemented.
Scope: VK POST first vertical slice (Decision #4). Production code is NOT part of this plan.

## 1. Цель

Первый вертикальный срез VK: канал с `platform = VK` → `ChannelContentVariant` (format `POST`) → MOCK → EXPORT.

Целевая цепочка для среза:

```text
ArticleVersion
→ ChannelContentVariant (VK, POST)
→ PlatformPreview (mock)
→ ImageRightsManifest
→ Effective Publication Policy
→ Mock VK DeliveryAdapter
→ Export package
→ Publication (local record)
→ Status Sync
→ AuditLog
```

Без VK API. Mode default = ASSISTED (MOCK/EXPORT; AUTOMATIC только как mock simulation).

## 2. Границы среза

### In scope

- New tables: `ChannelContentVariant`, `PlatformCapability`, `ImageRightsManifest`, `RemotePublication`, `PublicationPolicyHistory`, `BrandPublicationPolicy`, `ProjectPublicationPolicy`, `ChannelDeliveryPolicy`;
- Patches: `Publication`, `Channel`, `Job`, `ImageAsset`, `BrandProfile` relation;
- VK seed rows: `PlatformCapability` (UNKNOWN, per rules);
- Services: policy resolver, adaptation service, validation profiles, readiness service, VK MOCK adapter, EXPORT service, policy-history service;
- Jobs: `CHANNEL_ADAPTATION`, `CHANNEL_PREVIEW`, `CHANNEL_DRAFT_CREATION`, `CHANNEL_PUBLISH`, `CHANNEL_STATUS_SYNC`;
- API routes (authenticated): channels policy, variants, preview, export, effective policy;
- Web pages: channels, channel policy, variants, platform preview, export, channel policy tabs;
- Tests: MC-34..MC-37 + slice-specific tests; TestRun cleanup extension;
- Verification: typecheck/lint/test/build (docs-only baseline expected unchanged).

### Out of scope

- VK API transport; VK Widget; VK analytics;
- OK / DZEN / Одноклассники / WordPressDeliveryAdapter rewrite;
- Real publishing; VK rate limits — stays UNKNOWN, internal policy starts;
- Migration applied (doc only); production code changes; RBAC (later stage).

## 3. Prisma diff (exact)

Base: [`prisma-proposal.prisma`](prisma-proposal.prisma). New models are additive; existing models receive additive patches only.

### 3.1 New models

1. `BrandPublicationPolicy` — из [`prisma-proposal.prisma`](prisma-proposal.prisma), + `approvedBy`, `approvalReason`, `confirmation`, `approvedAt` (Decision #1).
2. `ProjectPublicationPolicy` — из proposal.
3. `ChannelDeliveryPolicy` — из proposal; VK slice: `allowedFormats = ["POST"]`, `allowedTransports = ["MOCK","EXPORT"]`, `deliveryMode` default `ASSISTED`, `requireHumanApproval` default `true` (Decision #3/4).
4. `ChannelContentVariant` — из proposal; status lifecycle `NOT_ADAPTED → ADAPTING → DRAFT → AWAITING_REVIEW → APPROVED → SCHEDULED → PUBLISHING → PUBLISHED` (`FAILED`, `OUTDATED`, `UNPUBLISHED`).
5. `PlatformCapability` — из proposal; VK rows: `kind = UNKNOWN`, `value = null`, `sourceUrl = null` (rules: no official source).
6. `ImageRightsManifest` — из proposal.
7. `RemotePublication` — из proposal (remoteId `vk_mock_...`).
8. `PublicationPolicyHistory` — из proposal (scopeType SYSTEM | BRAND | PROJECT | CHANNEL, version, before/after/effectiveDiffJson/actor/reason/confirmation).

### 3.2 Patches to existing models

- `Publication`: `channelId`, `channelContentVariantId`, `articleVersionId`, `platform`, `format`, `transport`, `deliveryAdapter`, `deliveryAdapterVersion`, `deliveryMode`, `idempotencyKey`, `failureCode`, `failureMessage`, `remotePublicationId`, indexes `[channelId, status]`, `[channelContentVariantId]`, `[projectId, idempotencyKey]`; keep `provider`, `externalId`, `externalUrl`, `remoteStatus`, `responseJson` (transitional).
- `Channel`: `platformKey` (`VK`), relation `publicationPolicies ChannelDeliveryPolicy[]`; keep legacy fields.
- `Job`: `variantId`, `channelId`, `brandPolicyVersion`, `projectPolicyVersion`, `channelPolicyVersion`, `effectivePolicySnapshotJson`, `deliverySnapshotJson`, `contentRisk`, `confirmationSnapshotJson`, `scheduleSnapshotJson`; indexes `[variantId]`, `[channelId, status]`.
- `ImageAsset`: relation `rightsManifests ImageRightsManifest[]`.
- `BrandProfile`: relation `publicationPolicies BrandPublicationPolicy[]`.
- `Project`: relation `publicationPolicy ProjectPublicationPolicy?`.
- TestRun cleanup: deleteMany by `testRunId`: `ChannelContentVariant`, `ImageRightsManifest`, `RemotePublication`, `BrandPublicationPolicy` (test-scoped), `ProjectPublicationPolicy` (test-scoped), `PublicationPolicyHistory` (test-scoped). Global `PlatformCapability` (VK) not deleted without testRunId (per MC-32/SEC rule).

### 3.3 Migrations (2)

- `20261121_0000_add_multichannel_schema.prisma` — additive new tables + additive patches.
- `20261121_0001_vk_capabilities_seed.prisma` — data: VK PlatformCapability rows (UNKNOWN). No migration applied in this branch; doc only.

Naming: `prisma migrate dev` style — check existing `prisma/migrations` folder convention before finalizing.

## 4. Services (`src/lib/publication/*`)

| File | Responsibility |
|---|---|
| `policy-resolver.ts` | `resolveEffectivePublicationPolicy()` — System → Brand → Project → Channel; sources; safety restrictions; VK slice defaults; internal limits (INTERNAL_POLICY). |
| `adaptation-service.ts` | `CHANNEL_CONTENT_ADAPTATION` (taskType, role `WRITER_MODEL`): builds variant `title/body/excerpt/cta/hashtagsJson/mediaManifestJson`, fact preservation, no fact additions; sets variant `AWAITING_REVIEW`. |
| `validation-profile.ts` | LIGHT/STANDARD/STRICT checks: platform constraints (STRUCTURAL_VK_POST from PlatformCapability UNKNOWN — pass-through for structural), brand compliance, facts smoke, image rights, required fields. |
| `readiness-service.ts` | Variant readiness checks (variant not OUTDATED, adaptation done, rights passed, preview generated, human approval per policy). |
| `platform-capabilities-service.ts` | Lookup `PlatformCapability` by platform/format/capability, versioned. |
| `vk-mock-adapter.ts` | Mock VK `DeliveryAdapter`: `validateConfiguration`, `validateVariant`, `buildPreview`, `createDraft`, `publish`, `getStatus`, `update`; mock modes: success/transient/permanent/rate_limit; remoteId `vk_mock_<runId>_<seq>`; no network. |
| `export-service.ts` | EXPORT package: `vk-export-<yyyymmdd>-<slug>/` with `variant.json`, `article.md`, `README.md`; returns package path as remote artifact. |
| `policy-history-service.ts` | Writes `PublicationPolicyHistory` on every policy change; rollback helper. |
| `rollback-protocol.ts` | Safe rollback for publication policy (Decision #5) — see §12. |

Services use existing infra: `authorizeApiRequest`-style checks where needed, `prisma`, `logger`, `recordAudit`, `TestRun` context, `Job` + `JobLog` persistence pattern.

## 5. Jobs (`src/lib/publication/jobs/*`)

New job types: `CHANNEL_ADAPTATION`, `CHANNEL_PREVIEW`, `CHANNEL_DRAFT_CREATION`, `CHANNEL_PUBLISH`, `CHANNEL_STATUS_SYNC`.

Job snapshot (immutable after start):

```json
{
  "variantId": "…",
  "channelId": "…",
  "brandPolicyVersion": 1,
  "projectPolicyVersion": 1,
  "channelPolicyVersion": 1,
  "effectivePolicySnapshot": { …resolveEffectivePublicationPolicy() result… },
  "deliverySnapshot": { adapter, transport, version, capabilities, remoteId(later) },
  "readiness": { …checks… },
  "confirmation": { required: true },
  "schedule": { scheduledAt, intent },
  "jobType": "CHANNEL_PUBLISH"
}
```

Job types list update — decision: add the 5 types to `JOB_TYPES` in [`src/lib/job-types.ts`](../src/lib/job-types.ts) later.

Retry: transient error → retry with backoff; permanent → stop, variant → FAILED; rate_limit → retry after window or Operator Inbox item.

Idempotency: `Publication.idempotencyKey = jobType + variant + platform + transport + intent`; duplicate → no-op.

## 6. API routes (authenticated via `authorizeApiRequest`)

- `GET /api/multichannel/channels` — list VK channels (project-scoped).
- `POST /api/multichannel/channels/[channelId]/policy` — update `ChannelDeliveryPolicy` with `expectedStatus/version` guard; AuditLog.
- `GET /api/multichannel/channels/[channelId]/policy` — read.
- `POST /api/multichannel/variants/[channelId]/adapt` — start `CHANNEL_ADAPTATION`.
- `GET /api/multichannel/variants` — list variants (channel/project filter).
- `GET /api/multichannel/variants/[variantId]` — read variant + readiness + policy sources.
- `POST /api/multichannel/variants/[variantId]/preview` — `CHANNEL_PREVIEW` (mock).
- `POST /api/multichannel/variants/[variantId]/export` — EXPORT package.
- `GET /api/multichannel/effective-policy?channelId=&platform=` — resolver preview with sources.

All — zod validation, `expectedStatus`/`version` stale guards (`status-guard.ts`), AuditLog records.

## 7. Web UX (server-first, Next.js App Router)

Pages:

- `src/app/multichannel/channels/page.tsx` — channels table (platform, status, mode).
- `src/app/multichannel/channels/[channelId]/page.tsx` — overview + variants list.
- `src/app/multichannel/channels/[channelId]/policy/page.tsx` — ChannelDeliveryPolicy form + Effective Policy.
- `src/app/multichannel/channels/[channelId]/variants/[variantId]/page.tsx` — variant + readiness + policy sources.
- `src/app/multichannel/channels/[channelId]/preview/[variantId]/page.tsx` — PlatformPreviewCard.
- `src/app/multichannel/channels/[channelId]/export/[variantId]/page.tsx` — ExportPanel.

Components: `ChannelsTable`, `ChannelPolicyForm`, `VariantReadinessList`, `PlatformPreviewCard`, `ExportPanel`.

## 8. Mock VK adapter + EXPORT format

Mock (no network, `mock://` or `vk_mock_*` ids):

- `validateConfiguration` — transport in allowedTransports (MOCK, EXPORT).
- `validateVariant` — POST format, body length structural.
- `buildPreview` — platform label `VK (demo preview)`.
- `createDraft` — returns `vk_mock_draft_<seq>`, status `draft`.
- `publish` — mock modes: success → status `published`; transient → error class transient (retry); permanent → `failed`; rate_limit → error class rate_limit.
- `getStatus` — mock status table.

Export package (`EXPORT`):

```
vk-export-<yyyymmdd>-<slug>/
├── README.md          # инструкция, формат публикации, constraints
├── variant.json       # полный ChannelContentVariant
├── article.md         # канонический markdown
└── metadata.json      # brand, rights, policy sources, safety rules
```

## 9. Tests

New (slice-focused), plus MC-26..MC-33 extensions:

- `tests/publication/vk-vertical-slice.test.ts` — VK channel→variant creation, readiness, effective policy sources, VK mode defaults (ASSISTED), internal limits (INTERNAL_POLICY).
- `tests/publication/policy-resolver.test.ts` — brand → project → channel precedence, nullable overrides, VK slice defaults, HIGH_RISK (MC-35), safety restrictions.
- `tests/publication/vk-mock-adapter.test.ts` — capabilities UNSUPPORTED_CAPABILITY, success/transient/permanent/rate_limit (MC-23), idempotency (MC-25), status sync (MC-22).
- `tests/publication/vk-export.test.ts` — package files, rights manifest in metadata, safety label.
- `tests/publication/test-run-cleanup.test.ts` — MC-32 extension (new tables cleanup, VK global capabilities remain).
- Security: SEC-13 (PRODUCTION AUTOMATIC confirmation, wrong phrase rejected, AuditLog record), SEC-14 (ownership/safety cannot be weakened).

## 10. Rollback

§12 below.

## 11. TestRun cleanup

`cleanupTestRunData` — add deleteMany: `channelContentVariants`, `imageRightsManifests`, `remotePublications`, `brandPublicationPolicies` (testRunId non-null), `projectPublicationPolicies` (testRunId non-null), `publicationPolicyHistories` (testRunId non-null), `channelDeliveryPolicies` (testRunId non-null).

## 12. Rollback protocol (Decision #5)

Rollback restores only `PublicationPolicyHistory.version` for the affected scope:

1. New policy version written (never mutate history).
2. Recompute effective policy.
3. Block new publish Jobs incompatible with restored policy.
4. Find pending/scheduled Jobs conflicting with restored policy → Operator Inbox items.
5. Propose PAUSE or REAPPROVAL to operator.

## 13. Changed files

```text
docs/multichannel/vk-mock-vertical-slice-plan.md          (new)
prisma/schema.prisma                                      (additive patch)
src/lib/publication/policy-resolver.ts                    (new)
src/lib/publication/adaptation-service.ts                 (new)
src/lib/publication/validation-profile.ts                 (new)
src/lib/publication/readiness-service.ts                  (new)
src/lib/publication/platform-capabilities-service.ts      (new)
src/lib/publication/vk-mock-adapter.ts                    (new)
src/lib/publication/export-service.ts                     (new)
src/lib/publication/policy-history-service.ts             (new)
src/lib/publication/rollback-protocol.ts                  (new)
src/lib/publication/jobs/channel-adaptation.ts            (new)
src/lib/publication/jobs/channel-preview.ts               (new)
src/lib/publication/jobs/channel-publish.ts               (new)
src/lib/publication/jobs/channel-status-sync.ts           (new)
src/lib/test-run-service.ts                               (cleanup extension)
src/lib/job-types.ts                                      (later stage)
src/app/api/multichannel/channels/policy/route.ts         (new)
src/app/api/multichannel/channels/[channelId]/policy/route.ts (new)
src/app/api/multichannel/variants/route.ts                (new)
src/app/api/multichannel/variants/[variantId]/route.ts    (new)
src/app/api/multichannel/variants/[variantId]/preview/route.ts (new)
src/app/api/multichannel/variants/[variantId]/export/route.ts (new)
src/app/api/multichannel/effective-policy/route.ts        (new)
src/app/multichannel/channels/page.tsx                    (new)
src/app/multichannel/channels/[channelId]/page.tsx        (new)
src/app/multichannel/channels/[channelId]/policy/page.tsx (new)
src/app/multichannel/channels/[channelId]/variants/[variantId]/page.tsx (new)
src/app/multichannel/channels/[channelId]/preview/[variantId]/page.tsx (new)
src/app/multichannel/channels/[channelId]/export/[variantId]/page.tsx (new)
tests/publication/vk-vertical-slice.test.ts               (new)
tests/publication/policy-resolver.test.ts                 (new)
tests/publication/vk-mock-adapter.test.ts                 (new)
tests/publication/vk-export.test.ts                       (new)
tests/publication/test-run-cleanup.test.ts                (new)
```

## 14. Stages (sequential)

1. **Prisma diff** — additive schema patch (TDD: migration files; apply none in branch).
2. **Services** — policy-resolver, adaptation-service, validation-profile, readiness-service, capabilities service.
3. **VK MOCK adapter + EXPORT service** — adapter contract + package builder.
4. **Jobs** — CHANNEL_ADAPTATION, CHANNEL_PREVIEW, CHANNEL_DRAFT_CREATION, CHANNEL_PUBLISH, CHANNEL_STATUS_SYNC + snapshots.
5. **API routes** — authenticated routes with zod + stale guards + AuditLog.
6. **Web pages/components** — channels, policy, variants, preview, export.
7. **Tests** — slice tests + MC-26..MC-33/SEC-13/SEC-14 extensions; cleanup update; verify: typecheck, lint, test, build.
8. **Rollback** — rollback-protocol + history service.

≈8 этапов (в среднем ~3-5 дней на одного разработчика, в зависимости от тестового прогона).

## 15. Open questions for review (deferred)

- VK export package format details (§8 принята упрощённо — exact file list TBD).
- VK rate limit numeric — UNKNOWN, internal policy starts at 3/day.
- Channels with `type=WORDPRESS` renamed to platform `VK` for VK slice (or separate type).
