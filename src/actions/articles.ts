"use server";

import { revalidatePath } from "next/cache";
import { recordAudit, recordStatusChange } from "@/lib/audit";
import { actionFail, actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { buildArticleDraft } from "@/lib/article-draft";
import { evaluateBriefReadiness } from "@/lib/brief-readiness";
import { StaleStatusError, staleStatusMessage } from "@/lib/status-guard";
import { refreshArticleReadiness } from "@/lib/readiness-service";
import { getCriticReadinessSnapshot } from "@/lib/content-critic-service";
import { supersedeCriticReportsForArticle } from "@/lib/content-critic-service";
import { readKnowledgeBase } from "@/lib/knowledge-base";
import { excerptFromMarkdown, estimateReadingTime } from "@/lib/markdown";
import { getDefaultProject } from "@/lib/project";
import { uniqueArticleSlug } from "@/lib/slugs";
import { ARTICLE_STATUS_META, canTransitionArticle } from "@/lib/statuses";
import { captureArticleDecision } from "@/lib/preference-service";
import { factoryVariantArticleCreationBlocker } from "@/lib/smart-content-factory";
import {
  articleApproveSchema,
  articleCommentResolveSchema,
  articleCommentSchema,
  articleCreateSchema,
  articleReturnSchema,
  articleSaveSchema,
  articleTransitionSchema,
} from "@/lib/validation";

export async function createArticleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(articleCreateSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    let prepared: {
      briefId: string;
      markdown: string;
      workflowJson: string;
      readingTime: number;
      seoTitle: string | null;
      seoDescription: string | null;
      excerpt: string | null;
    } | null = null;

    if (parsed.data.topicId) {
      const topic = await prisma.topic.findFirst({
        where: { id: parsed.data.topicId, projectId: project.id },
        include: {
          direction: { select: { status: true, name: true } },
          brief: { include: { expertAnswers: true } },
          pain: { include: { solutions: { select: { id: true } } } },
          need: true,
        },
      });
      if (!topic) return actionFail("Тема не найдена.");
      if (topic.direction && topic.direction.status !== "approved") {
        return actionFail(
          `Нельзя создать статью: направление «${topic.direction.name}» не утверждено.`,
        );
      }
      if (topic.status !== "approved" && topic.status !== "briefed") {
        return actionFail("Нельзя создать статью: тема не утверждена.");
      }
      if (!topic.brief) {
        return actionFail("Нельзя начать статью: сначала создайте ТЗ из темы.");
      }
      const factoryVariant = await prisma.factoryVariant.findFirst({
        where: { topicId: topic.id, projectId: project.id },
        select: { id: true },
      });
      if (factoryVariantArticleCreationBlocker({
        isFactoryVariant: Boolean(factoryVariant),
        briefApprovedAt: topic.brief.approvedAt,
        briefStatus: topic.brief.status,
      })) {
        return actionFail("Нельзя создать статью варианта: сначала вручную утвердите его ТЗ.");
      }
      const existingArticle = await prisma.article.findFirst({
        where: { projectId: project.id, topicId: topic.id },
        select: { id: true },
      });
      if (existingArticle) {
        return actionFail("По этой теме уже создана статья. Откройте её в разделе «Статьи».");
      }
      const readiness = evaluateBriefReadiness({
        allowMissingDirection: Boolean(factoryVariant),
        direction: topic.direction,
        topic,
        pain: topic.pain,
        need: topic.need,
        brief: topic.brief,
      });
      if (!readiness.ok) {
        await prisma.brief.update({
          where: { id: topic.brief.id },
          data: {
            status: "waiting-expert",
            readinessJson: JSON.stringify(readiness.checks),
            readyAt: null,
          },
        });
        revalidatePath(`/briefs/${topic.brief.id}`);
        revalidatePath(`/topics/${topic.id}`);
        return actionFail(
          `Статья не создана. ТЗ переведено в статус waiting-expert. Не хватает: ${readiness.missing.join("; ")}.`,
        );
      }

      const knowledgeBase = await readKnowledgeBase(project.slug);
      const draft = buildArticleDraft({
        brief: topic.brief,
        expertAnswers: topic.brief.expertAnswers,
        knowledgeBase,
      });
      const markdown = draft.markdown.replace(/^#\s+.*$/m, `# ${parsed.data.title}`);
      prepared = {
        briefId: topic.brief.id,
        markdown,
        workflowJson: JSON.stringify({
          createdAt: new Date().toISOString(),
          steps: draft.workflow,
          warnings: draft.warnings,
          sourceFiles: draft.sourceFiles,
        }),
        readingTime: estimateReadingTime(markdown),
        seoTitle: topic.brief.metaTitle,
        seoDescription: topic.brief.metaDescription,
        excerpt: topic.brief.metaDescription ?? topic.brief.expectedResult,
      };
    }
    if (parsed.data.briefId) {
      const brief = await prisma.brief.findFirst({
        where: { id: parsed.data.briefId, projectId: project.id },
        include: {
          expertAnswers: true,
          topic: {
            include: {
              direction: true,
              pain: { include: { solutions: { select: { id: true } } } },
              need: true,
            },
          },
        },
      });
      if (!brief) return actionFail("ТЗ не найдено.");
      const readiness = evaluateBriefReadiness({
        direction: brief.topic.direction,
        topic: brief.topic,
        pain: brief.topic.pain,
        need: brief.topic.need,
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
        revalidatePath(`/topics/${brief.topic.id}`);
        return actionFail(
          `Статья не создана. ТЗ переведено в статус waiting-expert. Не хватает: ${readiness.missing.join("; ")}.`,
        );
      }
    }
    if (parsed.data.channelId) {
      const channel = await prisma.channel.findFirst({
        where: { id: parsed.data.channelId, projectId: project.id },
      });
      if (!channel) return actionFail("Канал не найден.");
    }

    const slug = await uniqueArticleSlug(project.id, parsed.data.title);
    const article = await prisma.$transaction(async (tx) => {
      const created = await tx.article.create({
        data: {
          projectId: project.id,
          topicId: parsed.data.topicId ?? null,
          briefId: prepared?.briefId ?? parsed.data.briefId ?? null,
          channelId: parsed.data.channelId ?? null,
          title: parsed.data.title,
          slug,
          status: parsed.data.status,
          markdown: prepared?.markdown ?? "",
          excerpt: prepared?.excerpt ?? null,
          seoTitle: prepared?.seoTitle ?? null,
          seoDescription: prepared?.seoDescription ?? null,
          readingTime: prepared?.readingTime ?? null,
          workflowJson: prepared?.workflowJson ?? null,
          author: "Редакция",
          testRunId: project.activeTestRunId ?? null,
        },
      });
      await tx.articleVersion.create({
        data: {
          articleId: created.id,
          version: 1,
          title: created.title,
          markdown: created.markdown,
          status: created.status,
          changeNote: prepared ? "Первый черновик из утверждённого ТЗ" : "Создана статья",
        },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "article",
        entityId: created.id,
        toStatus: created.status,
        note: prepared ? "Первый черновик из утверждённого ТЗ" : "Создана статья",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "article.create",
        entityType: "article",
        entityId: created.id,
        summary: `Создана статья «${created.title}»`,
      });
      return created;
    });

    revalidatePath("/articles");
    revalidatePath("/");
    return actionOk(`Статья «${article.title}» создана.`);
  });
}

export async function saveArticleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.save", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(articleSaveSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const article = await prisma.article.findFirst({
      where: { id: parsed.data.articleId, projectId: project.id },
    });
    if (!article) return actionFail("Статья не найдена.");

    const excerpt = parsed.data.excerpt ?? excerptFromMarkdown(parsed.data.markdown);
    const readingTime = estimateReadingTime(parsed.data.markdown);

    const createdVersion = await prisma.$transaction(async (tx) => {
      const aggregate = await tx.articleVersion.aggregate({
        where: { articleId: article.id },
        _max: { version: true },
      });
      const nextVersion = (aggregate._max.version ?? 0) + 1;
      await tx.article.update({
        where: { id: article.id },
        data: {
          title: parsed.data.title,
          markdown: parsed.data.markdown,
          excerpt,
          seoTitle: parsed.data.seoTitle ?? null,
          seoDescription: parsed.data.seoDescription ?? null,
          author: parsed.data.author ?? null,
          editor: parsed.data.editor ?? null,
          readingTime,
        },
      });
      const version = await tx.articleVersion.create({
        data: {
          articleId: article.id,
          version: nextVersion,
          title: parsed.data.title,
          markdown: parsed.data.markdown,
          status: article.status,
          changeNote: parsed.data.changeNote ?? `Версия ${nextVersion}`,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "article.save",
        entityType: "article",
        entityId: article.id,
        summary: `Сохранена версия ${nextVersion} статьи «${parsed.data.title}»`,
        details: { readingTime },
      });
      return version;
    });
    await supersedeCriticReportsForArticle(article.id, project.id, createdVersion.id);

    revalidatePath("/articles");
    revalidatePath(`/articles/${article.id}`);
    revalidatePath("/");
    return actionOk("Статья сохранена. Создана новая версия.");
  });
}

