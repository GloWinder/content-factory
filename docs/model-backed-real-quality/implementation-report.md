# MODEL-BACKED REAL QUALITY REVIEW AND RECOVERY — implementation report

Дата: 2026-12-01. Ветка: `feature/model-backed-real-quality`. Base: `main` `9b6b189`.
Worktree: `C:\Users\ADMIN\Desktop\content-factory-real-quality`. `main` не изменялся.

## Что делает этот этап

Реальная проверка сохранённого (retained) model-backed результата, воспроизведение
редакторского контура в коде без повторной генерации заголовков/концепций/ТЗ,
создание новой `ArticleVersion` из существующего `Draft`, безопасный recovery
(продолжение с последнего успешного этапа, без повторных платных стадий) и фиксация
связи Draft → ручная версия (diff, причина, модель, prompt version, Writer Profile,
modifiers, sources, claims).

По умолчанию **реальные вызовы моделей = 0**. Сначала — локальная детерминированная
правка + существующий Human Editing skill + текущий Draft/Writer Profile/подтверждённые
modifiers. Реальные вызовы допустимы только при действительной необходимости и только
после: cost preview → budget check → явный bounded limit → ручное подтверждение.

## Статусы

| Компонент | Статус |
| --- | --- |
| FACTORY STAGE MODEL (TITLES/CONCEPTS/BRIEF/ARTICLE) | IMPLEMENTED |
| RECOVERY PREVIEW (без повторной оплаты) | PASSED (real retained, 19/19 facts) |
| RESUME FROM STAGE (confirm-gate + bounded limit) | PASSED (safe E2E 26/26, no model calls) |
| DUPLICATE PAID STAGE PREVENTION | PASSED (`DUPLICATE_OPERATION`, stage artifact idempotency) |
| EDITORIAL QUALITY REVIEW (11 осей) | IMPLEMENTED + PASSED (real retained: 10/11 осей с evidence) |
| DETERMINISTIC EDITORIAL REVISION (modelCalls=0) | IMPLEMENTED + PASSED |
| ARTICLE VERSION v+1 (review/provenance/diff) | IMPLEMENTED + PASSED (исходная v1 не изменена) |
| DRAFT→РУЧНАЯ ВЕРСИЯ provenance | PASSED (generationOrigin=MODEL_BACKED, revisionOrigin=MANUAL, transformation=DETERMINISTIC) |
| BRIEF/CHANNEL RESOLUTION через FactoryVariant/FactoryRun | PASSED (статья без прямых связей briefId/channelId) |
| SAFE E2E | PASSED (26/26, model calls=0, publications=0) |
| REAL MODEL CALLS | 0 (не выполнялись) |
| PUBLICATION | 0 (не выполнялась) |
| waitingFor | MODEL_BACKED_REAL_QUALITY_MANUAL_REVIEW |
| Финальный статус | MODEL-BACKED REAL QUALITY AND RECOVERY = READY_FOR_MANUAL_REVIEW |

## Изменения

### Миграция (additive)

- `prisma/migrations/20261201120000_article_version_review_provenance/migration.sql`:
  `ADD COLUMN reviewJson/provenanceJson/diffJson` (nullable TEXT) у `ArticleVersion`.
  Существующие версии не затрагиваются; новые поля заполняются только при применении
  редакторской правки.
- `prisma/schema.prisma`: соответствующие nullable-поля у `model ArticleVersion`.

### Новые модули

- `src/lib/model-backed/factory-stages.ts` — модель четырёх платных стадий,
  `detectFactoryStageStates` / `buildFactoryStagePlan` (completed / remaining /
  `paidStagesWithoutArtifact` / `nextStage`), `duplicatePaidStageBlockers`.
- `src/lib/model-backed/recovery.ts` — `buildRecoveryPreview(factoryRunId)` (стадии,
  completed/remaining/next, paid calls по traces, `estimatedCost: null` +
  `costStatus: UNKNOWN`, `requiresManualConfirmation: true`, `defaultModelCalls: 0`,
  blockers) и `resumeFactoryFromStage(...)` (confirm-гейт, bounded limit
  `DEFAULT_RECOVERY_MAX_CALLS=4`, пропуск стадий с артефактом, авто-продолжение только
  самодостаточных TITLES/CONCEPTS, `model.recovery.resume`).
