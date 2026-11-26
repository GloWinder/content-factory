export type FactoryChannel = "DZEN" | "OWN_WEBSITE";
export type ContentGoal =
  | "ATTRACT_AUDIENCE"
  | "SEARCH_TRAFFIC"
  | "ENGAGEMENT"
  | "READ_THROUGH"
  | "READING_TIME"
  | "EXPLAIN_TOPIC"
  | "PRACTICAL_SOLUTION"
  | "INTRODUCE_PRODUCT"
  | "SOFT_CONVERSION"
  | "LINK_CLICKS"
  | "EXPERT_MATERIAL"
  | "TRUST"
  | "CUSTOM";
export type EvidenceStatus = "REAL" | "PARTIAL" | "FIXTURE" | "UNKNOWN" | "NOT_COLLECTED" | "UNAVAILABLE";
export type DemandStatus = "CONFIRMED" | "PARTIAL" | "HYPOTHESIS" | "NOT_COLLECTED" | "UNAVAILABLE";
export type OpportunityCategory = "TOP" | "PROSPECTIVE" | "PROJECT_IDEA" | "USER_CREATED";

export type OpportunityEvidence = {
  id?: string;
  source: string;
  status: EvidenceStatus;
  collectedAt?: Date | null;
  summary?: string | null;
};

export function selectWordstatEvidence<T extends {
  phrase: string;
  normalized: string;
  frequency: number | null;
  resultType: string;
  source: string;
  region: string;
  device: string;
  collectedAt: Date;
}>(
  results: T[],
  input: { phrase: string; region: string; device: string; now?: Date },
): (T & { status: "REAL" | "PARTIAL" }) | { status: "UNKNOWN" | "NOT_COLLECTED"; frequency: null; region: string; device: string } {
  const now = input.now ?? new Date();
  const normalize = (value: string) => value.toLocaleLowerCase("ru-RU").replace(/\s+/g, " ").trim();
  const target = normalize(input.phrase);
  const matching = results
    .filter((item) => normalize(item.normalized) === target)
    .filter((item) => item.region === input.region && item.device === input.device)
    .sort((a, b) => b.collectedAt.getTime() - a.collectedAt.getTime());
  const evidence = matching.find((item) =>
    item.source === "browser" && item.resultType === "popular" && item.frequency !== null && item.frequency > 0 &&
    now.getTime() - item.collectedAt.getTime() <= 90 * 24 * 60 * 60 * 1000,
  );
  if (evidence) return { ...evidence, status: "REAL" };
  const stale = matching.find((item) => item.source === "browser" && item.resultType === "popular" && item.frequency !== null && item.frequency > 0);
  if (stale) return { ...stale, status: "PARTIAL" };
  return {
    status: matching.length ? "UNKNOWN" : "NOT_COLLECTED",
    frequency: null,
    region: input.region,
    device: input.device,
  };
}

export type OpportunityInput = {
  id: string;
  title: string;
  source?: string;
  frequency?: number | null;
  evidenceStatus?: EvidenceStatus;
  collectedAt?: Date | null;
  audience?: string | null;
  pain?: string | null;
  need?: string | null;
  intent?: string | null;
  projectFit?: number | null;
  channelFit?: number | null;
  goalFit?: number | null;
  gap?: string | null;
  userCreated?: boolean;
};

export type TopicOpportunity = {
  topicId: string;
  title: string;
  category: OpportunityCategory;
  demandStatus: DemandStatus;
  frequency: number | null;
  demandTrend: "UNKNOWN";
  confidence: "HIGH" | "MEDIUM" | "LOW" | "UNKNOWN";
  components: Record<string, number | null>;
  explanation: string;
  provenance: string;
  unknowns: string[];
  sourceRefId?: string;
  audience?: string | null;
  pain?: string | null;
  need?: string | null;
  evidenceStatus?: EvidenceStatus;
  description?: string | null;
  instructions?: string | null;
};

export type ChannelProfile = {
  channel: FactoryChannel;
  version: string;
  targetCharacters: number | null;
  targetStatus: "EMPIRICAL_EDITORIAL_STANDARD" | "INTENT_BASED";
  officialLimit: false;
  reviewFocus: string[];
};

const GOALS = new Set<ContentGoal>([
  "ATTRACT_AUDIENCE", "SEARCH_TRAFFIC", "ENGAGEMENT", "READ_THROUGH", "READING_TIME", "EXPLAIN_TOPIC",
  "PRACTICAL_SOLUTION", "INTRODUCE_PRODUCT", "SOFT_CONVERSION", "LINK_CLICKS", "EXPERT_MATERIAL", "TRUST", "CUSTOM",
]);

export function isContentGoal(value: string): value is ContentGoal {
  return GOALS.has(value as ContentGoal);
}

export function toggleConceptSelection(selectedIds: string[], conceptId: string): string[] {
  if (selectedIds.includes(conceptId)) return selectedIds.filter((id) => id !== conceptId);
  if (selectedIds.length >= 3) throw new Error("Можно выбрать не более трёх концепций.");
  return [...selectedIds, conceptId];
}

