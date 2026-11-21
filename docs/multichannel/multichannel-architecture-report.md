# Multichannel Architecture Report

Дата: 2026-11-21
Ветка: `feature/multichannel-architecture`
Статус: architecture proposal for review.
Migration applied: **no**.
Real platform integrations: **not connected**.
Real publications: **not performed**.

## 1. Итог

Подготовлена мультиканальная архитектура без второго publication-контура и без production implementation.

Целевая цепочка:

```text
ArticleVersion
→ ChannelContentVariant
→ Publication
→ DeliveryAdapter
→ RemotePublication
```

WordPress остаётся одним из DeliveryAdapter. `Publication` сохраняется как центральная сущность факта доставки.

## 2. Переиспользуемые компоненты

| Компонент | Решение |
|---|---|
| Project/environment | без изменений; TEST/STAGING/PRODUCTION policy |
| BrandProfile/BrandVersion | существующий бренд-контур; к нему привязывается BrandPublicationPolicy |
| Channel | расширяется platform/policy/transport/overrides |
| Article | canonical content без platform-полей |
| ArticleVersion | immutable source для adaptation |
| Publication | центральный delivery lifecycle |
| ImageAsset | asset registry + ImageRightsManifest |
| Job/JobLog | новые channel job types и delivery snapshot |
| AuditLog/StatusHistory | все mutations и delivery events |
| TestRun | новые таблицы участвуют в cleanup |
| expectedStatus/version | stale guards |
| readiness framework | расширяется variant readiness |
| Model Routing | `CHANNEL_CONTENT_ADAPTATION` → WRITER_MODEL |
| Preference Learning | новые event types и scope |
| Token Efficiency | traces/context/budgets для adaptation |
| Operator Inbox | waiting-user items для variants/rights/publish |
| Mock WordPress | основа общего mock adapter contract |

## 3. Необходимые изменения

