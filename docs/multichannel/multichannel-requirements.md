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

Поля: `id`, `projectId`, `articleId`, `articleVersionId`, `channelId`, `platform`, `format`, `title`, `body`, `excerpt`, `cta`, `hashtagsJson`, `mediaManifestJson`, `inputFingerprint`, `adaptationVersion`, `status`, `approvedAt`, `approvedBy`, `scheduledAt`, `publishedAt`, `remoteId`, `remoteUrl`, `failureCode`, `failureMessage`, `testRunId`, `version`, timestamps.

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
| VK | API, EXPORT, MOCK |
| OK | OFFICIAL_WIDGET_OR_API, EXPORT, MOCK |
| DZEN | EXPORT, BROWSER_ASSISTED, MOCK |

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
| WORDPRESS | ARTICLE |
| DZEN | ARTICLE, POST |
| VK | POST, ARTICLE или LINK_POST только при поддержке интеграции |
| OK | MEDIATOPIC |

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
- variant is not OUTDATED.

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

## 13. Контуры публикации

Режимы: `MANUAL`, `ASSISTED`, `AUTOMATIC`.

По умолчанию:

- TEST — только MOCK;
- STAGING — MOCK или EXPORT;
- PRODUCTION — MANUAL; AUTOMATIC выключен.

Настройка отдельно по каждому Channel. Автопубликация требует:

- `channel.autopublishEnabled`;
- `APPROVED` variant;
- readiness passed;
- transport configured;
- rights passed;
- no blocking findings;
- budget passed;
- schedule valid;
- audit snapshot;
- confirmation policy fulfilled.

Один глобальный auto-publish toggle запрещён.

## 14. Подтверждения

Ручная публикация:

```text
PUBLISH CHANNEL VARIANT: <variantId>:<platform>
```

В PRODUCTION включение auto-publish:

```text
ENABLE AUTO PUBLISH: <channelId>:<platform>
```

Отключение auto-publish не требует опасного подтверждения, но журналируется.

## 15. Jobs

Новые job types:

- `CHANNEL_ADAPTATION`;
- `CHANNEL_PREVIEW`;
- `CHANNEL_DRAFT_CREATION`;
- `CHANNEL_SCHEDULE`;
- `CHANNEL_PUBLISH`;
- `CHANNEL_STATUS_SYNC`;
- `CHANNEL_ANALYTICS_SYNC`.

Job snapshot: ArticleVersion, ChannelContentVariant, BrandVersion, PreferenceProfile, PlatformCapabilities, DeliveryAdapter version, Model Routing, ImageRightsManifest, environment.

## 16. Preference Learning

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

## 17. AI detector

Не добавлять AI detector как блокирующую проверку.

Допустима только будущая экспериментальная метрика `externalAiDetectorResult`:

- не определяет авторство;
- не влияет на productionReady;
- не запускает перезапись;
- только информационно.

На этом этапе внешний detector не интегрируется.

## 18. Темы и тренды площадок

Следующий этап: `PLATFORM_TREND_RESEARCH`.

Будущие источники: Wordstat, поисковая выдача, VK/Дзен/ОК trends/signals, сезонный календарь, historical performance.

Недоступные API не имитируются. Сейчас — только архитектурное описание и task type proposal.

## 19. Web UX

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
- историю, ошибки, remote status.

Основной сценарий новичка: создать проект → заполнить бренд → добавить канал → выбрать тему → запустить подготовку → проверить статью → выбрать площадку → получить вариант → проверить preview и изображения → подтвердить публикацию.

Не добавлять «одну кнопку полного автомата» до architecture review.

## 20. Mock adapters

Mock design для WordPress, VK, Дзен, ОК. Mock должен:

- принимать payload;
- сохранять в TestRun;
- возвращать remoteId;
- возвращать `mock://` remoteUrl;
- поддерживать status sync;
- моделировать transient/permanent error и rate limit;
- не выполнять network calls.

## 21. Обязательные тесты

- одна статья → несколько вариантов;
- разные форматы одной площадки;
- независимые статусы;
- ArticleVersion change → OUTDATED;
- rights UNKNOWN блокирует auto-publish;
- attribution сохраняется;
- TEST только MOCK;
- STAGING не публикует реально;
- PRODUCTION требует подтверждение;
- auto-publish отдельно по каналу;
- capability validation;
- unsupported action запрещена;
- mock remote status;
- transient/permanent failure;
- retry policy;
- idempotency;
- Job snapshot;
- Preference events;
- TestRun cleanup;
- AuditLog.

## 22. Вне scope первого этапа

- реальные VK/OK API;
- браузерная авторизация Дзена;
- реальные аккаунты;
- новые MCP;
- новые секреты;
- production UI implementation;
- миграция Prisma;
- реальные публикации;
- новые image providers.

## 23. Критерий готовности архитектуры

- один publication contour;
- явные adapter capabilities и platform unknowns;
- отсутствие фиктивных API;
- понятная миграция без destructive changes;
- UI flow без «полного автомата»;
- тестовый план покрывает safety-инварианты;
- вопросы пользователю зафиксированы.
