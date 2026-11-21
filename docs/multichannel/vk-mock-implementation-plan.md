# VK POST — Mock Vertical Slice: Implementation Plan

Дата: 2026-11-22
Ветка: `feature/vk-mock-vertical-slice`
Базовый коммит: `af565c7` (merge multichannel architecture)
Статус: план реализации первого вертикального среза VK POST (MOCK/EXPORT).

> Этот документ уточняет и сужает `vk-mock-vertical-slice-plan.md` (уровень архитектуры).
> Реализация следует ТЗ среза, а не переносит proposal механически. Реальные VK API/OAuth/публикации
> **запрещены**. Сетевых вызовов — 0. Реальных публикаций — 0.

## 1. Целевая цепочка среза

```text
ArticleVersion
→ ChannelContentVariant (platform=VK, format=POST)
→ PlatformPreview (имитация)
→ ImageRightsManifest
→ Effective Publication Policy (System → Project → Channel)
→ VK Mock DeliveryAdapter (0 network)
→ Export package (Markdown + manifests + attribution)
→ Publication (локальная запись доставки)
→ Status Sync (mock)
→ AuditLog
```

## 2. Границы

In scope: только VK + формат POST; transport MOCK и EXPORT; локальный web UI; TEST/STAGING safety;
project policy; channel override; image rights; preview; publication history; AuditLog; TestRun cleanup.

Out of scope (не реализуется): VK API, OAuth, реальные access tokens, реальные публикации, Дзен, ОК,
browser-assisted publishing, авто production publishing, background scheduler production loop,
trend research, поиск изображений, генерация изображений, AI detector, новые MCP, tunnel, mobile,
общая Brand entity, BrandPublicationPolicy, remote reconciliation (publication attempt entity — не нужен).

## 3. Модели данных (минимальные, additive-only)

### 3.1 ChannelContentVariant (новая)
Поля: id, projectId, articleId, articleVersionId, channelId, platform(="VK"), format(="POST"),
title, body, excerpt, cta, hashtagsJson, mediaManifestJson, inputFingerprint, adaptationVersion,
status, approvedAt, approvedBy, scheduledAt, publishedAt, remoteId, remoteUrl, failureCode,
failureMessage, version, testRunId, createdAt, updatedAt.

- `@@unique([channelId, articleVersionId, platform, format])` — один вариант на (канал, версию, формат).
- Статусы: `DRAFT, AWAITING_REVIEW, APPROVED, EXPORTED, PUBLISHING, PUBLISHED, FAILED, OUTDATED`.
  `NOT_ADAPTED` не хранится (если записи нет — варианта нет). `EXPORTED` добавлен явно и отделён от `PUBLISHED`.
- `expectedStatus/version` — optimistic concurrency для mutations.

### 3.2 ProjectPublicationPolicy (новая)
Одна политика на (projectId, environment): `@@unique([projectId, environment])`.
Поля: id, projectId, environment, defaultMode, autopublishAllowed, requireHumanApproval,
requiredReviewProfile, requireFactCheck, requireContentCritic, requireImageRights,
blockUnknownImageRights, blockHighRiskContent, maxPublicationsPerDay, maxPublicationsPerChannelPerDay,
allowedTimeWindowsJson, minimumIntervalMinutes, version, updatedBy, testRunId, createdAt, updatedAt.

Defaults (источник = SYSTEM / INTERNAL_POLICY; не «platform limits»):
defaultMode=MANUAL, autopublishAllowed=false, requireHumanApproval=true, requireImageRights=true,
blockUnknownImageRights=true, blockHighRiskContent=true, maxPublicationsPerDay=10,
maxPublicationsPerChannelPerDay=3, minimumIntervalMinutes=60.

### 3.3 Channel overrides (nullable на Channel)
Добавляются nullable поля на существующую модель `Channel` (null = INHERIT):
publicationModeOverride, autopublishAllowedOverride, requireHumanApprovalOverride,
reviewProfileOverride, requireFactCheckOverride, requireContentCriticOverride,
requireImageRightsOverride, maxPublicationsPerDayOverride, allowedTimeWindowsOverrideJson,
minimumIntervalMinutesOverride, policyVersion.

### 3.4 ImageRightsManifest (новая)
Поля: id, imageAssetId (unique — одна текущая запись на изображение), sourceUrl, originalSourceUrl,
sourceType, author, license, licenseUrl, commercialUseAllowed, derivativesAllowed, attributionRequired,
attributionText, watermarkDetected, logoDetected, personalDataRisk, rightsStatus, checkedAt, checkedBy,
notes, version, testRunId, createdAt, updatedAt.
rightsStatus: `ALLOWED, ATTRIBUTION_REQUIRED, REVIEW_REQUIRED, REJECTED, UNKNOWN`.

### 3.5 Publication (расширение, НЕ новая сущность)
Существующая `Publication` уже хранит remoteId (`externalId`), remoteUrl (`externalUrl`), timestamps,
ошибку (`responseJson`), status. Добавляем минимально: channelId, channelContentVariantId,
articleVersionId, platform, format, transport ("MOCK"|"EXPORT"), deliveryAdapter, deliveryAdapterVersion,
idempotencyKey, requestFingerprint, failureCode, failureMessage.
`RemotePublication`/`PublicationAttempt` НЕ создаются (дублировали бы Publication). Attempt/reconciliation
добавляемо позже за счёт status-машины варианта + transport/remoteId/idempotencyKey/requestFingerprint.

