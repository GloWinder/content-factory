# Multichannel Test Plan

Дата: 2026-11-21
Статус: proposal.
Tests implemented: **no**.
Real network/accounts: **no**.

## 1. Уровни

- Unit — статусы, policy resolver, capabilities, readiness, rights, idempotency.
- Integration — Prisma + services + adapters, TEST DB.
- API/action — expectedStatus/version, confirmations, audit.
- E2E — mock adapters, TestRun cleanup, UI flow.
- Security — transport policy, secrets, rights, unsupported actions.

## 2. Обязательные 37 тестов

| ID | Тест | Уровень | Ожидание |
|---|---|---|---|
| MC-01 | одна ArticleVersion → несколько variants | integration | WordPress/Дзен/VK/OK variants, canonical не изменён |
| MC-02 | разные форматы одной площадки | integration | DZEN ARTICLE и POST независимы |
| MC-03 | независимые статусы variants | integration | approval одного не меняет другой |
| MC-04 | ArticleVersion change → OUTDATED | integration | unpublished → OUTDATED, published не меняется |
| MC-05 | проект наследует System default | unit/integration | effective value = system, source=SYSTEM_DEFAULT |
| MC-06 | Project настройки имеют приоритет | unit | source=PROJECT_SETTING |
| MC-07 | Channel override имеет приоритет | unit | source=CHANNEL_OVERRIDE |
| MC-08 | изменение System default влияет только на проекты без настроек | integration | inherited changed, explicit setting unchanged |
| MC-09 | Явные настройки проекта не изменяются вместе с System default | integration | explicit setting preserved |
| MC-10 | TEST использует только MOCK | integration | real adapter недоступен |
| MC-11 | STAGING не публикует реально | integration | только MOCK/EXPORT |
| MC-12 | PRODUCTION AUTOMATIC требует подтверждение | action | exact phrase; wrong phrase rejected |
| MC-13 | human approval применяется по effective policy | unit/action | required/optional respected |
| MC-14 | UNKNOWN image rights блокирует AUTOMATIC | unit/integration | readiness false |
| MC-15 | REJECTED image rights блокирует публикацию | unit/integration | publish blocked |
| MC-16 | обязательная атрибуция сохраняется | unit/integration | manifest, preview, payload |
| MC-17 | HIGH_RISK запрещает AUTOMATIC by default | unit | safety restriction |
| MC-18 | rate limit проверяется до Job | unit/integration | no Job, Inbox item |
| MC-19 | allowed time window учитывается | unit | publish blocked outside window |
| MC-20 | minimum interval учитывается | unit | next allowed time |
| MC-21 | unsupported adapter action запрещена | unit | `UNSUPPORTED_CAPABILITY` |
| MC-22 | mock status sync работает | integration | mock://, status sync |
| MC-23 | transient/permanent errors различаются | integration | retry vs stop |
| MC-24 | retry policy не дублирует публикацию | integration | one remote publication |
| MC-25 | idempotency предотвращает повторный publish | integration | duplicate no-op |
| MC-26 | Job сохраняет полный snapshot | integration | variant, policies, effective policy, rights, routing, readiness |
| MC-27 | изменение policy не меняет текущий Job | integration | snapshot immutable |
| MC-28 | отключение AUTOMATIC блокирует новые Jobs | action/integration | no new publish Job; waiting paused |
| MC-29 | история содержит источник каждого значения | unit/integration | policy history diff + source |
| MC-30 | rollback создаёт новую версию | integration | history preserved |
| MC-31 | Preference events сохраняются | integration | 9 event types, platform/format metadata |
| MC-32 | TestRun cleanup удаляет только тестовые данные | integration | test rows removed, global/real rows remain |
| MC-33 | AuditLog содержит publication decision trail | integration | actor, reason, policy source, confirmation |
| MC-34 | PRODUCTION AUTOMATIC требует exact confirmation phrase | action | correct phrase ok, wrong phrase rejected, record сохранён |
| MC-35 | HIGH_RISK блокирует AUTOMATIC по умолчанию | unit/integration | AUTOMATIC forbidden; STRICT + fact-check + human approval forced |
| MC-36 | внутренние лимиты — INTERNAL_POLICY (Decision #6) | unit | проект 10/день, канал 3/день, мин. интервал 60 мин; источник INTERNAL_POLICY |
| MC-37 | rollback policy создаёт новую версию, история сохраняется | integration | новая версия, history preserved, не меняются completed publications/jobs |

## 3. Security tests

| ID | Проверка | Ожидание |
|---|---|---|
| SEC-01 | publisher permissions | нет browser/shell/CMS API |
| SEC-02 | adapter config | секреты не читаются из variant/article payload |
| SEC-03 | TEST real transport | отклонён |
| SEC-04 | rights UNKNOWN | auto-publish blocked |
| SEC-05 | unsupported unpublish | отклонён |
| SEC-06 | auto-publish global toggle | отсутствует |
| SEC-07 | PRODUCTION confirmation | обязательна |
| SEC-08 | AuditLog snapshot | нет секретов в details |
| SEC-09 | mock network | zero outbound calls |
| SEC-10 | browser-assisted | требует human action, не auto-login |
| SEC-11 | policy override | не может ослабить system safety |
| SEC-12 | HIGH_RISK | AUTOMATIC blocked |
| SEC-13 | PRODUCTION AUTOMATIC | exact confirmation phrase required; wrong phrase rejected; record в AuditLog |
| SEC-14 | project policy ownership | change without project admin → blocked; override weakening system safety → blocked |

## 4. Fixtures

- `ARTICLE_VERSION_V1`, `V2`;
- 4 channels: WordPress, DZEN, VK, OK;
- formats: ARTICLE, POST, LINK_POST, MEDIATOPIC;
- VK formats (first slice): [POST]; VK transports: MOCK, EXPORT; VK default mode: ASSISTED;
- system/project/channel policy combinations: inherit, project setting, channel override, conflicting;
- content risk: STANDARD, SENSITIVE, HIGH_RISK;
- images: ALLOWED, ATTRIBUTION_REQUIRED, UNKNOWN, REJECTED;
- mock modes: success, transient, permanent, rate_limit;
- platform capabilities with unknown values.

## 5. Environment matrix

| Environment | Transport | Modes | Real publish |
|---|---|---|---|
| TEST | MOCK | MANUAL (DISABLED/MANUAL/ASSISTED); AUTOMATIC mock-only | forbidden |
| STAGING | MOCK/EXPORT | ASSISTED; DISABLED/MANUAL/ASSISTED | forbidden |
| PRODUCTION | configured real transport | MANUAL; AUTOMATIC after exact confirmation phrase + record | allowed |

## 6. Idempotency cases

- same variant + channel + platform + publish intent;
- duplicate click;
- retry after timeout;
- remote already exists;
- remote ID mismatch;
- schedule twice;
- unpublish twice;
- policy changed between attempts (old Job keeps snapshot).

## 7. TestRun cleanup

- create test project;
- create variants, publications, remote snapshots, rights, project/channel policies;
- run cleanup;
- assert no test rows;
- assert global PlatformCapabilities remain;
- assert published real rows untouched.

## 8. Acceptance gates

- all 37 tests pass;
- all security tests pass;
- no real network in TEST;
- no production auto-publish without confirmation phrase;
- internal limits enforced as INTERNAL_POLICY;
- HIGH_RISK blocked from AUTOMATIC;
- no secrets in logs/audit;
- no second publication table;
- WordPress regression tests pass;
- existing `npm run typecheck`, `lint`, `test`, `build` pass.
