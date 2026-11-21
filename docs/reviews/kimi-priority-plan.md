# Kimi Audit — Priority Plan

Дата: 2026-11-21
Основа: [`kimi-findings.json`](kimi-findings.json), 29 findings.

## 1. Принцип приоритизации

- **P0** — блокирует безопасность или целостность данных: исправить до любого сетевого доступа и до mock-реализации.
- **P1** — исправить до первой mock-реализации вертикального среза VK.
- **P2** — исправить до подключения реальной площадки.
- **P3** — можно отложить до масштабирования/первых метрик.

## 2. P0 — 4 пункта

| ID | Действие | Exit criteria |
|---|---|---|
| KA-001 | Запретить не-loopback без явного флага; добавить аутентизацию и реального `actor` для всех mutations | mutation без токена при удалённом доступе отклоняется; AuditLog содержит actor; docs обновлены |
| KA-002 | Центральный `safeFetch` для изображений:scheme/host allowlist, block private IP, redirect recheck, timeout, streaming limit, magic bytes | Тесты SSRF/redirect/oversize/MIME pass |
| KA-003 | Атомарный переход в `PUBLISHING`/`SCHEDULING` и уникальный idempotency key **до** вызова адаптера | Два параллельных publish дают один remote-вызов |
| KA-004 | Reconciliation при ошибке: `getStatus`/`findBySlug`, затем `published` или `waiting-user` | Timeout после remote success восстанавливает корректный статус |

## 3. P1 — 13 пунктов

| ID | Действие | Exit criteria |
|---|---|---|
| KA-005 | Привести docs в соответствие с publish path; capability registry как источник истины | Тест соответствия docs/code |
| KA-006 | Уникальный `(projectId, idempotencyKey)` где non-null | Дубли вставки невозможны |
| KA-007 | Relations/FK и onDelete для новых моделей; порядок cleanup | Нет сирот и cross-project ссылок |
| KA-008 | Зафиксировать current-only variant или явную revision модель | Повторная адаптация/test проходит |
| KA-009 | `scheduleTimeZone`, wall-clock intent, DST и time-window tests | Два TZ и DST pass |
| KA-010 | `EXPORTED` отдельно от `PUBLISHED`; уникальный exportId/версия в имени | Повторный export не перезаписывает |
| KA-011 | Untrusted-content rule в general research skill и structured trust boundary | Fixture с инструкцией не влияет на finding |
| KA-012 | Временный файл + commit/rename + cleanup on failure | Нет orphan файлов при DB error |
| KA-013 | Claim-level fact preservation в readiness variant/diff | Изменённое число блокирует публикацию |
| KA-014 | Decision JSON в AuditLog для ручных draft/export | Решение воспроизводимо |
| KA-015 | `test:all` и обязательный safe E2E; CI workflow | Зелёный прогон включает E2E |
| KA-016 | Fault injection `failAfterRemoteSuccess` и scheduler concurrency | Crash/двойной claim воспроизводимы и чинятся |
| KA-017 | Архивация вместо физического удаления Publication/AuditLog | Удалённый канал не стирает историю |

## 4. P2 — 9 пунктов

| ID | Фокус |
|---|---|
| KA-018 | Scopes/rate limit для Bearer token |
| KA-019 | EXIF strip, magic bytes, personalDataRisk |
| KA-020 | Перепроверка прав после license change/crop |
| KA-021 | Cross-posting и canonical policy |
| KA-022 | Content hash/quote provenance у Source |
| KA-023 | Routing adaptation по contentRisk/языку с явным snapshot |
| KA-025 | Онбординг до первого канала/export |
| KA-026 | Backup/restore rehearsal до migration apply |
| KA-029 | Webhook signature/replay/ordering или polling-only контракт |

## 5. P3 — 3 пункта

| ID | Фокус |
|---|---|
| KA-024 | Переиспользование fact pack и платформенного diff вместо полного context |
| KA-027 | Novice/expert — читаемые объяснения и раскрытие деталей |
| KA-028 | Метрики после публикации и feedback в topics |

## 6. Новые тесты для тест-плана

Существующие MC-01..MC-37 оставляем; добавляем:

| ID | Тест | Приоритет |
|---|---|---|
| MC-38 | Аутентификация mutation и actor в AuditLog | P0 |
| MC-39 | SSRF/redirect/oversize/MIME при импорте изображения | P0 |
| MC-40 | Параллельный publish/schedule/createDraft — один remote-вызов | P0 |
| MC-41 | Timeout после remote success — reconciliation | P0 |
| MC-42 | Docs/code capability consistency | P1 |
| MC-43 | Уникальный idempotency key в БД | P1 |
| MC-44 | FK/tenancy и cleanup order новых моделей | P1 |
| MC-45 | Повторная адаптация и версионность variant | P1 |
| MC-46 | DST/timezone/time window | P1 |
| MC-47 | EXPORTED != PUBLISHED, уникальный export package | P1 |
| MC-48 | Untrusted research content/prompt injection | P1 |
| MC-49 | Crash после remote success, webhook до remoteId | P1 |
| MC-50 | Claim preservation canonical vs variant | P1 |
| MC-51 | Backup/restore и migration rehearsal | P2 |
| MC-52 | Webhook signature/replay/ordering | P2 |

## 7. Ворота для первого вертикального среза VK

До начала кода VK mock slice должны быть закрыты: KA-001, KA-002, KA-003, KA-004, KA-005, KA-006, KA-007, KA-008, KA-009, KA-010, KA-013, KA-015, KA-016.

Проверка перед сдачей среза:

```text
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e:safe
test:all (новый script с E2E)
```

## 8. Что не делать

- Не создавать вторую publication-очередь, второй readiness или второй preference store.
- Не вводить Brand entity и BrandPublicationPolicy до подтверждённого сценария «один бренд → несколько проектов».
- Не выдумывать platform limits: `UNKNOWN/null` до официального источника.
- Не подключать реальные VK API, bot/browser auto-publish, аккаунты и секреты в текущем этапе.
- Не добавлять PublicationPolicyDecision и PerformanceMetric без первого подтверждённого use case.

```text
waitingFor = KIMI_ARCHITECTURE_AUDIT_REVIEW
```