1. Additive Prisma schema: BrandPublicationPolicy, ProjectPublicationPolicy, ChannelDeliveryPolicy/overrides, ChannelContentVariant, PlatformCapability, ImageRightsManifest, RemotePublication, PublicationPolicyHistory, Publication links, Job policy/delivery snapshot.
2. DeliveryAdapter interface с explicit capabilities.
3. WordPress adapter wrapper; mock adapters для VK/DZEN/OK.
4. Adaptation taskType и Job `CHANNEL_ADAPTATION`.
5. Validation profiles LIGHT/STANDARD/STRICT.
6. Channel Variant Readiness и OUTDATED propagation.
7. Image rights review и clipboard flow.
8. Web UX: channels, variants, preview, rights, schedule, publish, auto-publish.
9. Preference events и platform/format scope.
10. Test plan и TestRun cleanup extensions.
11. Per-channel delivery policy вместо глобального auto-publish.
12. Environment policy: TEST MOCK (MANUAL default), STAGING MOCK/EXPORT (ASSISTED), PRODUCTION MANUAL (Decision #3).
13. HIGH_RISK: AUTOMATIC запрещён, STRICT + fact-check + human approval, нельзя понизить автоматически (Decision #2).
14. Publication policy ownership: brand vs project (Decision #1).
15. Internal limits as INTERNAL_POLICY: project 10/day, channel 3/day, minimum interval 60 min (Decision #6).
16. VK POST first vertical slice: VK transports MOCK/EXPORT, VK API deferred (Decision #4).

## 3.1. Policy inheritance и resolver

```text
System default
→ BrandPublicationPolicy (existing BrandProfile)
→ ProjectPublicationPolicy
→ Channel overrides
```

- nullable override = INHERIT;
- brand default не копируется в проект;
- project override не меняется при изменении brand default;
- channel override не может ослабить system safety;
- `resolveEffectivePublicationPolicy()` возвращает значение, источник, inheritance chain, blocking rules и allowed actions;
- effective mode: DISABLED / MANUAL / ASSISTED / AUTOMATIC;
- policy version входит в Job snapshot;
- изменение policy не меняет уже запущенный Job.

Подробно: `publication-policy-inheritance.md`.

## 4. Новые сущности

| Сущность | Роль |
|---|---|
| ChannelContentVariant | platform/format adaptation |
| ChannelDeliveryPolicy | per-channel transport/mode/autopublish |
| BrandPublicationPolicy | brand-level publication defaults |
| ProjectPublicationPolicy | project overrides / inheritance |
| PublicationPolicyHistory | before/after/source/rollback history |
| PlatformCapability | versioned limits/recommendations/unknown |
| ImageRightsManifest | rights source of truth |
| RemotePublication | remote identity/status snapshot |
| DeliveryAdapter | code-level transport contract |

## 5. Риски

| Риск | Митигация |
|---|---|
| Второй publication contour | один Publication + relation, запрет новых publication tables |
| Дублирование readiness | расширение существующего readiness framework |
| Фейковые platform limits | UNKNOWN/null без sourceUrl/verifiedAt |
| Фиктивный DZEN API | только EXPORT/BROWSER_ASSISTED/MOCK |
| Смешение canonical и variant | immutable ArticleVersion + separate variant |
| Auto-publish обходит approval | per-channel policy + readiness + confirmation + audit |
| Утечка секретов | adapters не читают .env напрямую; secrets resolution central |
| Test data leak | testRunId на новых таблицах + cleanup |
| Stale variant публикуется | OUTDATED propagation + expectedVersion |
| Duplicate remote publish | idempotencyKey + RemotePublication unique |
| Слишком широкий publisher | SYSTEM_SERVICE без browser/shell/CMS API |
| Потеря фактов при адаптации | fact-check + validation profiles + STRICT |
| Brand default скопирован в проект | inheritance by reference + nullable override |
| Project override потерян при изменении бренда | explicit override precedence + tests |
| Channel override ослабляет safety | system safety restrictions cannot be weakened |
| Policy drift между Job и UI | effective policy snapshot + policy version в Job |

## 6. Platform unknowns

- VK API под первый срез не подключён: скопы и numeric limits VK — UNKNOWN (Decision #4).
- VK API scope и поддержка ARTICLE/LINK_POST;
- OK official widget/API для MEDIATOPIC;
- DZEN export/browser-assisted формат;
- правила атрибуции изображений;
- допустимость auto-publish по каналам;
- remote status semantics и rate limits.

Все неизвестные значения должны храниться как `value = null`, `kind = UNKNOWN`. Числа из эксперимента Qwen не используются.

## 7. Security

- real accounts/API/MCP/secrets не подключались;
- TEST — только MOCK;
- STAGING — MOCK/EXPORT, без реальной публикации;
- PRODUCTION — MANUAL, AUTOMATIC off;
- publisher не получает browser/shell/CMS API;
- rights `UNKNOWN`/`REJECTED` блокируют auto-publish;
- unsupported adapter action возвращает ошибку;
- все mutations — expectedStatus/version + AuditLog;
- mock adapters не делают network calls;
- TestRun cleanup удаляет test rows;
- platform capability без sourceUrl/verifiedAt не может быть HARD_LIMIT;
- brand/project/channel overrides не могут ослабить system safety restrictions;
- DISABLED/MANUAL/ASSISTED/AUTOMATIC разрешаются только effective policy resolver;
- policy snapshot фиксируется в Job до запуска.

## 8. Этапы реализации

1. Architecture freeze и подтверждение platform unknowns.
2. Additive Prisma schema + dry-run backfill WordPress.
3. DeliveryAdapter abstraction + WordPress wrapper + mock adapters.
4. ChannelContentVariant + adaptation job/taskType.
5. Validation profiles + variant readiness + OUTDATED.
6. ImageRightsManifest + clipboard + rights review.
7. Web UX channels/variants/preview/publish.
8. Preference events + Token Efficiency + Audit/TestRun integration.
9. STAGING/PRODUCTION policy + confirmations + HIGH_RISK + internal limits + PRODUCTION confirmation phrase.
10. VK POST first vertical slice (MOCK/EXPORT, MOCK adapter, EXPORT package).
11. Security tests и WordPress regression.

## 9. Проверки

| Проверка | Результат |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0 |
| `npm test` | 32 файла, 246 тестов passed |
| `npm run build` | exit 0 |

Проверки выполнены на docs-only изменении; код приложения, Prisma schema и миграции не изменялись.

## 10. Вопросы, требующие решения пользователя

1. Официальные источники platform limits: какие документы считать authority для WordPress/DZEN/VK/OK?
2. VK: нужен ли API transport в первом implementation или достаточно EXPORT/MOCK?
3. OK: есть ли подтверждённый official widget/API для MEDIATOPIC?
4. DZEN: export-only или browser-assisted с human login?
5. Какие каналы могут иметь AUTOMATIC publish после review?
6. Кто утверждает variant: один reviewer или role-based approval?
7. Нужен ли отдельный `RemotePublication` сразу или transitional externalId достаточно?
8. Какие image licenses допустимы по умолчанию?
9. Нужен ли `PLATFORM_TREND_RESEARCH` в следующем этапе или позже?
10. Какой retention для remote responses и rights manifests?
11. Нужны ли разные default policies для TEST/STAGING/PRODUCTION внутри одного бренда?
12. Какие HIGH_RISK темы должны быть жёстко зафиксированы в system policy?
13. Какие каналы могут первыми использовать AUTOMATIC в PRODUCTION после review?
14. Какой минимальный interval междуVK-публикациями (VK rate limits ещё не подтверждены)?
15. Retention для RemotePublication snapshots — принят.
14. Должен ли rollback policy восстанавливать только policy или также расписание/каналы?
15. Какие лимиты публикаций на день считать внутренней политикой, пока platform limits неизвестны?

## 11. Статус

```text
MULTICHANNEL_ARCHITECTURE_REVIEW = APPROVED_WITH_DECISIONS
waitingFor = VK_MOCK_VERTICAL_SLICE_PLAN_REVIEW
```