export function factoryVariantCreationBlocker(input: {
  sourceTopicFound: boolean;
  directionStatus: string | null;
  selectedCount: number;
  conceptsFound: number;
}): "SOURCE_TOPIC_REQUIRED" | "APPROVED_DIRECTION_REQUIRED" | "SELECTION_LIMIT" | "CONCEPTS_CHANGED" | null {
  if (!input.sourceTopicFound) return "SOURCE_TOPIC_REQUIRED";
  if (input.directionStatus && input.directionStatus !== "approved") return "APPROVED_DIRECTION_REQUIRED";
  if (input.selectedCount < 1 || input.selectedCount > 3) return "SELECTION_LIMIT";
  if (input.selectedCount !== input.conceptsFound) return "CONCEPTS_CHANGED";
  return null;
}

export function factoryVariantStatusAfterArticleCreation() {
  return "ARTICLE_REVIEW_REQUIRED" as const;
}

export function factoryVariantStatusAfterBriefApproval() {
  return "ARTICLE_CREATION_REQUIRED" as const;
}

export function factoryVariantArticleCreationBlocker(input: {
  isFactoryVariant: boolean;
  briefApprovedAt: Date | null;
  briefStatus: string;
}) {
  return input.isFactoryVariant && (!input.briefApprovedAt || input.briefStatus !== "approved")
    ? "BRIEF_APPROVAL_REQUIRED" as const
    : null;
}

export function factoryRunBelongsToProject(runProjectId: string, activeProjectId: string) {
  return runProjectId === activeProjectId;
}

export function isFactoryBriefDirectionGateSatisfied(input: {
  isFactoryVariant: boolean;
  directionStatus: string | null;
}) {
  if (input.directionStatus === "approved") return true;
  if (input.directionStatus === null) return input.isFactoryVariant;
  return false;
}

export function factoryContextFromResearch(input: {
  audience: string;
  channel: string;
  contentGoal: string;
  findings: Array<{ blockKey: string; title: string; evidenceLevel: string; dataOrigin: string; usefulFor?: string | null }>;
}) {
  const byBlock = (key: string) => input.findings.filter((finding) => finding.blockKey === key);
  return {
    audience: input.audience,
    channel: input.channel,
    contentGoal: input.contentGoal,
    pains: byBlock("pains").map((finding) => finding.title),
    needs: byBlock("needs").map((finding) => finding.title),
    gaps: byBlock("gaps").map((finding) => finding.title),
    opportunities: input.findings.map((finding) => finding.title),
    evidenceStatus: "FIXTURE" as const,
  };
}

export function opportunityInputsFromResearch(input: {
  audience: string;
  findings: Array<{ blockKey: string; title: string; evidenceLevel: string; dataOrigin: string; usefulFor?: string | null }>;
  channel: FactoryChannel;
  primaryGoal: ContentGoal;
}): OpportunityInput[] {
  const context = factoryContextFromResearch({ ...input, channel: input.channel, contentGoal: input.primaryGoal });
  return [
    ...context.pains.map((pain, index) => ({
      id: `research-pain-${index + 1}`,
      title: `${pain}: что приготовить из доступных продуктов`,
      source: "FIXTURE",
      evidenceStatus: "FIXTURE" as EvidenceStatus,
      audience: input.audience,
      pain,
      need: context.needs[index] ?? "Понять следующий шаг",
      gap: context.gaps[index] ?? null,
    })),
    ...context.gaps.slice(0, 3).map((gap, index) => ({
      id: `research-gap-${index + 1}`,
      title: `${gap}: практический разбор`,
      source: "FIXTURE",
      evidenceStatus: "FIXTURE" as EvidenceStatus,
      audience: input.audience,
      gap,
    })),
  ];
}

export function resolveFactoryConceptTopicId(input: {
  selectedOpportunityId: string | null;
  requestedOpportunityId: string;
  currentSelectedTopicId: string | null;
  foundRecordId: string;
}) {
  if (input.selectedOpportunityId === input.requestedOpportunityId && input.currentSelectedTopicId) {
    return input.currentSelectedTopicId;
  }
  return input.foundRecordId;
}

export function channelProfileFor(channel: FactoryChannel): ChannelProfile {
  if (channel === "DZEN") return {
    channel,
    version: "dzen-project-standard-v1",
    targetCharacters: 3700,
    targetStatus: "EMPIRICAL_EDITORIAL_STANDARD",
    officialLimit: false,
    reviewFocus: ["honest_headline", "first_screen", "retention_flow", "usefulness_density", "natural_conclusion", "length_deviation"],
  };
  return {
    channel,
    version: "own-website-intent-v1",
    targetCharacters: null,
    targetStatus: "INTENT_BASED",
    officialLimit: false,
    reviewFocus: ["search_intent", "answer_completeness", "factual_depth", "content_gaps", "seo_structure", "cta"],
  };
}

