# Multichannel Requirements

Дата: 2026-11-21
Статус: product requirements for architecture review.
Implementation: not started; no real accounts, APIs, MCP, secrets or publications.

## 1. Цель

Расширить Content Factory от WordPress-only публикации до мультиканальной контент-фабрики для:

- WordPress;
- Дзен;
- ВКонтакте;
- Одноклассники.

Первый этап — архитектура, модели данных, mock-контур, UI wireframes и тесты безопасности. Реальная публикация не выполняется.

## 2. Главный принцип

Запрещено создавать второй publication-контур. Единственная цепочка:

```text
ArticleVersion
→ ChannelContentVariant
→ Publication
→ DeliveryAdapter
→ RemotePublication
```

`Publication` остаётся центральной сущностью факта доставки. WordPress — один из `DeliveryAdapter`.

## 3. ChannelContentVariant

Адаптированная версия материала для одной площадки и одного формата.

Поля: `id`, `projectId`, `articleId`, `articleVersionId`, `channelId`, `platform`, `format`, `contentRisk`, `title`, `body`, `excerpt`, `cta`, `hashtagsJson`, `mediaManifestJson`, `inputFingerprint`, `adaptationVersion`, `status`, `approvedAt`, `approvedBy`, `scheduledAt`, `publishedAt`, `remoteId`, `remoteUrl`, `failureCode`, `failureMessage`, `testRunId`, `version`, timestamps.

Статусы: `NOT_ADAPTED`, `ADAPTING`, `DRAFT`, `AWAITING_REVIEW`, `APPROVED`, `SCHEDULED`, `PUBLISHING`, `PUBLISHED`, `FAILED`, `OUTDATED`, `UNPUBLISHED`.

Одна ArticleVersion может иметь несколько вариантов. ArticleVersion при адаптации не изменяется.

## 4. DeliveryAdapter

Интерфейс с явными capabilities:

- `validateConfiguration`;
- `validateVariant`;
- `buildPreview`;
- `createDraft`;
- `schedule`;
- `publish`;
- `getStatus`;
- `update`;
- `unpublish` — только если площадка и политика поддерживают.

Неподдерживаемые операции не имитируются.

Платформы: `WORDPRESS`, `DZEN`, `VK`, `OK`.

Транспорты: `API`, `BROWSER_ASSISTED`, `EXPORT`, `MOCK`.

Предпочтительные пути:

| Platform | Transports |
|---|---|
| WORDPRESS | API, MOCK |
| VK | MOCK, EXPORT (VK API — далее, не подключать пока) |
| OK | OFFICIAL_WIDGET_OR_API, EXPORT, MOCK (later) |
| DZEN | EXPORT, BROWSER_ASSISTED, MOCK (later) |

Фиктивный DZEN API запрещён.

## 5. PlatformCapabilities

Версионированный справочник ограничений. Поля: `platform`, `format`, `capability`, `value`, `valueType`, `kind`, `sourceUrl`, `verifiedAt`, `confidence`, `notes`.

`kind`: `HARD_LIMIT`, `RECOMMENDED_RANGE`, `INTERNAL_POLICY`, `UNKNOWN`.

Правила:

- без официального подтверждения `value = null`, `kind = UNKNOWN`;
- предположения не становятся `HARD_LIMIT`;
- числа из эксперимента Qwen не используются как подтверждённые ограничения.

## 6. Форматы

| Platform | Formats |
|---|---|
| WORDPRESS | ARTICLE (API, MOCK) |
| VK | POST — first vertical slice (MOCK, EXPORT; API — далее) |
| DZEN | ARTICLE, POST (later) |
| OK | MEDIATOPIC (later) |

Не требуется публиковать одну статью во все площадки. Пользователь выбирает канал, формат, необходимость адаптации и публикации.

## 7. Адаптация

Новый taskType:

```text
CHANNEL_CONTENT_ADAPTATION
```

Роль: `WRITER_MODEL`.

Вход: ArticleVersion, Brand Context, Preference Context, Channel, PlatformCapabilities, format, approved images, length/structure constraints.

Адаптация не меняет факты, не добавляет обещания и не удаляет ограничения. После адаптации variant status = `AWAITING_REVIEW`; автопубликация не запускается.

## 8. Проверка варианта

Подключить:

- fact-check;
- content-critic;
- brand compliance;
- platform constraint validation;
- image rights validation.

Профили проверки: `LIGHT`, `STANDARD`, `STRICT`.

`STRICT` обязателен по умолчанию для медицинских, финансовых, юридических тем, материалов с внешними фактами и автоматической публикации. Полный Critic не обязателен для каждого короткого поста.

## 9. Channel Variant Readiness

Проверки:

- исходная ArticleVersion актуальна;
- adaptation completed;
- facts preserved;
- platform constraints passed;
- required fields present;
- images approved;
- image rights passed;
- preview generated;
- human approval present, если требуется политикой;
- transport configured;
- environment policy passed;
- scheduled time valid;
- variant is not OUTDATED;
- отсутствуют блокирующие findings.

При изменении ArticleVersion все связанные непубликованные варианты становятся `OUTDATED`; опубликованные не изменяются; создаётся Inbox item для повторной адаптации.

## 10. Изображения и права

Расширить ImageAsset или создать `ImageRightsManifest` с полями:

`imageAssetId`, `sourceUrl`, `originalSourceUrl`, `sourceType`, `author`, `license`, `licenseUrl`, `commercialUseAllowed`, `derivativesAllowed`, `attributionRequired`, `attributionText`, `watermarkDetected`, `logoDetected`, `personalDataRisk`, `rightsStatus`, `checkedAt`, `checkedBy`, `notes`.

`rightsStatus`: `ALLOWED`, `ATTRIBUTION_REQUIRED`, `REVIEW_REQUIRED`, `REJECTED`, `UNKNOWN`.

Правила:

- отсутствие водяного знака не означает разрешение;
- `UNKNOWN` блокирует автоматическую публикацию;
- вставка из буфера создаёт ImageAsset;
- пользователь указывает происхождение или подтверждает собственное изображение;
- обязательная атрибуция автоматически попадает в manifest;
- исходный URL и лицензия сохраняются;
- на первом этапе — только поиск, без новых image providers и без расширения генерации.

## 11. Clipboard images

Поток:

```text
paste → local upload → ImageAsset → source declaration → rights review → crop/preview → attach to ChannelContentVariant
```

Не сохранять base64 в HTML. Не публиковать изображение до завершения rights review.

## 12. Preview

Два режима:

1. **CONTENT VIEW** — редактируемый Markdown/structured content.
2. **PLATFORM PREVIEW** — имитация площадки.

Preview явно показывает: это имитация, platform, format, title, body, images, CTA, hashtags, ограничения, предупреждения, readiness, отличие от canonical ArticleVersion.

Не утверждать pixel-perfect без официального preview.

## 13. Режимы публикации

Поддержать:

- `DISABLED` — адаптация и preview разрешены; удалённый draft/publish запрещены;
- `MANUAL` — человек подтверждает конкретный ChannelContentVariant;
- `ASSISTED` — система создаёт draft/export, финальную публикацию выполняет человек;
- `AUTOMATIC` — публикация только после readiness и policy gates.

Один глобальный переключатель «Автопубликация: да/нет» запрещён. Настройка живёт в иерархии brand → project → channel.

По умолчанию (Environment defaults):

- **TEST** — mode = MANUAL; realPublishingAllowed = false; transport = MOCK;
- **STAGING** — mode = ASSISTED; realPublishingAllowed = false; transports = MOCK, EXPORT;
- **PRODUCTION** — mode = MANUAL; realPublishingAllowed = true;
  AUTOMATIC — только после явного подтверждения
  (exact confirmation phrase + запись подтверждения).

`BrandPublicationPolicy` хранится отдельно для каждого environment.

## 14. Иерархия политики

```text
System default
→ Brand default
→ Project override
→ Channel override
```

Наиболее конкретная настройка имеет приоритет. Brand default не копируется физически в проекты; проект без override наследует изменения бренда. Проект с override не меняется при изменении Brand default. Системные safety restrictions нельзя ослабить настройками.

Подробно: [`publication-policy-inheritance.md`](publication-policy-inheritance.md).

## 15. BrandPublicationPolicy

Привязать к существующему `BrandProfile`, не создавать второй brand-контур. Поля:

`id`, `brandProfileId`, `environment`, `defaultMode`, `allowedPlatformsJson`, `blockedPlatformsJson`, `schedulingAllowed`, `autopublishAllowed`, `requireHumanApproval`, `requiredReviewProfile`, `requireFactCheck`, `requireContentCritic`, `requireImageRights`, `blockUnknownImageRights`, `blockHighRiskContent`, `maxPublicationsPerDay`, `maxPublicationsPerChannelPerDay`, `allowedTimeWindowsJson`, `minimumIntervalMinutes`, `rollbackPolicy`, `version`, timestamps, `updatedBy`, `approvedBy`, `approvalReason`, `confirmation`, `approvedAt`.

### 15.1 Владельцы publication policy (Decision #1)

- `BrandPublicationPolicy` изменяет ответственный за бренд;
- `ProjectPublicationPolicy` изменяет администратор проекта;
- полноценного RBAC пока нет: сохраняются `updatedBy`, `approvedBy`, `approvalReason`, `confirmation`, `approvedAt`; actor и причина публикуются через AuditLog;
- в PRODUCTION включение AUTOMATIC всегда требует exact confirmation phrase + записи подтверждения;
- платформенный RBAC — следующий этап.