export async function autosaveArticleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.autosave", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(articleSaveSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const article = await prisma.article.findFirst({
      where: { id: parsed.data.articleId, projectId: project.id },
      select: { id: true },
    });
    if (!article) return actionFail("Статья не найдена.");

    const excerpt = parsed.data.excerpt ?? excerptFromMarkdown(parsed.data.markdown);
    const readingTime = estimateReadingTime(parsed.data.markdown);
    await prisma.article.update({
      where: { id: article.id },
      data: {
        title: parsed.data.title,
        markdown: parsed.data.markdown,
        excerpt,
        seoTitle: parsed.data.seoTitle ?? null,
        seoDescription: parsed.data.seoDescription ?? null,
        author: parsed.data.author ?? null,
        editor: parsed.data.editor ?? null,
        readingTime,
        autosavedAt: new Date(),
      },
    });
    await prisma.contentCriticReport.updateMany({
      where: {
        articleId: article.id,
        projectId: project.id,
        status: { in: ["queued", "running", "waiting-user", "completed"] },
      },
      data: { status: "superseded" },
    });

    return actionOk("Автосохранено.");
  });
}

export async function addArticleCommentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.comment.add", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(articleCommentSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const article = await prisma.article.findFirst({
      where: { id: parsed.data.articleId, projectId: project.id },
      select: { id: true, title: true },
    });
    if (!article) return actionFail("Статья не найдена.");

    await prisma.$transaction(async (tx) => {
      const comment = await tx.articleComment.create({
        data: {
          projectId: project.id,
          articleId: article.id,
          author: parsed.data.author ?? "local-user",
          body: parsed.data.body,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "article.comment.add",
        entityType: "articleComment",
        entityId: comment.id,
        summary: `Комментарий к статье «${article.title}»`,
      });
    });

    revalidatePath(`/articles/${article.id}`);
    return actionOk("Комментарий добавлен.");
  });
}