export function resolveChannelProfile(
  channel: FactoryChannel,
  projectOverride: { targetCharacters?: number | null } | null,
  articleOverride: { targetCharacters?: number | null } | null,
) {
  const base = channelProfileFor(channel);
  const targetCharacters = articleOverride?.targetCharacters ?? projectOverride?.targetCharacters ?? base.targetCharacters;
  const overrideSource = articleOverride?.targetCharacters != null
    ? "ARTICLE_OVERRIDE"
    : projectOverride?.targetCharacters != null
      ? "PROJECT_OVERRIDE"
      : "NONE";
  return { ...base, targetCharacters, overrideSource, officialLimit: false as const };
}

export function suggestTopicSplit(title: string, channel: FactoryChannel) {
  const separators = (title.match(/(?:\s+(?:и|или)\s+|\s*,\s+)/giu) ?? []).length;
  const splitSuggested = separators >= 2 || title.length > 80;
  return {
    channel,
    splitSuggested,
    suggestions: splitSuggested
      ? ["Разделить на серию статей по каждому направлению", "Сужение до одной задачи читателя", "Проверить, не объединяет ли тема несколько самостоятельных интентов"]
      : [],
    reason: splitSuggested ? "Тема объединяет несколько самостоятельных направлений." : "Тема достаточно узкая для одного материала.",
  };
}

export function buildTopicOpportunities(
  input: OpportunityInput[],
  options: { channel: FactoryChannel; primaryGoal: ContentGoal; now?: Date },
): TopicOpportunity[] {
  const now = options.now ?? new Date();
  return input.map((topic) => {
    const status = topic.evidenceStatus ?? (topic.frequency != null ? "UNKNOWN" : "NOT_COLLECTED");
    const fresh = topic.collectedAt != null && now.getTime() - topic.collectedAt.getTime() <= 90 * 24 * 60 * 60 * 1000;
    const realDemand = status === "REAL" && topic.frequency != null && topic.frequency > 0 && fresh;
    const partialDemand = (status === "REAL" || status === "PARTIAL") && topic.frequency != null && topic.frequency > 0 && !fresh;
    const category: OpportunityCategory = topic.userCreated
      ? "USER_CREATED"
      : realDemand ? "TOP"
        : partialDemand ? "PROSPECTIVE"
          : topic.source && ["AUDIENCE", "PRODUCT", "BRAND_PROFILE", "MODEL_HYPOTHESIS"].includes(topic.source)
            ? "PROJECT_IDEA" : "PROSPECTIVE";
    const demandStatus: DemandStatus = status === "FIXTURE" ? "HYPOTHESIS"
      : realDemand ? "CONFIRMED"
        : partialDemand ? "PARTIAL"
          : status === "UNAVAILABLE" ? "UNAVAILABLE"
            : status === "NOT_COLLECTED" ? "NOT_COLLECTED"
              : status === "UNKNOWN" ? "NOT_COLLECTED" : "HYPOTHESIS";
    const derivedChannelFit = options.channel === "DZEN"
    ? (topic.intent ? 1 : 0.5)
    : (topic.intent ? 0.5 : 1);
  const derivedGoalFit = options.primaryGoal === "PRACTICAL_SOLUTION"
    ? (topic.intent ? 1 : 0.25)
    : options.primaryGoal === "SEARCH_TRAFFIC"
      ? (topic.intent ? 0.25 : 1)
      : 0.5;
  const components = {
      demandFit: realDemand ? 1 : partialDemand ? 0.5 : null,
      audiencePainFit: topic.pain ? 1 : null,
      audienceNeedFit: topic.need ? 1 : null,
      projectFit: topic.projectFit ?? null,
      channelFit: topic.channelFit ?? derivedChannelFit,
      goalFit: topic.goalFit ?? derivedGoalFit,
      searchIntentFit: topic.intent ? 1 : null,
      contentGap: topic.gap ? 1 : null,
      evidenceConfidence: realDemand ? 1 : partialDemand ? 0.5 : 0,
    };
    const known = Object.values(components).filter((value): value is number => value !== null);
    const confidence: TopicOpportunity["confidence"] = realDemand ? "HIGH" : partialDemand ? "MEDIUM" : known.length ? "LOW" : "UNKNOWN";
    const unknowns = [
      ...(status !== "REAL" ? ["Подтверждённый реальный спрос"] : []),
      ...(!topic.intent ? ["Поисковое намерение"] : []),
      ...(topic.channelFit == null ? ["Соответствие каналу"] : []),
      ...(topic.goalFit == null ? ["Соответствие цели"] : []),
    ];
    const explanation = realDemand
      ? `Есть актуальные данные спроса (${topic.frequency}); рекомендация также учитывает соответствие проекту и каналу.`
      : topic.userCreated ? "Тему добавил пользователь; рыночный спрос отдельно не подтверждён."
        : category === "PROJECT_IDEA" ? "Идея выведена из данных проекта и аудитории; подтверждённого спроса пока нет."
          : partialDemand ? "Есть реальные, но устаревшие данные спроса; перед приоритетом их стоит обновить."
            : status === "FIXTURE" ? "В тестовом примере есть демонстрационные данные; они не подтверждают рыночный спрос."
              : "Данных недостаточно, чтобы утверждать наличие спроса.";
    return {
      topicId: topic.id,
      title: topic.title,
      category,
      demandStatus,
      frequency: realDemand || partialDemand ? topic.frequency ?? null : null,
      demandTrend: "UNKNOWN" as const,
      confidence,
      components,
      explanation,
      provenance: status === "FIXTURE" ? "FIXTURE" : topic.userCreated ? "USER_CREATED"
        : topic.source === "WORDSTAT" && !(realDemand || partialDemand) ? "UNKNOWN"
          : topic.source ?? "UNKNOWN",
      unknowns,
      sourceRefId: topic.id,
      audience: topic.audience ?? null,
      pain: topic.pain ?? null,
      need: topic.need ?? null,
      evidenceStatus: status,
    };
  }).sort((a, b) => Number(b.category === "TOP") - Number(a.category === "TOP") || Number(b.category === "PROSPECTIVE") - Number(a.category === "PROSPECTIVE") ||
    ((Object.values(b.components).filter((value): value is number => value !== null).reduce((sum, value) => sum + value, 0) / Math.max(1, Object.values(b.components).filter((value) => value !== null).length)) -
      (Object.values(a.components).filter((value): value is number => value !== null).reduce((sum, value) => sum + value, 0) / Math.max(1, Object.values(a.components).filter((value) => value !== null).length))));
}

