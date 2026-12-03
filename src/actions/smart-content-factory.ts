"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { actionFail, actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { prisma } from "@/lib/db";
import {
  buildCompetitorOpportunityMap,
  buildFactoryVariantDraft,
  buildFactoryTitles,
  buildFactoryBrief,
  buildFactoryCostEstimate,
  checkConceptDiversity,
  reviewFactoryArticle,
  compareFactoryVariants,
  buildTopicOpportunities,
  channelProfileFor,
  createArticleConcepts,
  factoryVariantCreationBlocker,
  factoryContextFromResearch,
  factoryRunBelongsToProject,
  opportunityInputsFromResearch,
  resolveFactoryConceptTopicId,
  selectWordstatEvidence,
  toggleConceptSelection,
  type ContentGoal,
  type FactoryChannel,
  type FactoryTitle,
  type ArticleConcept,
  type OpportunityInput,
  type TopicOpportunity,
} from "@/lib/smart-content-factory";
import { recordAudit, recordStatusChange } from "@/lib/audit";
import { uniqueNicheSlug, uniqueTopicSlug } from "@/lib/slugs";
import { getDefaultProject } from "@/lib/project";
import { COMPREHENSIVE_BLOCKS, getDefaultBlockLimits } from "@/lib/comprehensive-config";
import { runFixtureResearchWorker } from "@/lib/research-fixture-worker-service";
import { resolveResearchAudience } from "@/lib/research-fixture-worker";
import {
  isModelBackedOptInEnabled,
  normalizeGenerationMode,
  runModelBackedGeneration,
} from "@/lib/model-backed/generation-service";
import { MODEL_BACKED_TASK_TYPES } from "@/lib/model-backed/prompt-registry";
import { toArticleConcepts, toFactoryBriefSnapshot, toFactoryTitles } from "@/lib/model-backed/factory-adapters";
import { normalizeModelEnvironment } from "@/lib/model-routing-service";

const startSchema = z.object({
  projectId: z.string().min(1),
  channel: z.enum(["DZEN", "OWN_WEBSITE"]),
  primaryGoal: z.enum([
    "ATTRACT_AUDIENCE", "SEARCH_TRAFFIC", "ENGAGEMENT", "READ_THROUGH", "READING_TIME", "EXPLAIN_TOPIC",
    "PRACTICAL_SOLUTION", "INTRODUCE_PRODUCT", "SOFT_CONVERSION", "LINK_CLICKS", "EXPERT_MATERIAL", "TRUST", "CUSTOM",
  ]),
  targetAction: z.string().trim().max(500).optional(),
  targetAudienceOverride: z.string().trim().max(1000).optional(),
  additionalInstructions: z.string().trim().max(4000).optional(),
  region: z.string().trim().min(1).max(120),
  language: z.string().trim().min(2).max(20),
  generationMode: z.enum(["FIXTURE", "MODEL_BACKED"]).default("FIXTURE"),
});

export async function startSmartFactoryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("smartFactory.start", async () => {
    const parsed = parseWith(startSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const activeProject = await getDefaultProject();
    if (activeProject.id !== parsed.data.projectId) return actionFail("Выбранный проект изменился. Обновите страницу и повторите запуск.");
    const project = await prisma.project.findUnique({
      where: { id: parsed.data.projectId },
      include: {
        brandProfile: true,
        audiences: true,
        products: { where: { status: "active" } },
        niches: { where: { status: { notIn: ["ARCHIVED", "REJECTED"] } }, take: 30 },
        topics: {
          where: { status: { not: "archived" } },
          include: { pain: true, need: true, keywordCluster: { include: { keywords: { take: 50 } } }, direction: true },
          orderBy: [{ priority: "desc" }, { updatedAt: "desc" }],
          take: 30,
        },
        wordstatRuns: {
          where: { status: "completed" },
          include: { results: { where: { isJunk: false }, orderBy: { collectedAt: "desc" }, take: 200 } },
          orderBy: { finishedAt: "desc" },
          take: 5,
        },
        competitors: true,
        contentGaps: { where: { status: { not: "rejected" } }, take: 50 },
      },
    });
    if (!project) return actionFail("Проект не найден.");
    const generationMode = normalizeGenerationMode(parsed.data.generationMode);
    if (generationMode === "MODEL_BACKED" && !isModelBackedOptInEnabled()) {
      return actionFail("MODEL_BACKED отключён. Включите CONTENT_FACTORY_MODEL_BACKED_ENABLED=true и настройте модель в /settings/models.");
    }

    const projectContext = [project.description, project.mission, project.brandProfile?.businessDescription,
      project.brandProfile?.clientProblems, project.brandProfile?.clientNeeds, project.brandProfile?.targetAudience,
      ...project.audiences.map((audience) => `${audience.name}: ${audience.description ?? ""}`),
      ...project.products.map((product) => `${product.name}: ${product.description ?? product.valueProp ?? ""}`)].filter(Boolean).join("\n");
    const baseAudience = project.brandProfile?.targetAudience
      || project.audiences.map((item) => item.name).join(", ")
      || "Аудитория проекта уточняется";
    const audience = parsed.data.targetAudienceOverride || baseAudience;
    const candidates: OpportunityInput[] = project.topics.map((topic) => {
      const matchingResults = project.wordstatRuns
        .filter((wordstatRun) => wordstatRun.region === parsed.data.region)
        .flatMap((wordstatRun) => wordstatRun.results);
      const evidence = topic.targetQuery ? selectWordstatEvidence(matchingResults, {
        phrase: topic.targetQuery,
        region: parsed.data.region,
        device: "all",
      }) : { status: "NOT_COLLECTED" as const, frequency: null, region: parsed.data.region, device: "all" };
      const actualEvidence = evidence.status === "REAL" || evidence.status === "PARTIAL";
      return {
        id: topic.id,
        title: topic.title,
        source: actualEvidence ? "WORDSTAT" : topic.painId ? "AUDIENCE" : "BRAND_PROFILE",
        frequency: actualEvidence ? evidence.frequency : null,
        evidenceStatus: evidence.status,
        collectedAt: actualEvidence ? evidence.collectedAt : null,
        audience: topic.segment || audience,
        pain: topic.pain?.title ?? null,
        need: topic.need?.title ?? null,
        intent: topic.intent,
        projectFit: projectContext ? 1 : null,
        channelFit: null,
        goalFit: null,
        gap: topic.gap ?? project.contentGaps.find((gap) => gap.keywordId === topic.keywordCluster?.keywords[0]?.id)?.opportunity ?? null,
      };
    });
    for (const niche of project.niches) if (!candidates.some((item) => item.title.toLocaleLowerCase("ru-RU") === niche.name.toLocaleLowerCase("ru-RU"))) {
      candidates.push({ id: niche.id, title: niche.name, source: niche.source, evidenceStatus: "NOT_COLLECTED", audience: niche.audience || audience, frequency: null, projectFit: projectContext ? 1 : null });
    }
    const opportunities = buildTopicOpportunities(candidates, { channel: parsed.data.channel as FactoryChannel, primaryGoal: parsed.data.primaryGoal as ContentGoal });
    const competitors = buildCompetitorOpportunityMap(project.competitors.map((competitor) => ({
      title: competitor.name,
      url: competitor.url,
      headings: [],
      visibleViews: null,
      visibleLikes: null,
      visibleComments: null,
    })));
    const created = await prisma.factoryRun.create({ data: {
      projectId: project.id,
      channel: parsed.data.channel,
      primaryGoal: parsed.data.primaryGoal,
      targetAction: parsed.data.targetAction || null,
      targetAudienceOverride: parsed.data.targetAudienceOverride || null,
      additionalInstructions: parsed.data.additionalInstructions || null,
      region: parsed.data.region,
      language: parsed.data.language,
      topicOpportunitiesJson: JSON.stringify(opportunities),
      competitorMapJson: JSON.stringify(competitors),
      generationMode,
      modelGenerationJson: JSON.stringify({
        mode: generationMode,
        environment: normalizeModelEnvironment(project.environment),
        status: generationMode === "MODEL_BACKED" ? "PENDING_MODEL_SETUP" : "NOT_APPLICABLE",
        note: generationMode === "MODEL_BACKED"
          ? "Модель проверяется при первой генерации; без opt-in и настроенной модели вызовов не производится."
          : "Детерминированная генерация без вызовов моделей.",
      }),
      testRunId: project.activeTestRunId,
    } });
    await prisma.$transaction((tx) => recordAudit(tx, {
      projectId: project.id,
      action: "smartFactory.run.start",
      entityType: "factoryRun",
      entityId: created.id,
      summary: `Запущен контент-завод для проекта «${project.name}»`,
      details: {
        audienceOverride: parsed.data.targetAudienceOverride
          ? {
              value: parsed.data.targetAudienceOverride,
              provenance: "MANUAL_OPERATOR_INPUT",
              baseValue: baseAudience,
              warning: "Аудитория переопределена вручную; материалы могут слабее соответствовать исследованной аудитории.",
            }
          : null,
      },
    }));
    revalidatePath("/content/workspace");
    const overrideWarning = parsed.data.targetAudienceOverride
      ? ` Аудитория задана вручную: «${parsed.data.targetAudienceOverride}» (источник: ручной ввод оператора; базовое значение: «${baseAudience}»). Вероятное следствие: материалы могут слабее соответствовать исследованной аудитории.`
      : "";
    return actionOk(`Подготовлено направлений для исследования: ${opportunities.length}.${overrideWarning}`);
  });
}