export async function resolveArticleCommentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.comment.resolve", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(articleCommentResolveSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const comment = await prisma.articleComment.findFirst({
      where: { id: parsed.data.commentId, projectId: project.id },
      select: { id: true, articleId: true, status: true },
    });
    if (!comment) return actionFail("Комментарий не найден.");

    await prisma.articleComment.update({
      where: { id: comment.id },
      data: { status: "resolved", resolvedAt: new Date() },
    });
    revalidatePath(`/articles/${comment.articleId}`);
    return actionOk("Комментарий закрыт.");
  });
}

export async function approveArticleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.approve", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(articleApproveSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const article = await prisma.article.findFirst({
      where: { id: parsed.data.articleId, projectId: project.id },
      include: {
        brief: {
          include: {
            expertAnswers: true,
            topic: {
              include: {
                direction: true,
                pain: { include: { solutions: { select: { id: true } } } },
                need: true,
              },
            },
          },
        },
        comments: { where: { status: "open" }, select: { id: true } },
        versions: { select: { version: true }, orderBy: { version: "desc" }, take: 1 },
      },
    });
    if (!article) return actionFail("Статья не найдена.");
    if (article.status !== parsed.data.expectedStatus) {
      return actionFail(
        staleStatusMessage("статьи", parsed.data.expectedStatus, article.status),
      );
    }
    if (!["human-review", "images"].includes(article.status)) {
      return actionFail("Утвердить можно только статью на этапе человеческой редактуры или изображений.");
    }
    if (!article.brief) return actionFail("У статьи нет ТЗ.");
    const readiness = evaluateBriefReadiness({
      direction: article.brief.topic.direction,
      topic: article.brief.topic,
      pain: article.brief.topic.pain,
      need: article.brief.topic.need,
      brief: article.brief,
    });
    if (!readiness.ok) {
      return actionFail(`ТЗ не готово: ${readiness.missing.join("; ")}.`);
    }
    if (article.markdown.replace(/[#*_>`\s-]/g, "").length < 200) {
      return actionFail("Текст слишком короткий для утверждения.");
    }
    if (article.comments.length > 0) {
      return actionFail(`Есть открытые комментарии: ${article.comments.length}. Закройте их перед утверждением.`);
    }

    const critic = await getCriticReadinessSnapshot(article.id, project.id);
    if (project.environment === "PRODUCTION") {
      if (
        !critic.report ||
        critic.report.outdated ||
        critic.report.completeness !== "COMPLETE" ||
        critic.report.overallVerdict !== "PUBLISH" ||
        critic.report.openCritical > 0 ||
        critic.report.openHigh > 0 ||
        critic.report.acceptedWithoutNote > 0
      ) {
        return actionFail(
          "PRODUCTION: статья не проходит Critic Readiness. Нужен актуальный COMPLETE full-review с verdict PUBLISH, без открытых CRITICAL/HIGH и без принятых рисков без объяснения.",
        );
      }
    } else if (project.environment === "STAGING") {
      if (critic.report && critic.report.openCritical > 0) {
        return actionFail("STAGING: открытые CRITICAL findings блокируют утверждение.");
      }
    }

    const nextVersion = (article.versions[0]?.version ?? 0) + 1;
    await prisma.$transaction(async (tx) => {
      const updatedStatus = await tx.article.updateMany({
        where: { id: article.id, projectId: project.id, status: parsed.data.expectedStatus },
        data: { status: "approved" },
      });
      if (updatedStatus.count === 0) {
        throw new StaleStatusError("статьи", parsed.data.expectedStatus);
      }
      const updated = await tx.article.findUniqueOrThrow({ where: { id: article.id } });
      await tx.articleVersion.create({
        data: {
          articleId: article.id,
          version: nextVersion,
          title: updated.title,
          markdown: updated.markdown,
          status: "approved",
          changeNote: parsed.data.note ?? "Итоговая версия утверждена",
        },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "article",
        entityId: article.id,
        fromStatus: article.status,
        toStatus: "approved",
        note: parsed.data.note ?? "Статья утверждена",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "article.approve",
        entityType: "article",
        entityId: article.id,
        summary: `Статья «${article.title}» утверждена`,
      });
    });

    const approvedVersion = await prisma.articleVersion.findFirst({
      where: { articleId: article.id },
      orderBy: { version: "desc" },
      select: { id: true },
    });
    await captureArticleDecision({
      projectId: project.id,
      environment: project.environment,
      eventType: "ARTICLE_APPROVED",
      articleId: article.id,
      articleVersionId: approvedVersion?.id ?? null,
      actorId: "local-user",
      reason: parsed.data.note ?? null,
      metadata: { title: article.title },
    }).catch(() => null);

    revalidatePath("/articles");
    revalidatePath(`/articles/${article.id}`);
    revalidatePath("/");
    await refreshArticleReadiness(article.id, project.id);
    return actionOk("Статья утверждена. Создана итоговая версия.");
  });
}

