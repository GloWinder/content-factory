# SMART CONTENT FACTORY MVP — архитектура

## Продуктовый принцип

> Content Factory не заставляет пользователя самостоятельно придумывать, о чём писать. Система изучает проект, аудиторию, спрос, поисковую выдачу, конкурентов, боли и потребности читателей. Она предлагает темы и объясняет основания; пользователь выбирает тему или добавляет свою. Затем система предлагает яркие, но честные заголовки и содержательно разные концепции, создаёт отдельные полноценные статьи только для выбранных концепций, проверяет и сравнивает варианты. Пользователь принимает ключевые решения, вмешивается или отказывается. Для Дзена стартовая норма проекта — около 3700 символов с пробелами; это EMPIRICAL_EDITORIAL_STANDARD, основанный на длительном анализе проекта, а не официальный лимит платформы. В будущем отдельный Analyzer может рекомендовать изменения по накопленным фактическим результатам с подтверждением пользователя. Сначала запускается контролируемый завод; Analyzer, самообучение и публикационная аналитика остаются отдельными итерациями.

## Gate и исходная точка

`906f329` принят как техническая база: `SIMPLE UX IMPLEMENTATION BASE = ACCEPTED_FOR_CONTINUATION`; `SIMPLE UX MANUAL REVIEW = DEFERRED`; `SMART CONTENT FACTORY IMPLEMENTATION = APPROVED_TO_START`. Это не означает финальную пользовательскую приёмку SIMPLE UX. Factory реализуется в отдельном worktree. Если оболочку нужно поправить ради основного пути, изменение остаётся здесь и выделяется отдельным commit; UX worktree/branch не изменять.

## Пользовательский сценарий

1. Выбрать Project; загрузить только принадлежащий ему контекст.
2. Выбрать цель, канал (DZEN/WEBSITE), регион/язык, при необходимости аудиторию override и «Дополнительные условия». Override применяется только к этому запуску и не переписывает Project.
3. Запросить возможности тем. Система собирает/агрегирует доступные Wordstat, SERP, competitor, audience/project и history evidence; для неподключённых источников явно показывает UNKNOWN, NOT_COLLECTED или UNAVAILABLE.
4. Развести TOP (только достаточное актуальное реальное evidence), PROSPECTIVE (частичное подтверждение), PROJECT IDEAS (гипотезы), USER CREATED. Пользователь понимает «почему рекомендовано» и выбирает/правит/отвергает тему.
5. Построить competitor opportunity map: наблюдения отдельно, аналитические гипотезы отдельно; не утверждать причинность без данных.
6. Подготовить несколько проверяемых заголовков и 3–5 отличимых Article Concepts. Пользователь выбирает 1–3.
7. До дорогих generation calls показать cost estimate с KNOWN/PARTIAL/UNKNOWN. По умолчанию `CONCEPTS_THEN_ARTICLES`; `FULL_ARTICLES_IMMEDIATELY` — явный opt-in.
8. Создать для выбранной концепции отдельный Brief, Title selection и Article variant через текущую content pipeline, затем пройти существующие Fact-check, Human Editing, Content Critic и final manual approval plus new channel/headline/retention/length reviews. Не обходить Research Approval, Title Selection, Brief Approval или Final Approval.
9. Сравнить независимые варианты по фактическим различиям, проверки/риски/источники/стоимость показать без приписывания прогнозам фактических метрик.
10. Пользователь выбирает primary, сохраняет другие, редактирует/перегенерирует/объединяет с новой provenance и полным повтором проверок, затем скачивает выбранное в Markdown.

## Bounded architecture — расширить существующий workflow

### Reuse

- Project, BrandProfile, Audience, Product, channel configuration и project selection.
- PainPoint, AudienceNeed, Keyword/KeywordCluster, Direction/Niche/Topic и существующий topic score/discovery.
- WordstatRun/Query/Result, ResearchRun/ComprehensiveResearch, Source, Claim, Competitor/CompetitorSolution/ContentGap.
- TitleVariant, Brief, Article, ArticleVersion; existing approvals/readiness/actions.
- Jobs, TestRun cleanup, AuditLog.
- Existing fact-check, human editing, critic, model routing/configuration, trace/usage, token budget и preference learning.
- `/content/workspace` SIMPLE/MANAGED/EXPERT как единственную основную оболочку; expert routes сохраняются.

