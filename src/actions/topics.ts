"use server";

import { revalidatePath } from "next/cache";
import { recordAudit, recordStatusChange } from "@/lib/audit";
import { actionFail, actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { uniqueArticleSlug, uniqueTopicSlug } from "@/lib/slugs";
import { buildArticleDraft } from "@/lib/article-draft";
import { buildResearchDecisionContext, renderResearchDecisionContext, resolveCurrentResearch } from "@/lib/research-decision-context";
import {
  buildRiskAcceptance,
  evaluateTopicResearchFit,
  formatDeviationWarnings,
} from "@/lib/deviation-warning";
import { readKnowledgeBase } from "@/lib/knowledge-base";
import { estimateReadingTime } from "@/lib/markdown";
import { buildBriefDraft } from "@/lib/brief-draft";
import { evaluateBriefReadiness } from "@/lib/brief-readiness";
import { StaleStatusError, staleStatusMessage } from "@/lib/status-guard";
import { findTopicConflict } from "@/lib/topics";
import { initialTopicScoreValues } from "@/lib/topic-score";
import { mapScores } from "@/lib/topic-discovery";
import {
  applyConceptBriefSnapshot,
  factoryVariantArticleCreationBlocker,
  factoryVariantStatusAfterArticleCreation,
} from "@/lib/smart-content-factory";
import { canTransitionTopic, TOPIC_STATUS_META } from "@/lib/statuses";
import { normalizeModelEnvironment } from "@/lib/model-routing-service";
import { normalizeGenerationMode, runModelBackedGeneration } from "@/lib/model-backed/generation-service";
import { MODEL_BACKED_TASK_TYPES } from "@/lib/model-backed/prompt-registry";
import { toArticleDraft } from "@/lib/model-backed/factory-adapters";
import {
  topicFindByKeywordsSchema,
  topicSchema,
  topicResearchRequestSchema,
  topicScoreUpdateSchema,
  topicUpdateSchema,
} from "@/lib/validation";
import {
  discoverTopicCandidates,
  findSemanticDuplicateTopic,
  type TopicCandidate,
} from "@/lib/topic-discovery";

export async function createTopicAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("topic.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(topicSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    if (parsed.data.directionId) {
      const direction = await prisma.direction.findFirst({
        where: { id: parsed.data.directionId, projectId: project.id },
      });
      if (!direction) return actionFail("Направление не найдено.");
      if (direction.status !== "approved") {
        return actionFail("Создавать темы можно только по утверждённому направлению.");
      }
    }
    if (parsed.data.channelId) {
      const channel = await prisma.channel.findFirst({
        where: { id: parsed.data.channelId, projectId: project.id },
      });
      if (!channel) return actionFail("Канал не найден.");
    }
    if (parsed.data.keywordClusterId) {
      const cluster = await prisma.keywordCluster.findFirst({
        where: { id: parsed.data.keywordClusterId, projectId: project.id },
      });
      if (!cluster) return actionFail("Кластер не найден.");
    }
    if (parsed.data.painId) {
      const pain = await prisma.painPoint.findFirst({
        where: { id: parsed.data.painId, projectId: project.id },
      });
      if (!pain) return actionFail("Боль не найдена.");
    }
    if (parsed.data.needId) {
      const need = await prisma.audienceNeed.findFirst({
        where: { id: parsed.data.needId, projectId: project.id },
      });
      if (!need) return actionFail("Потребность не найдена.");
    }
    if (parsed.data.productId) {
      const product = await prisma.product.findFirst({
        where: { id: parsed.data.productId, projectId: project.id },
      });
      if (!product) return actionFail("Продукт не найден.");
    }

    const conflict = await findTopicConflict(project.id, parsed.data.targetQuery);
    if (conflict) {
      return actionFail(
        `Каннибализация: запрос «${parsed.data.targetQuery}» уже занят темой «${conflict.title}».`,
      );
    }

    // Предупреждение вместо запрета: ручная тема без связи с исследованием
    // не блокируется. Оцениваем соответствие Research Decision Context.
    // При предупреждениях причина принятия риска обязательна: без неё тема
    // с отклонением не создаётся (автоматической причины больше нет).
    const resolvedResearch = await resolveCurrentResearch({ projectId: project.id });
    const topicContext = await buildResearchDecisionContext({
      projectId: project.id,
      researchRunId: resolvedResearch.researchRunId,
      comprehensiveResearchId: resolvedResearch.comprehensiveResearchId,
    });
    const topicFit = evaluateTopicResearchFit({
      title: parsed.data.title,
      angle: parsed.data.angle ?? null,
      targetQuery: parsed.data.targetQuery ?? null,
      context: topicContext,
    });
    const riskReason = parsed.data.riskReason?.trim() ?? "";
    if (topicFit.warnings.length > 0 && !riskReason) {
      // Первая фаза двухфазного flow: показываем предупреждение полностью
      // (основания, последствия, варианты) и требуем причину принятия риска.
      return actionFail(
        `Действие не выполнено: предупреждение требует причины принятия риска.\n${formatDeviationWarnings(
          topicFit.warnings,
          topicContext,
        )}`,
        { riskReason: ["Опишите причину принятия риска или выберите вариант выше."] },
      );
    }
    const riskAcceptance =
      topicFit.warnings.length > 0
        ? buildRiskAcceptance({
            reason: riskReason,
            warnings: topicFit.warnings,
            context: topicContext,
          })
        : null;

    const initialScores = initialTopicScoreValues({
      frequency: parsed.data.frequency,
      hasProduct: Boolean(parsed.data.productId),
      hasPain: Boolean(parsed.data.painId),
      hasNeed: Boolean(parsed.data.needId),
      hasExpertise: Boolean(parsed.data.expertInfo),
      hasCompetitorWeakness: Boolean(parsed.data.competitorSolutions),
      hasGap: Boolean(parsed.data.gap),
      commercialIntent: ["commercial", "transactional"].includes(parsed.data.intent ?? ""),
      hasAngle: Boolean(parsed.data.angle),
    });

    const slug = await uniqueTopicSlug(project.id, parsed.data.title);
    const topic = await prisma.$transaction(async (tx) => {
      const created = await tx.topic.create({
        data: {
          projectId: project.id,
          directionId: parsed.data.directionId ?? null,
          channelId: parsed.data.channelId ?? null,
          keywordClusterId: parsed.data.keywordClusterId ?? null,
          painId: parsed.data.painId ?? null,
          needId: parsed.data.needId ?? null,
          productId: parsed.data.productId ?? null,
          title: parsed.data.title,
          slug,
          angle: parsed.data.angle ?? null,
          targetQuery: parsed.data.targetQuery ?? null,
          additionalQueries: parsed.data.additionalQueries ?? null,
          frequency: parsed.data.frequency ?? null,
          dynamics: parsed.data.dynamics ?? null,
          region: parsed.data.region ?? null,
          segment: parsed.data.segment ?? null,
          competitorSolutions: parsed.data.competitorSolutions ?? null,
          gap: parsed.data.gap ?? null,
          format: parsed.data.format,
          expertInfo: parsed.data.expertInfo ?? null,
          complexity: parsed.data.complexity,
          cannibalizationNote: parsed.data.cannibalizationNote ?? null,
          existingMaterialNote: parsed.data.existingMaterialNote ?? null,
          serpSummary: parsed.data.serpSummary ?? null,
          intent: parsed.data.intent ?? null,
          scoreDemand: initialScores.demand,
          scorePain: initialScores.pain,
          scoreNeed: initialScores.need,
          scoreProduct: initialScores.product,
          scoreExpertise: initialScores.expertise,
          scoreCompetitorWeakness: initialScores.competitorWeakness,
          scoreGap: initialScores.gap,
          scoreCommercial: initialScores.commercial,
          scoreUniqueness: initialScores.uniqueness,
          priority: parsed.data.priority,
          status: parsed.data.status,
          testRunId: project.activeTestRunId ?? null,
        },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "topic",
        entityId: created.id,
        toStatus: created.status,
        note: "Создана тема",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "topic.create",
        entityType: "topic",
        entityId: created.id,
        summary: `Создана тема «${created.title}» (${parsed.data.format})`,
        details: {
          researchFit: {
            verdict: topicFit.verdict,
            warnings: topicFit.warnings.map((warning) => warning.code),
          },
          riskAcceptance,
        },
      });
      return created;
    });

    revalidatePath("/topics");
    revalidatePath("/directions");
    revalidatePath("/");
    const warningText = formatDeviationWarnings(
      topicFit.warnings,
      topicContext,
    );
    return actionOk(
      `Тема «${topic.title}» создана.${warningText ? `\n${warningText}` : ""}`,
    );
  });
}

