# Multichannel Test Plan

Дата: 2026-11-21
Статус: proposal.
Tests implemented: **no**.
Real network/accounts: **no**.

## 1. Уровни

- Unit — статусы, capabilities, readiness, rights, idempotency.
- Integration — Prisma + services + adapters, TEST DB.
- API/action — expectedStatus/version, confirmations, audit.
- E2E — mock adapters, TestRun cleanup, UI flow.
- Security — transport policy, secrets, rights, unsupported actions.

## 2. Обязательные тесты

| ID | Тест | Уровень | Ожидание |
|---|---|---|---|
| MC-01 | одна ArticleVersion → несколько variants | integration | WordPress/Дзен/VK/OK variants, canonical не изменён |
| MC-02 | разные форматы одной площадки | integration | DZEN ARTICLE и POST независимы |
| MC-03 | независимые статусы variants | integration | approval одного не меняет другой |
| MC-04 | ArticleVersion change → OUTDATED | integration | unpublished → OUTDATED, published не меняется |
| MC-05 | rights UNKNOWN блокирует auto-publish | unit/integration | readiness false, manual allowed only with confirmation |
| MC-06 | attribution сохраняется | unit/integration | manifest, preview, payload содержат attribution |
| MC-07 | TEST разрешает только MOCK | integration | real adapter недоступен |
| MC-08 | STAGING не публикует реально | integration | только MOCK/EXPORT |
| MC-09 | PRODUCTION требует подтверждение | action | exact phrase; wrong phrase rejected |
| MC-10 | auto-publish отдельно по каналу | integration | channel A on, B off |
| MC-11 | DeliveryAdapter capability validation | unit | unsupported capability → `UNSUPPORTED_CAPABILITY` |
| MC-12 | unsupported action запрещена | unit | unpublish без capability отклонён |
| MC-13 | mock remote status | integration | mock://, status sync |
| MC-14 | transient failure | integration | retry allowed, attempts recorded |
| MC-15 | permanent failure | integration | no retry, FAILED, failureCode |
| MC-16 | rate limit | integration | backoff, no infinite loop |
| MC-17 | idempotency | integration | duplicate publish не создаёт вторую remote publication |
| MC-18 | Job snapshot | integration | ArticleVersion, variant, brand, preference, capabilities, adapter version, routing, rights, environment |
| MC-19 | Preference events | integration | 9 new event types, platform/format metadata |
| MC-20 | TestRun cleanup | integration | variants/rights/remote/policies удалены, global capabilities сохранены |
| MC-21 | AuditLog | integration | create/approve/schedule/publish/toggle/rights/errors |
| MC-22 | expectedStatus/version | action | stale mutation rejected |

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

## 4. Fixtures

- `ARTICLE_VERSION_V1`, `V2`;
- 4 channels: WordPress, DZEN, VK, OK;
- formats: ARTICLE, POST, LINK_POST, MEDIATOPIC;
- images: ALLOWED, ATTRIBUTION_REQUIRED, UNKNOWN, REJECTED;
- mock modes: success, transient, permanent, rate_limit;
- rights manifests;
- platform capabilities with unknown values.

## 5. Environment matrix

| Environment | Transport | Auto-publish |
|---|---|---|
| TEST | MOCK only | off |
| STAGING | MOCK/EXPORT | off by default |
| PRODUCTION | configured real transport | off; manual only until policy enabled |

## 6. Idempotency cases

- same variant + channel + platform + publish intent;
- duplicate click;
- retry after timeout;
- remote already exists;
- remote ID mismatch;
- schedule twice;
- unpublish twice.

## 7. TestRun cleanup

- create test project;
- create variants, publications, remote snapshots, rights, policies;
- run cleanup;
- assert no test rows;
- assert global PlatformCapabilities remain;
- assert published real rows untouched.

## 8. Acceptance gates

- all security tests pass;
- no real network in TEST;
- no production auto-publish;
- no secrets in logs/audit;
- no second publication table;
- WordPress regression tests pass;
- existing `npm run typecheck`, `lint`, `test`, `build` pass.
