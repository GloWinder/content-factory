# Smart Content Factory — read-only architecture audit

**Дата:** 2026-11-22
**Audit base:** `906f32968d11e2863337a12f1fe5d09137136f90` (`feature/core-content-simple-ux`)
**Audit worktree:** `C:\Users\ADMIN\Desktop\content-factory-smart-factory`
**Scope:** чтение schema, actions, services, pages, tests, package scripts и UX acceptance docs. Продуктовый код и схема не менялись.

## Вердикт и ограничение старта

Это не пустой проект и не основание строить второй workflow. Большая часть доменных сущностей и безопасных бизнес-контуров уже существует. Завод следует собирать поверх них, а не параллельно им.

Commit `906f329` принят как техническая база продолжения: `SIMPLE UX IMPLEMENTATION BASE = ACCEPTED_FOR_CONTINUATION`. Это не подтверждает полную ручную приёмку интерфейса: `SIMPLE UX MANUAL REVIEW = DEFERRED`. Реализация Smart Content Factory разрешена: `SMART CONTENT FACTORY IMPLEMENTATION = APPROVED_TO_START`. Если для основного пути потребуется исправление оболочки, оно допустимо только в этом worktree и отдельным commit; защищённая UX ветка не меняется.

## Состояние репозитория и изоляция

- Исторический текущий worktree остался на `feature/core-content-mvp`, `52071a0caf948910ef962137499ba486a05baa42`, чистый.
- SIMPLE UX worktree прочитан, но не изменялся: `feature/core-content-simple-ux`, HEAD `906f32968d11e2863337a12f1fe5d09137136f90`; он ожидает ручную приёмку.
- Создан новый worktree `C:\Users\ADMIN\Desktop\content-factory-smart-factory`, branch `feature/smart-content-factory-mvp`, основанный на `906f329`.
- `main`, MVP, SIMPLE UX и optimizer worktrees не изменялись.
- Текущие package scripts: `db:generate`, `typecheck`, `lint`, `test`, `build`, `test:e2e:safe`, `test:e2e:model-routing`, `test:e2e:preferences`, `test:e2e:token-efficiency`, `test:e2e:core-content-mvp`, `test:e2e:core-content-ux`. Smart Factory E2E пока отсутствует.

## Существующие компоненты и повторное использование

