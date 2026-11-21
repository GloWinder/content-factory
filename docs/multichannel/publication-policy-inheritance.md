# Publication Policy Inheritance

Дата: 2026-11-21
Статус: proposed architecture.
Implementation: not started.

## 1. Цель

Задать наследование и разрешение политики публикации:

```text
System default
→ Brand default
→ Project override
→ Channel override
```

Наиболее конкретная настройка имеет приоритет. Brand default не копируется физически в проекты. Проект без override наследует изменения бренда. Проект с override не меняется при изменении Brand default.

## 2. Режимы

- `DISABLED` — адаптация и preview разрешены; draft/publish запрещены.
- `MANUAL` — человек подтверждает конкретный ChannelContentVariant.
- `ASSISTED` — система создаёт draft/export; финальную публикацию выполняет человек.
- `AUTOMATIC` — публикация после readiness и policy gates.

Глобальный auto-publish toggle запрещён.

## 3. Модели политики

### BrandPublicationPolicy

Привязка к существующему `BrandProfile`, без второй brand-модели.

Поля:

- `id`, `brandProfileId`, `environment`;
- `defaultMode`;
- `allowedPlatformsJson`, `blockedPlatformsJson`;
- `schedulingAllowed`, `autopublishAllowed`;
- `requireHumanApproval`;
- `requiredReviewProfile`;
- `requireFactCheck`, `requireContentCritic`, `requireImageRights`;
- `blockUnknownImageRights`, `blockHighRiskContent`;
- `maxPublicationsPerDay`, `maxPublicationsPerChannelPerDay`;
- `allowedTimeWindowsJson`, `minimumIntervalMinutes`;
- `rollbackPolicy`;
- `version`, `createdAt`, `updatedAt`, `updatedBy`, `approvedBy`, `approvalReason`, `confirmation`, `approvedAt`.

### 3.1 Владельцы policy (Decision #1)

- `BrandPublicationPolicy` — изменяет ответственный за бренд;
- `ProjectPublicationPolicy` — изменяет администратор проекта;
- полноценного RBAC сейчас нет: дополнительно сохраняются `updatedBy`, `approvedBy`, `approvalReason`, `confirmation`, `approvedAt`, публикуются через AuditLog;
- в PRODUCTION включение AUTOMATIC всегда требует exact confirmation phrase + записи подтверждения;
- платформенный RBAC — следующий этап.

### ProjectPublicationPolicy

Поля:

- `id`, `projectId`, `environment`;
- `inheritsBrandPolicy`;
- `modeOverride`;
- `allowedPlatformsOverrideJson`, `blockedPlatformsOverrideJson`;
- `schedulingAllowedOverride`, `autopublishAllowedOverride`;
- `requireHumanApprovalOverride`;
- `requiredReviewProfileOverride`;
- `requireFactCheckOverride`, `requireContentCriticOverride`, `requireImageRightsOverride`;
- `blockUnknownImageRightsOverride`, `blockHighRiskContentOverride`;
- `maxPublicationsPerDayOverride`, `maxPublicationsPerChannelPerDayOverride`;
- `allowedTimeWindowsOverrideJson`, `minimumIntervalMinutesOverride`;
- `version`, `createdAt`, `updatedAt`, `updatedBy`.

Nullable override = `INHERIT`. Не добавлять отдельный boolean «наследовать» для каждого параметра, если уже есть nullable override.

### Channel overrides

На Channel:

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

## 4. Resolver

```ts
resolveEffectivePublicationPolicy({
  environment,
  brandProfile,
  project,
  channel,
  platform,
  format,
  contentRisk,
  readiness,
  transportCapabilities,
})
```

Результат:

- effective mode;
- значения всех параметров;
- источник каждого значения (`SYSTEM_DEFAULT`, `BRAND_DEFAULT`, `PROJECT_OVERRIDE`, `CHANNEL_OVERRIDE`, `ENVIRONMENT_RESTRICTION`, `SAFETY_RESTRICTION`);
- inheritance chain;
- blocking rules;
- reasons;
- required confirmations;
- policy version;
- `draftAllowed`, `scheduleAllowed`, `realPublishAllowed`.

Пример:

```text
publicationMode: AUTOMATIC
source: PROJECT_OVERRIDE

requireImageRights: true
source: BRAND_DEFAULT

realPublishingAllowed: false
source: ENVIRONMENT_TEST_RESTRICTION
```

## 5. Приоритет

```text
effectivePublicationPolicy =
  channel.policyOverride
  ?? project.policyOverride
  ?? brand.defaultPolicy
  ?? system.defaultPolicy
```

Для каждого поля отдельно. Нельзя смешивать общий mode и отдельные safety-флаги в один «последний выигравший объект» без source tracking.

## 6. Безопасные defaults

System default:

- `defaultMode = MANUAL`;
- `autopublishAllowed = false`;
- `requireHumanApproval = true`;
- `requireImageRights = true`;
- `blockUnknownImageRights = true`;
- `blockHighRiskContent = true`;
- internal limits (Decision #6): project 10 publications/day, channel 3/day, minimum interval 60 minutes.

Brand default: `MANUAL`, наследует system safety restrictions (Decision #1).

Project: `inheritsBrandPolicy = true`.

Channel: без override; override не может ослабить system safety.

PRODUCTION (Decision #3): `MANUAL` по умолчанию; `AUTOMATIC` только после exact confirmation phrase + записи подтверждения.

## 7. Environment restrictions

| Environment | Режимы | Real publish |
|---|---|---|
| TEST | MANUAL (DISABLED/MANUAL/ASSISTED); MOCK | запрещён |
| STAGING | ASSISTED (DISABLED/MANUAL/ASSISTED); MOCK/EXPORT | запрещён |
| PRODUCTION | MANUAL по умолчанию; AUTOMATIC только после exact confirmation phrase + записи | разрешён только через configured real transport |

TEST может моделировать AUTOMATIC только через Mock DeliveryAdapter, без реального transport.

## 8. Content risk

Уровни: `STANDARD`, `SENSITIVE`, `HIGH_RISK`.

На этом этапе:

- ручное указание;
- deterministic project rules;
- будущая отдельная классификация.

Не добавлять LLM-классификацию без тестов.

Категории HIGH_RISK (Decision #2):

- MEDICAL; HEALTH; PHARMACEUTICAL; FINANCIAL; INVESTMENT; LEGAL; TAX; SAFETY; SECURITY; GOVERNMENT_BENEFITS; REGULATED_PRODUCT.

Для HIGH_RISK:

- AUTOMATIC запрещён по умолчанию;
- fact-check обязателен;
- STRICT review обязателен;
- human approval обязателен;
- `HIGH_RISK` нельзя автоматически понизить.

## 9. Подтверждения

```text
PUBLISH CHANNEL VARIANT: <variantId>:<platform>
ENABLE BRAND AUTO PUBLISH: <brandId>:<environment>
ENABLE PROJECT AUTO PUBLISH: <projectId>:<environment>
ENABLE CHANNEL AUTO PUBLISH: <channelId>:<platform>:<environment>
```

Отключение AUTOMATIC:

- не требует опасной фразы;
- журналируется;
- немедленно запрещает новые publish Jobs;
- ожидающие Jobs переводятся в PAUSED, где безопасно;
- выполняющийся Job не прерывается небезопасно.

## 10. Rate limits и расписание

До создания Publication Job:

- project daily limit;
- channel daily limit;
- minimum interval;
- allowed time window;
- scheduledAt;
- provider/platform capabilities;
- уже запланированные Jobs;
- idempotency key.

При лимите:

- Job не создаётся;
- Inbox item;
- точная причина;
- следующий допустимый момент, если известен.

Platform rate limits не выдумывать.

## 11. History и rollback

Каждое изменение policy сохраняет:

- before/after;
- effective diff;
- actor;
- brand/project/channel;
- environment;
- reason;
- confirmation;
- timestamp;
- version.

Rollback создаёт новую версию, не удаляет историю, не меняет завершённые публикации и выполняющиеся Jobs. Отключение AUTOMATIC всегда доступно.

## 12. Effective policy UI

Главный экран настроек показывает:

```text
Режим проекта: AUTOMATIC
Источник: PROJECT_OVERRIDE

Проверка изображений: обязательна
Источник: BRAND_DEFAULT

HIGH_RISK: только вручную
Источник: SYSTEM_RESTRICTION

VK: AUTOMATIC
Дзен: ASSISTED
ОК: DISABLED
```

Вкладки: Бренд, Проект, Каналы, Effective Policy, Расписание, Ограничения, История.

## 13. Инварианты

- Brand default не копируется в проект.
- Project override не меняется вместе с Brand default.
- Channel override не может ослабить system safety.
- TEST/STAGING не публикуют реально.
- PRODUCTION: MANUAL по умолчанию; AUTOMATIC только после exact confirmation phrase + записи подтверждения (Decision #3).
- PRODUCTION AUTOMATIC только после exact confirmation phrase + записи подтверждения (Decision #1).
- HIGH_RISK не получает AUTOMATIC по default; HIGH_RISK не понижается автоматически (Decision #2).
- Владельцы policy — бренд и проект (Decision #1).
- Внутренние лимиты — INTERNAL_POLICY: проект 10/день, канал 3/день, минимальный интервал 60 минут (Decision #6).
- UNKNOWN image rights блокирует AUTOMATIC.
- REJECTED image rights блокирует публикацию.
- Выполняющийся Job сохраняет policy snapshot.
- Все policy changes журналируются.
