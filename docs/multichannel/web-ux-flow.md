# Web UX Flow

Дата: 2026-11-21
Статус: wireframe proposal; production UI не реализуется.

## 1. Навигация

Добавить раздел **Каналы** и вкладки вариантов в карточке статьи.

```text
/ channels
/channels/[channelId]
/articles/[articleId] → вкладка «Варианты»
/variants/[variantId]
/variants/[variantId]/preview
/variants/[variantId]/rights
```

Существующий `/publications` остаётся историей доставки и не превращается в отдельный publication-контур.

## 2. Страница каналов

```text
┌ Каналы проекта ─────────────────────────────────────────────┐
│ [+ Добавить канал]                                         │
│                                                            │
│ WordPress · site.ru        WORDPRESS  API      MANUAL      │
│ Дзен · канал              DZEN       EXPORT   MANUAL      │
│ VK · сообщество           VK         EXPORT   MANUAL      │
│ OK · группа               OK         EXPORT   MANUAL      │
│                                                            │
│ [Настроить] [История] [Проверить конфигурацию]              │
└────────────────────────────────────────────────────────────┘
```

Показывать:

- platform/format;
- transport;
- delivery mode;
- autopublish on/off;
- configuration status;
- last remote status;
- unknowns/warnings.

## 3. Карточка канала

Секции:

1. **Канал** — name, platform, URL, audience, status.
2. **Форматы** — ARTICLE/POST/MEDIATOPIC, capability-gated.
3. **Transport** — API/EXPORT/BROWSER_ASSISTED/MOCK.
4. **Политика** — DISABLED/MANUAL/ASSISTED/AUTOMATIC, autopublish, schedule window.
5. **Environment** — TEST/STAGING/PRODUCTION.
6. **Ограничения** — PlatformCapabilities с kind/source/verifiedAt/unknown.
7. **История** — AuditLog и remote status.

В PRODUCTION включение auto-publish требует:

```text
ENABLE AUTO PUBLISH: <channelId>:<platform>
```

## 3.1 Настройки → Публикация и автоматизация

Вкладки:

1. **Бренд** — default policy, environment, allowed platforms, scheduling, autopublish, approval, review profile, rights, HIGH_RISK, rate limits, history.
2. **Проект** — «Наследовать политику бренда», effective values, источник каждого значения, override, diff от бренда.
3. **Каналы** — platform/transport/effective mode/source/overrides/readiness requirements/scheduling/rate limits/last publication/last error.
4. **Effective Policy** — итоговая цепочка и blocked rules.
5. **Расписание** — time windows, minimum interval, daily limits.
6. **Ограничения** — system safety restrictions, platform unknowns.
7. **История** — before/after, actor, reason, confirmation, rollback.

Главный экран показывает:

```text
Режим проекта: AUTOMATIC
Источник: PROJECT_SETTING

Проверка изображений: обязательна
Источник: PROJECT_SETTING

HIGH_RISK: только вручную
Источник: SYSTEM_RESTRICTION

VK: AUTOMATIC
Дзен: ASSISTED
ОК: DISABLED
```

System default не копируется в проект. Явные настройки проекта не меняются вместе с System default. Channel override не может ослабить system safety. Раздел бренда называется «Бренд проекта» или «Паспорт бренда»: это паспорт текущего проекта, а не отдельная глобальная сущность Brand.

## 4. Вкладка «Варианты» в статье

```text
Статья: <title> · версия 7
[Canonical] [Варианты] [Публикации]

┌ WordPress ARTICLE ┐ ┌ Дзен ARTICLE ┐ ┌ VK POST ┐
│ APPROVED          │ │ AWAITING_REVIEW│ │ DRAFT   │
│ READY             │ │ 2 warnings     │ │ NOT READY│
│ [Открыть]         │ │ [Открыть]      │ │ [Открыть]│
└───────────────────┘ └────────────────┘ └─────────┘
[+ Добавить вариант]
```

Показывать:

- platform/format;
- status;
- readiness;
- adaptation version;
- stale/OUTDATED;
- remote status;
- schedule.

## 5. Редактор варианта

Две колонки:

```text
┌ CONTENT VIEW ─────────────────┬ PLATFORM PREVIEW ───────────┐
│ Title                         │ DEMO / NOT OFFICIAL PREVIEW │
│ Excerpt                       │ Platform: DZEN              │
│ Body Markdown                 │ Format: POST                │
│ CTA                           │ [title] [image] [body]      │
│ Hashtags                      │ [CTA] [hashtags]            │
│ Images                        │ warnings / readiness        │
└───────────────────────────────┴─────────────────────────────┘
```

CONTENT VIEW — редактируемый Markdown/structured content. PLATFORM PREVIEW — имитация; явно написано, что это не официальный preview.

Показывать diff от canonical ArticleVersion:

- изменённые заголовки;
- сокращения;
- добавленные hashtags/CTA;
- удалённые ограничения;
- warnings.

## 6. Изображения и права

```text
[Paste image] [Выбрать из ImageAsset] [Поиск]
┌ image preview ┐
│ Source: CLIPBOARD / STOCK / OWN / SCREENSHOT
│ Source URL: ...
│ License: ...
│ Commercial use: yes/no/unknown
│ Derivatives: yes/no/unknown
│ Attribution required: yes/no
│ Attribution text: ...
│ [Save declaration] [Request review] [Reject]
└───────────────────────────────────────────────┘
```

Правила:

- paste → local upload, не base64;
- без source declaration rightsStatus = UNKNOWN;
- UNKNOWN block auto-publish;
- approved image only after rights review;
- attribution видна в preview и payload.

## 7. Readiness panel

Показывать checklist:

- source version current;
- adapted;
- facts preserved;
- platform constraints;
- required fields;
- images approved;
- rights passed;
- preview generated;
- human approval;
- transport configured;
- environment policy;
- schedule valid;
- not OUTDATED.

Каждый пункт: `ok`, `warning`, `blocking`, `unknown`, источник.

## 8. Публикация

Кнопки:

- `Создать draft`;
- `Запланировать`;
- `Опубликовать вручную`;
- `Синхронизировать статус`;
- `Снять с публикации` — только если adapter capability есть.

Manual publish confirmation:

```text
PUBLISH CHANNEL VARIANT: <variantId>:<platform>
```

AUTOMATIC enable:

```text
ENABLE BRAND AUTO PUBLISH: <brandId>:<environment>
ENABLE PROJECT AUTO PUBLISH: <projectId>:<environment>
ENABLE CHANNEL AUTO PUBLISH: <channelId>:<platform>:<environment>
```

AUTOMATIC:

- отдельный policy на Brand/Project/Channel;
- PRODUCTION confirmation;
- выключение журналируется и блокирует новые publish Jobs;
- глобального toggle нет.

## 9. История и ошибки

Показывать:

- Publication attempts;
- RemotePublication status;
- failureCode/failureMessage;
- retries;
- schedule;
- AuditLog;
- stale/outdated;
- remote deleted/mismatch.

## 10. Основной сценарий новичка

1. Создать проект.
2. Заполнить бренд.
3. Добавить один или несколько каналов.
4. Настроить политику публикации бренда.
5. При необходимости переопределить её в проекте.
6. При необходимости переопределить её в канале.
7. Выбрать тему.
8. Подготовить основную статью.
9. Выбрать целевые площадки.
10. Создать адаптированные варианты.
11. Проверить preview.
12. Выбрать изображения.
13. Проверить права.
14. Подтвердить или запланировать публикацию.
15. Отслеживать независимый статус каждой площадки.

## 11. Чего не делать

- не добавлять «одну кнопку полного автомата»;
- не показывать pixel-perfect без официального preview;
- не скрывать unknown platform limits;
- не смешивать canonical Article и platform variant;
- не делать глобальный auto-publish;
- не добавлять real accounts/secrets в этом этапе.

## 12. Wireframe acceptance

- пользователь видит, какой канал/формат/transport используется;
- readiness и blocking причины видны до publish;
- rights review нельзя обойти;
- manual/assisted/automatic различимы;
- preview явно помечен как имитация;
- история и remote status доступны;
- ошибки не скрываются.