Нельзя строить второй production workflow, вторую версионность статьи, копию claims/sources, собственный routing или другую critic policy. Отдельные domain models допустимы только для новых bounded concepts: goals, channel policy/profile, reproducible opportunity/research snapshots, competitor observation-vs-inference, concept/variant grouping.

### Orchestration boundaries

- Presentation/resolver functions остаются чистыми.
- Server actions валидируют project ownership, input, explicit user choice и текущие gates.
- Долгие работы становятся существующими/совместимыми Jobs с testRun/provenance. Не создавать одну непрозрачную mutation, которая сама выбирает topic, выбирает title, одобряет brief и утверждает article.
- Между контрольными точками технические шаги выполняются системой только при явно допустимом состоянии; каждое approval остаётся текущим отдельным gate.
- Model calls только через существующий routing/trace/usage/budget path. Fixture provider — изолированный test-only path.

## Content Goal contract

Запуск Factory хранит неизменяемый snapshot:

`primaryGoal`, `secondaryGoals[]`, `targetAction?`, `targetAudienceOverride?`, `channel`, `additionalInstructions`, `projectId`, `createdAt`, schema/prompt context version.

Поддержать перечисленные user goals и CUSTOM с текстом. Primary Goal участвует в topic rank components, concept formats, headlines, structure, length, CTA и review. Goal не может ослабить source/claim correctness, usefulness, headline honesty, channel requirements или manual approvals. Точное место хранения выбрать по миграционному аудиту; не перезаписывать Brand/Profile/Project.

## Channel Profile contract

Не хардкодить платформенные правила внутри writer prompt. Версионированный `ChannelProfile` содержит `channel`, `version`, target policy, structure/review criteria, CTA/SEO/retention policy, provenance/status и override source. Snapshot версии прикрепляется к generation/review, чтобы результат воспроизводился.

### DZEN

- `targetCharacters = 3700`, считает символы с пробелами.
- Status/label: `EMPIRICAL_EDITORIAL_STANDARD`, project-derived, не official platform limit.
- Soft/hard min/max конфигурируемы; отсутствующие диапазоны не выдумываются как подтверждённый стандарт.
- Проектирование начинается от темы, аудитории, одной боли, одного обещания и outline, рассчитанного на целевой объём. Запрещены механическая обрезка, пустое растягивание и потеря claims/вывода ради числа.
- Channel Review сообщает actual/target/delta/reason/recommendation/meaning loss/split suggestion. Отклонение само по себе не blocking; blocking только при ущербе смыслу, фактам, раскрытию или целостности.
- Проверяются честность и соответствие заголовка, card promise, first screen, быстрый вход в проблему, темп, плотность пользы, удерживающая последовательность блоков, выполнение обещания и естественный вывод.

### WEBSITE

- Нет наследования 3700.
- Profile требует Search Intent, ответ/полноту, SEO структуру, основной/related query, экспертность и фактическую базу, подзаголовки, content gaps, ссылки/CTA и полезность.
- Target length определяется intent/topic/competitor coverage/audience/goal; unknown остается unknown, текст не растягивается «для SEO».

## Evidence, demand and Topic Opportunity

Каждый observation несёт `source`, `status`, `provenance`, `collectedAt`, `region?`, `freshness?`, `testRunId?`. Source records и claims переиспользуются; evidence snapshots связываются с ResearchRun и выбранным Topic.

Статусы источника: `KNOWN/REAL`, `FIXTURE`, `UNKNOWN`, `NOT_COLLECTED`, `UNAVAILABLE`; synthetic/fixture никогда не участвует как real. UNKNOWN не равен нулю и NOT_COLLECTED не значит отсутствие спроса.

TopicOpportunity представляет существующий Topic вместе с сериализованным/reproducible evidence snapshot:

- title/description, audience, pain/need, intent, goal/channel fit, suggested formats;
- Wordstat frequency/related/dynamics/region/device/collectedAt/status/provenance;
- SERP/competitor support and freshness;
- seasonality/freshness only where evidence exists;
- demand status/category, confidence, unknowns, risk, source evidence;
- ranking components + algorithm version + calculatedAt + explanation.

Компоненты: demand fit, pain/need fit, project/channel/intent/goal fit, freshness/seasonality, competition opportunity/content gap, evidence confidence, production feasibility. Ни единый opaque score, ни score сам по себе не подтверждают demand. TOP только при configurable evidence policy, требующей достаточных актуальных real source observations; точные пороги устанавливаются после audit существующих Wordstat statuses и покрываются граничными тестами. PROSPECTIVE частично подтверждён; PROJECT IDEAS = `HYPOTHESIS`; USER CREATED сохраняет source независимо от дополнительного evidence.