const conceptSchema = z.object({
  runId: z.string().min(1),
  topicId: z.string().min(1),
});

const selectConceptSchema = z.object({
  runId: z.string().min(1),
  conceptId: z.string().min(1),
});

export async function selectFactoryConceptAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("smartFactory.concept.select", async () => {
    const parsed = parseWith(selectConceptSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const run = await prisma.factoryRun.findUnique({ where: { id: parsed.data.runId } });
    if (!run) return actionFail("Запуск не найден.");
    if (!factoryRunBelongsToProject(run.projectId, (await getDefaultProject()).id)) return actionFail("Запуск относится к другому активному проекту.");
    const concepts = JSON.parse(run.conceptsJson) as Array<{ id: string; title: string }>;
    if (!concepts.some((concept) => concept.id === parsed.data.conceptId)) return actionFail("Концепция не найдена в этом запуске.");
    const selected = JSON.parse(run.selectedConceptIdsJson) as string[];
    let selectedIds: string[];
    try {
      selectedIds = toggleConceptSelection(selected, parsed.data.conceptId);
    } catch (error) {
      return actionFail(error instanceof Error ? error.message : "Не удалось выбрать концепцию.");
    }
    await prisma.factoryRun.update({ where: { id: run.id }, data: { selectedConceptIdsJson: JSON.stringify(selectedIds), status: selectedIds.length ? "CONCEPTS_SELECTED" : "CONCEPTS_READY" } });
    revalidatePath("/content/workspace");
    return actionOk(`Выбрано концепций: ${selectedIds.length}.`);
  });
}

export async function createFactoryConceptsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("smartFactory.concepts", async () => {
    const parsed = parseWith(conceptSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const run = await prisma.factoryRun.findUnique({ where: { id: parsed.data.runId } });
    if (!run) return actionFail("Запуск не найден. Обновите страницу и попробуйте снова.");
    if (!factoryRunBelongsToProject(run.projectId, (await getDefaultProject()).id)) return actionFail("Запуск относится к другому активному проекту.");
    const mode = normalizeGenerationMode(run.generationMode);
    async function prepareConcepts(input: {
      topic: string;
      audience: string;
      pain: string;
      need: string;
      gaps?: string[];
    }): Promise<{ concepts: ArticleConcept[]; modelMeta: unknown }> {
      if (!run) throw new Error("Запуск не найден.");
      if (mode !== "MODEL_BACKED") {
        return {
          concepts: createArticleConcepts({
            ...input,
            channel: run.channel as FactoryChannel,
            count: 4,
            primaryGoal: run.primaryGoal as ContentGoal,
          }),
          modelMeta: null,
        };
      }
      const generated = await runModelBackedGeneration({
        projectId: run.projectId,
        environment: await generationEnvironment(),
        taskType: MODEL_BACKED_TASK_TYPES.FACTORY_CONCEPTS,
        variables: {
          topic: input.topic,
          audience: input.audience,
          pain: input.pain,
          need: input.need,
          gaps: (input.gaps ?? []).join("; "),
          goal: run.primaryGoal,
          channel: run.channel,
        },
        factoryRunId: run.id,
        testRunId: run.testRunId,
        operationId: `${run.id}:concepts`,
      });
      if (!generated.ok) throw new Error(`MODEL_BACKED концепции не созданы: ${generated.meta.error ?? generated.meta.status}`);
      const concepts = toArticleConcepts(generated.data, {
        topic: input.topic,
        audience: input.audience,
        channel: run.channel as FactoryChannel,
        primaryGoal: run.primaryGoal as ContentGoal,
      });
      if (concepts.length < 3) throw new Error("Модель вернула слишком мало концепций.");
      return { concepts, modelMeta: generated.meta };
    }
    const selectedOpportunity = run.selectedOpportunityJson ? JSON.parse(run.selectedOpportunityJson) as { topicId?: string } : null;
    const selectedOpportunityId = selectedOpportunity?.topicId ?? null;
    const conceptTopicId = (recordId: string) => resolveFactoryConceptTopicId({
      selectedOpportunityId,
      requestedOpportunityId: parsed.data.topicId,
      currentSelectedTopicId: run.selectedTopicId,
      foundRecordId: recordId,
    });
    const topic = await prisma.topic.findFirst({
      where: { id: parsed.data.topicId, projectId: run.projectId },
      include: { pain: true, need: true, keywordCluster: { include: { keywords: { take: 20 } } }, direction: true },
    });
    if (!topic) {
      const niche = await prisma.niche.findFirst({ where: { id: parsed.data.topicId, projectId: run.projectId } });
      if (!niche) return actionFail("Тема не принадлежит выбранному проекту.");
      const { concepts, modelMeta } = await prepareConcepts({
        topic: niche.name,
        audience: run.targetAudienceOverride || niche.audience || "Аудитория проекта уточняется",
        pain: niche.description || "Потребность аудитории требует уточнения",
        need: "Получить понятный ответ и следующий шаг",
      });
      await prisma.factoryRun.update({ where: { id: run.id }, data: {
        selectedTopicId: conceptTopicId(niche.id),
        conceptsJson: JSON.stringify(concepts),
        selectedConceptIdsJson: "[]",
        status: "CONCEPTS_READY",
        ...(mode === "MODEL_BACKED" ? { modelGenerationJson: JSON.stringify({ stage: "CONCEPTS", ...(modelMeta as object) }) } : {}),
      } });
      revalidatePath("/content/workspace");
      return actionOk("Подготовлено 4 разные концепции. Формулировки — заготовки, их нужно сверить с фактами проекта.");
    }
    const wordstatRun = await prisma.wordstatRun.findFirst({
      where: { projectId: run.projectId, status: "completed" },
      include: { results: { where: { isJunk: false }, orderBy: { collectedAt: "desc" }, take: 200 } },
      orderBy: { finishedAt: "desc" },
    });
    const competitorMap = JSON.parse(run.competitorMapJson) as { opportunities?: string[] };
    const { concepts, modelMeta } = await prepareConcepts({
      topic: topic.title,
      audience: run.targetAudienceOverride || topic.segment || "Аудитория проекта уточняется",
      pain: topic.pain?.title || "Проблему аудитории нужно уточнить",
      need: topic.need?.title || "Потребность аудитории нужно уточнить",
      gaps: [topic.gap, ... (competitorMap.opportunities ?? [])].filter((gap): gap is string => Boolean(gap)),
    });
    const title = topic.title;
    const demandEvidence = wordstatRun && topic.targetQuery
      ? selectWordstatEvidence(wordstatRun.results, {
          phrase: topic.targetQuery,
          region: wordstatRun.region,
          device: wordstatRun.device,
        })
      : null;
    const hasDemand = demandEvidence?.status === "REAL";
    await prisma.factoryRun.update({
      where: { id: run.id },
      data: {
        selectedTopicId: conceptTopicId(topic.id),
        conceptsJson: JSON.stringify(concepts),
        selectedConceptIdsJson: "[]",
        status: "CONCEPTS_READY",
        topicOpportunitiesJson: JSON.stringify(JSON.parse(run.topicOpportunitiesJson).map((item: { topicId: string }) => item.topicId === topic.id ? { ...item, title, evidenceNote: hasDemand ? "Есть совпадение с данными Wordstat; частотность отдельно перепроверяется." : "Подтверждение спроса не найдено для точного запроса." } : item)),
        ...(mode === "MODEL_BACKED" ? { modelGenerationJson: JSON.stringify({ stage: "CONCEPTS", ...(modelMeta as object) }) } : {}),
      },
    });
    await prisma.$transaction((tx) => recordAudit(tx, {
      projectId: run.projectId,
      action: "smartFactory.concepts.create",
      entityType: "factoryRun",
      entityId: run.id,
      summary: `Подготовлены 4 концепции для темы «${title}»`,
    }));
    revalidatePath("/content/workspace");
    return actionOk("Подготовлено 4 разные концепции. Заготовки требуют фактологической проверки.");
  });
}

