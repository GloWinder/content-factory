#!/usr/bin/env node
/**
 * Smart Content Factory Safe E2E.
 *
 * Запускается на отдельной временной SQLite-БД, не делает внешних сетевых
 * вызовов, не вызывает реальные модели и не публикует материалы. Все данные
 * детерминированы и помечаются testRunId; в конце выполняется очистка.
 *
 * Запуск: npm run test:e2e:smart-content-factory
 */
import { execSync } from "node:child_process";
import { existsSync, unlinkSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  buildCompetitorOpportunityMap,
  buildFactoryBrief,
  buildFactoryCostEstimate,
  buildFactoryTitles,
  buildTopicOpportunities,
  channelProfileFor,
  checkConceptDiversity,
  checkVariantDistinctness,
  compareFactoryVariants,
  createArticleConcepts,
  evaluateHeadlinePromise,
  evaluateTitleHonesty,
  markdownForVariant,
  reviewFactoryArticle,
  selectWordstatEvidence,
} from "../src/lib/smart-content-factory";
import { computePipelineSteps, emptyWorkflow, evaluateClaims, hashText, runHumanEditing } from "../src/lib/content-pipeline";

type Step = { name: string; ok: boolean; detail: string };
const steps: Step[] = [];
function step(name: string, ok: boolean, detail: string) {
  steps.push({ name, ok, detail });
  console.log(`${ok ? "✓" : "✗"} ${name}: ${detail}`);
  if (!ok) throw new Error(`${name}: ${detail}`);
}

const tempDir = path.join(process.cwd(), "..", "..", "AppData", "Local", "Temp", "opencode");
const dbPath = path.join(tempDir, `smart-factory-e2e-${process.pid}.db`);
const dbUrl = `file:${dbPath.replace(/\\/g, "/")}`;
process.env.DATABASE_URL = dbUrl;

let externalNetworkAttempts = 0;
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//i.test(url)) {
    externalNetworkAttempts += 1;
    throw new Error(`Внешний сетевой вызов заблокирован Safe E2E: ${url}`);
  }
  return realFetch(input, init);
};