export type CompetitorArticleInput = {
  title: string;
  url: string | null;
  headings?: string[];
  opening?: string | null;
  visibleViews?: number | null;
  visibleLikes?: number | null;
  visibleComments?: number | null;
  approximateLength?: number | null;
  collectedAt?: Date | null;
};

export function buildCompetitorOpportunityMap(articles: CompetitorArticleInput[]) {
  const observations = articles.map((article) => ({
    ...article,
    headings: article.headings ?? [],
    visibleViews: article.visibleViews ?? null,
    visibleLikes: article.visibleLikes ?? null,
    visibleComments: article.visibleComments ?? null,
    approximateLength: article.approximateLength ?? null,
    provenance: "OBSERVATION" as const,
  }));
  const headings = observations.flatMap((item) => item.headings.map((heading) => heading.toLocaleLowerCase("ru-RU")));
  const repeatedCoverage = [...new Set(headings.filter((heading) => headings.filter((value) => value === heading).length > 1))];
  const opportunities = [
    "Добавить практический пример с конкретными шагами и ограничениями",
    "Проверить, какие вопросы аудитории и критерии выбора остались без ответа",
    ...(repeatedCoverage.length ? [`Отличиться от повторяющихся разделов: ${repeatedCoverage.join(", ")}`] : ["Проверить, какие аспекты темы недостаточно раскрыты в наблюдаемых материалах"]),
  ];
  return {
    observations,
    inferences: observations.map((item) => ({
      competitorTitle: item.title,
      kind: "INFERENCE" as const,
      probableFactors: ["Наличие тематических подзаголовков может облегчать навигацию; причинность не установлена."],
      distributionReason: "UNKNOWN",
      probableAudience: "UNKNOWN",
      probablePain: "UNKNOWN",
      probableNeed: "UNKNOWN",
      probableHook: item.opening ?? "UNKNOWN",
      headingStrategy: item.headings.length ? "STRUCTURED" : "UNKNOWN",
      retentionMechanics: "UNKNOWN",
      strengths: ["Возможная структурированность изложения; требует проверки."],
      weaknesses: ["Недостаточно данных для вывода о слабых сторонах."],
      unansweredQuestions: ["Требуются ли подтверждённые примеры и ограничения — не установлено."],
      unsupportedClaims: "UNKNOWN",
    })),
    repeatedCoverage,
    opportunities,
    contentGaps: repeatedCoverage.length
      ? [`Повторяющиеся разделы: ${repeatedCoverage.join(", ")} — проверить, что осталось без ответа.`]
      : ["Практические шаги и ограничения требуют проверки по материалам конкурентов."],
    improvementOpportunities: opportunities,
    originalityRisks: observations.length
      ? ["Не копировать формулировки и последовательность разделов наблюдаемых материалов."]
      : ["Originality Risk: UNKNOWN — материалы не собраны."],
    limitations: observations.length ? ["Просмотры, реакции, позиции и даты публикации: UNKNOWN, если не собраны."] : ["Материалы конкурентов не собраны; выводы о покрытии и результатах неизвестны."],
  };
}

export type ArticleConcept = {
  id: string;
  title: string;
  angle: string;
  format: string;
  opening: string;
  structure: string[];
  retentionStrategy: string;
  readerPromise: string;
  competitorDifference: string;
  contentGapCovered: string;
  targetCharacters: number | null;
  cta: string;
  provenance: "FIXTURE_ONLY" | "MODEL_BACKED";
  selected: false;
};

export type ConceptBriefSnapshot = {
  sourceConceptId: string;
  title: string;
  outline: string;
  expectedResult: string;
  uniqueAngle: string;
  cta: string;
  targetCharacters: number | null;
  evidenceKind: "INHERITED_AND_TO_VERIFY";
};

