# CONTENT FACTORY INTEGRATION — implementation report

**Дата:** 2026-11-26
**Worktree:** `C:\Users\ADMIN\Desktop\content-factory-integration`
**Ветка:** `feature/content-factory-integration`
**Integration base:** `3656144795035dacfc60aef1ece7bf47eeeb0364` (tip `feature/writer-prompt-modifiers`)
**Final HEAD:** `68547f9d5b45131ec7fc261983e81ccd87446313`
**Ручная приёмка:** пройдена на commit `68547f9d5b45131ec7fc261983e81ccd87446313`
**Merge в `main`:** выполнен — merge commit `f780b1f2e32011e2a9e8b883641fb396123f5df9` (см. раздел 9)
**`main` HEAD:** `04a3e7b067c2a881a566918ce50d5448662eb665`
**Push:** не выполнялся
**waitingFor:** `CONTENT_FACTORY_NEXT_PHASE_SELECTION`

## 1. Статус приёмки

Ручная проверка Content Factory Integration и UX Foundation Phase A пройдена
на commit `68547f9d5b45131ec7fc261983e81ccd87446313`.

| Область | Статус |
| --- | --- |
| CONTENT FACTORY INTEGRATION | ACCEPTED |
| UX SETTINGS FOUNDATION | ACCEPTED |
| SETTINGS HUB | ACCEPTED |
| AUTHOR AND STYLE NAVIGATION | ACCEPTED |
| WRITER PROFILE | ACCEPTED |
| STYLE REFERENCES | ACCEPTED |
| PROMPT MANAGEMENT | ACCEPTED |
| PROMPT VERSIONING | ACCEPTED |
| PROMPT EDITOR SAFETY | ACCEPTED |
| CONTEXTUAL HELP | ACCEPTED |
| SETTINGS HELP REGISTRY | ACCEPTED |
| FIELD TOOLTIPS | ACCEPTED |
| MOBILE HELP POPOVERS | ACCEPTED |
| ACCESSIBLE HELP | ACCEPTED |
| RUSSIAN SETTINGS UX | ACCEPTED |
| HUMAN-READABLE ENUMS | ACCEPTED |
| RUSSIAN VALIDATION ERRORS | ACCEPTED |
| SETTINGS SEARCH | ACCEPTED |
| BREADCRUMBS | ACCEPTED |
| DOCUMENTATION LINKS | ACCEPTED |
| ADVANCED SETTINGS | ACCEPTED |
| EXPERT DETAILS | ACCEPTED |
| UNSAVED CHANGES | ACCEPTED |
| MOBILE 390 PX | ACCEPTED |
| MODEL-BACKED FOUNDATION | ACCEPTED |
| BUDGET EDITOR | ACCEPTED |

Все перечисленные статусы — результат ручной проверки. Реальный product code
этим документом не изменяется.

## 2. Объём интеграции

Интеграционная ветка собрана от `3656144` и объединяет ранее принятые контуры
(`core-content-mvp`, `core-content-simple-ux`, `smart-content-factory-mvp`,
`model-backed-content-factory`, `writer-prompt-modifiers`) с cherry-pick
Style References Core и UX System Phase A.

- Коммитов от integration base: **11**
- Изменённых файлов: **41** (`+2425 / −74`)

| Commit | Назначение |
| --- | --- |
| `988266a` | Style References Core: детерминированные наблюдения |
| `9863bcf` | Навигация на Writer Profile и Style References |
| `e8168d1` | UX Foundation: settings и help-компоненты |
| `15e4808` | UX Foundation: help, status mapping, маршрут prompts |
| `0c671f1` | Prompt Management: versioning MVP |
| `014b101` | Интеграция FieldHelp, settings search и UX E2E |
| `86f51df` | Доступность settings help и guard несохранённых правок |
| `9a3696b` | Исправление docs registry и prompt help |
| `47cac0f` | Адаптивный и keyboard-доступный FieldHelp |
| `a7fedcf` | Завершение русских SIMPLE UX labels и search aliases |
| `68547f9` | E2E fixture Budget Editor (итоговый HEAD) |