export async function updateTopicAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("topic.update", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(topicUpdateSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const topic = await prisma.topic.findFirst({
      where: { id: parsed.data.topicId, projectId: project.id },
    });
    if (!topic) return actionFail("Тема не найдена.");

    if (parsed.data.directionId) {
      const direction = await prisma.direction.findFirst({
        where: { id: parsed.data.directionId, projectId: project.id },
      });
      if (!direction) return actionFail("Направление не найдено.");
      if (direction.status !== "approved" && direction.id !== topic.directionId) {
        return actionFail("Тема не может быть привязана к неутверждённому направлению.");
      }
    }
    if (parsed.data.channelId) {
      const channel = await prisma.channel.findFirst({
        where: { id: parsed.data.channelId, projectId: project.id },
      });
      if (!channel) return actionFail("Канал не найден.");
    }
    if (parsed.data.keywordClusterId) {
      const cluster = await prisma.keywordCluster.findFirst({
        where: { id: parsed.data.keywordClusterId, projectId: project.id },
      });
      if (!cluster) return actionFail("Кластер не найден.");
    }
    if (parsed.data.painId) {
      const pain = await prisma.painPoint.findFirst({
        where: { id: parsed.data.painId, projectId: project.id },
      });
      if (!pain) return actionFail("Боль не найдена.");
    }
    if (parsed.data.needId) {
      const need = await prisma.audienceNeed.findFirst({
        where: { id: parsed.data.needId, projectId: project.id },
      });
      if (!need) return actionFail("Потребность не найдена.");
    }
    if (parsed.data.productId) {
      const product = await prisma.product.findFirst({
        where: { id: parsed.data.productId, projectId: project.id },
      });
      if (!product) return actionFail("Продукт не найден.");
    }

    const conflict = await findTopicConflict(
      project.id,
      parsed.data.targetQuery,
      topic.id,
    );
    if (conflict) {
      return actionFail(
        `Каннибализация: запрос «${parsed.data.targetQuery}» уже занят темой «${conflict.title}».`,
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.topic.update({
        where: { id: topic.id },
        data: {
          directionId: parsed.data.directionId ?? null,
          channelId: parsed.data.channelId ?? null,
          keywordClusterId: parsed.data.keywordClusterId ?? null,
          painId: parsed.data.painId ?? null,
          needId: parsed.data.needId ?? null,
          productId: parsed.data.productId ?? null,
          title: parsed.data.title,
          angle: parsed.data.angle ?? null,
          targetQuery: parsed.data.targetQuery ?? null,
          additionalQueries: parsed.data.additionalQueries ?? null,
          frequency: parsed.data.frequency ?? null,
          dynamics: parsed.data.dynamics ?? null,
          region: parsed.data.region ?? null,
          segment: parsed.data.segment ?? null,
          competitorSolutions: parsed.data.competitorSolutions ?? null,
          gap: parsed.data.gap ?? null,
          format: parsed.data.format,
          expertInfo: parsed.data.expertInfo ?? null,
          complexity: parsed.data.complexity,
          cannibalizationNote: parsed.data.cannibalizationNote ?? null,
          existingMaterialNote: parsed.data.existingMaterialNote ?? null,
          serpSummary: parsed.data.serpSummary ?? null,
          intent: parsed.data.intent ?? null,
          priority: parsed.data.priority,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "topic.update",
        entityType: "topic",
        entityId: topic.id,
        summary: `Обновлена тема «${parsed.data.title}»`,
      });
    });

    revalidatePath("/topics");
    revalidatePath(`/topics/${topic.id}`);
    revalidatePath("/content/workspace");
    revalidatePath("/");
    return actionOk("Тема обновлена.");
  });
}

