"use server";

import { revalidatePath } from "next/cache";
import { recordAudit, recordStatusChange } from "@/lib/audit";
import { actionFail, actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { uniqueArticleSlug, uniqueTopicSlug } from "@/lib/slugs";
import { buildArticleDraft } from "@/lib/article-draft";
import { readKnowledgeBase } from "@/lib/knowledge-base";
import { estimateReadingTime } from "@/lib/markdown";
import { buildBriefDraft } from "@/lib/brief-draft";
import { evaluateBriefReadiness } from "@/lib/brief-readiness";
import { StaleStatusError, staleStatusMessage } from "@/lib/status-guard";
import { findTopicConflict } from "@/lib/topics";
import { initialTopicScoreValues } from "@/lib/topic-score";
import { canTransitionTopic, TOPIC_STATUS_META } from "@/lib/statuses";
import { topicSchema, topicResearchRequestSchema, topicScoreUpdateSchema, topicUpdateSchema } from "@/lib/validation";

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
      });
      return created;
    });

    revalidatePath("/topics");
    revalidatePath("/directions");
    revalidatePath("/");
    return actionOk(`Тема «${topic.title}» создана.`);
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

    const draft = buildBriefDraft({
      topic,
      direction: topic.direction,
      pain: topic.pain,
      need: topic.need,
      product: topic.product,
    });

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

    const readiness = evaluateBriefReadiness({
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

    const articleTitle = brief.h1 ?? topic.title;
    const knowledgeBase = await readKnowledgeBase(project.slug);
    const draft = buildArticleDraft({
      brief,
      expertAnswers: brief.expertAnswers,
      knowledgeBase,
    });
    const draftMarkdown = draft.markdown.replace(/^#\s+.*$/m, `# ${articleTitle}`);
    const readingTime = estimateReadingTime(draftMarkdown);
    const workflowJson = JSON.stringify({
      createdAt: new Date().toISOString(),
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