| Область | Уже есть | Вывод для Factory |
| --- | --- | --- |
| Project / project context | `Project`, project cookie/active selection (`src/lib/project.ts`), project create/update/select actions, projects/setup pages | Переиспользовать. Workspace должен работать с выбранным projectId и валидировать ownership на сервере; не расширять сохранённый контекст автоматически пользовательским override. |
| Brand / audience / product / channel | `BrandProfile`, `Audience`, `Product`, Brand/channel actions и knowledge export | Переиспользовать как контекст и существующие записи. Channel Profile поведения в требуемом виде не обнаружен; добавить версионированный policy/profile слой, не прятать правила в генераторе. |
| Pain / need / niche / direction / topics | `PainPoint`, `AudienceNeed`, `Niche`, `Direction`, `Topic`, score weights, `topic-discovery`, actions для ручных и исследовательских кандидатов | Переиспользовать Topic и discovery как основу opportunities. Имеющийся score — topic prioritization, не доказательство рынка; требуются evidence-aware компоненты, явные статусы/объяснения и версия ranker. Не менять существующие веса/порог без отдельного обоснования. |
| Keywords / Wordstat | `Keyword`, `KeywordCluster`, `SeedQuery`, `WordstatRun/Query/Result/Log`, Wordstat actions/service/UI | Доменный Wordstat контур уже существует, включая сбор через видимый/пользовательский поток. Его наличие не доказывает, что новые opportunities имеют актуальное реальное evidence. Сопоставить существующий provenance/freshness до интеграции. Не делать Wordstat network calls в Safe E2E. |
| SERP / competitor | `Competitor`, `CompetitorSolution`, `ContentGap`, поля SERP summary/evidence в Topic; comprehensive research принимает лимиты SERP; `Source` может ссылаться на competitor | Есть зачатки хранения и анализа, но read-only аудит не нашёл самостоятельного связного SERP retrieval + наблюдения конкурентных статей + opportunity map flow. Не считать ручное summary или модельный inference реальным SERP evidence. Сначала построить интерфейс и fixture flow; реальный retrieval отдельно обозначать/ограничивать. |
| Research / sources / claims | `ResearchRun`, `ComprehensiveResearch/Block`, `Source`, `Claim`; research actions и readiness/approval | Переиспользовать без создания параллельного Research/Source/Claim. Сохранять Research Approval и существующие provenance/readiness. Общая evidence база должна быть source-of-truth для выбранной темы и всех вариантов. |
| Titles / briefs / articles / versions | `TitleVariant`, `Brief`, `Article`, `ArticleVersion`; title generation/select/manual actions; brief approval/readiness; content pipeline | Переиспользовать существующие entities и gates. Нужны дополнительные concept/variant relationships и индивидуальный Brief/Title per article variant; расширять контракт минимально, не имитировать несколько статей копиями одного Article. |
| Fact-check / editing / critic / approvals | actions/services в `content-pipeline.ts`, `articles.ts`, `briefs.ts`; quality readiness и финальный approval | Переиспользовать. Каждый будущий полноценный вариант должен проходить текущие checks и approval. Не менять Critic thresholds/calibration/benchmarks/quality floor. |
| Jobs / audit | `Job`, `JobLog`, `AuditLog`, job actions, test-run cleanup | Переиспользовать для долгих операций и audit. Не создавать compound action, обходящий approvals; каждую пользовательскую команду валидировать и сохранять testRun provenance. |
| Model routing / telemetry / budget | `ModelConfiguration`, routing rules/roles, `ModelCallTrace`, `ModelUsageEvent`, `TokenBudget`, token efficiency services/actions/UI | Переиспользовать. Generation должна входить в текущий routing/tracing/usage path. Actual model неизвестен — UNKNOWN, не копировать requested model в actual. Cost UNKNOWN/PARTIAL/KNOWN сохранять честно. Safe E2E вызывает только deterministic fixtures. |
| Preference Learning | `HumanPreferenceEvent`, `PreferenceProfile`, связанные actions/services/UI | Переиспользовать как источник уже собранных сигналов; Factory не меняет profile автоматически и не обучает Analyzer. |
| UI | `/content/workspace` SIMPLE/MANAGED/EXPERT shell; детальные routes проектов, тем, research, briefs, articles | Продолжить единую оболочку, добавляя стадийные экраны и routes/components. Не создавать альтернативный workspace или второй presentation mode. Существующие expert pages остаются. |
| API / integrations | Health, brand export, jobs, critic, settings/routing, Wordstat routes и другие сервисные endpoints | Расширять только по нужным контрактам. Наличие API не означает, что можно обходить существующие server actions/readiness. |
| Fixtures / tests / E2E | Safe E2E, MVP/UX E2E, тесты Wordstat/topic score/topic discovery/brief/article/critic/routing/preferences/token efficiency | Расширить существующий TestRun/cleanup pattern. Добавить чистые unit/domain tests и отдельный Safe Factory E2E. Existing suites остаются regression gate. |

## Существенные модельные наблюдения

Подтверждено чтением `prisma/schema.prisma` на audit base:

- Project связан с audiences, products, competitors, research runs, keywords/clusters, pain points, needs, competitor solutions, content gaps, directions, niches, topics и далее с контентом.
- `Keyword.frequency` и Wordstat result frequency допускают измеряемые значения; их нельзя трактовать как реальный demand без статуса источника, времени сбора и provenance.
- `Topic` уже содержит связи к direction/channel/keyword cluster/pain/need/product и ряд полей для запросов, SERP, конкурентов, gap и score components. Это подходящая доменная сущность для существующего topic workflow, но не полноценный сериализованный Opportunity snapshot.
- `TitleVariant`, `Brief`, `Article`, `ArticleVersion`, `Source`, `Claim`, `ResearchRun`, `ComprehensiveResearch`, `Job`, `AuditLog`, model trace/usage, TokenBudget и PreferenceProfile существуют.
- `WordstatRun`, `WordstatQuery`, `WordstatResult` и `WordstatLog` существуют; перед изменением проверить весь остаток полей/enum и ownership relations в актуальной принятой базе.
- В schema audit не обнаружены отдельные `ArticleConcept`, `ArticleVariant`, `ContentGoal`, `ChannelProfile`, versioned competitor observation/opportunity-map модели. До реализации проверить весь schema и migrations, затем выбрать минимальные расширения либо JSON snapshot в существующей модели по требованиям запросов/целостности; не дублировать ArticleVersion, Claim, Source и Research.

