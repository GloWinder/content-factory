# Publication Policy Inheritance

Дата: 2026-11-21
Статус: proposed architecture.
Implementation: not started.

## 1. Цель

Задать наследование и разрешение политики публикации:

```text
System default
→ Project override
→ Channel override
```

Наиболее конкретная настройка имеет приоритет. System default не копируется физически в проекты. Проект без настройки наследует System default. Проект с настройкой не меняется при изменении System default.

BrandProfile — паспорт бренда проекта (бизнес, аудитория, tone of voice, визуальный стиль, запрещённые темы, CTA); в Prisma `Project.brandProfile = BrandProfile?`, `BrandProfile.projectId @unique`, `BrandVersion[]` — история версий одного профиля. Publication policy к бренду не привязывается: Project = одна контентная рабочая область одного бренда, политика живёт в `ProjectPublicationPolicy`. Подписи интерфейса: «Бренд проекта» / «Паспорт бренда».

## 2. Режимы

- `DISABLED` — адаптация и preview разрешены; draft/publish запрещены.
- `MANUAL` — человек подтверждает конкретный ChannelContentVariant.
- `ASSISTED` — система создаёт draft/export; финальную публикацию выполняет человек.
- `AUTOMATIC` — публикация после readiness и policy gates.

Глобальный auto-publish toggle запрещён.

## 3. Модели политики

### ProjectPublicationPolicy

Общие настройки публикации проекта. Поля:

- `id`, `projectId`, `environment`;
- `defaultMode`;
- `autopublishAllowed`;
- `requireHumanApproval`;
- `requiredReviewProfile`;
- `requireFactCheck`, `requireContentCritic`, `requireImageRights`;
- `blockUnknownImageRights`, `blockHighRiskContent`;
- `maxPublicationsPerDay`, `maxPublicationsPerChannelPerDay`;
- `allowedTimeWindowsJson`, `minimumIntervalMinutes`;
- `version`, `createdAt`, `updatedAt`, `updatedBy`, `approvedBy`, `approvalReason`, `confirmation`, `approvedAt`.

Nullable-поле = `INHERIT` от System default. Не добавлять отдельный boolean «наследовать» для каждого параметра, если уже есть nullable-поле.

### 3.1 Владелец policy (Decision #1)

- `ProjectPublicationPolicy` — изменяет администратор проекта;
- полноценного RBAC сейчас нет: сохраняются `updatedBy`, `approvedBy`, `approvalReason`, `confirmation`, `approvedAt`, публикуются через AuditLog;
- в PRODUCTION включение AUTOMATIC всегда требует exact confirmation phrase + записи подтверждения;
- платформенный RBAC — следующий этап.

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
- источник каждого значения (`SYSTEM_DEFAULT`, `PROJECT_SETTING`, `CHANNEL_OVERRIDE`, `ENVIRONMENT_RESTRICTION`, `SAFETY_RESTRICTION`);
- inheritance chain;
- blocking rules;
- reasons;
- required confirmations;
- policy version;
- `draftAllowed`, `scheduleAllowed`, `realPublishAllowed`.

Пример:

```text
publicationMode: AUTOMATIC
source: PROJECT_SETTING

requireImageRights: true
source: PROJECT_SETTING

realPublishingAllowed: false
source: ENVIRONMENT_TEST_RESTRICTION
```

## 5. Приоритет

```text
effectivePublicationPolicy =
  channel.policyOverride
  ?? project.policySetting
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

Project: nullable-поля = `INHERIT` от System default.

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
- project/channel;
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
Источник: PROJECT_SETTING

Проверка изображений: обязательна
Источник: PROJECT_SETTING

HIGH_RISK: только вручную
Источник: SYSTEM_RESTRICTION

VK: AUTOMATIC
Дзен: ASSISTED
ОК: DISABLED
```

Вкладки: Проект, Каналы, Effective Policy, Расписание, Ограничения, История. Паспорт бренда (BrandProfile) — отдельный раздел.

## 13. Инварианты

- System default не копируется в проект.
- Явные настройки проекта не меняются вместе с System default.
- Channel override не может ослабить system safety.
- TEST/STAGING не публикуют реально.
- PRODUCTION: MANUAL по умолчанию; AUTOMATIC только после exact confirmation phrase + записи подтверждения (Decision #3).
- PRODUCTION AUTOMATIC только после exact confirmation phrase + записи подтверждения (Decision #1).
- HIGH_RISK не получает AUTOMATIC по default; HIGH_RISK не понижается автоматически (Decision #2).
- Владелец policy — администратор проекта (Decision #1).
- Внутренние лимиты — INTERNAL_POLICY: проект 10/день, канал 3/день, минимальный интервал 60 минут (Decision #6).
- UNKNOWN image rights блокирует AUTOMATIC.
- REJECTED image rights блокирует публикацию.
- Выполняющийся Job сохраняет policy snapshot.
- Все policy changes журналируются.