export async function updateTopicScoreAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("topic.score.update", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(topicScoreUpdateSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const topic = await prisma.topic.findFirst({
      where: { id: parsed.data.topicId, projectId: project.id },
      select: { id: true, title: true },
    });
    if (!topic) return actionFail("Тема не найдена.");

    await prisma.$transaction(async (tx) => {
      await tx.topic.update({
        where: { id: topic.id },
        data: {
          scoreDemand: parsed.data.scoreDemand,
          scorePain: parsed.data.scorePain,
          scoreNeed: parsed.data.scoreNeed,
          scoreProduct: parsed.data.scoreProduct,
          scoreExpertise: parsed.data.scoreExpertise,
          scoreCompetitorWeakness: parsed.data.scoreCompetitorWeakness,
          scoreGap: parsed.data.scoreGap,
          scoreCommercial: parsed.data.scoreCommercial,
          scoreUniqueness: parsed.data.scoreUniqueness,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "topic.score.update",
        entityType: "topic",
        entityId: topic.id,
        summary: `Обновлена внутренняя оценка темы «${topic.title}»`,
        details: { ...parsed.data },
      });
    });

    revalidatePath("/topics");
    revalidatePath(`/topics/${topic.id}`);
    revalidatePath("/");
    return actionOk("Оценка темы обновлена.");
  });
}

export async function transitionTopicAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("topic.transition", async () => {
    const project = await getDefaultProject();
    const topicId = String(formData.get("topicId") ?? "");
    const toStatus = String(formData.get("toStatus") ?? "");
    const expectedStatus = String(formData.get("expectedStatus") ?? "");
    const note = String(formData.get("note") ?? "").trim() || null;

    const topic = await prisma.topic.findFirst({ where: { id: topicId, projectId: project.id } });
    if (!topic) return actionFail("Тема не найдена.");
    if (expectedStatus && topic.status !== expectedStatus) {
      return actionFail(staleStatusMessage("темы", expectedStatus, topic.status));
    }
    if (!canTransitionTopic(topic.status, toStatus)) {
      return actionFail("Этот переход статуса темы не разрешён.");
    }

    await prisma.$transaction(async (tx) => {
      const updatedStatus = await tx.topic.updateMany({
        where: {
          id: topic.id,
          projectId: project.id,
          ...(expectedStatus ? { status: expectedStatus } : {}),
        },
        data: { status: toStatus },
      });
      if (updatedStatus.count === 0) {
        throw new StaleStatusError("темы", expectedStatus || topic.status);
      }
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "topic",
        entityId: topic.id,
        fromStatus: topic.status,
        toStatus,
        note,
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "topic.transition",
        entityType: "topic",
        entityId: topic.id,
        summary: `Тема «${topic.title}»: ${topic.status} → ${toStatus}`,
      });
    });

    revalidatePath("/topics");
    revalidatePath(`/topics/${topic.id}`);
    revalidatePath("/");
    const label = TOPIC_STATUS_META[toStatus as keyof typeof TOPIC_STATUS_META]?.label ?? toStatus;
    return actionOk(`Статус темы изменён на «${label}».`);
  });
}

export async function createBriefAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("brief.create", async () => {
    const project = await getDefaultProject();
    const topicId = String(formData.get("topicId") ?? "");
    const topic = await prisma.topic.findFirst({
      where: { id: topicId, projectId: project.id },
      include: {
        brief: true,
        direction: true,
        pain: {
          include: {
            solutions: { include: { competitor: { select: { name: true } } } },
          },
        },
        need: true,
        product: { select: { name: true } },
      },
    });
    if (!topic) return actionFail("Тема не найдена.");
    if (topic.brief) return actionFail("У темы уже есть ТЗ.");
    if (!topic.direction || topic.direction.status !== "approved") {
      return actionFail("ТЗ создаётся только из утверждённого направления.");
    }
    if (topic.status !== "approved") {
      return actionFail("ТЗ создаётся только из утверждённой темы.");
    }

    const linkConditions = [
      ...(topic.directionId ? [{ directionId: topic.directionId }] : []),
      ...(topic.painId ? [{ painId: topic.painId }] : []),
    ];
    const relatedTopics =
      linkConditions.length > 0
        ? await prisma.topic.findMany({
            where: {
              projectId: project.id,
              id: { not: topic.id },
              status: { not: "archived" },
              OR: linkConditions,
            },
            select: {
              id: true,
              title: true,
              articles: { select: { id: true, title: true }, take: 1 },
            },
            orderBy: { updatedAt: "desc" },
            take: 5,
          })
        : [];
    const internalLinks = relatedTopics.length
      ? relatedTopics
          .map((related) => {
            const article = related.articles[0];
            return article
              ? `«${related.title}» — /topics/${related.id}; статья: /articles/${article.id}`
              : `«${related.title}» — /topics/${related.id}`;
          })
          .join("\n")
      : "TODO: добавить внутренние ссылки после проверки соседних материалов.";

    let draft = buildBriefDraft({
      topic,
      direction: topic.direction,
      pain: topic.pain,
      need: topic.need,
      product: topic.product,
    });

    const factoryVariant = await prisma.factoryVariant.findFirst({ where: { topicId: topic.id, projectId: project.id } });
    if (factoryVariant) {
      const snapshot = JSON.parse(factoryVariant.briefSnapshot) as Parameters<typeof applyConceptBriefSnapshot>[1];
      draft = applyConceptBriefSnapshot(draft, snapshot);
    }

    const result = await prisma.$transaction(async (tx) => {
      const brief = await tx.brief.create({
        data: {
          projectId: project.id,
          topicId: topic.id,
          ...draft,
          internalLinks,
          status: "draft",
          testRunId: project.activeTestRunId ?? null,
          expertAnswers: {
            create: draft.expertQuestions
              .split("\n")
              .map((question) => question.trim())
              .filter(Boolean)
              .map((question) => ({ question, required: true, status: "pending" })),
          },
        },
        include: { expertAnswers: true },
      });

      const readiness = evaluateBriefReadiness({
        direction: topic.direction,
        topic,
        pain: topic.pain,
        need: topic.need,
        brief: {
          expertQuestions: brief.expertQuestions,
          expertAnswers: brief.expertAnswers,
        },
      });

      await tx.brief.update({
        where: { id: brief.id },
        data: {
          status: readiness.status,
          readinessJson: JSON.stringify(readiness.checks),
          readyAt: readiness.ok ? new Date() : null,
        },
      });

      if (factoryVariant) {
        await tx.factoryVariant.update({ where: { id: factoryVariant.id }, data: { briefId: brief.id, status: "BRIEF_APPROVAL_REQUIRED" } });
      }

      if (canTransitionTopic(topic.status, "briefed")) {
        await tx.topic.update({ where: { id: topic.id }, data: { status: "briefed" } });
        await recordStatusChange(tx, {
          projectId: project.id,
          entityType: "topic",
          entityId: topic.id,
          fromStatus: topic.status,
          toStatus: "briefed",
          note: "Создано ТЗ",
        });
      }
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "brief",
        entityId: brief.id,
        toStatus: readiness.status,
        note: "Создано ТЗ",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "brief.create",
        entityType: "brief",
        entityId: brief.id,
        summary: `Создано ТЗ для темы «${topic.title}»: ${readiness.status}`,
        details: { missing: readiness.missing },
      });

      return { brief, readiness };
    });

    revalidatePath("/topics");
    revalidatePath(`/topics/${topic.id}`);
    revalidatePath(`/briefs/${result.brief.id}`);
    revalidatePath("/articles");
    if (result.readiness.ok) {
      return actionOk("ТЗ создано и готово к написанию статьи.");
    }
    return actionOk(
      `ТЗ создано. Статус: «Ждёт эксперта». Не хватает: ${result.readiness.missing.join("; ")}.`,
    );
  });
}