## Что уже работает против чего ещё нужно доказательство

Статусы ниже — оценка по статическому read-only аудиту, а не runtime claim:

- Project selection и project data: **IMPLEMENTED / переиспользовать**.
- Сохранённые Audience/Product/Brand/Channel данные: **IMPLEMENTED на уровне домена**, пригодность полного context bundle требует реализации/проверок.
- Topic discovery и explainable topic scoring: **PARTIALLY_IMPLEMENTED**; demand-backed classification с evidence freshness/status пока не доказана.
- Реальный Wordstat workflow: **EXISTS**, но Factory-specific aggregation/provenance/fitness — **NOT VERIFIED**.
- SERP retrieval: **NOT VERIFIED / вероятно отсутствует в связанном runtime flow**; `serpSummary` и лимиты comprehensive research не являются доказательством retrieval.
- Competitor article observation, observed metrics и provenance-safe inference: **PARTIALLY_IMPLEMENTED или NOT_IMPLEMENTED**; нужна конкретная проверка всего конкурентного кода при снятии блокировки.
- Multiple distinct concepts → multiple full Article variants with independent briefs and versions: **NOT IMPLEMENTED / NOT VERIFIED**.
- Dzen/website versioned policies, 3700-character target semantics, Channel Review and comparison UI: **NOT IMPLEMENTED / NOT VERIFIED**.
- Safe E2E factory journey и complete cleanup: **NOT IMPLEMENTED**.
- Publication Analyzer / learning / automatic rule correction: **DEFERRED** по требованиям.

## Архитектурные запреты на дублирование

Не добавлять альтернативные модели/механизмы для: project, audience, product, brand, topic, keyword/Wordstat, research, source, claim, brief approval, article/version, fact-check, human editing, critic, final approval, job, model routing, trace, usage, token budget, audit и preferences.

Кандидатные новые bounded concepts — только после принятия UX и миграционного аудита:

1. `ContentGoal` snapshot/override на запуске Factory (не перезаписывает Project).
2. `ChannelProfile`/versioned policy для DZEN и WEBSITE.
3. `TopicOpportunity` evidence/ranking snapshot, связанный с существующим Topic и ResearchRun; возможно, сериализованный immutable snapshot в отдельной модели для воспроизводимости.
4. `CompetitorObservation` и `CompetitorAnalysis` snapshots, где observation отделено от inference; текущий `CompetitorSolution`/`ContentGap` использовать, если их поля и связи достаточны.
5. `ArticleConcept` и `ArticleVariant`/variant group, связаные с существующими Article/Brief/TitleVariant/ArticleVersion, без отдельной конкурирующей версии текста.

Финальное решение о нормализации зависит от query/update needs и всех существующих relations, должно быть отражено миграцией и тестами. Не выносить объёмный scope за принятую архитектуру.

## Ограничения аудита

- Это статический осмотр файлов на согласованном UX commit; базы и браузер не открывались, интеграционные вызовы не выполнялись.
- Отсутствие найденного кода не является доказательством отсутствия интеграции вне worktree/environment. Реальный Wordstat/SERP/competitor retrieval статус перед продуктовой реализацией надо проверить по runtime configuration и существующему коду.
- Не утверждается, что 3700 — правило платформы: это заданная пользователем эмпирическая редакционная норма проекта.
- Не утверждается, что видимые метрики конкурента вызвали результат; причинность остаётся inference.

## Следующий разрешённый шаг

Перед началом реализации проверить `git status --short`, branch, HEAD и `git worktree list`; техническая база `906f329` принята для продолжения, ручная приёмка SIMPLE UX остаётся deferred. Исправления SIMPLE оболочки допускаются только в smart-factory worktree, если необходимы для основного пути и выделены отдельным commit.