- `src/lib/model-backed/editorial-revision.ts` — 11 осей качества
  (`QUALITY_AXES`), `buildQualityReview`, `buildEditorialRevision`
  (Human Editing → `neutralizeGeneralizations` → `removeForbiddenClaims` →
  `checkInvariants`), `normalizeChannel`, `channelTargetCharacters`,
  `GENERALIZATION_RULES`. Запрещённые утверждения сопоставляются по дословным
  фрагментам (цитаты из ТЗ или короткие фразы); длинные правила-политики
  помечаются как human-required, а не удаляются эвристикой.
- `src/lib/model-backed/editorial-revision-service.ts` — `buildEditorialRevisionPreview`
  (read-only) и `applyEditorialRevision` (v=max+1, reviewJson/provenanceJson/diffJson,
  обновление markdown/excerpt/readingTime/workflowJson `human_checks`, аудит
  `article.editorialRevision.apply`; исходная версия не меняется).
- `src/actions/model-backed-quality.ts` — server actions `resumeFactoryAction`,
  `previewEditorialRevisionAction`, `applyEditorialRevisionAction` (confirm-гейты).
- `src/app/articles/[id]/editorial-revision/page.tsx` — UI редакторского контура:
  Recovery/Resume preview, review по 11 осям до/после, provenance, diff v→v+1, форма
  применения с mode/rationale, список версий с чипами provenance/review/diff.
- `src/app/model-review/[testRunId]/page.tsx` — добавлена секция «Recovery / Resume
  (без повторной оплаты)» + ссылка на редакторский контур.

### Исправленный pre-existing дефект

- `src/lib/content-pipeline.ts`: правило Human Editing `(данный|данная|данное|данные)`
  удаляло существительное «данные» (мн. число = данные) как канцелярит, портя фразу
  «…это не провал, а данные для следующего планирования» → «…это не провал, а для
  следующего». Правило сужено до `(данный|данная|данное)`. Регрессионный тест
  `tests/content-pipeline.test.ts` («не удаляет существительное „данные“»).

### Исправлено при финальном whole-branch review

- **Обрывание причастий (overly broad deletion, Important).** После сужения до
  `(данный|данная|данное)` без границ слова правило стало совпадать с окончанием
  причастий (`со`**зданный**, `за`**данный**, `пере`**данный**) и обрывало их до
  не-слов («Соз**план**», «За**параметр**», «Пере**файл**»). Инвариант это не ловил
  (защищает только числа/ссылки/заголовки). Исправлено добавлением кириллице-осознанных
  границ слова `(?<![А-Яа-яЁёA-Za-z])(данный|данная|данное)(?![А-Яа-яЁёA-Za-z])`
  (JS `\b` ASCII-ориентирован и не годится для кириллицы). Новые словоформы не вводились —
  только те же три, что и раньше. Отрицательные фикстуры добавлены в
  `tests/content-pipeline.test.ts`: `данные`, `база данных`, `передача данных`,
  `анализ данных`, `данного параметра`, `данным параметром`, `созданный документ`,
  `заданный параметр`, `переданный файл`, `совершенный подход`; плюс положительный
  тест на сохранение удаления указательного «данный/данная/данное».
- **Гигиена evidence (Minor → исправлено).** `scripts/verify-model-backed-retained-run.ts`
  писал в evidence-артефакты `06`/`07` абсолютные локальные пути
  (`C:\Users\ADMIN\…\Temp\opencode\…`). Теперь фиксируется только `path.basename(...)`
  (имя файла), машинно-специфичный каталог не раскрывается.

### Тесты

- `tests/model-backed-editorial-revision.test.ts` — 11 осей, применение/блокеры,
  инвариант, max+1, неизменность исходной версии, идемпотентность, дословные цитаты
  запрещённых утверждений vs длинные правила-политики.
- `tests/model-backed-recovery.test.ts` — stage plan, no duplicate paid stages,
  confirm-гейт, bounded limit, `DUPLICATE_OPERATION`.
