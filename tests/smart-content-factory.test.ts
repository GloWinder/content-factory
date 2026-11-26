import { describe, expect, it } from "vitest";
import {
  buildCompetitorOpportunityMap,
  buildTopicOpportunities,
  channelProfileFor,
  createArticleConcepts,
  evaluateHeadlinePromise,
  evaluateLength,
  buildConceptBriefSnapshot,
  buildFactoryVariantDraft,
  applyConceptBriefSnapshot,
  selectWordstatEvidence,
  factoryVariantCreationBlocker,
  factoryVariantStatusAfterArticleCreation,
  factoryVariantStatusAfterBriefApproval,
  factoryVariantArticleCreationBlocker,
  factoryRunBelongsToProject,
  buildFactoryTitles,
  evaluateTitleHonesty,
  checkConceptDiversity,
  checkVariantDistinctness,
  buildFactoryBrief,
  reviewFactoryArticle,
  compareFactoryVariants,
  buildFactoryCostEstimate,
  markdownForVariant,
  isFactoryBriefDirectionGateSatisfied,
  resolveChannelProfile,
  resolveFactoryConceptTopicId,
  suggestTopicSplit,
  toggleConceptSelection,
  type OpportunityEvidence,
} from "@/lib/smart-content-factory";

describe("smart content factory domain", () => {
  it("never treats missing or fixture demand as confirmed top demand", () => {
    const rows = buildTopicOpportunities([
      { id: "a", title: "Аудит проекта", source: "BRAND_PROFILE", frequency: null },
      { id: "b", title: "Учёт расходов", source: "WORDSTAT", frequency: 800, evidenceStatus: "FIXTURE", collectedAt: new Date() },
      { id: "c", title: "Планирование бюджета", source: "WORDSTAT", frequency: 420, evidenceStatus: "REAL", collectedAt: new Date() },
    ], { channel: "DZEN", primaryGoal: "PRACTICAL_SOLUTION", now: new Date() });

    expect(rows.find((row) => row.topicId === "a")?.demandStatus).toBe("NOT_COLLECTED");
    expect(rows.find((row) => row.topicId === "a")?.category).toBe("PROJECT_IDEA");
    expect(rows.find((row) => row.topicId === "b")?.category).not.toBe("TOP");
    expect(rows.find((row) => row.topicId === "b")?.frequency).toBeNull();
    expect(rows.find((row) => row.topicId === "c")?.category).toBe("TOP");
  });

  it("labels Dzen 3700 as an empirical standard and does not apply it to website", () => {
    expect(channelProfileFor("DZEN")).toMatchObject({ targetCharacters: 3700, targetStatus: "EMPIRICAL_EDITORIAL_STANDARD", officialLimit: false });
    expect(channelProfileFor("OWN_WEBSITE").targetCharacters).toBeNull();
  });

  it("creates structurally distinct concepts and respects requested count", () => {
    const concepts = createArticleConcepts({
      topic: "Как сократить расходы семьи",
      audience: "женщины 30–55 лет",
      pain: "Не получается понять, куда уходят деньги",
      need: "Найти понятный способ контролировать бюджет",
      channel: "DZEN",
      count: 4,
      gaps: ["Нет примера простого плана на неделю", "Не объяснено, как выбрать категорию расходов"],
    });
    expect(concepts).toHaveLength(4);
    expect(new Set(concepts.map((concept) => concept.angle)).size).toBe(4);
    expect(new Set(concepts.map((concept) => concept.format)).size).toBeGreaterThan(1);
    expect(concepts.every((concept) => concept.targetCharacters === 3700)).toBe(true);
  });

  it("allows selecting at most three unique concepts and supports deselection", () => {
    const selected = ["concept-1", "concept-2"];
    expect(toggleConceptSelection(selected, "concept-3")).toEqual(["concept-1", "concept-2", "concept-3"]);
    expect(toggleConceptSelection(selected, "concept-1")).toEqual(["concept-2"]);
    expect(() => toggleConceptSelection(["a", "b", "c"], "d")).toThrow("не более трёх");
  });

  it("builds a distinct brief snapshot for each selected concept without inventing evidence", () => {
    const snapshot = buildConceptBriefSnapshot({
      baseTitle: "Как вести бюджет",
      baseOutline: "1. Контекст\n2. Практические шаги",
      baseExpectedResult: "Понять следующий шаг",
      concept: {
        id: "concept-2",
        title: "Как вести бюджет: типичные ошибки",
        angle: "Ошибки, из-за которых проблема сохраняется",
        format: "Разбор ошибок",
        opening: "Начать с ситуации читателя.",
        structure: ["Узнаваемая ситуация и обещание", "Ошибки и последствия", "Безопасная замена", "Ограничения и следующий шаг"],
        retentionStrategy: "От ошибки к последствию.",
        readerPromise: "Понять, что изменить.",
        competitorDifference: "Самостоятельный угол.",
        contentGapCovered: "Нет простого примера.",
        targetCharacters: 3700,
        cta: "Проверить один шаг.",
        provenance: "FIXTURE_ONLY",
        selected: false,
      },
    });
    expect(snapshot.title).toContain("типичные ошибки");
    expect(snapshot.outline).toContain("Ошибки и последствия");
    expect(snapshot.evidenceKind).toBe("INHERITED_AND_TO_VERIFY");
    expect(snapshot.sourceConceptId).toBe("concept-2");
  });

  it("creates a variant draft that keeps the source topic and requires the existing approval gates", () => {
    const draft = buildFactoryVariantDraft({
      sourceTopicId: "topic-1",
      concept: {
        id: "concept-3",
        title: "Как вести бюджет: самодиагностика",
        angle: "Самодиагностика и выбор следующего шага",
        format: "Чек-лист",
        opening: "Начать с вопросов читателя.",
        structure: ["Вопросы", "Развилки", "Следующий шаг"],
        retentionStrategy: "Вопрос → ответ → действие.",
        readerPromise: "Понять, с чего начать.",
        competitorDifference: "Самостоятельная структура.",
        contentGapCovered: "Нет понятной самодиагностики.",
        targetCharacters: 3700,
        cta: "Ответить на первый вопрос.",
        provenance: "FIXTURE_ONLY",
        selected: false,
      },
      baseTitle: "Как вести бюджет",
      baseOutline: "1. Контекст",
      baseExpectedResult: "Понять следующий шаг",
    });
    expect(draft.sourceTopicId).toBe("topic-1");
    expect(draft.topicStatus).toBe("idea");
    expect(draft.variantStatus).toBe("TOPIC_APPROVAL_REQUIRED");
    expect(draft.briefSnapshot.evidenceKind).toBe("INHERITED_AND_TO_VERIFY");
    expect(draft.title).toContain("самодиагностика");
  });

  it("overlays concept-specific angle and outline onto the normal brief draft while retaining review requirements", () => {
    const result = applyConceptBriefSnapshot({
      title: "ТЗ: семейный бюджет",
      h1: "Семейный бюджет",
      outline: "1. Ситуация\n2. Совет",
      uniqueAngle: "общий угол",
      expectedResult: "результат",
      requiredSources: "Проверить источники Wordstat и экспертные данные",
      cta: "Уточнить CTA",
    }, {
      sourceConceptId: "c2",
      title: "Семейный бюджет: разбор ошибок",
      outline: "1. Ошибки\n2. Последствия\n3. Что делать",
      expectedResult: "Понять, что изменить",
      uniqueAngle: "Через типичные ошибки",
      cta: "Проверить один шаг",
      targetCharacters: 3700,
      evidenceKind: "INHERITED_AND_TO_VERIFY",
    });
    expect(result).toMatchObject({
      h1: "Семейный бюджет: разбор ошибок",
      outline: "1. Ошибки\n2. Последствия\n3. Что делать",
      uniqueAngle: "Через типичные ошибки",
      requiredSources: "Проверить источники Wordstat и экспертные данные",
    });
  });

  it("uses only fresh exact Wordstat evidence from the requested region and device", () => {
    const now = new Date("2026-11-22T00:00:00.000Z");
    const result = selectWordstatEvidence([
      { phrase: "планирование бюджета", normalized: "планирование бюджета", frequency: 900, resultType: "popular", source: "browser", region: "Россия", device: "all", collectedAt: new Date("2026-11-01T00:00:00.000Z") },
      { phrase: "бюджет", normalized: "бюджет", frequency: 5000, resultType: "popular", source: "browser", region: "Россия", device: "all", collectedAt: new Date("2026-11-01T00:00:00.000Z") },
      { phrase: "планирование бюджета", normalized: "планирование бюджета", frequency: 1200, resultType: "popular", source: "browser", region: "Москва", device: "all", collectedAt: new Date("2026-11-01T00:00:00.000Z") },
      { phrase: "планирование бюджета", normalized: "планирование бюджета", frequency: 800, resultType: "popular", source: "browser", region: "Россия", device: "mobile", collectedAt: new Date("2026-11-01T00:00:00.000Z") },
      { phrase: "планирование бюджета", normalized: "планирование бюджета", frequency: 700, resultType: "popular", source: "browser", region: "Россия", device: "all", collectedAt: new Date("2026-05-01T00:00:00.000Z") },
    ], { phrase: " Планирование   бюджета ", region: "Россия", device: "all", now });
    expect(result).toMatchObject({ status: "REAL", frequency: 900, region: "Россия", device: "all" });
  });

  it("preserves stale exact Wordstat evidence as partial rather than unknown", () => {
    const result = selectWordstatEvidence([
      { phrase: "планирование бюджета", normalized: "планирование бюджета", frequency: 700, resultType: "popular", source: "browser", region: "Россия", device: "all", collectedAt: new Date("2026-05-01T00:00:00.000Z") },
    ], { phrase: "планирование бюджета", region: "Россия", device: "all", now: new Date("2026-11-22T00:00:00.000Z") });
    expect(result).toMatchObject({ status: "PARTIAL", frequency: 700 });
    const opportunities = buildTopicOpportunities([{
      id: "topic-old-demand",
      title: "Планирование бюджета",
      source: "WORDSTAT",
      evidenceStatus: result.status,
      frequency: result.frequency,
      collectedAt: result.status === "PARTIAL" ? result.collectedAt : null,
    }], { channel: "DZEN", primaryGoal: "SEARCH_TRAFFIC", now: new Date("2026-11-22T00:00:00.000Z") });
    expect(opportunities[0]).toMatchObject({ demandStatus: "PARTIAL", frequency: 700, category: "PROSPECTIVE" });
  });

  it("blocks factory variants unless the source topic belongs to the project and its direction is approved", () => {
    expect(factoryVariantCreationBlocker({ sourceTopicFound: false, directionStatus: null, selectedCount: 2, conceptsFound: 2 })).toBe("SOURCE_TOPIC_REQUIRED");
    expect(factoryVariantCreationBlocker({ sourceTopicFound: true, directionStatus: "draft", selectedCount: 2, conceptsFound: 2 })).toBe("APPROVED_DIRECTION_REQUIRED");
    expect(factoryVariantCreationBlocker({ sourceTopicFound: true, directionStatus: "approved", selectedCount: 4, conceptsFound: 4 })).toBe("SELECTION_LIMIT");
    expect(factoryVariantCreationBlocker({ sourceTopicFound: true, directionStatus: "approved", selectedCount: 2, conceptsFound: 1 })).toBe("CONCEPTS_CHANGED");
    expect(factoryVariantCreationBlocker({ sourceTopicFound: true, directionStatus: "approved", selectedCount: 2, conceptsFound: 2 })).toBeNull();
    expect(factoryVariantCreationBlocker({ sourceTopicFound: true, directionStatus: null, selectedCount: 2, conceptsFound: 2 })).toBeNull();
  });

  it("marks a factory variant as awaiting review after its standard article draft is created", () => {
    expect(factoryVariantStatusAfterArticleCreation()).toBe("ARTICLE_REVIEW_REQUIRED");
  });

  it("marks the variant ready for the existing article step only after the brief approval gate", () => {
    expect(factoryVariantStatusAfterBriefApproval()).toBe("ARTICLE_CREATION_REQUIRED");
  });

  it("requires an explicit current brief approval before creating a factory article variant", () => {
    expect(factoryVariantArticleCreationBlocker({ isFactoryVariant: true, briefApprovedAt: null, briefStatus: "ready" })).toBe("BRIEF_APPROVAL_REQUIRED");
    expect(factoryVariantArticleCreationBlocker({ isFactoryVariant: true, briefApprovedAt: new Date(), briefStatus: "ready" })).toBe("BRIEF_APPROVAL_REQUIRED");
    expect(factoryVariantArticleCreationBlocker({ isFactoryVariant: true, briefApprovedAt: new Date(), briefStatus: "approved" })).toBeNull();
    expect(factoryVariantArticleCreationBlocker({ isFactoryVariant: false, briefApprovedAt: null, briefStatus: "ready" })).toBeNull();
  });

  it("rejects factory actions that reference a run from another active project", () => {
    expect(factoryRunBelongsToProject("project-a", "project-a")).toBe(true);
    expect(factoryRunBelongsToProject("project-b", "project-a")).toBe(false);
  });

  it("creates several distinct honest title types with channel metadata", () => {
    const titles = buildFactoryTitles({
      topic: "Как вести семейный бюджет",
      audience: "женщины 30–55 лет",
      pain: "Деньги заканчиваются до конца месяца",
      need: "Понять, куда уходят деньги",
      goal: "PRACTICAL_SOLUTION",
      channel: "DZEN",
    });
    expect(titles.length).toBeGreaterThanOrEqual(5);
    expect(new Set(titles.map((title) => title.titleType)).size).toBeGreaterThanOrEqual(5);
    expect(titles.some((title) => title.titleType === "SEO_ORIENTED")).toBe(true);
    expect(titles.some((title) => title.titleType === "DZEN_ORIENTED")).toBe(true);
    expect(titles.every((title) => title.evidenceSupport === "UNVERIFIED" && title.honesty !== "DECEPTIVE")).toBe(true);
    expect(titles.every((title) => Boolean(title.readerPromise && title.explanation))).toBe(true);
  });

  it("does not treat an audience age range as an unsupported result promise", () => {
    expect(evaluateTitleHonesty("Операционная эффективность: инструкция для женщины 30–55", "").risks).not.toContain("UNSUPPORTED_NUMBER");
    expect(evaluateTitleHonesty("Как сэкономить 50 000 рублей за месяц", "").risks).toContain("UNSUPPORTED_NUMBER");
  });

  it("flags a fabricated promise and false urgency in a title", () => {
    const dishonest = evaluateTitleHonesty("Как сэкономить 50000 рублей за 1 день — срочно!", "");
    expect(dishonest.risks).toContain("UNSUPPORTED_NUMBER");
    expect(dishonest.risks).toContain("FALSE_URGENCY");
    const plain = evaluateTitleHonesty("Как вести семейный бюджет: практический план", "План на неделю и ограничения.");
    expect(plain.risks).toHaveLength(0);
  });

  it("rejects superficial concept rewrites as not diverse", () => {
    const base = {
      angle: "Ошибки", format: "Разбор ошибок", opening: "Ситуация читателя",
      structure: ["Ситуация", "Ошибки", "Замена"], retentionStrategy: "Ошибка → последствие",
      readerPromise: "Понять ошибки", contentGapCovered: "Нет примера", competitorDifference: "Свой угол", cta: "Проверить шаг",
    };
    expect(checkConceptDiversity([base, { ...base, title: "Другое название" }]).diverse).toBe(false);
    expect(checkConceptDiversity([base, {
      ...base, angle: "Самодиагностика", format: "Чек-лист", opening: "Вопросы читателя",
      structure: ["Вопросы", "Развилки", "Действие"], retentionStrategy: "Вопрос → ответ",
      readerPromise: "Выбрать шаг", contentGapCovered: "Нет самодиагностики", competitorDifference: "Другая структура", cta: "Ответить на вопрос",
    }]).diverse).toBe(true);
  });

  it("rejects variants that share a draft and accepts independent articles", () => {
    const makeVariant = (suffix: string) => ({
      briefSnapshot: `brief-${suffix}`,
      markdown: `Статья ${suffix} с уникальным содержанием и структурой.`,
      versionId: `version-${suffix}`,
      conceptId: `concept-${suffix}`,
    });
    expect(checkVariantDistinctness([makeVariant("a"), makeVariant("b")]).independent).toBe(true);
    expect(checkVariantDistinctness([makeVariant("a"), { ...makeVariant("b"), markdown: makeVariant("a").markdown }]).independent).toBe(false);
    expect(checkVariantDistinctness([makeVariant("a"), { ...makeVariant("a"), versionId: "version-b" }]).independent).toBe(false);
  });

  it("builds a full variant-specific brief with claims and risks", () => {
    const brief = buildFactoryBrief({
      concept: {
        id: "c1", title: "Бюджет: ошибки", angle: "Ошибки", format: "Разбор ошибок", opening: "Ситуация",
        structure: ["Ситуация", "Ошибки", "Замена"], retentionStrategy: "Ошибка → последствие",
        readerPromise: "Исправить бюджет", competitorDifference: "Свой угол", contentGapCovered: "Нет примера",
        targetCharacters: 3700, cta: "Проверить шаг", provenance: "FIXTURE_ONLY", selected: false,
      },
      topic: { title: "Семейный бюджет", audience: "женщины 30–55", pain: "Деньги заканчиваются", need: "Контроль расходов", intent: "как" },
      goal: "PRACTICAL_SOLUTION", channel: "DZEN", title: "Бюджет: ошибки",
    });
    expect(brief).toMatchObject({
      contentGoal: "PRACTICAL_SOLUTION", channel: "DZEN", audience: "женщины 30–55",
      contentAngle: "Ошибки", readerPromise: "Исправить бюджет", title: "Бюджет: ошибки",
      openingStrategy: "Ситуация", targetCharacters: 3700, cta: "Проверить шаг",
    });
    expect(brief.requiredClaims.length).toBeGreaterThan(0);
    expect(brief.forbiddenClaims.length).toBeGreaterThan(0);
    expect(brief.risks.length).toBeGreaterThan(0);
  });

  it("reviews Dzen length as a non-blocking deviation and checks headline promise", () => {
    const review = reviewFactoryArticle({ markdown: "# Коротко\n\nТекст.", title: "Бюджет: ошибки", channel: "DZEN" });
    expect(review.length).toMatchObject({ targetCharacters: 3700, status: "DEVIATION", blocking: false });
    expect(review.checks.some((check) => check.key === "headline_promise")).toBe(true);
    expect(review.checks.some((check) => check.key === "retention")).toBe(true);
    expect(review.checks.some((check) => check.key === "originality")).toBe(true);
    const website = reviewFactoryArticle({ markdown: "# Коротко\n\nТекст.", title: "Бюджет", channel: "OWN_WEBSITE" });
    expect(website.length.targetCharacters).toBeNull();
  });

  it("explains comparison recommendations without declaring a bare winner", () => {
    const comparison = compareFactoryVariants([
      { id: "v1", title: "Бюджет: ошибки", angle: "Ошибки", format: "Разбор ошибок", audience: "женщины", readerPromise: "Исправить", opening: "Ситуация", retention: "Ошибка → последствие", competitorDifference: "Свой угол", contentGap: "Нет примера", targetCharacters: 3700, actualCharacters: 3600, riskCount: 1, criticBlocking: false },
      { id: "v2", title: "Бюджет: план", angle: "План", format: "Чек-лист", audience: "женщины", readerPromise: "Сделать шаг", opening: "Вопрос", retention: "Шаг → результат", competitorDifference: "Другая структура", contentGap: "Нет плана", targetCharacters: 3700, actualCharacters: 4100, riskCount: 2, criticBlocking: false },
    ], "DZEN");
    expect(comparison.length).toBe(2);
    expect(comparison.every((item) => item.recommendation.length > 10)).toBe(true);
    expect(comparison.some((item) => item.recommendation.includes("удержан"))).toBe(true);
  });

  it("reports unknown cost instead of zero when no model was called", () => {
    const estimate = buildFactoryCostEstimate({ conceptCount: 4, variantCount: 2, realCalls: 0 });
    expect(estimate).toMatchObject({ status: "UNKNOWN", estimatedCalls: 6, actualCostStatus: "UNKNOWN" });
    expect(estimate.estimatedCost).toBeNull();
  });

  it("exports clean markdown without internal ids, statuses or fixture markers", () => {
    const markdown = markdownForVariant({
      title: "Семейный бюджет: ошибки",
      markdown: "# Старое название\n\n## Введение\n\nПолезный текст.\n\n## Что делать\n\n1. Шаг один\n\nСделайте первый шаг.",
      fixture: true,
      internalNote: "model trace: abc, status draft, id variant-1",
    });
    expect(markdown).toContain("# Семейный бюджет: ошибки");
    expect(markdown).toContain("## Введение");
    expect(markdown).toContain("1. Шаг один");
    expect(markdown).not.toMatch(/variant-|model trace|FIXTURE|status draft|abc/i);
  });

  it("lets channel and goal change opportunity ranking instead of ignoring them", () => {
    const input = [
      { id: "practical", title: "Практический план", source: "BRAND_PROFILE", pain: "Есть", need: "Есть", intent: "как", projectFit: 1 },
      { id: "search", title: "Информационный обзор", source: "AUDIENCE", pain: "Есть", need: "Есть", projectFit: 1 },
    ];
    const practical = buildTopicOpportunities(input, { channel: "DZEN", primaryGoal: "PRACTICAL_SOLUTION" });
    const search = buildTopicOpportunities(input, { channel: "OWN_WEBSITE", primaryGoal: "SEARCH_TRAFFIC" });
    expect(practical[0].topicId).toBe("practical");
    expect(search[0].topicId).toBe("search");
  });

  it("allows a missing direction only for factory variants with explicit selection", () => {
    expect(isFactoryBriefDirectionGateSatisfied({ isFactoryVariant: true, directionStatus: null })).toBe(true);
    expect(isFactoryBriefDirectionGateSatisfied({ isFactoryVariant: false, directionStatus: null })).toBe(false);
    expect(isFactoryBriefDirectionGateSatisfied({ isFactoryVariant: true, directionStatus: "draft" })).toBe(false);
    expect(isFactoryBriefDirectionGateSatisfied({ isFactoryVariant: false, directionStatus: "approved" })).toBe(true);
  });

  it("does not claim Wordstat provenance when demand is not confirmed", () => {
    const rows = buildTopicOpportunities([
      { id: "t1", title: "Аналитика", source: "WORDSTAT", evidenceStatus: "UNKNOWN" },
      { id: "t2", title: "Бюджет", source: "WORDSTAT", frequency: 400, evidenceStatus: "REAL", collectedAt: new Date() },
    ], { channel: "DZEN", primaryGoal: "PRACTICAL_SOLUTION", now: new Date() });
    expect(rows.find((row) => row.topicId === "t1")?.provenance).not.toBe("WORDSTAT");
    expect(rows.find((row) => row.topicId === "t2")?.provenance).toBe("WORDSTAT");
  });

  it("keeps a materialized Topic id when regenerating concepts for the same opportunity", () => {
    expect(resolveFactoryConceptTopicId({
      selectedOpportunityId: "niche-1",
      requestedOpportunityId: "niche-1",
      currentSelectedTopicId: "topic-created-from-niche-1",
      foundRecordId: "niche-1",
    })).toBe("topic-created-from-niche-1");
    expect(resolveFactoryConceptTopicId({
      selectedOpportunityId: "niche-1",
      requestedOpportunityId: "niche-2",
      currentSelectedTopicId: "topic-created-from-niche-1",
      foundRecordId: "niche-2",
    })).toBe("niche-2");
  });

  it("uses only Cyrillic in generated title text", () => {
    const titles = buildFactoryTitles({ topic: "Бюджет", audience: "женщины", pain: "Траты", need: "Понять расходы", goal: "PRACTICAL_SOLUTION", channel: "DZEN" });
    expect(titles.every((title) => !/[a-zA-Z]/.test(title.text))).toBe(true);
  });

  it("carries channel override provenance and never marks it as an official platform limit", () => {
    const base = resolveChannelProfile("DZEN", null, null);
    expect(base).toMatchObject({ targetCharacters: 3700, targetStatus: "EMPIRICAL_EDITORIAL_STANDARD", officialLimit: false, overrideSource: "NONE" });
    const project = resolveChannelProfile("DZEN", { targetCharacters: 4000 }, null);
    expect(project).toMatchObject({ targetCharacters: 4000, overrideSource: "PROJECT_OVERRIDE" });
    const article = resolveChannelProfile("DZEN", { targetCharacters: 4000 }, { targetCharacters: 3800 });
    expect(article).toMatchObject({ targetCharacters: 3800, overrideSource: "ARTICLE_OVERRIDE" });
  });

  it("suggests splitting an overly wide topic instead of padding or trimming", () => {
    const wide = suggestTopicSplit("Как выбрать кредит, ипотеку, автомобиль и накопить на пенсию", "DZEN");
    expect(wide.splitSuggested).toBe(true);
    expect(wide.suggestions.length).toBeGreaterThan(1);
    const narrow = suggestTopicSplit("Как вести семейный бюджет", "DZEN");
    expect(narrow.splitSuggested).toBe(false);
  });

  it("qualifies competitor conclusions as inferences and leaves absent metrics unknown", () => {
    const map = buildCompetitorOpportunityMap([{
      title: "Как вести семейный бюджет",
      url: "https://example.test/budget",
      headings: ["Ошибки", "План на месяц"],
      visibleViews: null,
      visibleLikes: null,
    }]);
    expect(map.observations[0]?.visibleViews).toBeNull();
    expect(map.inferences.every((item) => item.kind === "INFERENCE")).toBe(true);
    expect(map.opportunities.length).toBeGreaterThan(0);
  });

  it("flags headline promises that article text does not support", () => {
    expect(evaluateHeadlinePromise("Как сэкономить 50 000 рублей за месяц", "В статье описаны общие советы по ведению расходов.").status).toBe("UNSUPPORTED");
    expect(evaluateHeadlinePromise("Как начать вести бюджет", "В статье приведён простой план ведения бюджета.").status).toBe("SUPPORTED");
  });

  it("reports length deviation without treating target as a hard platform limit", () => {
    expect(evaluateLength("Короткий материал", "DZEN")).toMatchObject({ targetCharacters: 3700, actualCharacters: 17, status: "DEVIATION", blocking: false });
    expect(evaluateLength("Короткий материал", "OWN_WEBSITE").targetCharacters).toBeNull();
  });
});

const _evidenceTypeCheck: OpportunityEvidence | null = null;
void _evidenceTypeCheck;