const produceVariantsSchema = z.object({ runId: z.string().min(1) });

export async function createFactoryVariantsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("smartFactory.variants.create", async () => {
    const parsed = parseWith(produceVariantsSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const run = await prisma.factoryRun.findUnique({ where: { id: parsed.data.runId } });
    if (!run) return actionFail("Запуск не найден.");
    if (!factoryRunBelongsToProject(run.projectId, (await getDefaultProject()).id)) return actionFail("Запуск относится к другому активному проекту.");
    const selectedIds = JSON.parse(run.selectedConceptIdsJson) as string[];
    if (selectedIds.length === 0 || selectedIds.length > 3) return actionFail("Выберите от одной до трёх концепций.");
    const concepts = JSON.parse(run.conceptsJson) as Array<{
      id: string; title: string; angle: string; format: string; opening: string; structure: string[];
      retentionStrategy: string; readerPromise: string; competitorDifference: string; contentGapCovered: string;
      targetCharacters: number | null; cta: string; provenance: "FIXTURE_ONLY"; selected: false;
    }>;
    const selectedConcepts = concepts.filter((concept) => selectedIds.includes(concept.id));
    if (selectedConcepts.length !== selectedIds.length) return actionFail("Некоторые выбранные концепции больше не найдены. Обновите список.");
    const sourceTopic = await prisma.topic.findFirst({
      where: { id: run.selectedTopicId ?? "", projectId: run.projectId },
      include: { pain: true, need: true, direction: { select: { status: true } } },
    });
    const blocker = factoryVariantCreationBlocker({
      sourceTopicFound: Boolean(sourceTopic),
      directionStatus: sourceTopic?.direction?.status ?? null,
      selectedCount: selectedIds.length,
      conceptsFound: selectedConcepts.length,
    });
    if (blocker === "SOURCE_TOPIC_REQUIRED") return actionFail("В этом MVP выберите тему из существующего списка проекта; идеи направлений сначала нужно оформить как тему.");
    if (blocker === "APPROVED_DIRECTION_REQUIRED") return actionFail("Для вариантов темы сначала привяжите утверждённое направление в карточке темы.");
    if (blocker) return actionFail("Выбор концепций изменился. Обновите страницу и повторите действие.");
    if (!sourceTopic) return actionFail("Исходная тема не найдена. Обновите страницу и повторите действие.");
    if (!sourceTopic.painId || !sourceTopic.needId) {
      return actionFail("Подтвердите боль и потребность выбранной темы перед созданием вариантов — это сохранит доказательную базу ТЗ.");
    }
    const diversity = checkConceptDiversity(selectedConcepts as unknown as Array<Record<string, unknown> & { id?: string }>);
    if (!diversity.diverse) return actionFail(`Концепции содержательно не различаются: ${diversity.reasons.join(" ")}`);
    const selectedTitle = run.selectedTitleJson ? JSON.parse(run.selectedTitleJson) as FactoryTitle : null;
    if (!selectedTitle) return actionFail("Сначала выберите честный заголовок для темы.");
    const selectedRecord = run.selectedOpportunityJson ? JSON.parse(run.selectedOpportunityJson) as FactoryOpportunity : null;
    const audience = run.targetAudienceOverride || selectedRecord?.audience || sourceTopic.segment || "Аудитория проекта уточняется";
    const pain = selectedRecord?.pain || sourceTopic.pain?.title || "Проблема аудитории требует уточнения";
    const need = selectedRecord?.need || sourceTopic.need?.title || "Получить понятный ответ и следующий шаг";
    const profile = channelProfileFor(run.channel as FactoryChannel);
    const mode = normalizeGenerationMode(run.generationMode);
    const cost = buildFactoryCostEstimate({
      conceptCount: concepts.length,
      variantCount: selectedConcepts.length,
      realCalls: mode === "MODEL_BACKED" ? selectedConcepts.length : 0,
    });
    const createdIds: string[] = [];
    for (const concept of selectedConcepts) {
      const existing = await prisma.factoryVariant.findUnique({ where: { factoryRunId_conceptId: { factoryRunId: run.id, conceptId: concept.id } } });
      if (existing) { createdIds.push(existing.id); continue; }
      const draft = buildFactoryVariantDraft({
        sourceTopicId: sourceTopic.id,
        concept,
        baseTitle: sourceTopic.title,
        baseOutline: null,
        baseExpectedResult: concept.readerPromise,
      });
      const slug = await uniqueTopicSlug(run.projectId, draft.title);
      const topic = await prisma.topic.create({ data: {
        projectId: run.projectId,
        directionId: sourceTopic.directionId,
        channelId: sourceTopic.channelId,
        keywordClusterId: sourceTopic.keywordClusterId,
        painId: sourceTopic.painId,
        needId: sourceTopic.needId,
        productId: sourceTopic.productId,
        title: draft.title,
        slug,
        angle: draft.angle,
        targetQuery: sourceTopic.targetQuery,
        additionalQueries: sourceTopic.additionalQueries,
        region: run.region,
        segment: audience,
        competitorSolutions: sourceTopic.competitorSolutions,
        gap: concept.contentGapCovered,
        format: sourceTopic.format,
        expertInfo: sourceTopic.expertInfo,
        complexity: sourceTopic.complexity,
        cannibalizationNote: `Вариант ${concept.id} темы ${sourceTopic.id}; запрос и каннибализацию проверить до утверждения.`,
        existingMaterialNote: sourceTopic.existingMaterialNote,
        serpSummary: sourceTopic.serpSummary,
        intent: sourceTopic.intent,
        scoreDemand: sourceTopic.scoreDemand,
        scorePain: sourceTopic.scorePain,
        scoreNeed: sourceTopic.scoreNeed,
        scoreProduct: sourceTopic.scoreProduct,
        scoreExpertise: sourceTopic.scoreExpertise,
        scoreCompetitorWeakness: sourceTopic.scoreCompetitorWeakness,
        scoreGap: sourceTopic.scoreGap,
        scoreCommercial: sourceTopic.scoreCommercial,
        scoreUniqueness: sourceTopic.scoreUniqueness,
        priority: sourceTopic.priority,
        status: "approved",
        testRunId: run.testRunId,
      } });
      const titleSnapshot = { ...selectedTitle, id: `variant-title-${concept.id}`, text: concept.title };
      await prisma.titleVariant.create({ data: {
        projectId: run.projectId,
        topicId: topic.id,
        title: concept.title,
        slug: await uniqueTopicSlug(run.projectId, concept.title),
        angle: concept.angle,
        rationale: `Выбранный тип: ${selectedTitle.titleType}; обещание проверяется по тексту.`,
        source: mode === "MODEL_BACKED" ? "MODEL_BACKED" : "FIXTURE_ONLY",
        status: "SELECTED",
        generationReason: mode === "MODEL_BACKED" ? "FACTORY_VARIANT_MODEL_BACKED" : "FACTORY_VARIANT",
        selectedAt: new Date(),
        testRunId: run.testRunId,
      } });
      let snapshot = buildFactoryBrief({
        concept,
        topic: { title: sourceTopic.title, audience, pain, need, intent: sourceTopic.intent },
        goal: run.primaryGoal as ContentGoal,
        channel: run.channel as FactoryChannel,
        title: concept.title,
      });
      let briefMeta: unknown = null;
      if (mode === "MODEL_BACKED") {
        const generated = await runModelBackedGeneration({
          projectId: run.projectId,
          environment: await generationEnvironment(),
          taskType: MODEL_BACKED_TASK_TYPES.FACTORY_BRIEF,
          variables: {
            topic: sourceTopic.title,
            concept: JSON.stringify(concept),
            audience,
            pain,
            need,
            goal: run.primaryGoal,
            channel: run.channel,
            title: concept.title,
            channelTargetCharacters: String(profile.targetCharacters ?? "по задаче"),
          },
          factoryRunId: run.id,
          testRunId: run.testRunId,
          operationId: `${run.id}:brief:${concept.id}`,
        });
        if (!generated.ok) return actionFail(`MODEL_BACKED ТЗ варианта «${concept.title}» не создано: ${generated.meta.error ?? generated.meta.status}`);
        snapshot = toFactoryBriefSnapshot(generated.data, snapshot);
        briefMeta = generated.meta;
      }
      const brief = await prisma.brief.create({ data: {
        projectId: run.projectId,
        topicId: topic.id,
        title: snapshot.title,
        h1: snapshot.title,
        outline: snapshot.outline,
        expectedResult: snapshot.expectedResult,
        uniqueAngle: snapshot.uniqueAngle,
        cta: snapshot.cta,
        segment: audience,
        searchIntent: sourceTopic.intent,
        mainQuery: sourceTopic.targetQuery,
        competitorSolutions: sourceTopic.competitorSolutions,
        informationGap: concept.contentGapCovered,
        requiredSources: snapshot.requiredClaims.join("; "),
        forbiddenClaims: snapshot.forbiddenClaims.join("; "),
        readinessCriteria: "Сверить обещание заголовка, Claims и профиль канала перед утверждением.",
        goal: run.primaryGoal,
        targetAudience: audience,
        keyPoints: concept.structure.join("\n"),
        expertQuestions: "",
        status: "draft",
        testRunId: run.testRunId,
      } });
      const variant = await prisma.factoryVariant.create({ data: {
        projectId: run.projectId,
        factoryRunId: run.id,
        sourceTopicId: sourceTopic.id,
        topicId: topic.id,
        briefId: brief.id,
        conceptId: concept.id,
        conceptSnapshot: JSON.stringify(concept),
        briefSnapshot: JSON.stringify(snapshot),
        titleSnapshot: JSON.stringify(titleSnapshot),
        costJson: JSON.stringify(cost),
        channelProfileVersion: profile.version,
        status: "BRIEF_APPROVAL_REQUIRED",
        ...(mode === "MODEL_BACKED" ? { modelGenerationJson: JSON.stringify({ stage: "BRIEF", ...(briefMeta as object) }) } : {}),
      } });
      createdIds.push(variant.id);
      await prisma.$transaction(async (tx) => {
        await recordStatusChange(tx, { projectId: run.projectId, entityType: "topic", entityId: topic.id, toStatus: topic.status, note: `Тема-вариант ${concept.id}` });
        await recordAudit(tx, {
          projectId: run.projectId,
          action: "smartFactory.variant.create",
          entityType: "factoryVariant",
          entityId: variant.id,
          summary: `Подготовлен независимый вариант «${draft.title}»; требуется утверждение ТЗ`,
          details: { sourceTopicId: sourceTopic.id, conceptId: concept.id, topicId: topic.id, briefSnapshot: snapshot, cost },
        });
      });
    }
    await prisma.factoryRun.update({ where: { id: run.id }, data: { status: "VARIANTS_CREATED", variantsJson: JSON.stringify(createdIds), costJson: JSON.stringify(cost) } });
    await prisma.$transaction((tx) => recordAudit(tx, {
      projectId: run.projectId,
      action: "smartFactory.variants.create",
      entityType: "factoryRun",
      entityId: run.id,
      summary: `Создано независимых вариантов: ${createdIds.length}; ТЗ каждого требует ручного утверждения`,
      details: { variantIds: createdIds, selectedConceptIds: selectedIds, cost },
    }));
    revalidatePath("/content/workspace");
    revalidatePath("/topics");
    return actionOk(mode === "MODEL_BACKED"
      ? `Создано независимых вариантов: ${createdIds.length}. Brief каждого варианта подготовлен моделью MODEL_BACKED; статьи не создавались, требуется ручное утверждение ТЗ.`
      : `Создано независимых вариантов: ${createdIds.length}. Каждый имеет отдельный Brief, заголовок и тему. Статьи и real model calls не создавались.`);
  });
}