export async function returnArticleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.return", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(articleReturnSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const article = await prisma.article.findFirst({
      where: { id: parsed.data.articleId, projectId: project.id },
      select: { id: true, title: true, status: true },
    });
    if (!article) return actionFail("Статья не найдена.");
    if (article.status !== parsed.data.expectedStatus) {
      return actionFail(
        staleStatusMessage("статьи", parsed.data.expectedStatus, article.status),
      );
    }
    if (["published", "archived"].includes(article.status)) {
      return actionFail("Опубликованную или архивную статью нельзя вернуть на доработку.");
    }

    await prisma.$transaction(async (tx) => {
      const updatedStatus = await tx.article.updateMany({
        where: { id: article.id, projectId: project.id, status: parsed.data.expectedStatus },
        data: { status: "draft" },
      });
      if (updatedStatus.count === 0) {
        throw new StaleStatusError("статьи", parsed.data.expectedStatus);
      }
      await tx.articleComment.create({
        data: {
          projectId: project.id,
          articleId: article.id,
          author: "editor",
          body: `Возврат на доработку: ${parsed.data.reason}`,
        },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "article",
        entityId: article.id,
        fromStatus: article.status,
        toStatus: "draft",
        note: parsed.data.reason,
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "article.return",
        entityType: "article",
        entityId: article.id,
        summary: `Статья «${article.title}» возвращена на доработку`,
        details: { reason: parsed.data.reason },
      });
    });

    const returnedVersion = await prisma.articleVersion.findFirst({
      where: { articleId: article.id },
      orderBy: { version: "desc" },
      select: { id: true },
    });
    await captureArticleDecision({
      projectId: project.id,
      environment: project.environment,
      eventType: "ARTICLE_RETURNED",
      articleId: article.id,
      articleVersionId: returnedVersion?.id ?? null,
      actorId: "local-user",
      reason: parsed.data.reason,
      metadata: { title: article.title },
    }).catch(() => null);

    revalidatePath("/articles");
    revalidatePath(`/articles/${article.id}`);
    revalidatePath("/");
    return actionOk("Статья возвращена на доработку. Причина добавлена в комментарии.");
  });
}