Ранжирование объяснимо: component contributions и использованные evidence видимы пользователю. Goal/channel/audience manual override применяются на запуск и не изменяют сохранённые Project data. История существующих Topic/Article может влиять только если факт/статус чтения корректен; analytics metrics пока `null/NOT_COLLECTED`.

## Wordstat, SERP and competitor evidence

- Wordstat хранит существующие query/result model fields с source/status/collectedAt/region/device/dynamics. Не изобретать частотность. Проверить freshness/status и реальные acquisition способ/permissions; если интерфейс внешнего Wordstat не подключён в окружении — `NOT_COLLECTED`/`UNAVAILABLE`, не fixture в production.
- SERP provider contract поддерживает query/region/language/channel, observed URL/title/snippet/position/result type/source/time/status/provenance. На этой итерации Safe E2E всегда fixture-only. Real provider integration — `NOT_IMPLEMENTED`/`UNAVAILABLE`, пока отдельная безопасная интеграция реально не подтверждена.
- Competitor observation отдельно от inference. Observed fields включают URL/platform/title/description/visible text/headings/approximate length/publication date/collectedAt/visible metrics/position/source; inaccessible fields remain null/UNKNOWN. Approximate values explicitly marked.
- Analysis fields (probable audience/pain/need/intent, hook, format, retention mechanism, strong/weak elements, claims needing verification, unanswered questions/gaps/opportunities/originality risk) помечены `INFERENCE`, model/provider/time/confidence and evidence links.
- “Почему мог привлечь внимание” — вероятный фактор/гипотеза, а не causal statement. Visible counts correlate at most; inaccessible distribution/traffic remains UNKNOWN.
- Opportunity Map aggregates repeated coverage, unanswered questions, stale/surface material, unverified promises, missed audience, absent practical examples, headline promise fulfillment, density and differentiation opportunities. No copying of distinctive prose, examples, metaphor, conclusions or one-to-one outlines. New concepts cite gap/observation IDs and transform them into original approach.

## Titles and article concepts

Title candidate types: direct utility, curiosity, problem, contrast, question, specific outcome, observation, SEO, Dzen, authorial. Each stores type/text/audience/promise/evidence links/channel fit/appeal/honesty/clickbait and unsupported-promise risk/explanation/provenance. Brightness is not intrinsically clickbait. Fabricated facts/false urgency and unsupported promises are blocking/warning according to existing safety/fact policy. Title Promise Review reruns against full article after draft.

Concept creation default: 3–5 concepts, choose 1–3; different `contentAngle`, format/audience pain and need, primary goal, promise/hook/opening, outline/retention, competitor difference, gap, evidence plan, channel target length, CTA, risks/cost, user selection/rejection/reason. Distinctness check compares angle + outline + opening + retention, not title alone. Similarity risk is advisory/blocking only under an explicit safe policy; never assume superficial edits are independent variants.

Generation strategy defaults `CONCEPTS_THEN_ARTICLES`; `FULL_ARTICLES_IMMEDIATELY` requires explicit choice and a cost preview. Costs are KNOWN/PARTIAL/UNKNOWN; unknown never equals zero. Estimate expected model calls/tokens/cost with the pricing provenance; do not invent token prices. Let user reduce count/quality before calls, never auto-lower Critic policy.

## Article variants and gate-preserving production

Each selected Concept creates its own ArticleVariant/group linked to Project, Topic, Research snapshot, Concept, selected TitleVariant, unique Brief, ChannelProfile version, Goal snapshot, generation reason/prompt/context versions, actual model attribution/trace and cost status. Reuse shared Source/Claim fact base; create variant-specific Brief, title, outline, retention plan, CTA and ArticleVersion. If Article schema already represents one independently versioned article, make variant identity a grouping/reference layer rather than parallel article text store.

No selected concept => no full article generation, except explicit FULL_ARTICLES_IMMEDIATELY selection path. Each article runs existing Fact-check, Human Editing, Content Critic and final manual approval. Additive checks: Channel Review, Headline Promise Review, Retention Review, Length Review, Originality Risk Review. Extend readiness contract without weakening existing gates or thresholds. Channel findings are persisted/versioned with source/profile version and do not auto-approve.