async function generationEnvironment() {
  return normalizeModelEnvironment((await getDefaultProject()).environment);
}

type FactoryOpportunity = TopicOpportunity & {
  audience?: string | null;
  pain?: string | null;
  need?: string | null;
  description?: string | null;
  instructions?: string | null;
};

async function loadFactoryRun(runId: string) {
  const run = await prisma.factoryRun.findUnique({ where: { id: runId } });
  if (!run) return null;
  if (!factoryRunBelongsToProject(run.projectId, (await getDefaultProject()).id)) return null;
  return run;
}

function opportunitiesOf(run: { topicOpportunitiesJson: string }) {
  return JSON.parse(run.topicOpportunitiesJson) as FactoryOpportunity[];
}

function overridesOf(run: { opportunityOverridesJson: string }) {
  return JSON.parse(run.opportunityOverridesJson) as Record<string, Record<string, string>>;
}

const userTopicSchema = z.object({
  runId: z.string().min(1),
  title: z.string().trim().min(3).max(300),
  description: z.string().trim().max(4000).optional(),
  audience: z.string().trim().max(1000).optional(),
  pain: z.string().trim().max(2000).optional(),
  need: z.string().trim().max(2000).optional(),
  instructions: z.string().trim().max(4000).optional(),
});

export async function addFactoryUserTopicAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("smartFactory.topic.addUser", async () => {
    const parsed = parseWith(userTopicSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const run = await loadFactoryRun(parsed.data.runId);
    if (!run) return actionFail("Запуск не найден или относится к другому проекту.");
    const slug = await uniqueNicheSlug(run.projectId, parsed.data.title);
    const niche = await prisma.niche.create({ data: {
      projectId: run.projectId,
      name: parsed.data.title,
      slug,
      description: parsed.data.description || null,
      audience: parsed.data.audience || run.targetAudienceOverride || null,
      region: run.region,
      language: run.language,
      contentGoal: run.primaryGoal,
      constraints: JSON.stringify({ pain: parsed.data.pain ?? null, need: parsed.data.need ?? null, instructions: parsed.data.instructions ?? null }),
      explanation: "Востребованность ещё не проверена.",
      source: "USER_CREATED",
      status: "DISCOVERED",
      testRunId: run.testRunId,
    } });
    const opportunity: FactoryOpportunity = {
      topicId: niche.id,
      title: parsed.data.title,
      category: "USER_CREATED",
      demandStatus: "NOT_COLLECTED",
      frequency: null,
      demandTrend: "UNKNOWN",
      confidence: "LOW",
      components: {},
      explanation: "Востребованность ещё не проверена: тему добавил пользователь, реальный спрос не подтверждён.",
      provenance: "USER_CREATED",
      unknowns: ["Подтверждённый реальный спрос"],
      sourceRefId: niche.id,
      audience: parsed.data.audience || run.targetAudienceOverride || null,
      pain: parsed.data.pain || null,
      need: parsed.data.need || null,
      description: parsed.data.description || null,
      instructions: parsed.data.instructions || null,
      evidenceStatus: "NOT_COLLECTED",
    };
    const overrides = overridesOf(run);
    overrides[niche.id] = {
      title: parsed.data.title,
      audience: parsed.data.audience || "",
      pain: parsed.data.pain || "",
      need: parsed.data.need || "",
      instructions: parsed.data.instructions || "",
      description: parsed.data.description || "",
    };
    await prisma.factoryRun.update({ where: { id: run.id }, data: {
      topicOpportunitiesJson: JSON.stringify([...opportunitiesOf(run), opportunity]),
      opportunityOverridesJson: JSON.stringify(overrides),
    } });
    await prisma.$transaction((tx) => recordAudit(tx, {
      projectId: run.projectId,
      action: "smartFactory.topic.addUser",
      entityType: "factoryRun",
      entityId: run.id,
      summary: `Добавлена пользовательская тема «${parsed.data.title}»; спрос не подтверждён`,
    }));
    revalidatePath("/content/workspace");
    return actionOk("Тема добавлена. Востребованность ещё не проверена; реальный спрос отдельно не подтверждён.");
  });
}