export async function requestTopicResearchAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("topic.research.request", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(topicResearchRequestSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const topic = await prisma.topic.findFirst({
      where: { id: parsed.data.topicId, projectId: project.id },
      include: {
        direction: { select: { status: true, name: true } },
        pain: { select: { title: true, searchIntent: true } },
        need: { select: { title: true } },
      },
    });
    if (!topic) return actionFail("Тема не найдена.");
    if (topic.direction && topic.direction.status !== "approved") {
      return actionFail("Исследовать можно только темы утверждённого направления.");
    }

    const job = await prisma.$transaction(async (tx) => {
      const created = await tx.job.create({
        data: {
          projectId: project.id,
          type: "research.topic",
          status: "queued",
          title: `Исследование темы: ${topic.title}`,
          testRunId: project.activeTestRunId ?? null,
          payload: JSON.stringify({
            topicId: topic.id,
            title: topic.title,
            targetQuery: topic.targetQuery,
            additionalQueries: topic.additionalQueries,
            direction: topic.direction?.name ?? null,
            pain: topic.pain?.title ?? null,
            need: topic.need?.title ?? null,
            steps: [
              "Собрать запросы Wordstat и очистить мусор",
              "Определить интент и смысловые кластеры",
              "Сопоставить кластер с болью и потребностью",
              "Изучить выдачу и материалы конкурентов",
              "Найти недостатки и незакрытые вопросы",
              "Проверить существующие материалы и каннибализацию",
              "Предложить формат и уникальный угол",
            ],
            importEndpoint: `/api/topics/${topic.id}/research`,
          }),
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "topic.research.request",
        entityType: "topic",
        entityId: topic.id,
        summary: `Тема «${topic.title}» отправлена на исследование`,
      });
      return created;
    });

    revalidatePath(`/topics/${topic.id}`);
    revalidatePath("/content/workspace");
    return actionOk(`Задание на исследование создано: ${job.id}.`);
  });
}