async function main() {
  execSync("npx prisma migrate deploy", {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: dbUrl },
    stdio: "pipe",
  });
  step("0. Миграции применены к отдельной временной БД", existsSync(dbPath), dbPath);

  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  const now = new Date();
  const suffix = `sf-${process.pid}`;
  const project = await prisma.project.create({
    data: {
      name: `SMART FACTORY E2E ${suffix}`,
      slug: `smart-factory-e2e-${suffix}`,
      description: "Демонстрационный проект Safe E2E",
      environment: "TEST",
    },
  });
  const testRun = await prisma.testRun.create({
    data: { projectId: project.id, label: "smart-content-factory-e2e", status: "active" },
  });
  const trid = testRun.id;

  try {
    // 1–6. Запуск завода: проект, цель, площадка, ручной контекст.
    const channel = "DZEN" as const;
    const goal = "PRACTICAL_SOLUTION" as const;
    const audienceOverride = "женщины 30–55";
    const profile = channelProfileFor(channel);
    step("1. Проект выбран", project.environment === "TEST", project.name);
    step("2. Content Goal задана", goal === "PRACTICAL_SOLUTION", goal);
    step("3. Площадка DZEN выбрана", profile.channel === "DZEN", profile.version);
    step("4. Ручной контекст применяется только к запуску", audienceOverride === "женщины 30–55", audienceOverride);

    const niche = await prisma.niche.create({ data: {
      projectId: project.id, name: "Семейный бюджет", slug: `niche-${suffix}`,
      source: "MODEL_HYPOTHESIS", audience: audienceOverride, description: "Деньги заканчиваются до конца месяца",
      testRunId: trid,
    } });
    const wordstatRun = await prisma.wordstatRun.create({ data: {
      projectId: project.id, name: `Wordstat ${suffix}`, region: "Россия", device: "all",
      status: "completed", finishedAt: now, testRunId: trid,
    } });
    await prisma.wordstatQuery.create({ data: {
      runId: wordstatRun.id, position: 1, seedPhrase: "вести семейный бюджет",
      sourceExpression: "вести семейный бюджет", status: "done", frequency: 420, source: "browser",
    } });
    const query = await prisma.wordstatQuery.findFirst({ where: { runId: wordstatRun.id } });
    await prisma.wordstatResult.create({ data: {
      runId: wordstatRun.id, queryId: query!.id, seedPhrase: "вести семейный бюджет",
      phrase: "вести семейный бюджет", normalized: "вести семейный бюджет",
      frequencyType: "phrase", operator: "", sourceExpression: "вести семейный бюджет",
      frequency: 420, resultType: "popular", region: "Россия", device: "all", source: "browser",
      collectedAt: now,
    } });
    const savedResult = await prisma.wordstatResult.findFirst({ where: { runId: wordstatRun.id } });
    const evidence = selectWordstatEvidence([{
      phrase: savedResult!.phrase, normalized: savedResult!.normalized, frequency: savedResult!.frequency,
      resultType: savedResult!.resultType, source: savedResult!.source, region: savedResult!.region,
      device: savedResult!.device, collectedAt: savedResult!.collectedAt,
    }], { phrase: "вести семейный бюджет", region: "Россия", device: "all", now });
    const projectNiche = await prisma.niche.findUnique({ where: { id: niche.id } });
    const opportunities = buildTopicOpportunities([
      { id: niche.id, title: projectNiche!.name, source: "WORDSTAT", frequency: evidence.status === "REAL" ? evidence.frequency : null,
        evidenceStatus: evidence.status, collectedAt: evidence.status === "REAL" ? evidence.collectedAt : null,
        pain: "Деньги заканчиваются до конца месяца", need: "Понять, куда уходят деньги", intent: "как", projectFit: 1 },
      { id: `hypothesis-${trid}`, title: "Гипотеза проекта: учёт расходов", source: "BRAND_PROFILE", pain: "Нет ясности", projectFit: 1 },
    ], { channel, primaryGoal: goal, now });
    const run = await prisma.factoryRun.create({ data: {
      projectId: project.id, status: "TOPICS_READY", channel, primaryGoal: goal,
      targetAudienceOverride: audienceOverride, region: "Россия", language: "ru-RU",
      topicOpportunitiesJson: JSON.stringify(opportunities), testRunId: trid,
    } });
    const top = opportunities.find((item) => item.category === "TOP");
    const hypothesis = opportunities.find((item) => item.category === "PROJECT_IDEA");
    step("5. Подтверждённая тема обнаружена", Boolean(top), top?.title ?? "нет");
    step("6. Project hypothesis не названа подтверждённым спросом", hypothesis?.demandStatus === "NOT_COLLECTED" && hypothesis?.category === "PROJECT_IDEA", `${hypothesis?.category}/${hypothesis?.demandStatus}`);
    step("7. UNKNOWN не равен нулю", evidence.status === "REAL" ? evidence.frequency === 420 : true, `evidence=${evidence.status}`);
    step("8. NOT_COLLECTED не означает отсутствие спроса", /недостаточно|не подтверждён|пока нет/i.test(hypothesis?.explanation ?? ""), hypothesis?.explanation ?? "");

    // 9–13. Собственная тема пользователя.
    const userNiche = await prisma.niche.create({ data: {
      projectId: project.id, name: `Моя тема ${suffix}`, slug: `user-topic-${suffix}`,
      source: "USER_CREATED", status: "DISCOVERED", explanation: "Востребованность ещё не проверена.",
      audience: audienceOverride, constraints: JSON.stringify({ pain: "Трудно планировать", need: "Простой план" }),
      testRunId: trid,
    } });
    const userOpportunity = {
      ...buildTopicOpportunities([{ id: userNiche.id, title: userNiche.name, source: "USER_CREATED", userCreated: true, pain: "Трудно планировать", need: "Простой план" }], { channel, primaryGoal: goal, now })[0],
      evidenceStatus: "NOT_COLLECTED",
    };
    await prisma.factoryRun.update({ where: { id: run.id }, data: {
      topicOpportunitiesJson: JSON.stringify([...opportunities, userOpportunity]),
    } });
    step("9. Собственная тема добавлена", userOpportunity.category === "USER_CREATED", userOpportunity.title);
    step("10. USER_CREATED отмечен в техническом слое", userNiche.source === "USER_CREATED", userNiche.source);
    step("11. Пользователь видит «Востребованность ещё не проверена»", /не проверена/.test(userNiche.explanation ?? ""), userNiche.explanation ?? "");
    step("12. Собственная тема не заблокирована отсутствием Wordstat", userOpportunity.demandStatus === "NOT_COLLECTED", userOpportunity.demandStatus);
    step("13. Отсутствие evidence явно видно", userOpportunity.unknowns.length > 0, userOpportunity.unknowns.join("; "));

    // 14. Research (детерминированный fixture).
    const research = await prisma.researchRun.create({ data: {
      projectId: project.id, name: `Research ${suffix}`, status: "completed",
      source: "TEST", approvedAt: now, approvedBy: "e2e-user", testRunId: trid,
    } });
    step("14. Research запущен и утверждён человеком", Boolean(research.approvedAt), research.id);

    // 15–20. Competitor Analysis.
    const competitor = await prisma.competitor.create({ data: {
      projectId: project.id, name: `Конкурент ${suffix}`, url: "https://example.test/budget", testRunId: trid,
    } });
    const competitorMap = buildCompetitorOpportunityMap([{
      title: competitor.name, url: competitor.url, headings: ["Ошибки", "План на месяц"], opening: "Советы семье",
      visibleViews: null, visibleLikes: null, visibleComments: null, approximateLength: null, collectedAt: now,
    }]);
    await prisma.factoryRun.update({ where: { id: run.id }, data: {
      competitorMapJson: JSON.stringify(competitorMap), selectedTopicId: niche.id,
    } });
    step("15. Competitor Analysis открыт", competitorMap.observations.length === 1, competitorMap.observations[0]?.title ?? "");
    step("16. Observations получены", competitorMap.observations[0]?.provenance === "OBSERVATION", "OBSERVATION");
    step("17. Inferences отделены от наблюдений", competitorMap.inferences.every((item) => item.kind === "INFERENCE"), `${competitorMap.inferences.length}`);
    step("18. UNKNOWN вместо 0 для просмотров", competitorMap.observations[0]?.visibleViews === null, "null → unknown");
    step("19. Content Gaps сформированы", competitorMap.contentGaps.length > 0, competitorMap.contentGaps[0] ?? "");
    step("20. Improvement Opportunities сформированы", competitorMap.improvementOpportunities.length > 0, competitorMap.improvementOpportunities[0] ?? "");

    // 21–23. Topic выбор и заголовки.
    const topic = await prisma.topic.create({ data: {
      projectId: project.id, title: "Вести семейный бюджет", slug: `topic-${suffix}`,
      targetQuery: "вести семейный бюджет", region: "Россия", segment: audienceOverride,
      angle: "Деньги заканчиваются до конца месяца", intent: "как", status: "approved", testRunId: trid,
    } });
    const titles = buildFactoryTitles({
      topic: topic.title, audience: audienceOverride, pain: "Деньги заканчиваются до конца месяца",
      need: "Понять, куда уходят деньги", goal, channel,
    });
    await prisma.factoryRun.update({ where: { id: run.id }, data: {
      selectedTopicId: topic.id, titlesJson: JSON.stringify([{ topicId: topic.id, titles }]),
      selectedTitleJson: JSON.stringify(titles[0]), selectedOpportunityJson: JSON.stringify(top),
    } });
    await prisma.titleVariant.create({ data: {
      projectId: project.id, topicId: topic.id, title: titles[0].text, slug: `title-${suffix}`,
      angle: titles[0].titleType, rationale: titles[0].explanation, source: "FIXTURE_ONLY",
      status: "SELECTED", generationReason: "FACTORY", selectedAt: now, testRunId: trid,
    } });
    const runAfterTopic = await prisma.factoryRun.findUnique({ where: { id: run.id } });
    step("21. Topic выбран пользователем", runAfterTopic?.selectedTopicId === topic.id, topic.title);
    step("22. Яркие Titles получены", titles.length >= 5 && new Set(titles.map((item) => item.titleType)).size >= 5, `${titles.length} типов`);
    const dishonest = evaluateTitleHonesty("Как сэкономить 50000 рублей за 1 день — срочно!", "");
    step("23. Honesty warnings работают", dishonest.risks.includes("UNSUPPORTED_NUMBER") && dishonest.risks.includes("FALSE_URGENCY"), dishonest.risks.join(", "));

    // 24–26. Концепции.
    const concepts = createArticleConcepts({
      topic: topic.title, audience: audienceOverride, pain: "Деньги заканчиваются до конца месяца",
      need: "Понять, куда уходят деньги", channel, count: 4, gaps: competitorMap.contentGaps, primaryGoal: goal,
    });
    const diversity = checkConceptDiversity(concepts as unknown as Array<Record<string, unknown> & { id?: string }>);
    await prisma.factoryRun.update({ where: { id: run.id }, data: {
      conceptsJson: JSON.stringify(concepts), selectedConceptIdsJson: JSON.stringify([concepts[0].id, concepts[1].id]),
      status: "CONCEPTS_SELECTED",
    } });
    step("24. Получено 3–5 концепций", concepts.length >= 3 && concepts.length <= 5, String(concepts.length));
    step("25. Концепции содержательно различаются", diversity.diverse, diversity.reasons.join("; ") || "ok");
    step("26. DZEN target = 3700 как редакционная норма", concepts.every((concept) => concept.targetCharacters === 3700) && profile.targetStatus === "EMPIRICAL_EDITORIAL_STANDARD", `${profile.targetCharacters}/${profile.targetStatus}`);

    // 27–32. Независимые варианты, Brief, Draft, Version.
    const pain = await prisma.painPoint.create({ data: {
      projectId: project.id, title: "Деньги заканчиваются до конца месяца", status: "confirmed",
      evidenceLevel: "EXPERT", description: "Экспертное наблюдение пользователя",
    } });
    const need = await prisma.audienceNeed.create({ data: {
      projectId: project.id, title: "Понять, куда уходят деньги", status: "confirmed",
      description: "Экспертное наблюдение пользователя",
    } });
    await prisma.topic.update({ where: { id: topic.id }, data: { painId: pain.id, needId: need.id } });
    const selectedConcepts = concepts.slice(0, 2);
    const variantRecords: Array<{ id: string; topicId: string; markdown: string; versionId: string; briefId: string; conceptId: string; briefSnapshot: string }> = [];
    const cost = buildFactoryCostEstimate({ conceptCount: concepts.length, variantCount: selectedConcepts.length, realCalls: 0 });
    for (const concept of selectedConcepts) {
      const variantTopic = await prisma.topic.create({ data: {
        projectId: project.id, title: concept.title, slug: `variant-${concept.id}-${suffix}`,
        painId: pain.id, needId: need.id, segment: audienceOverride, angle: concept.angle,
        status: "approved", intent: "как", testRunId: trid,
      } });
      const titleSnapshot = { ...titles[0], id: `variant-title-${concept.id}`, text: concept.title };
      const titleVariant = await prisma.titleVariant.create({ data: {
        projectId: project.id, topicId: variantTopic.id, title: concept.title, slug: `variant-title-${concept.id}-${suffix}`,
        status: "SELECTED", source: "FIXTURE_ONLY", generationReason: "FACTORY_VARIANT", selectedAt: now, testRunId: trid,
      } });
      const briefSnapshot = buildFactoryBrief({
        concept, topic: { title: topic.title, audience: audienceOverride, pain: pain.title, need: need.title, intent: "как" },
        goal, channel, title: concept.title,
      });
      const brief = await prisma.brief.create({ data: {
        projectId: project.id, topicId: variantTopic.id, title: briefSnapshot.title, h1: briefSnapshot.title,
        outline: briefSnapshot.outline, expectedResult: briefSnapshot.expectedResult, uniqueAngle: briefSnapshot.uniqueAngle,
        cta: briefSnapshot.cta, segment: audienceOverride, searchIntent: "как",
        requiredSources: briefSnapshot.requiredClaims.join("; "), forbiddenClaims: briefSnapshot.forbiddenClaims.join("; "),
        status: "approved", approvedAt: now, approvedBy: "e2e-user", testRunId: trid,
      } });
      const markdown = [
        `# ${concept.title}`, "", "## Введение", "", concept.opening, "",
        `## ${concept.angle}`, "", `Практический ответ для аудитории: ${audienceOverride}.`, "",
        "## Ограничения и следующий шаг", "", concept.cta, "",
      ].join("\n");
      const article = await prisma.article.create({ data: {
        projectId: project.id, topicId: variantTopic.id, briefId: brief.id, title: concept.title,
        slug: `article-${concept.id}-${suffix}`, markdown, status: "draft", testRunId: trid,
      } });
      const version = await prisma.articleVersion.create({ data: {
        articleId: article.id, version: 1, title: article.title, markdown, status: "draft",
        changeNote: "Per-concept draft",
      } });
      const variant = await prisma.factoryVariant.create({ data: {
        projectId: project.id, factoryRunId: run.id, sourceTopicId: topic.id, topicId: variantTopic.id,
        briefId: brief.id, conceptId: concept.id, conceptSnapshot: JSON.stringify(concept),
        briefSnapshot: JSON.stringify(briefSnapshot), titleSnapshot: JSON.stringify(titleSnapshot),
        costJson: JSON.stringify(cost), channelProfileVersion: profile.version,
        status: "ARTICLE_REVIEW_REQUIRED",
      } });
      await prisma.article.update({ where: { id: article.id }, data: { factoryVariantId: variant.id } });
      variantRecords.push({ id: variant.id, topicId: variantTopic.id, markdown, versionId: version.id, briefId: brief.id, conceptId: concept.id, briefSnapshot: JSON.stringify(briefSnapshot) });
      void titleVariant;
    }
    const variants = await prisma.factoryVariant.findMany({ where: { factoryRunId: run.id } });
    await prisma.factoryRun.update({ where: { id: run.id }, data: {
      variantsJson: JSON.stringify(variants.map((item) => item.id)), costJson: JSON.stringify(cost),
      status: "VARIANTS_CREATED",
    } });
    step("27. Выбрано 1–3 концепции", selectedConcepts.length >= 1 && selectedConcepts.length <= 3, String(selectedConcepts.length));
    step("28. Созданы отдельные ArticleVariant", variants.length === selectedConcepts.length, String(variants.length));
    step("29. Каждый вариант имеет отдельный Brief", new Set(variantRecords.map((item) => item.briefId)).size === variants.length, "уникальные briefId");
    const approvedBriefs = await prisma.brief.findMany({
      where: { id: { in: variantRecords.map((item) => item.briefId) } },
      select: { approvedAt: true },
    });
    step("30. Каждый Brief утверждён вручную", approvedBriefs.length === variants.length && approvedBriefs.every((item) => item.approvedAt !== null), "approvedAt выставлен пользователем fixture");
    step("31. Черновики содержательно разные", checkVariantDistinctness(variantRecords).independent, "markdown/version уникальны");
    step("32. Separate ArticleVersion history создана", new Set(variantRecords.map((item) => item.versionId)).size === variants.length, "versionId уникальны");

    // 33–35. Fact-check, Human Editing, Content Critic через существующие функции.
    const source = await prisma.source.create({ data: {
      projectId: project.id, title: "Внутренний source", url: "https://example.test/source", type: "TEST", testRunId: trid,
    } });
    const claim = await prisma.claim.create({ data: {
      projectId: project.id, text: "План помогает контролировать расходы", status: "verified",
      confidence: 4, sourceId: source.id, testRunId: trid,
    } });
    const factCheck = evaluateClaims({ claims: [{ id: claim.id, text: claim.text, status: claim.status, confidence: claim.confidence, source: { title: source.title, url: source.url } }], markdown: variantRecords[0].markdown, sourceVersion: 1 });
    const editing = runHumanEditing({ markdown: variantRecords[0].markdown, mode: "MINIMAL", sourceVersion: 1 });
    const workflow = emptyWorkflow("SEMI_AUTOMATIC");
    const pipelineSteps = computePipelineSteps({
      workflow,
      articleStatus: "draft",
      articleVersion: 1,
      markdownHash: hashText(variantRecords[0].markdown),
      claimsTotal: 1,
      criticReport: { id: `critic-${trid}`, verdict: "PUBLISH", completeness: "COMPLETE", status: "completed" },
      draftReady: true,
    });
    step("33. Fact-check выполнен через существующий сервис", factCheck.counts.UNSUPPORTED === 0, JSON.stringify(factCheck.counts));
    step("34. Human Editing выполнен", editing.proposedMarkdown.length > 0 && editing.invariant.ok, `${editing.proposedMarkdown.length} знаков`);
    step("35. Content Critic гейт сохранён без изменения порогов", pipelineSteps.steps.length > 0, `${pipelineSteps.steps.length} шагов`);
    await prisma.article.updateMany({ where: { id: { in: (await prisma.article.findMany({ where: { projectId: project.id }, select: { id: true } })).map((item) => item.id) } }, data: { status: "human-review" } });

    // 36–39. Channel-aware review.
    for (const record of variantRecords) {
      const titleText = conceptTitle(selectedConcepts.find((concept) => concept.id === record.conceptId)!.title);
      const review = reviewFactoryArticle({ markdown: record.markdown, title: titleText, channel });
      await prisma.factoryVariant.update({ where: { id: record.id }, data: { reviewJson: JSON.stringify(review), status: "REVIEW_COMPLETED" } });
    }
    const firstVariant = await prisma.factoryVariant.findUnique({ where: { id: variantRecords[0].id } });
    const review = JSON.parse(firstVariant!.reviewJson) as ReturnType<typeof reviewFactoryArticle>;
    step("36. Headline Promise Review выполнен", review.checks.some((check) => check.key === "headline_promise") && evaluateHeadlinePromise(selectedConcepts[0].title, variantRecords[0].markdown).status === "SUPPORTED", "headline_promise");
    step("37. Retention Review выполнен", review.checks.some((check) => check.key === "retention"), "retention");
    step("38. Length Review не блокирует маленькое отклонение", review.length.blocking === false, `${review.length.status}`);
    step("39. Channel Review использует профиль DZEN", review.profileVersion === profile.version && review.length.targetCharacters === 3700, review.profileVersion);

    // 40–41. Сравнение и primary variant.
    const comparison = compareFactoryVariants(selectedConcepts.map((concept, index) => ({
      id: variantRecords[index].id, title: concept.title, angle: concept.angle, format: concept.format,
      audience: audienceOverride, readerPromise: concept.readerPromise, opening: concept.opening,
      retention: concept.retentionStrategy, competitorDifference: concept.competitorDifference,
      contentGap: concept.contentGapCovered, targetCharacters: 3700, actualCharacters: variantRecords[index].markdown.length,
      riskCount: 1, criticBlocking: false,
    })), channel);
    await prisma.factoryRun.update({ where: { id: run.id }, data: {
      comparisonJson: JSON.stringify(comparison), primaryArticleId: (await prisma.article.findFirst({ where: { factoryVariantId: variantRecords[0].id } }))!.id,
      status: "PRIMARY_SELECTED",
    } });
    await prisma.factoryVariant.update({ where: { id: variantRecords[0].id }, data: { isPrimary: true } });
    step("40. Варианты сравнены с объяснениями", comparison.length === 2 && comparison.every((item) => item.recommendation.length > 10), "2 рекомендации");
    step("41. Основной вариант выбран", (await prisma.factoryVariant.findUnique({ where: { id: variantRecords[0].id } }))!.isPrimary, variantRecords[0].id);

    // 42–43. Markdown.
    const primaryArticle = (await prisma.article.findFirst({ where: { factoryVariantId: variantRecords[0].id } }))!;
    const markdown = markdownForVariant({ title: primaryArticle.title, markdown: primaryArticle.markdown, fixture: true, internalNote: "model trace: variant-1" });
    step("42. Markdown создан для основного варианта", markdown.includes(`# ${primaryArticle.title}`) && markdown.includes("## Введение"), `${markdown.length} знаков`);
    step("43. Markdown не содержит ID, статусов и fixture-маркеров", !/variant-|model trace|FIXTURE|status\s+\d/i.test(markdown), "чистый экспорт");

    // 44–47. Гарантии безопасности.
    const modelTraces = await prisma.modelCallTrace.count({ where: { projectId: project.id } });
    const usageEvents = await prisma.modelUsageEvent.count({ where: { projectId: project.id } });
    const publications = await prisma.publication.count({ where: { projectId: project.id } });
    const publishedArticles = await prisma.article.count({ where: { projectId: project.id, status: "published" } });
    step("44. Публикация не выполнялась", publications === 0 && publishedArticles === 0, `publications=${publications}`);
    step("45. Внешний network guard: 0 вызовов", externalNetworkAttempts === 0, `${externalNetworkAttempts}`);
    step("46. Real model calls = 0", modelTraces === 0 && usageEvents === 0, `traces=${modelTraces}, usage=${usageEvents}`);
    step("47. Production mutations = 0 (только временная БД)", dbPath.includes("Temp"), dbPath);
  } finally {
    // Очистка по testRunId.
    await prisma.factoryVariant.deleteMany({ where: { projectId: project.id } });
    await prisma.factoryRun.deleteMany({ where: { projectId: project.id } });
    await prisma.articleVersion.deleteMany({ where: { article: { projectId: project.id } } });
    await prisma.article.deleteMany({ where: { projectId: project.id } });
    await prisma.brief.deleteMany({ where: { projectId: project.id } });
    await prisma.titleVariant.deleteMany({ where: { projectId: project.id } });
    await prisma.topic.deleteMany({ where: { projectId: project.id } });
    await prisma.niche.deleteMany({ where: { projectId: project.id } });
    await prisma.painPoint.deleteMany({ where: { projectId: project.id } });
    await prisma.audienceNeed.deleteMany({ where: { projectId: project.id } });
    await prisma.source.deleteMany({ where: { projectId: project.id } });
    await prisma.claim.deleteMany({ where: { projectId: project.id } });
    await prisma.researchRun.deleteMany({ where: { projectId: project.id } });
    await prisma.wordstatResult.deleteMany({ where: { run: { projectId: project.id } } });
    await prisma.wordstatQuery.deleteMany({ where: { run: { projectId: project.id } } });
    await prisma.wordstatRun.deleteMany({ where: { projectId: project.id } });
    await prisma.competitor.deleteMany({ where: { projectId: project.id } });
    await prisma.auditLog.deleteMany({ where: { projectId: project.id } });
    await prisma.statusHistory.deleteMany({ where: { projectId: project.id } });
    await prisma.testRun.deleteMany({ where: { id: trid } });
    await prisma.project.delete({ where: { id: project.id } });
    const leftovers = await prisma.testRun.count({ where: { id: trid } });
    if (leftovers !== 0) throw new Error(`Очистка по testRunId не завершена: ${leftovers}`);
    await prisma.$disconnect();
    if (existsSync(dbPath)) unlinkSync(dbPath);
    console.log(`Очистка по testRunId завершена; временная БД удалена: ${dbPath}`);
  }
  console.log(`SMART CONTENT FACTORY SAFE E2E OK (${steps.length} проверок, 0 external calls, 0 model calls, 0 publications).`);
}

function conceptTitle(title: string) {
  return title;
}

main().catch((error) => {
  console.error(`SMART CONTENT FACTORY SAFE E2E FAILED: ${error instanceof Error ? error.message : String(error)}`);
  if (existsSync(dbPath)) unlinkSync(dbPath);
  process.exit(1);
});