### 3.6 Job (расширение)
Добавляются `variantId`, `channelId`, `snapshotJson` (immutable snapshot: ArticleVersion,
ChannelContentVariant, ProjectPublicationPolicy, channel overrides, effective policy, ImageRightsManifest,
adapter version, environment, confirmation, TestRun, expectedStatus/version).

## 4. Policy resolver

`resolveEffectivePublicationPolicy({ projectId, environment, channel })` →
`System → ProjectPublicationPolicy → Channel overrides` (null = inherit).
Результат: mode, autopublishAllowed, humanApprovalRequired, reviewProfile, factCheckRequired,
contentCriticRequired, imageRightsRequired, limits, timeWindows, minimumInterval, source каждого,
blockingReasons, environmentRestrictions, effectivePolicyVersion.

Environment restrictions (channel override НЕ может ослабить):
- TEST: только MOCK; real publish запрещён; AUTOMATIC = только mock simulation.
- STAGING: MOCK + EXPORT; real publish запрещён; максимум ASSISTED.
- PRODUCTION: только EXPORT; real VK publish отсутствует; AUTOMATIC real — недоступен.

## 5. VK Mock DeliveryAdapter

Contract: `validateConfiguration, validateVariant, buildPreview, createDraft, publish, getStatus, capabilities`.
Mock: 0 network; payload в TestRun-controlled storage; deterministic remoteId (`vk_mock_<id>`);
`mock://` URL; idempotency; режимы success/transient/permanent/rate_limit. Без `Math.random`
(детерминированный seed/sequence). Файлы только в разрешённый test/work каталог.

## 6. EXPORT transport

Пакет: `README.md` (инструкция публикации), `variant.json`, `article.md` (canonical markdown),
`media.json` (media manifest), `attribution.txt`/блок атрибуции, `metadata.json` (policy sources + safety).
Экспорт ≠ PUBLISHED; после успешного EXPORT статус варианта = `EXPORTED`.

## 7. Адаптация

Первый срез — без обязательного model call. Два пути:
1. MANUAL — пользователь создаёт/редактирует вариант.
2. MOCK_ADAPTATION — детерминированный fixture (Safe-E2E).
Интеграция WRITER_MODEL — через интерфейс task package, но не обязательна для тестов.
Canonical ArticleVersion не изменяется.

## 8. Readiness

`channelVariantReadiness(variant)` → { ready, blockingReasons, warnings, checks, policySource, requiredNextActions }.
Проверки: существует; статус допускает действие; source ArticleVersion не изменилась (inputFingerprint);
обязательные поля; VK mock constraints; effective policy разрешает; human approval; required review;
image rights; environment разрешает transport; rate limits; minimum interval; blocking findings;
expectedStatus/version.

## 9. Подтверждения (confirmation phrases)

- Mock publish: `PUBLISH MOCK CHANNEL VARIANT: <variantId>:VK`
- Export: `EXPORT CHANNEL VARIANT: <variantId>:VK`
- Enable auto (mock simulation): `ENABLE PROJECT MOCK AUTO PUBLISH: <projectId>:TEST` /
  `ENABLE CHANNEL MOCK AUTO PUBLISH: <channelId>:VK:TEST`
- Disable auto: без опасной фразы, с AuditLog.

## 10. AuditLog / Preference / Jobs

AuditLog события: variant created/edited/approved/outdated, policy changed, channel override changed,
export created, mock publish started/confirmed/failed, automatic enabled/disabled, readiness blocked, cleanup.
Не сохраняются секреты, полные Authorization headers, browser sessions, лишние полные prompt.

Preference events (только запись, без авто-analysis и без изменения PreferenceProfile):
CHANNEL_VARIANT_SELECTED/REJECTED/EDITED/APPROVED, CHANNEL_FORMAT_SELECTED, CHANNEL_TITLE_SELECTED,
CHANNEL_CTA_SELECTED, CHANNEL_IMAGE_SELECTED.

Job types (дополнение): CHANNEL_VARIANT_CREATE, CHANNEL_PREVIEW, CHANNEL_EXPORT,
CHANNEL_MOCK_PUBLISH, CHANNEL_STATUS_SYNC. Snapshot иммутабелен после старта.

## 11. TestRun cleanup (расширение)

`cleanupTestRunData`: deleteMany by testRunId — channelContentVariant, imageRightsManifest,
projectPublicationPolicy (testRunId-scoped), publication (уже есть); чистка не трогает production данные.

## 12. Изменяемые файлы

См. секцию 13 ниже (создаётся после сверки). Маркеры: (M)=modify, (N)=new.

Migration создаётся штатно через `prisma migrate dev` после schema diff; SQL показывается в отчёте.

## 13. Миграция

Последовательность: 1) schema diff (`migrate dev --create-only`), 2) просмотр SQL + destructive warnings,
3) local apply. Таблиц не пересоздаётся; все поля additive/nullable; тесты на сохранение данных.
Если diff оказывается destructive — стоп, `waitingFor = MIGRATION_REVIEW`.

## 14. Проверки

`npm run db:generate`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`,
`npm run test:e2e:safe`, `npm run test:e2e:model-routing`, `npm run test:e2e:vk-mock`.
Реальных model calls и публикаций — 0.

## 15. Коммиты

1. `feat: add multichannel publication data foundation`
2. `feat: add VK mock and export vertical slice`
3. `test: cover VK mock publication workflow`
4. `docs: report VK mock vertical slice`