Merge creates a new Article/Variant and ArticleVersion, records source-variant/version provenance per incorporated section, then repeats fact-check/edit/critic/channel/headline/retention/length and final approvals; originals immutable. No direct concatenation as final.

## Comparison, Markdown, user control

Comparison presents evidence-supported differences: title/promise, strategy/format/angle/audience, gap/competitor distinction, full text, target/actual chars, sources/claims, review results, risks, cost & attribution. Scores separate evidence-derived inputs from forecasts. Completion Potential and retention predictions are explicitly forecasts, never observed performance. Primary selection, save multiple, edit/regenerate/section regeneration/title replace/reject/restore use existing ArticleVersion/actions where possible. Markdown export uses approved/explicitly selected article version and existing export facilities; it does not publish.

Simple workspace has one primary action/stage, human-readable state/blocker/provenance/status, cost before generation and intervention affordances. No raw IDs/Job/status/JSON in SIMPLE. MANAGED/EXPERT expose controls/details. Existing approval pages/routes remain authoritative.

## Product/promotion context

First phase supports user-provided description and pasted text with provenance `USER_PROVIDED`; seller assertion is not independent evidence. URL/PDF/DOCX reuse only if an existing ingestion pipeline is verified; otherwise truthful interface status PARTIALLY_IMPLEMENTED/NOT_IMPLEMENTED, no simulated extraction. Promotion is explicit user selection. `Yes` adds neutral review of promotional claims, evidence separation, relevance and standalone value; it does not assert legal classification, invent labels/tokens or publish. `No` does not trigger promotion review merely due to a link/product mention.

## Analyzer boundary and future metadata

Do not implement Publication Analyzer, metric integrations/import, automatic optimization, statistical learning, automatic target correction, autonomous publishing or automatic Automation Maturity. If useful, add only a NO_OP interface that returns DEFERRED/no recommendation; otherwise document boundary without empty framework.

Capture nullable minimum metadata through existing event/audit/version structures: project/channel/goal/topic source+demand status/concept/headline type/target & actual chars/model/cost status/article version/user selections/rejections/reasons/manual edits/regeneration count/final approval/time. Future performance metrics are null/NOT_COLLECTED (publication date/impressions/opens/read-through/reading time/likes/comments/subscriptions/clicks/conversions/analytics source); never synthesize them.

Future Analyzer recommendations need evidence, confidence, sample size, expected effect, and user approval; one article cannot mutate a global/project length rule. Analyzer and publication learning are DEFERRED.

## Test and integration contracts

- Safe E2E network calls outside localhost/mock = 0; real Wordstat, SERP, website retrieval, model calls, analytics and publication = 0.
- Fixture data deterministic, marked FIXTURE/DEMO, isolated by TestRun, cleaned by testRunId. No production mutation.
- Unit tests cover demand statuses/provenance/ranking, source-vs-inference, no fabricated metrics/causality, title honesty, concept distinctness, variant/gate mapping, channel profiles and target length semantics, cost UNKNOWN, overrides, promotion context and Analyzer no-op boundary.
- Factory E2E traverses selected project/channel/goal/context → opportunities → topic → competitor map → titles/concepts selection → variants/reviews/comparison/primary selection/Markdown → cleanup; forms/actions exercise fixture-only server path and existing gates, with approvals explicitly simulated only inside isolated TestRun.
- Existing Safe, model-routing, preferences, token efficiency, MVP and UX suites remain required regression gates.
- Separate opt-in model E2E is not default CI; bounded models/calls/tokens and strict budget/no publication; skip safely when credentials unavailable. No automatic run.

## Non-goals and exact status language

Analyzer/statistical learning, publication analytics, automation maturity, autonomous publish: DEFERRED. Publication: NOT_IMPLEMENTED in Factory. External retrieval/model capabilities are only `REAL` after real configured provider calls with provenance; a schema/API interface alone is INTERFACE_ONLY, fixture provider is FIXTURE_ONLY. Never present uncollected/fixture data as market truth.

## Implementation authorization

Implementation is approved to start on `feature/smart-content-factory-mvp` after the requested clean state/ancestry/worktree check. Manual SIMPLE UX review stays deferred and is not implied by this authorization. Before schema changes, perform the remaining field/migration/provider deep audit and refine the plan with evidence; then proceed through vertical slices and TDD. Do not modify protected worktrees.