export async function createArticleFromTopicAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.createFromTopic", async () => {
    const project = await getDefaultProject();
    const topicId = String(formData.get("topicId") ?? "");
    const topic = await prisma.topic.findFirst({
      where: { id: topicId, projectId: project.id },
      include: {
        brief: { include: { expertAnswers: true } },
        articles: { select: { id: true } },
        direction: { select: { status: true, name: true } },
        pain: {
          include: { solutions: { select: { id: true } } },
        },
        need: true,
      },
    });
    if (!topic) return actionFail("Тема не найдена.");
    if (topic.direction && topic.direction.status !== "approved") {
      return actionFail(
        `Нельзя создать статью: направление «${topic.direction.name}» не утверждено.`,
      );
    }
    if (topic.articles.length > 0) {
      return actionFail("По этой теме уже создана статья. Откройте её в разделе «Статьи».");
    }
    if (topic.status !== "approved" && topic.status !== "briefed") {
      return actionFail("Нельзя создать статью: тема не утверждена.");
    }
    if (!topic.brief) {
      return actionFail("Нельзя начать статью: сначала создайте ТЗ из темы.");
    }
    const brief = topic.brief;
    const factoryVariant = await prisma.factoryVariant.findFirst({
      where: { topicId: topic.id, projectId: project.id },
      select: {
        id: true,
        factoryRunId: true,
        modelGenerationJson: true,
        factoryRun: { select: { generationMode: true } },
      },
    });
    const variantBlocker = factoryVariantArticleCreationBlocker({
      isFactoryVariant: Boolean(factoryVariant),
      briefApprovedAt: topic.brief.approvedAt,
      briefStatus: topic.brief.status,
    });
    if (variantBlocker === "BRIEF_APPROVAL_REQUIRED") {
      return actionFail("Нельзя создать статью варианта: сначала вручную утвердите его ТЗ.");
    }

    const readiness = evaluateBriefReadiness({
      allowMissingDirection: Boolean(factoryVariant),
      direction: topic.direction,
      topic,
      pain: topic.pain,
      need: topic.need,
      brief,
    });
    if (!readiness.ok) {
      await prisma.brief.update({
        where: { id: brief.id },
        data: {
          status: "waiting-expert",
          readinessJson: JSON.stringify(readiness.checks),
          readyAt: null,
        },
      });
      revalidatePath(`/briefs/${brief.id}`);
      revalidatePath(`/topics/${topic.id}`);
      return actionFail(
        `Статья не создана. ТЗ переведено в статус waiting-expert. Не хватает: ${readiness.missing.join("; ")}.`,
      );
    }
    await prisma.brief.update({
      where: { id: brief.id },
      data: {
        status: "ready",
        readinessJson: JSON.stringify(readiness.checks),
        readyAt: brief.readyAt ?? new Date(),
      },
    });

    // Research Decision Context: компактный контекст исследования с provenance.
    // Передаётся в генерацию черновика, чтобы статья опиралась на подтверждённые
    // боли, потребности, вопросы и пробелы, а не на весь raw research.
    const resolvedForDraft = await resolveCurrentResearch({ projectId: project.id });
    const researchContext = await buildResearchDecisionContext({
      projectId: project.id,
      researchRunId: resolvedForDraft.researchRunId,
      comprehensiveResearchId: resolvedForDraft.comprehensiveResearchId,
    });
    const researchContextMarkdown = renderResearchDecisionContext(researchContext);

    const articleTitle = brief.h1 ?? topic.title;
    const mode = normalizeGenerationMode(factoryVariant?.factoryRun?.generationMode);
    let draft = null as ReturnType<typeof buildArticleDraft> | null;
    let articleMeta: unknown = null;
    if (mode === "MODEL_BACKED" && factoryVariant) {
      const generated = await runModelBackedGeneration({
        projectId: project.id,
        environment: normalizeModelEnvironment(project.environment),
        taskType: MODEL_BACKED_TASK_TYPES.FACTORY_ARTICLE,
        variables: {
          title: articleTitle,
          topic: topic.title,
          audience: brief.targetAudience ?? "",
          pain: brief.segment ?? "",
          need: brief.expectedResult ?? "",
          outline: brief.outline ?? "",
          requiredSources: brief.requiredSources ?? "",
          forbiddenClaims: brief.forbiddenClaims ?? "",
          channel: topic.channelId ?? "",
          researchContext: researchContextMarkdown,
        },
        factoryRunId: factoryVariant.factoryRunId,
        factoryVariantId: factoryVariant.id,
        testRunId: project.activeTestRunId,
        operationId: `${factoryVariant.id}:article`,
      });
      if (!generated.ok) {
        return actionFail(`MODEL_BACKED статья не создана: ${generated.meta.error ?? generated.meta.status}`);
      }
      draft = toArticleDraft(generated.data, articleTitle);
      articleMeta = generated.meta;
    }
    if (!draft) {
      const knowledgeBase = await readKnowledgeBase(project.slug);
      draft = buildArticleDraft({
        brief,
        expertAnswers: brief.expertAnswers,
        knowledgeBase,
        researchContext: researchContextMarkdown,
      });
    }
    const draftMarkdown = draft.markdown.replace(/^#\s+.*$/m, `# ${articleTitle}`);
    const readingTime = estimateReadingTime(draftMarkdown);
    const workflowJson = JSON.stringify({
      createdAt: new Date().toISOString(),
      generationMode: mode,
      steps: draft.workflow,
      warnings: draft.warnings,
      sourceFiles: draft.sourceFiles,
    });
    const slug = await uniqueArticleSlug(project.id, articleTitle);
    const article = await prisma.$transaction(async (tx) => {
      const created = await tx.article.create({
        data: {
          projectId: project.id,
          topicId: topic.id,
          briefId: brief.id,
          factoryVariantId: factoryVariant?.id ?? null,
          channelId: topic.channelId,
          title: articleTitle,
          slug,
          status: "draft",
          excerpt: brief.metaDescription ?? brief.expectedResult ?? topic.angle,
          markdown: draftMarkdown,
          seoTitle: brief.metaTitle,
          seoDescription: brief.metaDescription,
          readingTime,
          workflowJson,
          author: "Редакция",
          testRunId: project.activeTestRunId ?? null,
        },
      });
      await tx.articleVersion.create({
        data: {
          articleId: created.id,
          version: 1,
          title: created.title,
          markdown: draftMarkdown,
          status: created.status,
          changeNote: "Первый черновик из утверждённого ТЗ",
        },
      });
      if (factoryVariant) {
        await tx.factoryVariant.update({
          where: { id: factoryVariant.id },
          data: {
            status: factoryVariantStatusAfterArticleCreation(),
            ...(mode === "MODEL_BACKED" && articleMeta ? { modelGenerationJson: JSON.stringify({ stage: "ARTICLE", ...(articleMeta as object) }) } : {}),
          },
        });
      }
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "article",
        entityId: created.id,
        toStatus: created.status,
        note: "Статья создана из темы",
      });
      if (canTransitionTopic(topic.status, "in_progress")) {
        await tx.topic.update({ where: { id: topic.id }, data: { status: "in_progress" } });
        await recordStatusChange(tx, {
          projectId: project.id,
          entityType: "topic",
          entityId: topic.id,
          fromStatus: topic.status,
          toStatus: "in_progress",
          note: "Создана статья",
        });
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "article.createFromTopic",
        entityType: "article",
        entityId: created.id,
        summary: `Создан первый черновик статьи «${created.title}» из утверждённого ТЗ`,
        details: { warnings: draft.warnings, sourceFiles: draft.sourceFiles },
      });
      return created;
    });

    revalidatePath("/articles");
    revalidatePath("/topics");
    revalidatePath(`/topics/${topic.id}`);
    revalidatePath(`/articles/${article.id}`);
    revalidatePath("/");
    return actionOk(
      `Статья «${article.title}» создана в статусе draft. Проверок с замечаниями: ${draft.warnings.length}.`,
    );
  });
}

/**
 * «Найти ещё темы»: батч новых кандидатов из реальных данных проекта.
 * Не перезаписывает существующие темы; точные дубли пропускает,
 * семантические помечает как POSSIBLE_DUPLICATE. Не делает model call,
 * не делает network call.
 */