const editOpportunitySchema = z.object({
  runId: z.string().min(1),
  topicId: z.string().min(1),
  title: z.string().trim().min(3).max(300).optional(),
  audience: z.string().trim().max(1000).optional(),
  pain: z.string().trim().max(2000).optional(),
  need: z.string().trim().max(2000).optional(),
  instructions: z.string().trim().max(4000).optional(),
});

export async function updateFactoryOpportunityAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("smartFactory.topic.edit", async () => {
    const parsed = parseWith(editOpportunitySchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const run = await loadFactoryRun(parsed.data.runId);
    if (!run) return actionFail("Запуск не найден или относится к другому проекту.");
    const overrides = overridesOf(run);
    const current = overrides[parsed.data.topicId] ?? {};
    for (const key of ["title", "audience", "pain", "need", "instructions"] as const) {
      const value = parsed.data[key];
      if (value !== undefined) current[key] = value;
    }
    overrides[parsed.data.topicId] = current;
    const opportunities = opportunitiesOf(run).map((item) => item.topicId === parsed.data.topicId ? {
      ...item,
      title: current.title || item.title,
      audience: current.audience || item.audience,
      pain: current.pain || item.pain,
      need: current.need || item.need,
      instructions: current.instructions || item.instructions,
    } : item);
    await prisma.factoryRun.update({ where: { id: run.id }, data: {
      topicOpportunitiesJson: JSON.stringify(opportunities),
      opportunityOverridesJson: JSON.stringify(overrides),
    } });
    const niche = await prisma.niche.findFirst({ where: { id: parsed.data.topicId, projectId: run.projectId } });
    if (niche) {
      await prisma.niche.update({ where: { id: niche.id }, data: {
        name: current.title || niche.name,
        audience: current.audience || niche.audience,
        description: current.instructions || niche.description,
      } });
    }
    const changedFields = (["title", "audience", "pain", "need", "instructions"] as const)
      .filter((key) => parsed.data[key] !== undefined);
    await prisma.$transaction((tx) => recordAudit(tx, {
      projectId: run.projectId,
      action: "smartFactory.topic.edit",
      entityType: "factoryRun",
      entityId: run.id,
      summary: `Уточнена тема «${current.title || parsed.data.topicId}»: ${changedFields.join(", ") || "без изменений"}`,
      details: {
        overrides: {
          topicId: parsed.data.topicId,
          changedFields,
          provenance: "MANUAL_OPERATOR_INPUT",
          warning: "Ручные правки поверх данных исследования; вероятное следствие — слабое соответствие исследованным болям и потребностям.",
        },
      },
    }));
    revalidatePath("/content/workspace");
    const overrideWarning = changedFields.length > 0
      ? ` Правки применены поверх данных исследования (источник: ручной ввод оператора; поля: ${changedFields.join(", ")}). Вероятное следствие: материал может слабее соответствовать исследованным болям и потребностям.`
      : "";
    return actionOk(`Формулировка и контекст уточнены; данные проекта не изменены.${overrideWarning}`);
  });
}

const competitorSchema = z.object({
  runId: z.string().min(1),
  competitorTitle: z.string().trim().max(300).optional(),
  competitorUrl: z.string().trim().url().max(1000).optional(),
  headings: z.string().trim().max(1000).optional(),
  opening: z.string().trim().max(2000).optional(),
});

export async function runFactoryCompetitorAnalysisAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("smartFactory.competitors.analyze", async () => {
    const parsed = parseWith(competitorSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const run = await loadFactoryRun(parsed.data.runId);
    if (!run) return actionFail("Запуск не найден или относится к другому проекту.");
    const competitors = await prisma.competitor.findMany({ where: { projectId: run.projectId }, take: 30 });
    const observed: Array<{
      title: string; url: string | null; headings: string[]; opening: string | null;
      visibleViews: number | null; visibleLikes: number | null; visibleComments: number | null;
      approximateLength: number | null; collectedAt: Date | null;
    }> = competitors.map((competitor) => ({
      title: competitor.name,
      url: competitor.url,
      headings: [],
      opening: null,
      visibleViews: null,
      visibleLikes: null,
      visibleComments: null,
      approximateLength: null,
      collectedAt: null,
    }));
    if (parsed.data.competitorTitle) {
      observed.push({
        title: parsed.data.competitorTitle,
        url: parsed.data.competitorUrl ?? null,
        headings: (parsed.data.headings ?? "").split(/[;,]/).map((value) => value.trim()).filter(Boolean),
        opening: parsed.data.opening ?? null,
        visibleViews: null,
        visibleLikes: null,
        visibleComments: null,
        approximateLength: null,
        collectedAt: new Date(),
      });
    }
    const map = buildCompetitorOpportunityMap(observed);
    await prisma.factoryRun.update({ where: { id: run.id }, data: { competitorMapJson: JSON.stringify(map) } });
    revalidatePath("/content/workspace");
    return actionOk(`Наблюдений: ${map.observations.length}; гипотез: ${map.inferences.length}. Недоступные метрики отмечены UNKNOWN.`);
  });
}

const materializeSchema = z.object({ runId: z.string().min(1), topicId: z.string().min(1) });

export async function materializeFactoryTopicAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("smartFactory.topic.materialize", async () => {
    const parsed = parseWith(materializeSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const run = await loadFactoryRun(parsed.data.runId);
    if (!run) return actionFail("Запуск не найден или относится к другому проекту.");
    const opportunity = opportunitiesOf(run).find((item) => item.topicId === parsed.data.topicId);
    if (!opportunity) return actionFail("Возможность не найдена в этом запуске.");
    if (run.selectedTopicId === parsed.data.topicId && run.selectedOpportunityJson) {
      return actionOk("Тема уже выбрана и связана с запуском; повторное действие ничего не изменило.");
    }
    const overrides = overridesOf(run)[parsed.data.topicId] ?? {};
    const title = overrides.title || opportunity.title;
    const audience = run.targetAudienceOverride || overrides.audience || opportunity.audience || "Аудитория проекта уточняется";
    const pain = overrides.pain || opportunity.pain || "Проблема аудитории требует уточнения";
    const need = overrides.need || opportunity.need || "Получить понятный ответ и следующий шаг";
    let topic = await prisma.topic.findFirst({
      where: { id: opportunity.sourceRefId ?? "", projectId: run.projectId },
      include: { direction: { select: { status: true } } },
    });
    if (topic?.direction && topic.direction.status !== "approved") {
      return actionFail("У исходной темы не утверждено направление; сначала утвердите его в подробностях темы.");
    }
    if (!topic) {
      const slug = await uniqueTopicSlug(run.projectId, title);
      const createdTopic = await prisma.topic.create({ data: {
        projectId: run.projectId,
        title,
        slug,
        angle: pain,
        segment: audience,
        targetQuery: opportunity.category === "TOP" ? title.toLowerCase() : null,
        gap: opportunity.explanation,
        competitorSolutions: "Проверить решения конкурентов перед утверждением ТЗ",
        region: run.region,
        intent: opportunity.category === "USER_CREATED" ? "UNKNOWN" : "INFORMATIONAL",
        status: "approved",
        testRunId: run.testRunId,
      } });
      topic = await prisma.topic.findFirst({
        where: { id: createdTopic.id, projectId: run.projectId },
        include: { direction: { select: { status: true } } },
      });
    }
    if (!topic) return actionFail("Не удалось связать тему с запуском. Повторите выбор.");
    const selected = {
      ...opportunity,
      title,
      audience,
      pain,
      need,
      instructions: overrides.instructions || opportunity.instructions || run.additionalInstructions || null,
      evidenceStatus: opportunity.evidenceStatus ?? "NOT_COLLECTED",
      sourceRefId: opportunity.sourceRefId ?? topic.id,
    };
    await prisma.factoryRun.update({ where: { id: run.id }, data: {
      selectedTopicId: topic.id,
      selectedOpportunityJson: JSON.stringify(selected),
      status: "TOPIC_SELECTED",
    } });
    await prisma.$transaction(async (tx) => {
      await recordStatusChange(tx, {
        projectId: run.projectId,
        entityType: "topic",
        entityId: topic.id,
        toStatus: topic.status,
        note: "Тема выбрана в Smart Content Factory и связана с запуском",
      });
      await recordAudit(tx, {
        projectId: run.projectId,
        action: "smartFactory.topic.materialize",
        entityType: "factoryRun",
        entityId: run.id,
        summary: `Выбрана тема «${title}»; provenance=${selected.provenance}, evidence=${selected.evidenceStatus}`,
        details: { selected },
      });
    });
    revalidatePath("/content/workspace");
    const manualFields = [
      ...(run.targetAudienceOverride ? ["audience"] : []),
      ...(overrides.title ? ["title"] : []),
      ...(overrides.audience ? ["audience"] : []),
      ...(overrides.pain ? ["pain"] : []),
      ...(overrides.need ? ["need"] : []),
    ].filter((value, index, arr) => arr.indexOf(value) === index);
    const overrideWarning = manualFields.length > 0
      ? ` В теме есть ручные правки поверх данных исследования (поля: ${manualFields.join(", ")}; источник: ручной ввод оператора). Вероятное следствие: материал может слабее соответствовать исследованным болям и потребностям.`
      : "";
    return actionOk(`Тема «${title}» выбрана. Происхождение: ${selected.provenance}; спрос: ${selected.demandStatus}.${overrideWarning}`);
  });
}

const runOnlySchema = z.object({ runId: z.string().min(1) });

export async function createFactoryTitlesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("smartFactory.titles.create", async () => {
    const parsed = parseWith(runOnlySchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const run = await loadFactoryRun(parsed.data.runId);
    if (!run) return actionFail("Запуск не найден или относится к другому проекту.");
    if (!run.selectedTopicId) return actionFail("Сначала выберите тему.");
    const topic = await prisma.topic.findFirst({ where: { id: run.selectedTopicId, projectId: run.projectId } });
    if (!topic) return actionFail("Выбранная тема не найдена.");
    const selected = run.selectedOpportunityJson ? JSON.parse(run.selectedOpportunityJson) as FactoryOpportunity : null;
    const audience = selected?.audience || topic.segment || "Аудитория проекта уточняется";
    const pain = selected?.pain || "Проблема аудитории требует уточнения";
    const need = selected?.need || "Получить понятный ответ и следующий шаг";
    const mode = normalizeGenerationMode(run.generationMode);
    let titles: FactoryTitle[];
    let modelMeta: unknown = null;
    if (mode === "MODEL_BACKED") {
      const generated = await runModelBackedGeneration({
        projectId: run.projectId,
        environment: await generationEnvironment(),
        taskType: MODEL_BACKED_TASK_TYPES.FACTORY_TITLES,
        variables: { topic: topic.title, audience, pain, need, goal: run.primaryGoal, channel: run.channel },
        factoryRunId: run.id,
        testRunId: run.testRunId,
        operationId: `${run.id}:titles`,
      });
      if (!generated.ok) return actionFail(`MODEL_BACKED заголовки не созданы: ${generated.meta.error ?? generated.meta.status}`);
      titles = toFactoryTitles(generated.data, { targetAudience: audience });
      modelMeta = generated.meta;
      if (titles.length < 3) return actionFail("Модель вернула слишком мало заголовков. Проверьте Prompt Registry и повторите.");
    } else {
      titles = buildFactoryTitles({
        topic: topic.title, audience, pain, need,
        goal: run.primaryGoal as ContentGoal,
        channel: run.channel as FactoryChannel,
      });
    }
    const existing = await prisma.titleVariant.findMany({ where: { topicId: topic.id }, select: { title: true } });
    const known = new Set(existing.map((item) => item.title.toLocaleLowerCase("ru-RU")));
    await prisma.$transaction(async (tx) => {
      for (const title of titles.filter((item) => !known.has(item.text.toLocaleLowerCase("ru-RU")))) {
        await tx.titleVariant.create({ data: {
          projectId: run.projectId,
          topicId: topic.id,
          title: title.text,
          slug: await uniqueTopicSlug(run.projectId, title.text),
          angle: title.titleType,
          rationale: title.explanation,
          source: mode === "MODEL_BACKED" ? "MODEL_BACKED" : "FIXTURE_ONLY",
          status: "PROPOSED",
          generationReason: mode === "MODEL_BACKED" ? "FACTORY_MODEL_BACKED" : "FACTORY",
          testRunId: run.testRunId,
        } });
      }
      await recordAudit(tx, {
        projectId: run.projectId,
        action: "smartFactory.titles.create",
        entityType: "factoryRun",
        entityId: run.id,
        summary: `Подготовлено честных заголовков: ${titles.length}`,
      });
    });
    await prisma.factoryRun.update({ where: { id: run.id }, data: {
      titlesJson: JSON.stringify([{ topicId: topic.id, titles }]),
      selectedTitleJson: JSON.stringify(titles[0]),
      status: "TITLES_READY",
      ...(mode === "MODEL_BACKED" ? { modelGenerationJson: JSON.stringify({ stage: "TITLES", ...(modelMeta as object) }) } : {}),
    } });
    revalidatePath("/content/workspace");
    return actionOk(`Подготовлено ${titles.length} разных типов заголовков. Яркость не равна обману; обещания требуют проверки по тексту.`);
  });
}