export function applyConceptBriefSnapshot<T extends {
  title: string | null;
  h1: string | null;
  outline: string | null;
  expectedResult: string | null;
  uniqueAngle: string | null;
  cta: string | null;
}>(brief: T, snapshot: ConceptBriefSnapshot): T {
  return {
    ...brief,
    title: snapshot.title,
    h1: snapshot.title,
    outline: snapshot.outline,
    expectedResult: snapshot.expectedResult,
    uniqueAngle: snapshot.uniqueAngle,
    cta: snapshot.cta,
  };
}

export function buildConceptBriefSnapshot(input: {
  baseTitle: string;
  baseOutline: string | null;
  baseExpectedResult: string | null;
  concept: ArticleConcept;
}): ConceptBriefSnapshot {
  const outline = [
    input.concept.structure[0] ?? "Узнаваемая ситуация и обещание",
    ...input.concept.structure.slice(1),
    ...(input.baseOutline ? ["Исходный план темы — проверить и дополнить"] : []),
  ].map((heading, index) => `${index + 1}. ${heading}`).join("\n");
  return {
    sourceConceptId: input.concept.id,
    title: input.concept.title || input.baseTitle,
    outline,
    expectedResult: input.baseExpectedResult || input.concept.readerPromise,
    uniqueAngle: input.concept.angle,
    cta: input.concept.cta,
    targetCharacters: input.concept.targetCharacters,
    evidenceKind: "INHERITED_AND_TO_VERIFY",
  };
}

export function buildFactoryVariantDraft(input: {
  sourceTopicId: string;
  concept: ArticleConcept;
  baseTitle: string;
  baseOutline: string | null;
  baseExpectedResult: string | null;
}) {
  return {
    sourceTopicId: input.sourceTopicId,
    topicStatus: "idea" as const,
    variantStatus: "TOPIC_APPROVAL_REQUIRED" as const,
    title: input.concept.title,
    angle: input.concept.angle,
    format: input.concept.format,
    briefSnapshot: buildConceptBriefSnapshot({
      baseTitle: input.baseTitle,
      baseOutline: input.baseOutline,
      baseExpectedResult: input.baseExpectedResult,
      concept: input.concept,
    }),
  };
}

const CONCEPT_FORMATS = ["Пошаговое руководство", "Разбор ошибок", "Чек-лист", "Сравнение решений", "Диагностическая статья"];
const CONCEPT_ANGLES = [
  { angle: "Пошаговый путь от проблемы к первому результату", retention: "Каждый шаг заканчивается проверяемым действием." },
  { angle: "Ошибки, из-за которых проблема сохраняется", retention: "От ошибки к последствию и безопасной замене." },
  { angle: "Самодиагностика и выбор следующего шага", retention: "Вопросы и развилки поддерживают движение по тексту." },
  { angle: "Сравнение способов по ясным критериям", retention: "Критерий → пример → промежуточный вывод." },
  { angle: "Недельный практический эксперимент", retention: "Короткие этапы с итогом после каждого." },
];

export function createArticleConcepts(input: {
  topic: string;
  audience: string;
  pain: string;
  need: string;
  channel: FactoryChannel;
  count?: number;
  gaps?: string[];
  primaryGoal?: ContentGoal;
}): ArticleConcept[] {
  const count = Math.max(3, Math.min(5, Math.trunc(input.count ?? 4)));
  const target = channelProfileFor(input.channel).targetCharacters;
  return CONCEPT_ANGLES.slice(0, count).map((item, index) => ({
    id: `concept-${index + 1}`,
    title: `${input.topic}: ${["план действий", "типичные ошибки", "как выбрать решение", "сравнение подходов", "практический эксперимент"][index]}`,
    angle: item.angle,
    format: CONCEPT_FORMATS[index],
    opening: `Начать с конкретной ситуации: ${input.pain}.`,
    structure: ["Узнаваемая ситуация и обещание", item.angle, `Практический ответ для аудитории: ${input.audience}`, "Ограничения и следующий шаг"],
    retentionStrategy: item.retention,
    readerPromise: `${input.need}; без обещания неподтверждённого результата.`,
    competitorDifference: "Не копировать материалы конкурентов; раскрыть проблему через самостоятельный угол и проверяемые факты.",
    contentGapCovered: input.gaps?.[index % Math.max(input.gaps.length, 1)] ?? "Проверить практическую применимость и вопросы, оставшиеся без ответа.",
    targetCharacters: target,
    cta: "Выбрать один посильный следующий шаг.",
    provenance: "FIXTURE_ONLY",
    selected: false,
  }));
}

