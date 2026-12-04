# CAMPAIGN CALENDAR — отчёт о реализации

**Ветка:** `feature/content-factory-campaign-calendar` (base: `main` @ `5b21d56`)
**Worktree:** `C:\Users\ADMIN\Desktop\Контент\worktrees\campaign-calendar`
**Дата:** 2026-12-04
**Статус:** READY_FOR_INDEPENDENT_REVIEW

---

## 1. Что реализовано

### 1.1. Модели данных (чисто additive-миграция)

Миграция `20261204120000_campaign_calendar`: **53 CREATE, 0 DROP, 0 ALTER** (проверено `Select-String "DROP|ALTER TABLE"` → 0 совпадений).

| Модель | Назначение |
|---|---|
| `ContentStrategy` | Контент-стратегия проекта: цель, горизонт, рубрики, частоты каналов, evergreen/promo-доли, уровень автоматизации. `@@unique(projectId)` — одна стратегия на проект. |
| `ContentPlan` | Контент-план на период: `generatorKey` для идемпотентности генерации. |
| `ContentPlanSlot` | Место плана: канал, дата/время, рубрика, статус (11 значений), research basis, кампания, manual override. |
| `Campaign` | Кампания: 8 типов, 6 статусов, 6 режимов повторения, 4 after-end действия, период `[startAt; endAt]`, каналы/рубрики/темы, запрещённые формулировки, промокод, version. |
| `CampaignVariant` | Вариант материала под кампанию: `@@unique([campaignId, articleId])` — идемпотентность. **Не мутирует исходный Article/ArticleVersion.** |
| `ChannelVariant` | Версия для площадки: `@@unique([sourceArticleId, channelId])`, детерминированные правила, CTA. **Исходник не мутируется.** |
| `PublicationPackage` | Публикационный комплект: `@@unique([slotId, channel])`, черновик без отправки, approval. |

Все JSON-поля — String-колонки (паттерн проекта). Именованные Prisma relations для повторяющихся моделей: `SlotChannel`, `SlotTopic`, `SlotArticle`, `SlotCampaign`, `SlotCampaignVariant`, `SlotPublicationPackage`, `CampaignVariantSourceArticle`, `CampaignVariantArticle`, `CampaignVariantChannelVariant`, `ChannelVariantSource`, `ChannelVariantChannel`, `PublicationPackageArticle`, `PublicationPackageChannelVariant`.

### 1.2. Доменная логика (`src/lib/campaign.ts`, `src/lib/content-plan.ts`)

- `isCampaignActive` — период + статус ACTIVE + enabled.
- `effectiveCampaign` — решение с объяснением (reason): каналы, рубрики, каждый N-й материал, выбранные темы, лимит упоминаний, manual exclusion.
- `standaloneSlotsPerWeek` — акционные материалы в неделю (MIXED/STANDALONE_ONLY).
- `afterEndBehavior` — что происходит после окончания.
- `noResearchBasis` — честная пометка без исследования: «Предложение основано на настройках проекта, но не подтверждено актуальным исследованием».
- `researchBasisFromRun` — stale-проверка по `maxAgeDays`, предупреждение при устаревании.
- `findSlotConflict` — конфликт времени в канале.
- `evaluateSlotReadiness` — readiness-проверки с человеческими объяснениями.
- `channelProfileRules` — детерминированные правила площадок (Telegram/MAX/VK) **без model call**.
- `horizonWeeks` — горизонты планирования.

### 1.3. Действия (server actions)

| Действие | Идемпотентность | Инварианты |
|---|---|---|
| `saveStrategyAction` | upsert по projectId | audit |
| `generateContentPlanAction` | `generatorKey` — повторный запуск не создаёт дубликат | research basis, слоты по частотам/рубрикам |
| `transitionSlotAction` | — | manual override + audit |
| `moveSlotAction` | — | конфликт времени в канале, manual override + audit |
| `createChannelVariantAction` | `@@unique` + предпроверка | исходник не мутируется, provenance |
| `createCampaignAction` | — | DRAFT-статус, дефолтный запрет гарантий результата |
| `transitionCampaignAction` | — | запрет re-activate FINISHED |
| `applyCampaignToArticleAction` | `@@unique([campaignId, articleId])` | исходник не мутируется, отказ вне периода, provenance |
| `excludeFromCampaignAction` | — | manual override + audit |
| `previewCampaignApplicationAction` | read-only | — |
| `preparePublicationPackageAction` | `@@unique` + предпроверка | черновик без отправки |
| `approvePublicationPackageAction` | — | утверждение человеком, без публикации |