## 3. Независимая финальная верификация

Проведена отдельная read-only перепроверка ветки на `68547f9` (независимо от
отчёта исправляющей модели). Все подтверждённые дефекты 1–8 и 10 — **FIXED**;
дефект 9 — **NOT_REPRODUCED**.

| Дефект | Итог |
| --- | --- |
| 1 Style References docs | FIXED |
| 2 Prompt help key | FIXED |
| 3 Mobile `/settings` overflow (390px) | FIXED |
| 4 Mobile FieldHelp (390px) | FIXED |
| 5 Settings search «длина текста» | FIXED |
| 6 Keyboard docs link | FIXED |
| 7 Section-aware docs title | FIXED |
| 8 Russian SIMPLE UX (подтверждённый scope) | FIXED |
| 9 Flaky tests | CONFIRMED как **test isolation defect** (не случайный flaky): воспроизводится при повторном прогоне на той же БД; закрыт — см. раздел 11 |
| 10 Budget Editor E2E fixture | FIXED |

Регрессий не обнаружено: Prompt Management, unsaved-changes guard, Settings Hub,
Writer Profile, Style References, Budget Editor и model-backed mock flow работают.

## 4. Проверки

| Проверка | Результат |
| --- | --- |
| `npm run db:generate` | PASS |
| `npm run typecheck` | PASS |
| `npm run lint` | 0 errors, 3 pre-existing warnings |
| `npm test` (×2) | PASS — 417/417 дважды |
| `npm run build -- --webpack` | PASS |
| E2E `ux-settings-foundation` | PASS |
| E2E `russian-settings-help` | PASS |
| E2E `writer-prompt-modifiers` | PASS (no model calls) |
| E2E `writer-style-references` | PASS (no model calls) |
| E2E `budget-editor-ux` | PASS (scoped fixture, DB restored) |
| E2E `model-backed-factory` (mock) | PASS — calls=4, publications=0 |

Build выполняется через `--webpack`; Turbopack в текущем окружении падает на
junction `node_modules` (известная особенность среды, не дефект ветки).

Приведённые числа — верификация ветки до merge. Повторный прогон тех же гейтов
уже в `main` после merge — в разделе 10.

## 5. Остаточные наблюдения (вне подтверждённого scope)

Не являются дефектами интеграции: существовали до ветки интеграции или лежат
вне подтверждённого списка ручного review.

- Навигационный ярлык «Model Arena» и заголовок `/models/arena` присутствуют с
  baseline `main`; подтверждённый инстанс «Открыть Model Arena» на `/settings`
  переведён в «Открыть сравнение моделей».
- Английские `Section` titles и `StatCard` внутри вкладок `/token-efficiency`
  (например «Largest calls», «Model calls», «Cache», «History»).
- `src/components/style-references-editor.tsx` — строка `Ownership: … · Allowed use: …`
  в списке референсов (рендерится только при наличии референсов; метки формы переведены).
- Узкая подсказка на 390px (`129×904`) — в границах viewport, но визуально длинная.
- ARIA: интерактивная ссылка внутри `role="tooltip"` формально отклоняется от
  строгой практики, поведение при этом полностью доступно.

## 6. Deferred scope

- **Model-backed quality:** `MODEL-BACKED QUALITY = NOT_READY (ARTIFACTS_NOT_RETAINED)`,
  `MODEL-BACKED MANUAL REVIEW = NOT_READY`.
- **Real recovery:** `REAL RECOVERY = AWAITING_USER_APPROVAL`.
- **Monetary cost guard:** `NOT_IMPLEMENTED / UNKNOWN` (провайдер не возвращает pricing).
- **Publication / Publication Analyzer:** не реализованы; реальный вызов CMS отключён.
- **Real Wordstat / SERP / competitor retrieval:** fixture-only, вне scope.
- **Style References:** URL/PDF/DOCX, анализ стиля моделью и fine-tuning — отложены.
- **Preference Learning:** PRODUCTION-профиль только вручную (`APPROVE PREFERENCE PROFILE: …`).
- **UX System:** реализована только Phase A; последующие фазы не начаты.
- **Multichannel publishing:** принята архитектура, реализация отдельно.
- **Retained real runs:** не очищались (по указанию приёмки).