export async function transitionArticleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.transition", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(articleTransitionSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const article = await prisma.article.findFirst({
      where: { id: parsed.data.articleId, projectId: project.id },
    });
    if (!article) return actionFail("Статья не найдена.");
    if (article.status !== parsed.data.expectedStatus) {
      return actionFail(
        staleStatusMessage("статьи", parsed.data.expectedStatus, article.status),
      );
    }
    if (!canTransitionArticle(article.status, parsed.data.toStatus)) {
      return actionFail(
        `Переход «${ARTICLE_STATUS_META[article.status as keyof typeof ARTICLE_STATUS_META]?.label ?? article.status} → ${parsed.data.toStatus}» не разрешён.`,
      );
    }

    await prisma.$transaction(async (tx) => {
      const updatedStatus = await tx.article.updateMany({
        where: { id: article.id, projectId: project.id, status: parsed.data.expectedStatus },
        data: {
          status: parsed.data.toStatus,
          publishedAt: parsed.data.toStatus === "published" ? new Date() : article.publishedAt,
        },
      });
      if (updatedStatus.count === 0) {
        throw new StaleStatusError("статьи", parsed.data.expectedStatus);
      }
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "article",
        entityId: article.id,
        fromStatus: article.status,
        toStatus: parsed.data.toStatus,
        note: parsed.data.note ?? null,
      });

      // При переходе в CMS-черновик публикация создаётся только в режиме draft.
      if (parsed.data.toStatus === "cms-draft") {
        const existingDraft = await tx.publication.findFirst({
          where: { articleId: article.id, status: "draft", mode: "draft" },
        });
        if (!existingDraft) {
          await tx.publication.create({
            data: {
              projectId: project.id,
              articleId: article.id,
              channel: "cms",
              mode: "draft",
              status: "draft",
              confirmationNote: "Создано автоматически при переходе в cms-draft. Публикация не выполнялась.",
              testRunId: project.activeTestRunId ?? null,
            },
          });
          await recordAudit(tx, {
            projectId: project.id,
            action: "publication.createDraft",
            entityType: "publication",
            entityId: article.id,
            summary: `Создан CMS-draft для статьи «${article.title}»`,
          });
        }
      }

      await recordAudit(tx, {
        projectId: project.id,
        action: "article.transition",
        entityType: "article",
        entityId: article.id,
        summary: `Статья «${article.title}»: ${article.status} → ${parsed.data.toStatus}`,
        details: { note: parsed.data.note ?? null },
      });
    });

    revalidatePath("/articles");
    revalidatePath(`/articles/${article.id}`);
    revalidatePath("/publications");
    revalidatePath("/");
    await refreshArticleReadiness(article.id, project.id);
    const label = ARTICLE_STATUS_META[parsed.data.toStatus].label;
    return actionOk(`Статус статьи изменён на «${label}».`);
  });
}

export async function restoreArticleVersionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("article.version.restore", async () => {
    const project = await getDefaultProject();
    const versionId = String(formData.get("versionId") ?? "");
    const version = await prisma.articleVersion.findFirst({
      where: { id: versionId, article: { projectId: project.id } },
      include: { article: true },
    });
    if (!version) return actionFail("Версия не найдена.");
    if (["published", "archived"].includes(version.article.status)) {
      return actionFail("Опубликованную или архивную статью нельзя откатывать.");
    }

    await prisma.$transaction(async (tx) => {
      const aggregate = await tx.articleVersion.aggregate({
        where: { articleId: version.articleId },
        _max: { version: true },
      });
      const nextVersion = (aggregate._max.version ?? 0) + 1;
      await tx.article.update({
        where: { id: version.articleId },
        data: {
          title: version.title,
          markdown: version.markdown,
          excerpt: excerptFromMarkdown(version.markdown),
          readingTime: estimateReadingTime(version.markdown),
        },
      });
      await tx.articleVersion.create({
        data: {
          articleId: version.articleId,
          version: nextVersion,
          title: version.title,
          markdown: version.markdown,
          status: version.article.status,
          changeNote: `Восстановлено из версии v${version.version}`,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "article.version.restore",
        entityType: "article",
        entityId: version.articleId,
        summary: `Статья «${version.article.title}» откачена к версии v${version.version} (создана v${nextVersion})`,
        details: { sourceVersion: version.version, newVersion: nextVersion },
      });
    });

    revalidatePath(`/articles/${version.articleId}`);
    revalidatePath("/articles");
    revalidatePath("/content/workspace");
    revalidatePath("/");
    return actionOk(`Восстановлена версия v${version.version} статьи «${version.title}».`);
  });
}