### 1.4. Страницы ( SIMPLE UX, русские labels)

- `/planning` — Контент-стратегия: форма стратегии, частоты по каналам, уровни автоматизации, честная пометка про автопубликацию («Будет добавлено на этапе публикационных интеграций»).
- `/planning/plan` — Контент-план: генерация, список планов, слоты таблицей.
- `/planning/calendar` — Календарь: месяц/неделя grid + список.
- `/planning/queue` — Очередь материалов: статусы, фильтр, readiness.
- `/planning/campaigns` — Кампании: форма создания (тип, даты, offer/CTA/промокод, recurrence, каналы, запрещённые формулировки), список с Запустить/Приостановить/Завершить.

Навигация: группа «Планирование» в NAV + SIMPLE_HREFS, иконка `calendar`.

### 1.5. Backlog-фикс: /research/[id] overflow 91px @ 390px

**Диагностика (playwright, viewport 390×844):** overflow 121px → источник: grid-колонки `xl:grid-cols-3` без `min-w-0` (min-width:auto → min-content длинного `pre` с curl-примером растягивал layout).

**Минимальный фикс:** `min-w-0` на обоих детях grid (`space-y-5 xl:col-span-2` и `space-y-5`). Плюс ранее: `break-words` на td keyword-фраз, `break-all` на fingerprint, `break-words` в PageHeader title.

**Проверка:** `/research/[id]` @ 390px → overflow **0** (был 121). Regression-тест `tests/research-detail-mobile.test.ts` (4 проверки).

---

## 2. Проверки (гейты)