## 7. Рекомендуемый следующий этап

Этап **не начинается автоматически**. Кандидаты для выбора
(`waitingFor = CONTENT_FACTORY_NEXT_PHASE_SELECTION`):

1. **MODEL-BACKED REAL QUALITY REVIEW + RECOVERY** — снять `NOT_READY` по quality,
   выполнить согласованный real recovery; следующий шаг по контуру генерации.
2. **CONTENT FACTORY UX SYSTEM PHASE B** — продолжение UX-контура после принятой Phase A.
3. **MULTICHANNEL PUBLICATION** — реализация принятой архитектуры публикации.

## 8. Безопасный integration / merge plan (выполнен — факт в разделе 9)

План, по которому merge был впоследствии выполнен. Push, publication, real model
calls, изменение budgets, credentials и `.env` — **не выполнялись**.

Факты топологии:

- `main` = `af565c7f30c0426b8f4af0e5b86b2076d02183d6`, является **ancestor** HEAD.
- `main...HEAD` = `0 87` → fast-forward-совместимо, конфликтов не ожидается.
- `main` не вычекан ни в одном worktree (primary worktree занят `feature/core-content-mvp`).
- `feature/writer-style-references` (`0edaa43`) и `feature/content-factory-ux-system`
  (`27a2ed5`) не являются ancestor-ами: их работа вошла cherry-pick-коммитами,
  поэтому эти ветки после merge можно оставить как исторические.

Предлагаемые шаги (после отдельного решения):

1. Убедиться, что все worktrees чистые; не трогать занятые каталоги.
2. Создать отдельный worktree под целевой `main`:
   `git worktree add <path> main`.
3. Мержить с сохранением обзорного merge-коммита:
   `git merge --no-ff feature/content-factory-integration -m "merge: accept Content Factory integration and UX Foundation Phase A (68547f9)"`.
   *(альтернатива — `git merge --ff-only`; не рекомендована, т.к. теряется единая точка приёмки).*
4. Post-merge gates в этом worktree: `db:generate`, `prisma migrate deploy` на копии,
   `typecheck`, `lint`, `npm test` ×2, `build -- --webpack`, safe E2E subset.
5. При необходимости удалить временный worktree; ветку интеграции сохранить.
6. Откат до push: `git reset --hard af565c7` в том же worktree.
7. Push не выполнять.

## 9. Merge в `main` — выполнен

**Дата merge:** 2026-11-26. **Результаты гейта зафиксированы:** 2026-12-01.
**Worktree:** `C:\Users\ADMIN\Desktop\content-factory-main-merge` (отдельный,
создан под целевой `main`; существующие worktrees не изменялись).

| Параметр | Значение |
| --- | --- |
| `main` до merge | `af565c7f30c0426b8f4af0e5b86b2076d02183d6` |
| Tip `feature/content-factory-integration` | `c4e45d7d8271130e86f890cfb7930b530c79b4ec` |
| Merge commit | `f780b1f2e32011e2a9e8b883641fb396123f5df9` |
| Родители merge commit | `af565c7` (main) + `c4e45d7` (feature) |
| Коммитов вошло (`af565c7..c4e45d7`) | 88 |
| Файлов изменено merge-коммитом | 160 |
| Конфликты | отсутствуют |
| Backup branch | `backup/main-before-content-factory-integration` → `af565c7` |
| Backup tag | `pre-content-factory-integration` |
| Push | **не выполнялся** (`origin/main...main` = 0 behind / 90 ahead) |

Merge-коммит не переписывался; поверх него добавлены только test-only и docs-only
коммиты.