- `scripts/e2e-model-backed-real-quality.ts` (пункт `test:e2e:model-backed-real-quality`) —
  Safe E2E без реальных вызовов: recovery preview/resume, editorial preview/apply,
  восстановление ТЗ/канала через FactoryVariant/FactoryRun, неизменность v1.
- `scripts/verify-model-backed-retained-run.ts` — read-only проверка на **копии**
  retained-БД: 19 фактов, evidence-артефакты в `docs/model-backed-real-quality/evidence/`.

## Проверка на реальном retained-запуске

Retained TestRun `cmwwhswxn000173vgwma1pba6` (`mb-factory-real-mbr-21868`,
`AWAITING_MANUAL_REVIEW`, `retainedForManualReview=true`): 5 traces, 5 reservations,
5 TitleVariant, 1 Brief, 1 Topic, 1 Article, 2 ArticleVersion; sources=0, claims=0,
publications=0.

Вердикт по 11 осям (retained-черновик v1, 3646 символов):

| Ось | Статус | Комментарий |
| --- | --- | --- |
| LANGUAGE | PASS | кириллица 100% |
| AUDIENCE | WARN (human) | «женщины 30–55» не называется в тексте |
| CONCEPT | PASS | 23/47 токенов |
| BRIEF | PASS | 7/7 пунктов ТЗ |
| CTA | PASS | маркер призыва в финале |
| MANDATORY_PROVISIONS | WARN (human) | 1/5 положений покрыто словоформами |
| FORBIDDEN_CLAIMS | WARN (human) | дословных нет; 2 правила-политики — вручную |
| UNSUPPORTED_GENERALIZATIONS | PASS | нет категоричных обобщений |
| LENGTH | PASS | 3646 из 2600–5200 |
| CHANNEL | PASS | DZEN, 5 H2 |
| MARKDOWN | PASS | H1:1, H2:5 |

Retained-черновик уже прошёл ручную редактуру: детерминированные правила текст не
меняют (`applied=false`, `REVISION_NOT_APPLICABLE`). Механизм v+1 доказан на
контролируемом варианте с нарушающей фразой «Гарантированно лучший…»: создана v3,
правило «Убрано „гарантированно“», `modelCalls=0`, исходная v1 не изменена,
review/provenance/diff записаны.

## Гейты

| Гейт | Результат |
| --- | --- |
| typecheck (`tsc --noEmit`) | PASS (exit 0) |
| lint (`eslint .`) | PASS (0 errors, 3 pre-existing warnings) |
| unit (`vitest run`) | PASS — 451/451 (54 файла) |
| build (`next build --webpack`) | PASS (оба новых маршрута скомпилированы) |
| safe E2E (real quality) | PASS — 26/26, model calls=0, publications=0 |
| retained verification | PASS — 19/19 facts |
| browser walkthrough | PASS (prod-сервер :3111; `/model-review/...` и `/articles/.../editorial-revision` → 200, 0 console errors) |

Примечание по turbopack: `next dev`/`next build` (turbopack) падают с
«Could not find the Next.js package» из-за junction `node_modules` →
`content-factory-model-backed\node_modules` (известная особенность среды). Для build и
prod-сервера используется `--webpack`, который проходит. Это не регрессия продукта.

## Безопасность и невыполненное

- `main` не изменялся; push/merge не выполнялись.
- Исходная retained-БД (`model-backed.db`) не изменялась — вся работа на копии;
  исходные ArticleVersion не менялись.
- Реальных model calls — 0; публикаций — 0; бюджет/credentials/`.env` не менялись;
  retained real runs не очищались.
- BRIEF/ARTICLE recovery не запускались молча: требуют ручного продуктового шага
  (выбор концепций, утверждение ТЗ) — фиксируется как блокер, а не выполняется.

## Evidence-артефакты

`docs/model-backed-real-quality/evidence/`: `00-retained-runs.json`,
`01-recovery-preview.json`, `02-resume-from-stage.json`, `03-article-state.json`,
`04-editorial-revision-preview.json`, `05-article-version-v2.json`,
`06-retained-artifacts.json`, `07-facts.json`.