const selectTitleSchema = z.object({ runId: z.string().min(1), titleId: z.string().min(1) });

export async function selectFactoryTitleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("smartFactory.titles.select", async () => {
    const parsed = parseWith(selectTitleSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const run = await loadFactoryRun(parsed.data.runId);
    if (!run) return actionFail("Запуск не найден или относится к другому проекту.");
    const groups = JSON.parse(run.titlesJson) as Array<{ topicId: string; titles: FactoryTitle[] }>;
    const title = groups.flatMap((group) => group.titles).find((item) => item.id === parsed.data.titleId);
    if (!title) return actionFail("Заголовок не найден в этом запуске.");
    await prisma.$transaction(async (tx) => {
      await tx.titleVariant.updateMany({ where: { projectId: run.projectId, title: title.text }, data: { status: "SELECTED", selectedAt: new Date() } });
      await tx.titleVariant.updateMany({ where: { projectId: run.projectId, title: { not: title.text }, status: "SELECTED" }, data: { status: "REJECTED", rejectedAt: new Date() } });
    });
    await prisma.factoryRun.update({ where: { id: run.id }, data: { selectedTitleJson: JSON.stringify(title), status: "TITLE_SELECTED" } });
    revalidatePath("/content/workspace");
    return actionOk("Заголовок выбран. После черновика обещание будет проверено повторно.");
  });
}

const evidenceSchema = z.object({
  runId: z.string().min(1),
  pain: z.string().trim().min(5).max(2000),
  need: z.string().trim().min(5).max(2000),
  evidenceNote: z.string().trim().max(2000).optional(),
});

export async function confirmFactoryAudienceEvidenceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("smartFactory.audience.confirm", async () => {
    const parsed = parseWith(evidenceSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const run = await loadFactoryRun(parsed.data.runId);
    if (!run || !run.selectedTopicId) return actionFail("Сначала выберите тему.");
    const topic = await prisma.topic.findFirst({ where: { id: run.selectedTopicId, projectId: run.projectId } });
    if (!topic) return actionFail("Тема не найдена.");
    if (topic.painId && topic.needId) return actionOk("Боль и потребность уже подтверждены пользователем.");
    const [pain, need] = await prisma.$transaction(async (tx) => {
      const painRecord = topic.painId ? await tx.painPoint.findUnique({ where: { id: topic.painId } }) : await tx.painPoint.create({ data: {
        projectId: run.projectId,
        title: parsed.data.pain,
        description: parsed.data.evidenceNote || "Подтверждено пользователем как экспертное наблюдение проекта.",
        status: "confirmed",
        evidenceLevel: "EXPERT",
      } });
      const needRecord = topic.needId ? await tx.audienceNeed.findUnique({ where: { id: topic.needId } }) : await tx.audienceNeed.create({ data: {
        projectId: run.projectId,
        title: parsed.data.need,
        description: "Подтверждено пользователем как экспертное наблюдение проекта.",
        status: "confirmed",
      } });
      await tx.topic.update({ where: { id: topic.id }, data: { painId: painRecord?.id ?? null, needId: needRecord?.id ?? null } });
      await recordAudit(tx, {
        projectId: run.projectId,
        action: "smartFactory.audience.confirm",
        entityType: "topic",
        entityId: topic.id,
        summary: "Боль и потребность подтверждены пользователем (EXPERT)",
      });
      return [painRecord, needRecord] as const;
    });
    revalidatePath("/content/workspace");
    return actionOk(`Боль «${pain?.title}» и потребность «${need?.title}» подтверждены как экспертные наблюдения.`);
  });
}

const reviewVariantSchema = z.object({ runId: z.string().min(1), variantId: z.string().min(1) });

export async function reviewFactoryVariantAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("smartFactory.variant.review", async () => {
    const parsed = parseWith(reviewVariantSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const run = await loadFactoryRun(parsed.data.runId);
    if (!run) return actionFail("Запуск не найден или относится к другому проекту.");
    const variant = await prisma.factoryVariant.findFirst({ where: { id: parsed.data.variantId, projectId: run.projectId }, include: { articles: { take: 1 } } });
    if (!variant) return actionFail("Вариант не найден.");
    const article = variant.articles[0];
    if (!article) return actionFail("У варианта ещё нет черновика; создайте статью через утверждённое ТЗ.");
    const title = (JSON.parse(variant.titleSnapshot ?? "{}") as { text?: string }).text ?? article.title;
    const review = reviewFactoryArticle({ markdown: article.markdown, title, channel: run.channel as FactoryChannel });
    await prisma.factoryVariant.update({ where: { id: variant.id }, data: { reviewJson: JSON.stringify(review), status: "REVIEW_COMPLETED" } });
    revalidatePath("/content/workspace");
    return actionOk(review.blocking ? "Проверка завершена: есть блокирующие причины. Исправьте материал." : "Проверка завершена: блокирующих причин нет.");
  });
}

