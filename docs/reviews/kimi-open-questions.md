# Kimi Audit — Open Questions

Дата: 2026-11-21
Источник: [`kimi-architecture-audit.md`](kimi-architecture-audit.md), [`kimi-findings.json`](kimi-findings.json).

## 1. Блокируют P0/P1

| # | Вопрос | Почему нужен | Возможные ответы | Блокирует |
|---|---|---|---|---|
| Q01 | Допускается ли сетевой доступ к приложению (LAN/tunnel/reverse proxy) или только loopback? | KA-001: auth model зависит от этого | loopback only / loopback + explicit token / full session | P0, KA-001 |
| Q02 | Кто является `actor` для mutations, пока нет RBAC? | AuditLog сейчас всегда `local-user` | single local operator / per-client token / user session | P0, KA-001 |
| Q03 | Какие хосты разрешены для server-side fetch изображений? | KA-002: нужен allowlist | только configured providers / any public http(s) / upload only | P0, KA-002 |
| Q04 | Что делать с redirect и private IP при загрузке? | SSRF protection | block all / resolve + block private + recheck each hop | P0, KA-002 |
| Q05 | Idempotency: использовать Job.dedupeKey как единственный ключ или отдельный Publication key? | KA-003, KA-006: влияет на схему и backfill | existing dedupeKey / new unique key / operation table | P0, KA-003/006 |
| Q06 | Какой локальный статус использовать при «remote publication exists, local unknown»? | KA-004: нужен безопасный recovery | current `failed` + Inbox / new `RECONCILE_REQUIRED` / waiting-user Job | P0, KA-004 |
| Q07 | Достаточно ли обновить docsили нужен общий capability registry как источник истины для кода? | KA-005: docs-code расхождение | docs only / single registry + test | P1, KA-005 |
| Q08 | Оставляем один current variant или храним immutable revision на каждую адаптацию? | KA-008: unique constraint мешает history | current-only / include adaptationVersion in key / revision table | P1, KA-008 |
| Q09 | Откуда брать timezone расписания — браузер, проект или канал? | KA-009: DST и window | browser IANA / project / channel override | P1, KA-009 |
| Q10 | Считать ли EXPORT отдельным доставленным результатом (`EXPORTED`) или требовать PUBLISHED? | KA-010: иначе ложный статус | separate outcome / PUBLISHED with artifact flag | P1, KA-010 |
| Q11 | Кем и где фиксируется trust boundary для внешнего research-контента? | KA-011: prompt injection | skill rule / structured payload / human-only review | P1, KA-011 |
| Q12 | Какие тесты обязательны перед первой mock-реализацией: только unit или E2E+fault injection? | KA-015, KA-016 | unit only / +safe E2E / +chaos | P1 |
| Q13 | Какая политика архивации для Channel/Publication/AuditLog? | KA-017: каскад удаляет факты | hard delete / archive + retention / export then delete | P1 |
| Q14 | Какова политика проверки EXIF и clipboard/external изображений? | KA-019: приватность | strip all / preserve with warning / reject | P1/P2 |

## 2. До реальной интеграции площадок

| # | Вопрос | Возможные ответы | Блокирует |
|---|---|---|---|
| Q15 | Статусы через webhook или polling `getStatus`? | polling only / signed webhooks + polling fallback | P2, KA-029 |
| Q16 | Что делать с late/out-of-order webhook? | version/order guard / last-write-wins | P2, KA-029 |
| Q17 | Нужен ли scope у API token? | read/write/publish scopes / один общий | P2, KA-018 |
| Q18 | Какие image licenses считать допустимыми по умолчанию? | allowlist / manual rights review only | P2, KA-020 |
| Q19 | Cross-posting: разрешить одну статью во все каналы без canonical? | explicit canonical + delay / different angle / export-only | P2, KA-021 |
| Q20 | Нужен ли backup/restore rehearsal как обязательный шаг перед migration apply? | да / нет | P2, KA-026 |
| Q21 | Какой RPO/RTO для SQLite и audit history? | 24h / 1h / not defined | P2, KA-026 |
| Q22 | Требуется ли routing по contentRisk/языку/platform уже для адаптации? | да с snapshots / оставить WRITER_MODEL + human approval | P2, KA-023 |

## 3. Можно отложить (P3)

| # | Вопрос |
|---|---|
| Q23 | Есть ли измеренная экономия от fact pack/caching до оптимизации Tokens? |
| Q24 | Нужен ли отдельный Novice/Expert UI или достаточно «Показать детали»? |
| Q25 | Откуда взять первые реальные performance metrics до включения CHANNEL_ANALYTICS_SYNC? |

## 4. Зафиксированные решения (не требуют повторного вопроса)

- R01 — publication contour один; `Publication` центральная сущность.
- R02 — иерархия политики `System → Project → Channel`; BrandPublicationPolicy не создаётся.
- R03 — `Project = одна рабочая область одного бренда`, `BrandProfile = паспорт бренда проекта`; `BrandVersion[]` — история одного профиля.
- R04 — общая сущность Brand появляется только при подтверждённом сценарии «один бренд → несколько проектов».
- R05 — первый вертикальный срез: VK POST → MOCK → EXPORT; VK API не подключается.
- R06 — AUTOMATIC OFF по умолчанию; PRODUCTION требует явное подтверждение.
- R07 — реальные аккаунты, MCP, секреты и AI detector не подключаются в текущем этапе.

## 5. Модель аудита

Запрошена модель Kimi K3.1 Pro. Провайдер не сообщил `actual response model`; пользователь разрешил продолжить на текущей модели. Отчёт не подтверждает и не отрицает identity модели и не должен использоваться как доказательство прогона под конкретную модель.

```text
waitingFor = KIMI_ARCHITECTURE_AUDIT_REVIEW
```
