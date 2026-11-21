# Image Rights

Дата: 2026-11-21
Статус: proposed model and policy.
Providers: без изменений; новые image providers не подключаются.

## 1. Принцип

`ImageAsset` — файл/ассет. `ImageRightsManifest` — источник истины о происхождении и правах.

Права не выводятся из:

- отсутствия водяного знака;
- отсутствия логотипа;
- «картинка найдена в интернете»;
- названия файла;
- визуального сходства.

## 2. ImageRightsManifest

Поля:

- `id`;
- `projectId`;
- `imageAssetId`;
- `sourceUrl`;
- `originalSourceUrl`;
- `sourceType`;
- `author`;
- `license`;
- `licenseUrl`;
- `commercialUseAllowed`;
- `derivativesAllowed`;
- `attributionRequired`;
- `attributionText`;
- `watermarkDetected`;
- `logoDetected`;
- `personalDataRisk`;
- `rightsStatus`;
- `checkedAt`;
- `checkedBy`;
- `notes`;
- `version`;
- `testRunId`;
- timestamps.

`sourceType`: `GENERATED`, `UPLOADED`, `STOCK`, `SCREENSHOT`, `TEST_PLACEHOLDER`, `CLIPBOARD`.

`rightsStatus`:

| Status | Значение | Auto-publish |
|---|---|---|
| `ALLOWED` | права подтверждены | разрешён при остальных checks |
| `ATTRIBUTION_REQUIRED` | нужна атрибуция | разрешён, если attribution добавлен |
| `REVIEW_REQUIRED` | нужна ручная проверка | запрещён |
| `REJECTED` | использовать нельзя | запрещён |
| `UNKNOWN` | правовой статус неизвестен | запрещён |

`UNKNOWN` блокирует auto-publish. `REJECTED` блокирует любую публикацию.

## 3. Обязательные правила

1. Отсутствие водяного знака не означает разрешение.
2. `UNKNOWN` блокирует автоматическую публикацию.
3. Вставка из буфера создаёт `ImageAsset`, а не base64 в HTML.
4. Пользователь указывает происхождение или подтверждает собственное изображение.
5. Атрибуция автоматически добавляется в manifest и payload, если обязательна.
6. Исходный URL и лицензия сохраняются.
7. `watermarkDetected`/`logoDetected` — сигналы для review, не разрешение.
8. `personalDataRisk` требует review.
9. Права проверяются до preview/publish.
10. Новые image providers не подключаются.

## 4. Clipboard flow

```text
paste
→ local upload
→ ImageAsset (sourceType=CLIPBOARD, status=ready)
→ source declaration
→ ImageRightsManifest (REVIEW_REQUIRED)
→ rights review
→ crop/preview
→ attach to ChannelContentVariant
```

Требования:

- файл сохраняется локально, не в HTML base64;
- пользователь выбирает: собственное изображение / stock / screenshot / другое;
- для stock — sourceUrl и license;
- для собственного — подтверждение авторства;
- без source declaration manifest = `UNKNOWN`;
- до review изображение нельзя прикрепить как approved;
- preview показывает watermark/attribution warnings.

## 5. ImageAsset changes

Не удалять существующие поля. Добавить relation:

```text
ImageAsset 1—N ImageRightsManifest
```

Актуальный manifest — последняя версия по `checkedAt`/`version`. `ImageAsset.sourceType` остаётся denormalized, но manifest — source of truth для readiness.

## 6. Readiness checks

- imageAsset.status = `approved`;
- manifest exists;
- `rightsStatus` ∈ `ALLOWED` / `ATTRIBUTION_REQUIRED`;
- для `ATTRIBUTION_REQUIRED` attributionText заполнен;
- `personalDataRisk` не блокирует;
- `watermarkDetected`/`logoDetected` проверены;
- sourceUrl/license сохранены;
- для auto-publish `UNKNOWN` запрещён.

## 7. Preview

Preview показывает:

- изображение;
- sourceType;
- rightsStatus;
- attribution;
- warnings;
- watermark/logo flags;
- «права не подтверждены» для UNKNOWN.

## 8. Audit

AuditLog actions:

- `image.rights.declare`;
- `image.rights.review`;
- `image.rights.approve`;
- `image.rights.reject`;
- `image.rights.attach`;
- `image.rights.block_publish`.

## 9. Ограничения первого этапа

- только поиск изображений;
- генерация не расширяется;
- новые провайдеры не подключаются;
- реальные stock API не подключаются;
- юридическая проверка лицензий остаётся за человеком.