export function evaluateHeadlinePromise(title: string, markdown: string) {
  const titleNumbers = title.match(/\d[\d\s]*/g)?.map((value) => value.replace(/\s/g, "")) ?? [];
  const unsupportedNumber = titleNumbers.find((number) => !markdown.replace(/\s/g, "").includes(number));
  const outcomeClaim = /за\s+\d+\s+(день|дня|дней|неделю|месяц|месяца|месяцев)/iu.test(title);
  if (unsupportedNumber || (outcomeClaim && !/за\s+\d+\s+(день|дня|дней|неделю|месяц|месяца|месяцев)/iu.test(markdown))) {
    return { status: "UNSUPPORTED" as const, explanation: "Конкретное обещание заголовка не подтверждено текстом статьи." };
  }
  return { status: "SUPPORTED" as const, explanation: "Явное числовое или срочное обещание заголовка не расходится с текстом." };
}

export function evaluateLength(markdown: string, channel: FactoryChannel) {
  const profile = channelProfileFor(channel);
  const actualCharacters = markdown.length;
  const difference = profile.targetCharacters == null ? null : actualCharacters - profile.targetCharacters;
  const deviation = difference !== null && Math.abs(difference) > profile.targetCharacters! * 0.15;
  return {
    channel,
    actualCharacters,
    targetCharacters: profile.targetCharacters,
    targetStatus: profile.targetStatus,
    difference,
    status: profile.targetCharacters == null ? "NOT_APPLICABLE" as const : deviation ? "DEVIATION" as const : "ON_TARGET" as const,
    blocking: false,
    recommendation: deviation ? "Проверьте полноту раскрытия; не сокращайте и не растягивайте текст механически." : "Отклонение не требует автоматического изменения текста.",
  };
}

export type FactoryTitleType =
  | "DIRECT_USEFUL" | "INTRIGUING" | "PROBLEM" | "CONTRAST" | "QUESTION"
  | "SPECIFIC_RESULT" | "SURPRISING_OBSERVATION" | "SEO_ORIENTED" | "DZEN_ORIENTED" | "AUTHOR";

export type FactoryTitle = {
  id: string;
  text: string;
  titleType: FactoryTitleType;
  readerPromise: string;
  targetAudience: string;
  channelFit: "DZEN" | "OWN_WEBSITE" | "BOTH";
  evidenceSupport: "UNVERIFIED" | "PARTIAL" | "VERIFIED";
  appeal: string;
  honesty: "HONEST" | "CAUTION" | "DECEPTIVE";
  clickbaitRisk: "LOW" | "MEDIUM" | "HIGH";
  unsupportedPromiseRisk: "LOW" | "MEDIUM" | "HIGH";
  explanation: string;
};

export function evaluateTitleHonesty(title: string, markdown: string) {
  const risks: string[] = [];
  const withoutAudienceRange = title.replace(/((?:женщин|мужчин)[а-я]*\s+)\d{1,2}\s*[–-]\s*\d{1,2}/giu, "$1");
  const numbers = withoutAudienceRange.match(/\d[\d\s]*/g)?.map((value) => value.replace(/\s/g, "")) ?? [];
  const plainMarkdown = markdown.replace(/\s/g, "");
  if (numbers.some((number) => !plainMarkdown.includes(number))) risks.push("UNSUPPORTED_NUMBER");
  if (/(срочно|немедленно|сейчас же|успейте)/iu.test(title)) risks.push("FALSE_URGENCY");
  if (/(гарантированно|точно|без ошибок|100\s*%)/iu.test(title)) risks.push("OVERCLAIM");
  return { risks };
}

export function buildFactoryTitles(input: {
  topic: string;
  audience: string;
  pain: string;
  need: string;
  goal: ContentGoal;
  channel: FactoryChannel;
}): FactoryTitle[] {
  const types: FactoryTitleType[] = [
    "DIRECT_USEFUL", "INTRIGUING", "PROBLEM", "CONTRAST", "QUESTION",
    "SPECIFIC_RESULT", "SURPRISING_OBSERVATION", "SEO_ORIENTED", "DZEN_ORIENTED", "AUTHOR",
  ];
  const texts: Record<FactoryTitleType, string> = {
    DIRECT_USEFUL: `${input.topic}: практический разбор`,
    INTRIGUING: `${input.topic}: что чаще всего упускают`,
    PROBLEM: `${input.pain}: как это исправить`,
    CONTRAST: `${input.topic}: что помогает, а что мешает`,
    QUESTION: `${input.topic}: с чего начать?`,
    SPECIFIC_RESULT: `${input.topic}: первый результат без спешки`,
    SURPRISING_OBSERVATION: `${input.topic}: наблюдение, которое меняет подход`,
    SEO_ORIENTED: `${input.topic}: инструкция для ${input.audience}`,
    DZEN_ORIENTED: `${input.topic}: честный разбор для ${input.audience}`,
    AUTHOR: `${input.topic}: заметки редакции`,
  };
  const appeals: Record<FactoryTitleType, string> = {
    DIRECT_USEFUL: "Ясная польза без обещаний",
    INTRIGUING: "Интрига через неполноту информации",
    PROBLEM: "Узнаваемая проблема читателя",
    CONTRAST: "Контраст помогает увидеть выбор",
    QUESTION: "Вопрос включает поиск ответа",
    SPECIFIC_RESULT: "Конкретный, но проверяемый результат",
    SURPRISING_OBSERVATION: "Неожиданное наблюдение",
    SEO_ORIENTED: "Соответствие поисковому запросу",
    DZEN_ORIENTED: "Честность и интерес для ленты",
    AUTHOR: "Авторская позиция",
  };
  return types.map((titleType, index) => {
    const text = texts[titleType];
    const honesty = evaluateTitleHonesty(text, "");
    return {
      id: `title-${index + 1}`,
      text,
      titleType,
      readerPromise: `${input.need}; без обещания неподтверждённого результата.`,
      targetAudience: input.audience,
      channelFit: (titleType === "SEO_ORIENTED" ? "OWN_WEBSITE" : titleType === "DZEN_ORIENTED" ? "DZEN" : "BOTH") as "DZEN" | "OWN_WEBSITE" | "BOTH",
      evidenceSupport: "UNVERIFIED" as const,
      appeal: appeals[titleType],
      honesty: honesty.risks.length ? "CAUTION" as const : "HONEST" as const,
      clickbaitRisk: titleType === "INTRIGUING" || titleType === "SURPRISING_OBSERVATION" ? "MEDIUM" as const : "LOW" as const,
      unsupportedPromiseRisk: honesty.risks.length ? "HIGH" as const : "LOW" as const,
      explanation: `Тип «${titleType}» выбран осознанно; яркость не заменяет доказательства.`,
    };
  });
}