### 15.2 Внутренние лимиты (Decision #6)

System config, configurable defaults, `INTERNAL_POLICY`:

- `maxPublicationsPerProjectPerDay = 10`;
- `maxPublicationsPerChannelPerDay = 3`;
- `minimumIntervalMinutes = 60`.

Значения редактируются; UI показывает источник `INTERNAL_POLICY`. Это не платформенные hard limits.

## 16. ProjectPublicationPolicy

Поля:

`id`, `projectId`, `environment`, `inheritsBrandPolicy`, `modeOverride`, `allowedPlatformsOverrideJson`, `blockedPlatformsOverrideJson`, `schedulingAllowedOverride`, `autopublishAllowedOverride`, `requireHumanApprovalOverride`, `requiredReviewProfileOverride`, `requireFactCheckOverride`, `requireContentCriticOverride`, `requireImageRightsOverride`, `blockUnknownImageRightsOverride`, `blockHighRiskContentOverride`, `maxPublicationsPerDayOverride`, `maxPublicationsPerChannelPerDayOverride`, `allowedTimeWindowsOverrideJson`, `minimumIntervalMinutesOverride`, `version`, timestamps, `updatedBy`.

Nullable override = `INHERIT`. Не дублировать nullable override отдельным boolean-флагом для каждого значения.

## 17. Channel policy override

Для Channel:

- `publicationModeOverride`;
- `schedulingAllowedOverride`;
- `autopublishAllowedOverride`;
- `requireHumanApprovalOverride`;
- `reviewProfileOverride`;
- `requireFactCheckOverride`;
- `requireContentCriticOverride`;
- `requireImageRightsOverride`;
- `maxPublicationsPerDayOverride`;
- `allowedTimeWindowsOverrideJson`;
- `minimumIntervalMinutesOverride`;
- `policyVersion`.

Channel override не может:

- разрешить real publishing в TEST/STAGING;
- обойти blocking findings;
- обойти обязательные image rights;
- включить неподдерживаемый transport;
- отключить обязательное подтверждение для HIGH_RISK, если оно задано system policy.

## 18. Effective Publication Policy Resolver

Сервис `resolveEffectivePublicationPolicy()` получает environment, brandProfile, project, channel, platform, format, contentRisk, readiness, transport capabilities.

Возвращает:

- effective mode;
- значение каждого параметра;
- источник каждого значения;
- inheritance chain;
- blocking rules;
- reasons;
- required confirmations;
- policy version;
- draft/schedule/real-publish allowed.

Пример:

```text
publicationMode: AUTOMATIC, source: PROJECT_OVERRIDE
requireImageRights: true, source: BRAND_DEFAULT
realPublishingAllowed: false, source: ENVIRONMENT_TEST_RESTRICTION
```

## 19. Контентный риск

Уровни: `STANDARD`, `SENSITIVE`, `HIGH_RISK`.

На этом этапе:

- ручное указание;
- детерминированные project rules;
- будущая отдельная классификация;
- автоматическая LLM-классификация без тестов не добавляется.

Риск — не только тема, но и тип утверждения + последствия ошибки.