export async function compareFactoryVariantsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("smartFactory.variants.compare", async () => {
    const parsed = parseWith(runOnlySchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const run = await loadFactoryRun(parsed.data.runId);
    if (!run) return actionFail("Запуск не найден или относится к другому проекту.");
    const variants = await prisma.factoryVariant.findMany({ where: { factoryRunId: run.id }, include: { articles: { take: 1 }, topic: true } });
    const comparison = compareFactoryVariants(variants.map((variant) => {
      const concept = JSON.parse(variant.conceptSnapshot) as { title: string; angle: string; format: string; readerPromise: string; opening: string; retentionStrategy: string; competitorDifference: string; contentGapCovered: string };
      const review = JSON.parse(variant.reviewJson) as { checks?: Array<{ key: string; status: string }> };
      return {
        id: variant.id,
        title: concept.title,
        angle: concept.angle,
        format: concept.format,
        audience: variant.topic.segment ?? "аудитория уточняется",
        readerPromise: concept.readerPromise,
        opening: concept.opening,
        retention: concept.retentionStrategy,
        competitorDifference: concept.competitorDifference,
        contentGap: concept.contentGapCovered,
        targetCharacters: channelProfileFor(run.channel as FactoryChannel).targetCharacters,
        actualCharacters: variant.articles[0]?.markdown.length ?? 0,
        riskCount: review.checks?.filter((check) => check.status === "WEAK" || check.status === "REVIEW_REQUIRED").length ?? 0,
        criticBlocking: false,
      };
    }), run.channel as FactoryChannel);
    await prisma.factoryRun.update({ where: { id: run.id }, data: { comparisonJson: JSON.stringify(comparison), status: "COMPARISON_READY" } });
    revalidatePath("/content/workspace");
    return actionOk(`Сравнено вариантов: ${comparison.length}. Рекомендации основаны на фактических различиях.`);
  });
}

export async function selectFactoryPrimaryVariantAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("smartFactory.variant.primary", async () => {
    const parsed = parseWith(reviewVariantSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const run = await loadFactoryRun(parsed.data.runId);
    if (!run) return actionFail("Запуск не найден или относится к другому проекту.");
    const variant = await prisma.factoryVariant.findFirst({ where: { id: parsed.data.variantId, projectId: run.projectId }, include: { articles: { take: 1 } } });
    if (!variant) return actionFail("Вариант не найден.");
    if (!variant.articles[0]) return actionFail("У варианта нет статьи для выбора основного материала.");
    await prisma.$transaction(async (tx) => {
      await tx.factoryVariant.updateMany({ where: { factoryRunId: run.id }, data: { isPrimary: false } });
      await tx.factoryVariant.update({ where: { id: variant.id }, data: { isPrimary: true } });
    });
    await prisma.factoryRun.update({ where: { id: run.id }, data: { primaryArticleId: variant.articles[0].id, status: "PRIMARY_SELECTED" } });
    revalidatePath("/content/workspace");
    return actionOk("Основной материал выбран. Публикация не выполнялась.");
  });
}

const rejectVariantSchema = z.object({ runId: z.string().min(1), variantId: z.string().min(1), reason: z.string().trim().min(3).max(1000) });

export async function rejectFactoryVariantAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("smartFactory.variant.reject", async () => {
    const parsed = parseWith(rejectVariantSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const run = await loadFactoryRun(parsed.data.runId);
    if (!run) return actionFail("Запуск не найден или относится к другому проекту.");
    const variant = await prisma.factoryVariant.findFirst({ where: { id: parsed.data.variantId, projectId: run.projectId } });
    if (!variant) return actionFail("Вариант не найден.");
    await prisma.factoryVariant.update({ where: { id: variant.id }, data: { rejected: true, rejectionReason: parsed.data.reason, isPrimary: false } });
    revalidatePath("/content/workspace");
    return actionOk("Вариант отклонён и сохранён для истории; удаление не выполнялось.");
  });
}

export async function startFactoryResearchAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("smartFactory.research.start", async () => {
    const parsed = parseWith(runOnlySchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const run = await loadFactoryRun(parsed.data.runId);
    if (!run) return actionFail("Запуск не найден или относится к другому проекту.");
    if (run.researchId) {
      return actionOk("Исследование уже связано с этим запуском.");
    }
    const selected = run.selectedOpportunityJson ? JSON.parse(run.selectedOpportunityJson) as FactoryOpportunity : null;
    const audience = resolveResearchAudience({
      manualOverride: run.targetAudienceOverride,
      researchAudience: selected?.audience,
      projectAudience: null,
    });
    const competitorMap = JSON.parse(run.competitorMapJson) as { observations?: Array<{ title: string }> };
    const competitorNames = (competitorMap.observations ?? []).map((item) => item.title).join("; ");
    const research = await prisma.comprehensiveResearch.create({ data: {
      projectId: run.projectId,
      sourceFactoryRunId: run.id,
      productService: selected?.title || `Запуск ${run.id}`,
      targetAudience: audience,
      region: run.region,
      depth: "standard",
      maxResults: 120,
      seedQueries: [selected?.pain, selected?.need].filter(Boolean).join("\n"),
      competitors: competitorNames,
      channel: run.channel,
      contentGoal: run.primaryGoal,
      dataOrigin: "FIXTURE",
      marketCompleteness: "DEMO_ONLY",
      status: "queued",
      workerState: "NOT_STARTED",
      testRunId: run.testRunId,
    } });
    const limits = getDefaultBlockLimits("standard");
    await prisma.comprehensiveBlock.createMany({ data: COMPREHENSIVE_BLOCKS.map((block) => ({
      researchId: research.id,
      key: block.key,
      title: block.title,
      position: block.position,
      status: "pending",
      maxFindings: limits[block.key] ?? 15,
    })) });
    await prisma.factoryRun.update({ where: { id: run.id }, data: { researchId: research.id, status: "RESEARCH_RUNNING" } });
    await runFixtureResearchWorker(research.id, run.projectId);
    revalidatePath("/content/workspace");
    revalidatePath(`/research/comprehensive/${research.id}`);
    return actionOk(`Исследование Factory завершено: 7 блоков, аудитория «${audience}» сохранена.`);
  });
}

export async function applyFactoryResearchToOpportunitiesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("smartFactory.research.apply", async () => {
    const parsed = parseWith(runOnlySchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const run = await loadFactoryRun(parsed.data.runId);
    if (!run || !run.researchId) return actionFail("Сначала запустите исследование Factory.");
    const research = await prisma.comprehensiveResearch.findFirst({
      where: { id: run.researchId, projectId: run.projectId },
      include: { findings: true },
    });
    if (!research) return actionFail("Исследование не найдено.");
    const selected = run.selectedOpportunityJson ? JSON.parse(run.selectedOpportunityJson) as FactoryOpportunity : null;
    const audience = resolveResearchAudience({
      manualOverride: run.targetAudienceOverride,
      researchAudience: research.targetAudience,
      projectAudience: null,
    });
    const fromFindings = opportunityInputsFromResearch({
      audience,
      findings: research.findings,
      channel: run.channel as FactoryChannel,
      primaryGoal: run.primaryGoal as ContentGoal,
    });
    if (fromFindings.length === 0) return actionFail("В исследовании нет находок для возможностей тем.");
    await prisma.factoryRun.update({ where: { id: run.id }, data: {
      topicOpportunitiesJson: JSON.stringify(buildTopicOpportunities(fromFindings, {
        channel: run.channel as FactoryChannel,
        primaryGoal: run.primaryGoal as ContentGoal,
      })),
      selectedOpportunityJson: JSON.stringify({
        ...(selected ?? {}),
        audience,
        pain: factoryContextFromResearch({
          audience,
          channel: run.channel,
          contentGoal: run.primaryGoal,
          findings: research.findings,
        }).pains[0] || (selected?.pain ?? "Проблема аудитории требует уточнения"),
        need: factoryContextFromResearch({
          audience,
          channel: run.channel,
          contentGoal: run.primaryGoal,
          findings: research.findings,
        }).needs[0] || (selected?.need ?? "Получить понятный ответ и следующий шаг"),
        source: "FIXTURE",
        evidenceStatus: "FIXTURE",
      }),
      status: "TOPICS_READY",
    } });
    revalidatePath("/content/workspace");
    return actionOk(`Возможности тем обновлены из исследования: ${fromFindings.length}; аудитория «${audience}» сохранена.`);
  });
}
