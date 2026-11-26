# Отчёт реализации: CORE CONTENT MVP (ветка feature/core-content-mvp)

Статус: **IMPLEMENTED** (в рамках итерации; список ограничений ниже).
Ветка: `feature/core-content-mvp`. E2E: `npm run test:e2e:core-content-mvp` — 20/20 шагов.

## Что реализовано

| Стадия | Статус | Где |
| --- | --- | --- |
| B. Исследование + утверждение | IMPLEMENTED | `src/lib/research-readiness.ts`, `src/actions/research.ts`, `/research/[id]` |
| B. Варианты заголовков (генерация, ручное создание, выбор/отказ/архив, 15–120 символов, дубликаты) | IMPLEMENTED | `src/lib/title-variants.ts`, `src/actions/title-variants.ts`, секция «Варианты заголовков» на `/topics/[id]` |
| C. ТЗ (Brief) + утверждение (7 гейтов, fingerprint-инвалидация) | IMPLEMENTED | `src/actions/briefs.ts`, `/briefs/[id]` |
| D. Черновик из утверждённого ТЗ + выбранный заголовок | IMPLEMENTED | `src/actions/content-pipeline.ts::generateArticleDraftAction` |
| D. Перегенерация статьи/секции (requestedModel vs actualModel UNKNOWN) | IMPLEMENTED | `regenerateArticleAction`, `regenerateArticleSectionAction` |
| E. Факт-чек (SUPPORTED / PARTIALLY_SUPPORTED / UNSUPPORTED / NEEDS_REVIEW, blocking/advisory, остановка пайплайна) | IMPLEMENTED | `src/lib/content-pipeline.ts::evaluateClaims`, `runArticleFactCheckAction` |
| F. Человеческая редактура (MINIMAL/BALANCED/STRONG, инвариант, diff, accept/reject) | IMPLEMENTED | `runHumanEditing`, `runHumanEditingAction`, `acceptHumanEditingAction`, `rejectHumanEditingAction` |
| G. Content Critic (существующие пороги, без изменений) | IMPLEMENTED | `runArticleCriticAction` → `startCriticReview` |
| G. Одна блокирующая доработка (затронутые секции, повторная проверка утверждений, один перезапуск Critic, WAITING_USER_REVIEW) | IMPLEMENTED | `runBlockingRevisionAction`, `applySectionEdits` |
| H. Режим `content.workflow_mode` (MANUAL / SEMI_AUTOMATIC, дефолт SEMI_AUTOMATIC) | IMPLEMENTED | `src/lib/settings-defaults.ts`, `getContentWorkflowMode`, настройки проекта |
| H. Единая кнопка «Проверить и улучшить статью» (факт-чек → редактура → Critic, ничего не утверждает) | IMPLEMENTED | `runReviewAndImproveAction` (SEMI_AUTOMATIC; в MANUAL — отказ с перечнем шагов) |
| I. Финальное утверждение (только MANUAL; гейты: факт-чек, редактура, Critic PUBLISH/доработка, открытые комментарии, хэш-инвалидация) | IMPLEMENTED | `approveFinalArticleAction` |
| I. Экспорт Markdown | IMPLEMENTED (было ранее) | `/api/articles/[id]/markdown` |
| I. Стоимость/токены (KNOWN / PARTIAL / UNKNOWN, предупреждения; UNKNOWN ≠ 0) | IMPLEMENTED | `summarizeCost`, `getArticleCostBreakdown`, карточка на странице статьи |
| Рабочее место `/content/workspace` (9 шагов, готовность по контуру, без LLM) | IMPLEMENTED | `src/lib/workspace.ts` |

## UI-принципы

- Одна главная кнопка на шаг: черновик → «Проверить и улучшить статью» → финальное утверждение.
- Модель и настройки, стоимость, детали запуска, редкие действия — под спойлерами/чипами, как в правилах UI.
- Ни одно утверждение (исследование, ТЗ, правки редактуры, финал) не выполняется автоматически.

## Ограничения итерации (сознательно НЕ реализовано)

- NOT_IMPLEMENTED: публикация, изображения, мультиканальность (VK/Dzen/OK), Automation Maturity, AUTOMATIC_WITH_GATES, внешние AI-детекторы, новые MCP, Graph API, Redis/очереди/микросервисы, глобальная сущность Brand, сложный RBAC.
- BACKEND_ONLY/UI_ONLY частично: перегенерация секции в UI доступна в форме точечной правки после доработки; полноценный блочный редактор секций — вне MVP.
- FIXTURE_ONLY: E2E-сценарий работает на тестовых данных с `testRunId`; реальных вызовов модели и Wordstat нет. Фактическая модель при перегенерации — UNKNOWN, стоимость — UNKNOWN/PARTIAL без атрибуции.
- Черновик собирается детерминированно из утверждённого ТЗ/статьи (без LLM) — как и требовалось для Safe-E2E; подключение реальной генерации — отдельная итерация.

## Проверки

- `npm run typecheck` — 0 ошибок.
- `npm run lint` — 0 ошибок, 1 предупреждение (`.github/scripts/build-mirror.mjs:276`, существует в базовом коммите `af565c7`).
- `npm run test` — 33 файла / 259 тестов.
- `npm run build` — успешно.
- `npm run test:e2e:safe`, `npm run test:e2e:model-routing`, `npm run test:e2e:core-content-mvp` — проходят.

## Миграции

- `20261122120000_research_approval_fields`, `20261122130000_brief_approval_fields` — только добавляющие nullable-колонки; diff проверен, данные сохранены.
- Новых миграций стадий D–I не потребовалось: состояние пайплайна хранится в `Article.workflowJson` (`coreMvp.pipelineVersion=1`).