## 10. Post-merge gates (в worktree `main`)

| Проверка | Результат |
| --- | --- |
| `npm run db:generate` | PASS (Prisma Client 6.19.3) |
| `prisma migrate deploy` на изолированной копии | PASS — все миграции применены |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS — 0 errors, 3 pre-existing warnings |
| `npm test` ×2 (одна и та же БД, без пересоздания между прогонами) | PASS — **426/426** дважды |
| `npm run build -- --webpack` | PASS |
| E2E `ux-settings-foundation` | PASS |
| E2E `russian-settings-help` | PASS |
| E2E `writer-prompt-modifiers` | PASS (no model calls) |
| E2E `writer-style-references` | PASS (no model calls) |
| E2E `budget-editor-ux` | PASS (scoped fixture, DB restored) |
| E2E `model-backed-factory` (mock) | PASS — calls=4, publications=0 |

426 = 417 тестов принятой ветки + 9 новых тестов изоляции (раздел 11).

## 11. Test isolation defect — подтверждён и закрыт

**Симптом.** Первый `npm test` проходил, повторный на той же БД падал; после
пересоздания БД снова проходил.

**Измерение.** Снимки количества строк по всем таблицам до первого прогона,
после первого и после второго — **идентичны**. Остаточных данных между прогонами
нет. Фактическая ошибка в логе: `Socket timeout (the database failed to respond
to a query within the configured timeout)` от Prisma/SQLite.

**Root cause.** Весь suite (50+ файлов) выполнялся параллельно против **одного**
файла SQLite, который допускает только одного писателя. Причина — конкуренция
записи, а не leftover-состояние; число падающих тестов поэтому менялось от
прогона к прогону (1 и 3 в разных наблюдениях).

**Классификация.** `PRODUCT REGRESSION = NOT_CONFIRMED`;
`TEST ISOLATION DEFECT = CONFIRMED`. Defect 9 из раздела 3 ранее был помечен
`NOT_REPRODUCED` — он воспроизводится детерминированно при повторном запуске на
той же БД и не является случайным flaky.

**Исправление** (test-only, product code не изменялся):

- `522fd92` `test: isolate database state across repeated test runs` — каждому
  файлу теста выдаётся собственная копия мигрированного шаблона БД
  (`tests/vitest.global-setup.ts`, `tests/vitest.setup.ts`,
  `tests/vitest-isolation-paths.ts`, подключение в `vitest.config.mts`);
  снята жёсткая зависимость от вручную созданного `.env`; добавлены
  регрессионные тесты (`tests/test-isolation.test.ts`).
- `04a3e7b` `test: rebuild migrated template database when migrations change` —
  шаблон переиспользуется между прогонами, но инвалидируется по sha256-отпечатку
  `prisma/migrations` + `prisma/schema.prisma`
  (`tests/vitest-template-fingerprint.ts`); проверено: при расхождении отпечатка
  шаблон пересоздаётся, при совпадении — переиспользуется.

**Побочный эффект подготовки E2E.** `npm run db:seed` пишет `brand/pulse/*`
в репозиторий. Сид выполнялся для изолированной БД, после чего изменённые
tracked-файлы восстановлены точечно (`git restore` по конкретным путям, без
`git clean`); итоговое рабочее дерево clean.

## 12. Состояние и guards

- `main` HEAD = `04a3e7b067c2a881a566918ce50d5448662eb665`; рабочее дерево чистое.
- Merge-коммит `f780b1f` не переписывался; `feature/content-factory-integration`
  (`c4e45d7`) — подтверждённый ancestor HEAD.
- Product code не изменялся: правки только в `tests/` и `vitest.config.mts`.
- Product real model calls = 0; publications = 0 (новых).
- Budgets, credentials и `.env` не изменялись; cleanup retained real runs не выполнялся.
- Push не выполнялся; backup branch и tag сохранены.
- Временные БД и логи гейтовых прогонов удалены.
- Документация обновлена docs-only коммитом.