export async function findMoreTopicsAction(
  _prev: ActionState,
  _formData: FormData,
): Promise<ActionState> {
  return runAction("topic.findMore", async () => {
    const project = await getDefaultProject();
    const candidates = await discoverTopicCandidates(project.id);
    if (candidates.length === 0) {
      return actionFail(
        "Не нашлось данных для новых тем: добавьте направления, ниши, боли, потребности, продукты, конкурентов или кластеры.",
      );
    }

    const parentBatchId = `batch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    let created = 0;
    let exactDup = 0;
    let possibleDup = 0;

    await prisma.$transaction(async (tx) => {
      for (const candidate of candidates) {
        const dup = await findSemanticDuplicateTopic(project.id, candidate.title);
        if (dup?.kind === "exact") {
          exactDup += 1;
          continue;
        }
        const isPossibleDup = dup?.kind === "possible";
        if (isPossibleDup) possibleDup += 1;

        const slug = await uniqueTopicSlug(project.id, candidate.title);

        await tx.topic.create({
          data: {
            projectId: project.id,
            directionId: candidate.directionId,

            keywordClusterId: candidate.keywordClusterId,
            painId: candidate.painId,
            needId: candidate.needId,
            productId: candidate.productId,
            title: candidate.title,
            slug,
            angle: candidate.angle,
            targetQuery: candidate.targetQuery,
            additionalQueries: candidate.additionalQueries,
            frequency: candidate.frequency,
            region: candidate.region,
            segment: candidate.segment,
            intent: candidate.intent,
            competitorSolutions: candidate.competitorSolutions,
            gap: candidate.gap,
            format: candidate.format,
            expertInfo: candidate.expertInfo,
            complexity: candidate.complexity,
            scoreDemand: candidate.scoreDemand,
            scorePain: candidate.scorePain,
            scoreNeed: candidate.scoreNeed,
            scoreProduct: candidate.scoreProduct,
            scoreExpertise: candidate.scoreExpertise,
            scoreCompetitorWeakness: candidate.scoreCompetitorWeakness,
            scoreGap: candidate.scoreGap,
            scoreCommercial: candidate.scoreCommercial,
            scoreUniqueness: candidate.scoreUniqueness,
            priority: candidate.priority,
            status: "idea",
            testRunId: project.activeTestRunId ?? null,
          },
        });
        created += 1;
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "topic.findMore",
        entityType: "topic",
        summary: `Батч «Найти ещё темы»: создано тем ${created}, точных дублей ${exactDup}, возможных дублей ${possibleDup}`,
        details: { batchId: parentBatchId },
      });
    });

    revalidatePath("/topics");
    revalidatePath("/directions");
    revalidatePath("/content/workspace");
    revalidatePath("/");
    return actionOk(
      `Найдено тем: ${created}. Точные дубли пропущены: ${exactDup}. Возможные дубли: ${possibleDup} (проверьте и объедините).`,
    );
  });
}

/**
 * «Найти темы по ключевым словам»: мультиполя ввода.
 * Для каждого ключевого слова ищем реальное подтверждение в данных проекта,
 * иначе создаём гипотезу модели (MODEL_HYPOTHESIS, спрос не придумываем).
 */
export async function findTopicsByKeywordsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("topic.findByKeywords", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(topicFindByKeywordsSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const keywords = parsed.data.keywords
      .split(/[\n,;]+/)
      .map((item) => item.replace(/^[-*•\d.\s]+/, "").trim())
      .filter(Boolean);
    if (keywords.length === 0) {
      return actionFail("Укажите хотя бы одно ключевое слово.");
    }
    if (keywords.length > 30) {
      return actionFail("За один раз — не более 30 ключевых слов.");
    }

    const excluded = parsed.data.excludedKeywords
      ? parsed.data.excludedKeywords
          .split(/[\n,;]+/)
          .map((item) => item.replace(/^[-*•\d.\s]+/, "").trim())
          .filter(Boolean)
      : [];

    const lowered = keywords.map((keyword) => keyword.toLowerCase());
    const excludedLowered = excluded.map((keyword) => keyword.toLowerCase());

    const [
      directions,
      niches,
      pains,
      needs,
      products,
      competitors,
      clusters,
    ] = await Promise.all([
      prisma.direction.findMany({
        where: { projectId: project.id, status: "approved" },
        select: {
          id: true,
          name: true,
          description: true,
          targetSegment: true,
          targetAudience: true,
          mainPainId: true,
          mainNeedId: true,
          productId: true,
          nicheId: true,
          expertise: true,
          assumptions: true,
          priority: true,
        },
        take: 50,
      }),
      prisma.niche.findMany({
        where: { projectId: project.id, status: { not: "ARCHIVED" } },
        select: { id: true, name: true, description: true, audience: true },
        take: 50,
      }),
      prisma.painPoint.findMany({
        where: { projectId: project.id, excluded: false, mergedIntoId: null },
        select: { id: true, title: true, description: true, segment: true },
        take: 50,
      }),
      prisma.audienceNeed.findMany({
        where: { projectId: project.id },
        select: { id: true, title: true, description: true, priority: true },
        take: 50,
      }),
      prisma.product.findMany({
        where: { projectId: project.id },
        select: { id: true, name: true, description: true },
        take: 50,
      }),
      prisma.competitor.findMany({
        where: { projectId: project.id },
        select: { id: true, name: true, description: true },
        take: 50,
      }),
      prisma.keywordCluster.findMany({
        where: { projectId: project.id },
        select: { id: true, name: true, description: true, intent: true },
        take: 50,
      }),
    ]);

    const matchText = (text: string | null | undefined): boolean => {
      if (!text) return false;
      const lower = text.toLowerCase();
      if (excludedLowered.some((ex) => lower.includes(ex))) return false;
      return lowered.some((kw) => lower.includes(kw));
    };

    const candidates: Array<Omit<TopicCandidate, "slug">> = [];

    for (const direction of directions) {
      if (
        !matchText(
          `${direction.name} ${direction.description ?? ""} ${direction.assumptions ?? ""}`,
        )
      ) {
        continue;
      }
      const hasProduct = Boolean(direction.productId);
      const hasPain = Boolean(direction.mainPainId);
      const hasNeed = Boolean(direction.mainNeedId);
      const hasExpertise = Boolean(direction.expertise);
      const hasCompetitorWeakness = false;
      const hasGap = Boolean(direction.assumptions);
      const scores = initialTopicScoreValues({
        frequency: null,
        hasProduct,
        hasPain,
        hasNeed,
        hasExpertise,
        hasCompetitorWeakness,
        hasGap,
        commercialIntent: false,
        hasAngle: Boolean(direction.description),
      });

      candidates.push({
        title: `Тема из направления "${direction.name}"`,
        angle: direction.description ?? null,
        directionId: direction.id,
        keywordClusterId: null,
        painId: direction.mainPainId ?? null,
        needId: direction.mainNeedId ?? null,
        productId: direction.productId ?? null,
        targetQuery: null,
        additionalQueries: null,
        frequency: null,
        region: null,
        segment: direction.targetSegment ?? direction.targetAudience ?? null,
        intent: null,
        competitorSolutions: null,
        gap: direction.assumptions ?? null,
        format: "article",
        expertInfo: direction.expertise ?? null,
        complexity: 3,
        ...mapScores(scores),
        priority: direction.priority ?? 3,
        source: lowered.some(
          (kw) => direction.name.toLowerCase().includes(kw),
        )
          ? "WORDSTAT"
          : "MODEL_HYPOTHESIS",
        demandEvidence: null,
        serpEvidence: null,
        competitorEvidence: null,
        gapEvidence: direction.assumptions ?? null,
        explanation:
          "Тема сформулирована из утверждённого направления по ключевому слову. Спрос отдельно не оценивался.",
      });
    }

    for (const niche of niches) {
      if (!matchText(`${niche.name} ${niche.description ?? ""}`)) continue;
      const scores = initialTopicScoreValues({
        frequency: null,
        hasProduct: false,
        hasPain: false,
        hasNeed: false,
        hasExpertise: false,
        hasCompetitorWeakness: false,
        hasGap: false,
        commercialIntent: false,
        hasAngle: false,
      });

      candidates.push({
        title: `Тема по нише "${niche.name}"`,
        angle: null,
        directionId: null,
        keywordClusterId: null,
        painId: null,
        needId: null,
        productId: null,
        targetQuery: null,
        additionalQueries: null,
        frequency: null,
        region: null,
        segment: niche.audience ?? null,
        intent: null,
        competitorSolutions: null,
        gap: null,
        format: "article",
        expertInfo: null,
        complexity: 3,
        ...mapScores(scores),
        priority: 3,
        source: lowered.some((kw) => niche.name.toLowerCase().includes(kw))
          ? "WORDSTAT"
          : "MODEL_HYPOTHESIS",
        demandEvidence: null,
        serpEvidence: null,
        competitorEvidence: null,
        gapEvidence: null,
        explanation:
          "Тема сформулирована из ниши по ключевому слову. Спрос отдельно не оценивался.",
      });
    }

    for (const pain of pains) {
      if (!matchText(`${pain.title} ${pain.description ?? ""}`)) continue;
      const scores = initialTopicScoreValues({
        frequency: null,
        hasProduct: false,
        hasPain: true,
        hasNeed: false,
        hasExpertise: false,
        hasCompetitorWeakness: false,
        hasGap: false,
        commercialIntent: false,
        hasAngle: false,
      });

      candidates.push({
        title: `Тема по боли "${pain.title}"`,
        angle: pain.description ?? null,
        directionId: null,
        keywordClusterId: null,
        painId: pain.id,
        needId: null,
        productId: null,
        targetQuery: null,
        additionalQueries: null,
        frequency: null,
        region: null,
        segment: pain.segment ?? null,
        intent: null,
        competitorSolutions: null,
        gap: null,
        format: "article",
        expertInfo: null,
        complexity: 3,
        ...mapScores(scores),
        priority: 3,
        source: lowered.some((kw) => pain.title.toLowerCase().includes(kw))
          ? "WORDSTAT"
          : "MODEL_HYPOTHESIS",
        demandEvidence: null,
        serpEvidence: null,
        competitorEvidence: null,
        gapEvidence: null,
        explanation:
          "Тема сформулирована из боли по ключевому слову. Спрос отдельно не оценивался.",
      });
    }

    for (const need of needs) {
      if (!matchText(`${need.title} ${need.description ?? ""}`)) continue;
      const scores = initialTopicScoreValues({
        frequency: null,
        hasProduct: false,
        hasPain: false,
        hasNeed: true,
        hasExpertise: false,
        hasCompetitorWeakness: false,
        hasGap: false,
        commercialIntent: false,
        hasAngle: false,
      });

      candidates.push({
        title: `Тема по потребности "${need.title}"`,
        angle: need.description ?? null,
        directionId: null,
        keywordClusterId: null,
        painId: null,
        needId: need.id,
        productId: null,
        targetQuery: null,
        additionalQueries: null,
        frequency: null,
        region: null,
        segment: null,
        intent: null,
        competitorSolutions: null,
        gap: null,
        format: "article",
        expertInfo: null,
        complexity: 3,
        ...mapScores(scores),
        priority: need.priority ?? 3,
        source: lowered.some((kw) => need.title.toLowerCase().includes(kw))
          ? "WORDSTAT"
          : "MODEL_HYPOTHESIS",
        demandEvidence: null,
        serpEvidence: null,
        competitorEvidence: null,
        gapEvidence: null,
        explanation:
          "Тема сформулирована из потребности по ключевому слову. Спрос отдельно не оценивался.",
      });
    }

    for (const product of products) {
      if (!matchText(`${product.name} ${product.description ?? ""}`)) continue;
      const scores = initialTopicScoreValues({
        frequency: null,
        hasProduct: true,
        hasPain: false,
        hasNeed: false,
        hasExpertise: false,
        hasCompetitorWeakness: false,
        hasGap: false,
        commercialIntent: true,
        hasAngle: false,
      });

      candidates.push({
        title: `Тема по продукту "${product.name}"`,
        angle: product.description ?? null,
        directionId: null,
        keywordClusterId: null,
        painId: null,
        needId: null,
        productId: product.id,
        targetQuery: null,
        additionalQueries: null,
        frequency: null,
        region: null,
        segment: null,
        intent: null,
        competitorSolutions: null,
        gap: null,
        format: "article",
        expertInfo: null,
        complexity: 3,
        ...mapScores(scores),
        priority: 3,
        source: lowered.some((kw) => product.name.toLowerCase().includes(kw))
          ? "WORDSTAT"
          : "MODEL_HYPOTHESIS",
        demandEvidence: null,
        serpEvidence: null,
        competitorEvidence: null,
        gapEvidence: null,
        explanation:
          "Тема привязана к продукту по ключевому слову. Спрос не оценивался.",
      });
    }

    for (const competitor of competitors) {
      if (
        !matchText(`${competitor.name} ${competitor.description ?? ""}`)
      ) {
        continue;
      }
      const scores = initialTopicScoreValues({
        frequency: null,
        hasProduct: false,
        hasPain: false,
        hasNeed: false,
        hasExpertise: false,
        hasCompetitorWeakness: true,
        hasGap: false,
        commercialIntent: true,
        hasAngle: false,
      });

      candidates.push({
        title: `Тема по конкуренту "${competitor.name}"`,
        angle: competitor.description ?? null,
        directionId: null,
        keywordClusterId: null,
        painId: null,
        needId: null,
        productId: null,
        targetQuery: null,
        additionalQueries: null,
        frequency: null,
        region: null,
        segment: null,
        intent: null,
        competitorSolutions: null,
        gap: null,
        format: "article",
        expertInfo: null,
        complexity: 3,
        ...mapScores(scores),
        priority: 3,
        source: lowered.some(
          (kw) => competitor.name.toLowerCase().includes(kw),
        )
          ? "WORDSTAT"
          : "MODEL_HYPOTHESIS",
        demandEvidence: null,
        serpEvidence: null,
        competitorEvidence: null,
        gapEvidence: null,
        explanation:
          "Тема из поля конкурента по ключевому слову. Спрос не оценивался.",
      });
    }

    for (const cluster of clusters) {
      if (!matchText(`${cluster.name} ${cluster.description ?? ""}`)) continue;
      const scores = initialTopicScoreValues({
        frequency: null,
        hasProduct: false,
        hasPain: false,
        hasNeed: false,
        hasExpertise: Boolean(cluster.intent),
        hasCompetitorWeakness: false,
        hasGap: false,
        commercialIntent: false,
        hasAngle: Boolean(cluster.description),
      });

      candidates.push({
        title: `Тема по кластеру "${cluster.name}"`,
        angle: cluster.description ?? null,
        directionId: null,
        keywordClusterId: cluster.id,
        painId: null,
        needId: null,
        productId: null,
        targetQuery: null,
        additionalQueries: null,
        frequency: null,
        region: null,
        segment: null,
        intent: cluster.intent ?? null,
        competitorSolutions: null,
        gap: null,
        format: "article",
        expertInfo: null,
        complexity: 3,
        ...mapScores(scores),
        priority: 3,
        source: lowered.some((kw) => cluster.name.toLowerCase().includes(kw))
          ? "WORDSTAT"
          : "MODEL_HYPOTHESIS",
        demandEvidence: null,
        serpEvidence: null,
        competitorEvidence: null,
        gapEvidence: null,
        explanation:
          "Тема сформулирована из кластера по ключевому слову. Спрос отдельно не оценивался.",
      });
    }

    const limited = candidates.slice(0, parsed.data.resultLimit);
    let created = 0;
    let exactDup = 0;
    let possibleDup = 0;

    await prisma.$transaction(async (tx) => {
      for (const candidate of limited) {
        const dup = await findSemanticDuplicateTopic(project.id, candidate.title);
        if (dup?.kind === "exact") {
          exactDup += 1;
          continue;
        }
        const isPossibleDup = dup?.kind === "possible";
        if (isPossibleDup) possibleDup += 1;

        const slug = await uniqueTopicSlug(project.id, candidate.title);

        await tx.topic.create({
          data: {
            projectId: project.id,
            directionId: candidate.directionId,

            keywordClusterId: candidate.keywordClusterId,
            painId: candidate.painId,
            needId: candidate.needId,
            productId: candidate.productId,
            title: candidate.title,
            slug,
            angle: candidate.angle,
            targetQuery: candidate.targetQuery,
            additionalQueries: candidate.additionalQueries,
            frequency: candidate.frequency,
            region: candidate.region,
            segment: candidate.segment,
            intent: candidate.intent,
            competitorSolutions: candidate.competitorSolutions,
            gap: candidate.gap,
            format: candidate.format,
            expertInfo: candidate.expertInfo,
            complexity: candidate.complexity,
            scoreDemand: candidate.scoreDemand,
            scorePain: candidate.scorePain,
            scoreNeed: candidate.scoreNeed,
            scoreProduct: candidate.scoreProduct,
            scoreExpertise: candidate.scoreExpertise,
            scoreCompetitorWeakness: candidate.scoreCompetitorWeakness,
            scoreGap: candidate.scoreGap,
            scoreCommercial: candidate.scoreCommercial,
            scoreUniqueness: candidate.scoreUniqueness,
            priority: candidate.priority,
            status: "idea",
            testRunId: project.activeTestRunId ?? null,
          },
        });
        created += 1;
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "topic.findByKeywords",
        entityType: "topic",
        summary: `Поиск тем по ключевым словам: создано тем ${created}, точных дублей ${exactDup}, возможных дублей ${possibleDup}`,
        details: { keywords: lowered, limit: parsed.data.resultLimit },
      });
    });

    revalidatePath("/topics");
    revalidatePath("/directions");
    revalidatePath("/content/workspace");
    revalidatePath("/");
    return actionOk(
      `По ключевым словам создано тем: ${created}. Точные дубли пропущены: ${exactDup}. Возможные дубли: ${possibleDup}. Спрос указан только там, где подтверждён данными.`,
    );
  });
}