function conceptSignature(concept: Record<string, unknown>) {
  return JSON.stringify([
    concept.angle, concept.format, concept.opening, concept.structure,
    concept.retentionStrategy, concept.readerPromise, concept.contentGapCovered,
    concept.competitorDifference, concept.cta,
  ]);
}

export function checkConceptDiversity(concepts: Array<Record<string, unknown> & { id?: string }>) {
  const seen = new Map<string, string>();
  const duplicateIds: string[] = [];
  const reasons: string[] = [];
  for (const concept of concepts) {
    const signature = conceptSignature(concept);
    const previous = seen.get(signature);
    if (seen.has(signature)) {
      duplicateIds.push(String(concept.id ?? ""));
      reasons.push(`Концепции «${previous ?? "без id"}» и «${String(concept.id ?? "без id")}» совпадают по углу, структуре и удержанию; смена заголовка не делает их разными.`);
    } else {
      seen.set(signature, String(concept.id ?? ""));
    }
  }
  return { diverse: duplicateIds.length === 0, duplicateIds, reasons };
}

export function checkVariantDistinctness(variants: Array<{
  briefSnapshot: string; markdown: string; versionId: string; conceptId: string;
}>) {
  const reasons: string[] = [];
  const markdowns = new Set<string>();
  const briefs = new Set<string>();
  const concepts = new Set<string>();
  const versions = new Set<string>();
  for (const variant of variants) {
    if (markdowns.has(variant.markdown)) reasons.push(`Варианты используют один и тот же черновик.`);
    markdowns.add(variant.markdown);
    if (briefs.has(variant.briefSnapshot)) reasons.push(`Варианты используют один и тот же Brief snapshot.`);
    briefs.add(variant.briefSnapshot);
    if (concepts.has(variant.conceptId)) reasons.push(`Варианты используют один и тот же Concept snapshot.`);
    concepts.add(variant.conceptId);
    if (versions.has(variant.versionId)) reasons.push(`Версия «${variant.versionId}» используется повторно.`);
    versions.add(variant.versionId);
  }
  return { independent: reasons.length === 0, reasons };
}

export function buildFactoryBrief(input: {
  concept: ArticleConcept;
  topic: { title: string; audience: string; pain: string; need: string; intent: string | null };
  goal: ContentGoal;
  channel: FactoryChannel;
  title: string;
}) {
  const snapshot = buildConceptBriefSnapshot({
    baseTitle: input.topic.title,
    baseOutline: null,
    baseExpectedResult: input.concept.readerPromise,
    concept: input.concept,
  });
  return {
    ...snapshot,
    sourceConceptId: input.concept.id,
    contentGoal: input.goal,
    channel: input.channel,
    audience: input.topic.audience,
    pain: input.topic.pain,
    need: input.topic.need,
    searchIntent: input.topic.intent ?? "UNKNOWN",
    contentAngle: input.concept.angle,
    format: input.concept.format,
    readerPromise: input.concept.readerPromise,
    title: input.title,
    openingStrategy: input.concept.opening,
    structure: input.concept.structure,
    retentionPlan: input.concept.retentionStrategy,
    competitorDifference: input.concept.competitorDifference,
    contentGap: input.concept.contentGapCovered,
    requiredClaims: ["Проверить фактические утверждения по источникам проекта", "Сверить обещание заголовка с текстом"],
    forbiddenClaims: ["Не подтверждать непроверенный результат", "Не выдавать гипотезу за доказанный факт"],
    targetCharacters: channelProfileFor(input.channel).targetCharacters,
    cta: input.concept.cta,
    risks: [input.concept.provenance === "FIXTURE_ONLY" ? "FIXTURE_ONLY: заготовка требует фактологической проверки" : "Проверить источники перед утверждением"],
  };
}