| Гейт | Результат |
|---|---|
| `prisma validate` | ✅ valid |
| `prisma migrate deploy` (свежая изолированная БД) | ✅ 46/46 миграций, включая новую |
| `npm run db:generate` | ✅ exit 0 |
| `npm run typecheck` | ✅ 0 ошибок |
| `npm run lint` | ✅ 0 errors, 3 warnings (= baseline UX Phase B: build-mirror.mjs, style-references.ts, style-references-editor.tsx) |
| `npm test` (unit) | ✅ 60 files, **524/524** (включая новые campaign.test.ts 36, content-plan.test.ts 25, research-detail-mobile.test.ts 4) |
| `npx next build --webpack` | ✅ success, все /planning/* маршруты в выводе |
| `npm run test:e2e:campaign-calendar` | ✅ **8 сценариев OK**, model calls: 0, публикации: 0, network: localhost only |
| `git diff --check` | ✅ clean |
| Secret scan (20 файлов) | ✅ clean |

### E2E-сценарии (scripts/e2e-campaign-calendar.ts, изолированная test DB)

1. **Личный блог:** стратегия RECOMMENDATIONS_ONLY, план без исследования — честная пометка; идемпотентность generatorKey.
2. **Умный дом:** план с утверждённым исследованием (confirmed), stale-предупреждение (120 дн. > 90), конфликт слотов.
3. **Салон красоты («Новогодняя запись»):** 3 канала (MAX/Telegram/ВКонтакте); активна в середине периода (01.12—08.01); **каждый 3-й материал** (индексы 2, 5); **1 акционный в неделю**; **запрет гарантий результата** (2 формулировки); **после окончания вставки прекращаются, обычный план восстанавливается**; CampaignVariant создаётся, **исходный материал не мутирован**; повторный submit отклонён @@unique; исключение материала (manual override) с объяснимым решением.
4. **Кампания до/в/после периода:** вставки только внутри `[startAt; endAt]`; PAUSED не применяется; канальный таргетинг.
5. **Перенос слота:** конфликт времени отклоняется, перенос на свободное время работает, manual override сохранён.
6. **Версии для площадок:** Telegram/MAX/VK правила детерминированы; дубликат отклонён; исходник не изменён.
7. **Публикационный комплект:** черновик PENDING без отправки; повторный submit не создаёт дубликат; утверждение человеком без публикации.
8. **Read-only smoke страниц:** /planning, /planning/plan, /planning/calendar, /planning/queue, /planning/campaigns — HTTP 200, маркеры заголовков.

### Browser walkthrough (playwright)

| Проверка | desktop 1440px | mobile 390×844 |
|---|---|---|
| /planning, /plan, /calendar, /queue, /campaigns | overflow 0, console errors 0 | overflow 0 |
| /research/[id] (с длинными фразами и pre) | — | overflow **0** (было 121/91) |
| Tab/focus | outline auto (браузерный focus ring) | — |
| Empty states | ✅ («пока нет») | — |

Hydration-предупреждения в dev-логе — от браузерных расширений (trancy-ru, caret-color:transparent), не от кода приложения; в playwright-браузере console errors = 0.

---

## 3. Инварианты этапа — подтверждены

- **Кампания НЕ мутирует исходные Topic/Brief/ArticleVersion** — только CampaignVariant/ChannelVariant/PublicationPackage (E2E сценарий 3: articleBefore.title === articleAfter.title && status unchanged; modifierDiffJson.sourceUnchanged: true).
- **Provenance/audit/version/manual override/timestamps** — все действия пишут recordAudit, provenanceJson, manual override, updatedAt (Prisma @updatedAt).
- **Идемпотентность** — generatorKey (план), @@unique (варианты, комплекты), upsert (стратегия).
- **После endAt новые вставки не создаются** — E2E сценарии 3, 4.
- **Честная пометка без исследования** — E2E сценарий 1, unit-тесты research basis.
- **Raw-термины только в «Экспертных подробностях»** — research basis в JSON слотов, в UI — человекочитаемые причины.
- **Уровни автоматизации** — 3 уровня в стратегии; автопубликация NOT_IMPLEMENTED: «Будет добавлено на этапе публикационных интеграций».

## 4. Границы этапа (не реализовано намеренно)

| Возможность | Статус |
|---|---|
| CONTENT STRATEGY / CONTENT PLAN / CALENDAR / QUEUE / CAMPAIGNS / CAMPAIGN VARIANTS / CHANNEL VARIANTS / PUBLICATION PACKAGE | **IMPLEMENTED** |
| REAL PUBLICATION (отправка на MAX/TG/VK) | NOT_IMPLEMENTED (этап публикационных интеграций) |
| AUTOPUBLICATION | NOT_IMPLEMENTED («Будет добавлено на этапе публикационных интеграций») |
| REAL ANALYTICS | NOT_IMPLEMENTED |
| REAL IMAGE GENERATION | NOT_IMPLEMENTED (imagesJson/altTextsJson — заготовки) |

## 5. Запреты — соблюдены

- ❌ push, merge, reset, clean, rebase main — не выполнялись.
- ❌ real model calls в Safe E2E — 0 (CONTENT_FACTORY_MODEL_BACKED_ENABLED=false + детерминированные правила).
- ❌ publication — 0.
- ❌ real image generation — 0.
- ❌ изменение budgets/credentials/.env — нет.
- ❌ cleanup retained runs / retained DB (data/content-factory.db) — не тронута.
- ✅ изолированные test DB: `%TEMP%\opencode\campaign-calendar-test\test.db`, `%TEMP%\opencode\campaign-calendar-fresh\test.db`.

## 6. Коммиты

```
d1bade9 test: cover campaign calendar flow
d90b63e fix: remove research mobile overflow
ecc1a6a feat: add publication package preparation
51e4c01 feat: add content calendar and queue
2beef03 feat: add campaigns and material variants
39a9e2a feat: add content strategy and planning models
```

Base: `5b21d56` (main = origin/main, UX Phase B accepted).

---

**CAMPAIGN CALENDAR PHASE = READY_FOR_INDEPENDENT_REVIEW**