HIGH_RISK категории (Decision #2):

- MEDICAL;
- HEALTH;
- PHARMACEUTICAL;
- FINANCIAL;
- INVESTMENT;
- LEGAL;
- TAX;
- SAFETY;
- SECURITY;
- GOVERNMENT_BENEFITS;
- REGULATED_PRODUCT.

Для `HIGH_RISK`:

- AUTOMATIC запрещён по умолчанию;
- fact-check обязателен;
- STRICT review обязателен;
- human approval обязателен;
- `HIGH_RISK` нельзя автоматически понизить.

## 20. Подтверждения

Ручная публикация:

```text
PUBLISH CHANNEL VARIANT: <variantId>:<platform>
```

Включение AUTOMATIC:

```text
ENABLE BRAND AUTO PUBLISH: <brandId>:<environment>
ENABLE PROJECT AUTO PUBLISH: <projectId>:<environment>
ENABLE CHANNEL AUTO PUBLISH: <channelId>:<platform>:<environment>
```

Отключение AUTOMATIC не требует опасной фразы, но журналируется, немедленно запрещает новые publish Jobs и переводит ожидающие Jobs в PAUSED, где безопасно. Выполняющийся Job не прерывается небезопасно.

## 21. Jobs

Новые job types:

- `CHANNEL_ADAPTATION`;
- `CHANNEL_PREVIEW`;
- `CHANNEL_DRAFT_CREATION`;
- `CHANNEL_SCHEDULE`;
- `CHANNEL_PUBLISH`;
- `CHANNEL_STATUS_SYNC`;
- `CHANNEL_ANALYTICS_SYNC`.

Job snapshot: ArticleVersion, ChannelContentVariant, BrandVersion, PreferenceProfile, PlatformCapabilities, DeliveryAdapter version, Model Routing, ImageRightsManifest, BrandPublicationPolicy version, ProjectPublicationPolicy version, Channel policy version, effective publication policy, источник каждого policy value, readiness, environment, confirmation, schedule. Изменение policy не меняет уже запущенный Job.

## 22. Rate limits и расписание

До создания Publication Job проверить project/channel daily limits, minimum interval, allowed time window, scheduledAt, provider capabilities, уже запланированные Jobs и idempotency key.

При лимите: не создавать Job, создать Operator Inbox item с причиной и следующим допустимым временем, если известно. Platform rate limits не выдумывать.

## 23. История и rollback

Каждое изменение publication policy сохраняет before/after, effective diff, actor, brand/project/channel, environment, reason, confirmation, timestamp и version.

Rollback:

- создаёт новую версию;
- не удаляет историю;
- не меняет завершённые публикации;
- не меняет выполняющиеся Jobs задним числом;
- отключение AUTOMATIC всегда остаётся доступным.

## 24. Preference Learning

Новая система не создаётся. Добавить HumanPreferenceEvent types:

- `CHANNEL_VARIANT_SELECTED`;
- `CHANNEL_VARIANT_REJECTED`;
- `CHANNEL_VARIANT_EDITED`;
- `CHANNEL_VARIANT_APPROVED`;
- `CHANNEL_VARIANT_PUBLISHED`;
- `CHANNEL_FORMAT_SELECTED`;
- `CHANNEL_TITLE_SELECTED`;
- `CHANNEL_CTA_SELECTED`;
- `CHANNEL_IMAGE_SELECTED`.

Профиль может учитывать platform, format, audience, articleType, taskType. Новые предпочтения не применяются без существующего approval flow.

## 25. AI detector

Не добавлять AI detector как блокирующую проверку.

Допустима только будущая экспериментальная метрика `externalAiDetectorResult`:

- не определяет авторство;
- не влияет на productionReady;
- не запускает перезапись;
- только информационно.

На этом этапе внешний detector не интегрируется.

## 26. Темы и тренды площадок

Следующий этап: `PLATFORM_TREND_RESEARCH`.

Будущие источники: Wordstat, поисковая выдача, VK/Дзен/ОК trends/signals, сезонный календарь, historical performance.

Недоступные API не имитируются. Сейчас — только архитектурное описание и task type proposal.

## 27. Web UX

Интерфейс должен предусматривать:

- страницу каналов;
- варианты по площадкам;
- статусы и readiness;
- редактор;
- platform preview;
- выбор картинок и rights review;
- scheduling;
- ручной publish;
- настройку auto-publish;
- историю, ошибки, remote status;
- настройки «Публикация и автоматизация» с вкладками Бренд / Проект / Каналы / Effective Policy / Расписание / Ограничения / История;
- показ источника каждого effective policy value.

Основной сценарий новичка: создать проект → заполнить бренд → добавить канал → выбрать тему → запустить подготовку → проверить статью → выбрать площадку → получить вариант → проверить preview и изображения → подтвердить публикацию.

Не добавлять «одну кнопку полного автомата» до architecture review.

## 28. Mock adapters

Mock design для WordPress, VK, Дзен, ОК. Mock должен:

- принимать payload;
- сохранять в TestRun;
- возвращать remoteId;
- возвращать `mock://` remoteUrl;
- поддерживать status sync;
- моделировать transient/permanent error и rate limit;
- не выполнять network calls.

## 29. Обязательные тесты

Test plan содержит **33 теста**: variants/format/statuses, OUTDATED, policy inheritance brand → project → channel, override precedence, environment restrictions, PRODUCTION confirmation, human approval, image rights, HIGH_RISK, rate limits/time windows/minimum interval, adapter capabilities, mock status sync, transient/permanent errors, retry/idempotency, Job snapshot, policy immutability for running Job, disable AUTOMATIC, policy history source, rollback, Preference events, TestRun cleanup, AuditLog.

Полный список: [`test-plan.md`](test-plan.md).

## 30. Вне scope первого этапа

- реальные VK/OK API;
- браузерная авторизация Дзена;
- реальные аккаунты;
- новые MCP;
- новые секреты;
- production UI implementation;
- миграция Prisma;
- реальные публикации;
- новые image providers.

## 31. Критерий готовности архитектуры

- один publication contour;
- явные adapter capabilities и platform unknowns;
- отсутствие фиктивных API;
- понятная миграция без destructive changes;
- UI flow без «полного автомата»;
- тестовый план покрывает safety-инварианты;
- вопросы пользователю зафиксированы.