export function reviewFactoryArticle(input: {
  markdown: string;
  title: string;
  channel: FactoryChannel;
}) {
  const length = evaluateLength(input.markdown, input.channel);
  const headline = evaluateHeadlinePromise(input.title, input.markdown);
  const honesty = evaluateTitleHonesty(input.title, input.markdown);
  const profile = channelProfileFor(input.channel);
  const hasConclusion = /##\s+(Итог|Вывод|Что дальше|Следующий шаг)/iu.test(input.markdown);
  const substantiveHarm = honesty.risks.includes("UNSUPPORTED_NUMBER") || (input.markdown.length < 300 && !hasConclusion);
  const checks = [
    { key: "fact_check", status: "REUSE_EXISTING", detail: "Используется существующий Fact-check Sources/Claims." },
    { key: "human_editing", status: "REUSE_EXISTING", detail: "Используется существующий Human Editing." },
    { key: "content_critic", status: "REUSE_EXISTING", detail: "Используется существующий Content Critic без изменения порогов." },
    { key: "headline_promise", status: headline.status, detail: headline.explanation },
    { key: "retention", status: input.markdown.length >= 300 ? "OK" : "WEAK", detail: input.markdown.length >= 300 ? "Структура удерживает движение мысли." : "Материал слишком короткий для удержания." },
    { key: "length", status: length.status, detail: length.recommendation },
    { key: "channel", status: "OK", detail: `Профиль ${profile.version}: ${profile.reviewFocus.join(", ")}.` },
    { key: "originality", status: "REVIEW_REQUIRED", detail: "Сравнить с Competitor Opportunity Map перед публикацией." },
  ];
  return {
    channel: input.channel,
    profileVersion: profile.version,
    length,
    checks,
    blocking: substantiveHarm,
    blockingReasons: substantiveHarm ? ["Существенный вред: неподтверждённое обещание или незавершённый материал."] : [],
  };
}

export function compareFactoryVariants(
  variants: Array<{
    id: string; title: string; angle: string; format: string; audience: string; readerPromise: string;
    opening: string; retention: string; competitorDifference: string; contentGap: string;
    targetCharacters: number | null; actualCharacters: number; riskCount: number; criticBlocking: boolean;
  }>,
  channel: FactoryChannel,
) {
  return variants.map((variant) => {
    const reasons: string[] = [];
    const lengthScore = variant.targetCharacters == null
      ? 1 - Math.min(1, Math.abs(variant.actualCharacters - 2500) / 2500)
      : 1 - Math.min(1, Math.abs(variant.actualCharacters - variant.targetCharacters) / variant.targetCharacters);
    reasons.push(`длина ${variant.actualCharacters} против цели ${variant.targetCharacters ?? "по задаче"}`);
    reasons.push(`удержание: ${variant.retention}`);
    reasons.push(`закрывает пробел: ${variant.contentGap}`);
    reasons.push(`отличие от конкурентов: ${variant.competitorDifference}`);
    reasons.push(`рисков: ${variant.riskCount}`);
    if (variant.criticBlocking) reasons.push("Critic дал блокирующую находку");
    const bestForRetention = channel === "DZEN" && /→|последств|шаг|вопрос/i.test(variant.retention);
    const bestForIntent = channel === "OWN_WEBSITE" && /план|инструкц|как/i.test(variant.format + variant.title);
    const recommendation = [
      bestForRetention ? "Лучше для удержания в Дзене" : "Подходит по удерживающей структуре",
      bestForIntent ? "Лучше для поискового намерения" : null,
      `Формат «${variant.format}» и угол «${variant.angle}»`,
      `Обещание: ${variant.readerPromise}`,
      `Открытие: ${variant.opening}`,
      `Аудитория: ${variant.audience}`,
      `Оценка длины: ${Math.round(lengthScore * 100)}/100`,
      `Причины: ${reasons.join("; ")}`,
    ].filter(Boolean).join(". ");
    return { id: variant.id, title: variant.title, recommendation, strengths: reasons };
  });
}

export function buildFactoryCostEstimate(input: {
  conceptCount: number;
  variantCount: number;
  realCalls: number;
}) {
  return {
    status: "UNKNOWN" as const,
    estimatedCalls: input.conceptCount + input.variantCount,
    estimatedTokens: null,
    estimatedCost: null,
    actualCostStatus: "UNKNOWN" as const,
    pricingStatus: "UNKNOWN" as const,
    realCalls: input.realCalls,
  };
}

export function markdownForVariant(input: {
  title: string;
  markdown: string;
  fixture?: boolean;
  internalNote?: string | null;
}) {
  const lines = input.markdown.split(/\r?\n/).filter((line) =>
    !/(model trace|fixture|status\s+\w+|variant-|id\s*[:=]|\babc\b)/iu.test(line),
  );
  const withoutOldTitle = lines.filter((line, index) => !(index === 0 && /^#\s/.test(line)));
  return [`# ${input.title}`, "", ...withoutOldTitle].join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
