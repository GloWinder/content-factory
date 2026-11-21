"use server";

import { readFile } from "node:fs/promises";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { recordAudit, recordStatusChange } from "@/lib/audit";
import { actionFail, actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { getCmsAdapter } from "@/lib/cms";
import { isPublishedUpdateConfirmed, isPublishConfirmed, publicationPublishPhrase, publicationUpdatePhrase } from "@/lib/cms/rules";
import { getCmsSettings } from "@/lib/cms/settings";
import { capturePublicationPreference } from "@/lib/preference-service";
import type { CmsPostInput } from "@/lib/cms/types";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { canTransitionArticle, canTransitionPublication } from "@/lib/statuses";
import { staleStatusMessage, StaleStatusError } from "@/lib/status-guard";
import { getPublicationReadiness, refreshPublicationReadiness } from "@/lib/readiness-service";
import {
  cmsPublishSchema,
  cmsReturnSchema,
  cmsScheduleSchema,
  cmsUpdateSchema,
  cmsUploadImageSchema,
  publicationSchema,
} from "@/lib/validation";

function jsonResponse(value: unknown): string {
  return JSON.stringify(value ?? null).slice(0, 20_000);
}

function postInput(article: {
  title: string;
  slug: string;
  markdown: string;
  excerpt: string | null;
}, status: CmsPostInput["status"], scheduledAt?: Date | null): CmsPostInput {
  return {
    title: article.title,
    slug: article.slug,
    content: article.markdown,
    excerpt: article.excerpt,
    status,
    scheduledAt: scheduledAt ?? null,
  };
}

function revalidatePublications(articleId?: string) {
  revalidatePath("/publications");
  revalidatePath("/jobs");
  if (articleId) revalidatePath(`/articles/${articleId}`);
  revalidatePath("/");
}

function stalePublicationStatus(
  publication: { status: string },
  expectedStatus: string | undefined,
): ActionState | null {
  if (!expectedStatus || publication.status === expectedStatus) return null;
  return actionFail(staleStatusMessage("публикации", expectedStatus, publication.status));
}

export async function createPublicationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("publication.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(publicationSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const settings = await getCmsSettings(project.id);

    const article = await prisma.article.findFirst({
      where: { id: parsed.data.articleId, projectId: project.id },
    });
    if (!article) return actionFail("Статья не найдена.");

    const existing = await prisma.publication.findFirst({
      where: { projectId: project.id, articleId: article.id, provider: settings.provider },
    });
    if (existing) return actionFail("Публикация для этой статьи уже существует.");

    const publication = await prisma.$transaction(async (tx) => {
      const created = await tx.publication.create({
        data: {
          projectId: project.id,
          articleId: article.id,
          provider: settings.provider,
          channel: "wordpress",
          mode: "draft",
          status: "draft",
          scheduledAt: parsed.data.scheduledAt ?? null,
          confirmationNote: parsed.data.note ?? "Создан локальный draft. CMS ещё не вызывалась.",
          testRunId: project.activeTestRunId ?? null,
        },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "publication",
        entityId: created.id,
        toStatus: "draft",
        note: "Создан локальный draft",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "publication.create",
        entityType: "publication",
        entityId: created.id,
        summary: `Создана локальная публикация статьи «${article.title}»`,
      });
      return created;
    });

    revalidatePublications(article.id);
    return actionOk(
      `Локальная публикация создана (${publication.provider}). Черновик в CMS ещё не создан.`,
    );
  });
}

export async function testCmsConnectionAction(
  _prev: ActionState,
  _formData: FormData,
): Promise<ActionState> {
  return runAction("cms.test", async () => {
    const project = await getDefaultProject();
    const context = await getCmsAdapter(project.id);
    if (!context.ok) return actionFail(context.error);
    const result = await context.adapter.testConnection();
    if (!result.ok) return actionFail(`Подключение не удалось: ${result.error}`);
    return actionOk(`Подключение работает: ${result.data.name} (${result.data.url}).`);
  });
}

export async function loadCmsTaxonomyAction(
  _prev: ActionState,
  _formData: FormData,
): Promise<ActionState> {
  return runAction("cms.taxonomy.load", async () => {
    const project = await getDefaultProject();
    const context = await getCmsAdapter(project.id);
    if (!context.ok) return actionFail(context.error);

    const [categories, tags] = await Promise.all([
      context.adapter.getCategories(),
      context.adapter.getTags(),
    ]);
    if (!categories.ok) return actionFail(`Категории: ${categories.error}`);
    if (!tags.ok) return actionFail(`Теги: ${tags.error}`);

    await prisma.$transaction(async (tx) => {
      for (const [kind, data, response] of [
        ["categories", categories.data, categories.response],
        ["tags", tags.data, tags.response],
      ] as const) {
        await tx.cmsCache.upsert({
          where: {
            projectId_provider_kind: {
              projectId: project.id,
              provider: context.adapter.provider,
              kind,
            },
          },
          create: {
            projectId: project.id,
            provider: context.adapter.provider,
            kind,
            payload: jsonResponse(data),
            fetchedAt: new Date(),
          },
          update: { payload: jsonResponse(data), fetchedAt: new Date() },
        });
        await recordAudit(tx, {
          projectId: project.id,
          action: "cms.taxonomy.load",
          entityType: "cmsCache",
          entityId: `${context.adapter.provider}:${kind}`,
          summary: `Получены ${kind}: ${Array.isArray(data) ? data.length : 0}`,
          details: { response: jsonResponse(response) },
        });
      }
    });

    revalidatePath("/publications");
    return actionOk(`Получено категорий: ${categories.data.length}, тегов: ${tags.data.length}.`);
  });
}

export async function createCmsDraftAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("cms.draft.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(cmsUpdateSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const context = await getCmsAdapter(project.id);
    if (!context.ok) return actionFail(context.error);

    const publication = await prisma.publication.findFirst({
      where: { id: parsed.data.publicationId, projectId: project.id },
      include: { article: true },
    });
    if (!publication) return actionFail("Публикация не найдена.");
    const staleDraft = stalePublicationStatus(publication, parsed.data.expectedStatus);
    if (staleDraft) return staleDraft;
    if (publication.externalId) return actionFail("Черновик CMS уже создан. Используйте «Обновить черновик».");
    if (publication.status === "published") {
      return actionFail("Локальная публикация уже отмечена как опубликованная.");
    }

    const input = postInput(publication.article, "draft");
    const existing = await context.adapter.findBySlug(publication.article.slug);
    if (!existing.ok) {
      return actionFail(`Не удалось проверить slug: ${existing.error}`);
    }
    if (existing.data) {
      await prisma.$transaction(async (tx) => {
        await tx.publication.update({
          where: { id: publication.id },
          data: {
            externalId: existing.data!.id,
            externalSlug: existing.data!.slug,
            externalUrl: existing.data!.link,
            previewUrl: existing.data!.previewUrl,
            remoteStatus: existing.data!.status,
            responseJson: jsonResponse(existing.response),
            lastCheckedAt: new Date(),
            status: existing.data!.status === "publish" ? "published" : "draft",
            publishedAt:
              existing.data!.status === "publish" ? publication.publishedAt ?? new Date() : null,
            confirmationNote: "Найдена существующая публикация по slug. Дубликат не создавался.",
          },
        });
        await recordAudit(tx, {
          projectId: project.id,
          action: "cms.draft.existing",
          entityType: "publication",
          entityId: publication.id,
          summary: `Найдена существующая публикация CMS по slug «${publication.article.slug}»`,
        });
      });
      revalidatePublications(publication.articleId);
      return actionOk(
        `По slug «${publication.article.slug}» уже есть публикация #${existing.data.id}. Дубликат не создан.`,
      );
    }

    const created = await context.adapter.createDraft(input);
    if (!created.ok) {
      const recovery = await context.adapter.findBySlug(publication.article.slug);
      if (recovery.ok && recovery.data) {
        await prisma.publication.update({
          where: { id: publication.id },
          data: {
            externalId: recovery.data.id,
            externalSlug: recovery.data.slug,
            externalUrl: recovery.data.link,
            previewUrl: recovery.data.previewUrl,
            remoteStatus: recovery.data.status,
            responseJson: jsonResponse(recovery.response),
            lastCheckedAt: new Date(),
            status: "draft",
            confirmationNote:
              "После сетевой ошибки найдена созданная публикация. Дубликат не создавался.",
          },
        });
        revalidatePublications(publication.articleId);
        return actionOk(
          `Сетевая ошибка при создании, но публикация #${recovery.data.id} найдена по slug. Дубликат не создан.`,
        );
      }
      await prisma.publication.update({
        where: { id: publication.id },
        data: {
          status: "failed",
          responseJson: jsonResponse(created.response ?? { error: created.error }),
          confirmationNote: `Ошибка создания черновика: ${created.error}`,
        },
      });
      revalidatePublications(publication.articleId);
      return actionFail(`Черновик не создан: ${created.error}`);
    }

    await prisma.$transaction(async (tx) => {
      await tx.publication.update({
        where: { id: publication.id },
        data: {
          externalId: created.data.id,
          externalSlug: created.data.slug,
          externalUrl: created.data.link,
          previewUrl: created.data.previewUrl,
          remoteStatus: created.data.status,
          responseJson: jsonResponse(created.response),
          lastCheckedAt: new Date(),
          status: "draft",
          mode: "draft",
          confirmationNote: "Черновик создан в CMS со статусом draft.",
        },
      });
      if (canTransitionArticle(publication.article.status, "cms-draft")) {
        await tx.article.update({
          where: { id: publication.articleId },
          data: { status: "cms-draft" },
        });
        await recordStatusChange(tx, {
          projectId: project.id,
          entityType: "article",
          entityId: publication.articleId,
          fromStatus: publication.article.status,
          toStatus: "cms-draft",
          note: "Создан черновик CMS",
        });
      }
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "publication",
        entityId: publication.id,
        fromStatus: publication.status,
        toStatus: "draft",
        note: "Создан черновик CMS",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "cms.draft.create",
        entityType: "publication",
        entityId: publication.id,
        summary: `Создан черновик CMS #${created.data.id}`,
        details: { response: jsonResponse(created.response) },
      });
    });

    revalidatePublications(publication.articleId);
    await refreshPublicationReadiness(publication.id, project.id);
    return actionOk(`Черновик создан: #${created.data.id}. Публикация не выполнялась.`);
  });
}

export async function updateCmsDraftAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("cms.draft.update", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(cmsUpdateSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const context = await getCmsAdapter(project.id);
    if (!context.ok) return actionFail(context.error);

    const publication = await prisma.publication.findFirst({
      where: { id: parsed.data.publicationId, projectId: project.id },
      include: { article: true },
    });
    if (!publication) return actionFail("Публикация не найдена.");
    const staleUpdate = stalePublicationStatus(publication, parsed.data.expectedStatus);
    if (staleUpdate) return staleUpdate;
    if (!publication.externalId) return actionFail("Сначала создайте черновик CMS.");

    const remote = await context.adapter.getStatus(publication.externalId);
    if (!remote.ok) return actionFail(`Статус CMS не получен: ${remote.error}`);
    if (remote.data.status === "publish") {
      const phrase = publicationUpdatePhrase(publication.article.slug);
      if (!isPublishedUpdateConfirmed(publication.article.slug, parsed.data.confirmation)) {
        return actionFail(
          `Публикация уже опубликована. Для замены введите точную фразу: ${phrase}`,
        );
      }
    }

    const status: CmsPostInput["status"] =
      remote.data.status === "publish"
        ? "publish"
        : remote.data.status === "future"
          ? "future"
          : "draft";
    const input = postInput(publication.article, status, publication.scheduledAt);
    const updated = await context.adapter.updateDraft(publication.externalId, input);
    if (!updated.ok) {
      await prisma.publication.update({
        where: { id: publication.id },
        data: {
          status: "failed",
          responseJson: jsonResponse(updated.response ?? { error: updated.error }),
          confirmationNote: `Ошибка обновления: ${updated.error}`,
        },
      });
      revalidatePublications(publication.articleId);
      return actionFail(`Черновик не обновлён: ${updated.error}`);
    }

    await prisma.publication.update({
      where: { id: publication.id },
      data: {
        externalSlug: updated.data.slug,
        externalUrl: updated.data.link,
        previewUrl: updated.data.previewUrl,
        remoteStatus: updated.data.status,
        responseJson: jsonResponse(updated.response),
        lastCheckedAt: new Date(),
        status: updated.data.status === "publish" ? "published" : publication.status,
        confirmationNote:
          updated.data.status === "publish"
            ? "Опубликованная запись обновлена после подтверждения."
            : "Черновик CMS обновлён.",
      },
    });

    revalidatePublications(publication.articleId);
    await refreshPublicationReadiness(publication.id, project.id);
    return actionOk(
      updated.data.status === "publish"
        ? "Опубликованная запись обновлена после подтверждения."
        : "Черновик CMS обновлён.",
    );
  });
}

export async function scheduleCmsPublicationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("cms.schedule", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(cmsScheduleSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    if (parsed.data.scheduledAt.getTime() <= Date.now()) {
      return actionFail("Дата публикации должна быть в будущем.");
    }
    const context = await getCmsAdapter(project.id);
    if (!context.ok) return actionFail(context.error);

    const publication = await prisma.publication.findFirst({
      where: { id: parsed.data.publicationId, projectId: project.id },
      include: { article: true },
    });
    if (!publication) return actionFail("Публикация не найдена.");
    const staleSchedule = stalePublicationStatus(publication, parsed.data.expectedStatus);
    if (staleSchedule) return staleSchedule;
    if (!publication.externalId) return actionFail("Сначала создайте черновик CMS.");
    if (publication.remoteStatus === "publish") {
      return actionFail("Опубликованную запись нельзя запланировать повторно.");
    }

    const readiness = await getPublicationReadiness(publication.id, project.id);
    if (!readiness?.readiness.ok) {
      return actionFail(
        `Публикация не готова: ${readiness?.readiness.missing.join("; ") ?? "readiness не рассчитан"}.`,
      );
    }
    if (readiness.environment === "PRODUCTION" && !readiness.readiness.productionReady) {
      return actionFail(
        `PRODUCTION: публикация не productionReady. ${readiness.readiness.missing.join("; ")}.`,
      );
    }

    const scheduled = await context.adapter.schedule(publication.externalId, parsed.data.scheduledAt);
    if (!scheduled.ok) return actionFail(`Планирование не выполнено: ${scheduled.error}`);

    await prisma.$transaction(async (tx) => {
      const updatedStatus = await tx.publication.updateMany({
        where: {
          id: publication.id,
          status: parsed.data.expectedStatus || publication.status,
        },
        data: {
          status: "scheduled",
          scheduledAt: parsed.data.scheduledAt,
          remoteStatus: scheduled.data.status,
          externalUrl: scheduled.data.link,
          previewUrl: scheduled.data.previewUrl,
          responseJson: jsonResponse(scheduled.response),
          lastCheckedAt: new Date(),
          mode: "publish",
          confirmationNote: parsed.data.note ?? "Публикация запланирована в CMS.",
        },
      });
      if (updatedStatus.count === 0) {
        throw new StaleStatusError(
          "публикации",
          parsed.data.expectedStatus || publication.status,
        );
      }
      if (canTransitionArticle(publication.article.status, "scheduled")) {
        await tx.article.update({
          where: { id: publication.articleId },
          data: { status: "scheduled" },
        });
        await recordStatusChange(tx, {
          projectId: project.id,
          entityType: "article",
          entityId: publication.articleId,
          fromStatus: publication.article.status,
          toStatus: "scheduled",
          note: "Публикация запланирована",
        });
      }
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "publication",
        entityId: publication.id,
        fromStatus: publication.status,
        toStatus: "scheduled",
        note: "Планирование CMS",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "cms.schedule",
        entityType: "publication",
        entityId: publication.id,
        summary: `Публикация #${publication.externalId} запланирована на ${parsed.data.scheduledAt.toISOString()}`,
      });
    });

    revalidatePublications(publication.articleId);
    await refreshPublicationReadiness(publication.id, project.id);
    return actionOk(`Публикация запланирована на ${parsed.data.scheduledAt.toLocaleString("ru-RU")}.`);
  });
}

export async function publishCmsPublicationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("cms.publish", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(cmsPublishSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const context = await getCmsAdapter(project.id);
    if (!context.ok) return actionFail(context.error);

    const publication = await prisma.publication.findFirst({
      where: { id: parsed.data.publicationId, projectId: project.id },
      include: { article: true },
    });
    if (!publication) return actionFail("Публикация не найдена.");
    const stalePublish = stalePublicationStatus(publication, parsed.data.expectedStatus);
    if (stalePublish) return stalePublish;
    if (!publication.externalId) return actionFail("Сначала создайте черновик CMS.");

    if (context.settings.publishConfirmationRequired) {
      const phrase = publicationPublishPhrase(publication.article.slug);
      if (!isPublishConfirmed(publication.article.slug, parsed.data.confirmation)) {
        return actionFail(`Публикация не выполнена. Введите точную фразу: ${phrase}`);
      }
    }
    if (publication.remoteStatus === "publish") {
      return actionOk("Запись уже опубликована. Повторный publish не выполнялся.");
    }

    const readiness = await getPublicationReadiness(publication.id, project.id);
    if (!readiness?.readiness.ok) {
      return actionFail(
        `Публикация не готова: ${readiness?.readiness.missing.join("; ") ?? "readiness не рассчитан"}.`,
      );
    }
    if (readiness.environment === "PRODUCTION" && !readiness.readiness.productionReady) {
      return actionFail(
        `PRODUCTION: публикация не productionReady. ${readiness.readiness.missing.join("; ")}.`,
      );
    }

    const status = await context.adapter.getStatus(publication.externalId);
    if (status.ok && status.data.status === "publish") {
      await prisma.publication.update({
        where: { id: publication.id },
        data: {
          status: "published",
          remoteStatus: "publish",
          publishedAt: publication.publishedAt ?? new Date(),
          responseJson: jsonResponse(status.response),
          lastCheckedAt: new Date(),
        },
      });
      await capturePublicationPreference({
        projectId: project.id,
        environment: project.environment,
        publicationId: publication.id,
        actorId: "local-user",
      }).catch(() => null);
      return actionOk("Запись уже опубликована в CMS. Повторный publish не выполнялся.");
    }

    const published = await context.adapter.publish(publication.externalId);
    if (!published.ok) {
      await prisma.publication.update({
        where: { id: publication.id },
        data: {
          status: "failed",
          responseJson: jsonResponse(published.response ?? { error: published.error }),
          confirmationNote: `Ошибка публикации: ${published.error}`,
        },
      });
      revalidatePublications(publication.articleId);
      return actionFail(`Публикация не выполнена: ${published.error}`);
    }

    await prisma.$transaction(async (tx) => {
      const updatedStatus = await tx.publication.updateMany({
        where: {
          id: publication.id,
          status: parsed.data.expectedStatus || publication.status,
        },
        data: {
          status: "published",
          remoteStatus: published.data.status,
          publishedAt: new Date(),
          externalUrl: published.data.link,
          previewUrl: null,
          responseJson: jsonResponse(published.response),
          lastCheckedAt: new Date(),
          confirmedAt: new Date(),
          confirmedBy: "local-user",
          confirmationNote: parsed.data.note ?? "Публикация подтверждена и выполнена.",
        },
      });
      if (updatedStatus.count === 0) {
        throw new StaleStatusError(
          "публикации",
          parsed.data.expectedStatus || publication.status,
        );
      }
      if (canTransitionArticle(publication.article.status, "published")) {
        await tx.article.update({
          where: { id: publication.articleId },
          data: { status: "published", publishedAt: new Date() },
        });
        await recordStatusChange(tx, {
          projectId: project.id,
          entityType: "article",
          entityId: publication.articleId,
          fromStatus: publication.article.status,
          toStatus: "published",
          note: "Опубликовано через CMS",
        });
      }
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "publication",
        entityId: publication.id,
        fromStatus: publication.status,
        toStatus: "published",
        note: "Публикация через CMS",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "cms.publish",
        entityType: "publication",
        entityId: publication.id,
        summary: `Опубликована запись #${publication.externalId}`,
        details: { response: jsonResponse(published.response) },
      });
    });

    await capturePublicationPreference({
      projectId: project.id,
      environment: project.environment,
      publicationId: publication.id,
      actorId: "local-user",
    }).catch(() => null);

    revalidatePublications(publication.articleId);
    await refreshPublicationReadiness(publication.id, project.id);
    return actionOk(`Публикация выполнена: ${published.data.link}`);
  });
}

export async function refreshPublicationStatusAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("cms.status.refresh", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(cmsUpdateSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const context = await getCmsAdapter(project.id);
    if (!context.ok) return actionFail(context.error);

    const publication = await prisma.publication.findFirst({
      where: { id: parsed.data.publicationId, projectId: project.id },
    });
    if (!publication) return actionFail("Публикация не найдена.");
    const staleRefresh = stalePublicationStatus(publication, parsed.data.expectedStatus);
    if (staleRefresh) return staleRefresh;
    if (!publication.externalId) return actionFail("Сначала создайте черновик CMS.");

    const status = await context.adapter.getStatus(publication.externalId);
    if (!status.ok) return actionFail(`Статус не получен: ${status.error}`);
    const preview = await context.adapter.getPreviewLink(publication.externalId);
    const mapped =
      status.data.status === "publish"
        ? "published"
        : status.data.status === "future"
          ? "scheduled"
          : status.data.status === "pending"
            ? "ready_to_publish"
            : "draft";

    await prisma.publication.update({
      where: { id: publication.id },
      data: {
        status: mapped,
        remoteStatus: status.data.status,
        externalSlug: status.data.slug,
        externalUrl: status.data.link,
        previewUrl: preview.ok ? preview.data : status.data.previewUrl,
        responseJson: jsonResponse(status.response),
        lastCheckedAt: new Date(),
        publishedAt:
          status.data.status === "publish" ? publication.publishedAt ?? new Date() : publication.publishedAt,
      },
    });

    revalidatePublications(publication.articleId);
    await refreshPublicationReadiness(publication.id, project.id);
    return actionOk(`Статус CMS: ${status.data.status}.`);
  });
}

export async function returnPublicationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("publication.return", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(cmsReturnSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const publication = await prisma.publication.findFirst({
      where: { id: parsed.data.publicationId, projectId: project.id },
      include: { article: true },
    });
    if (!publication) return actionFail("Публикация не найдена.");
    const staleReturn = stalePublicationStatus(publication, parsed.data.expectedStatus);
    if (staleReturn) return staleReturn;

    let remoteNote =
      publication.remoteStatus === "publish"
        ? "Опубликованная версия в CMS не изменена."
        : "";
    if (publication.externalId && publication.remoteStatus === "future") {
      const context = await getCmsAdapter(project.id);
      if (!context.ok) return actionFail(context.error);
      const unscheduled = await context.adapter.updateDraft(
        publication.externalId,
        postInput(publication.article, "draft"),
      );
      if (!unscheduled.ok) {
        return actionFail(
          `Не удалось снять запись с запланированной публикации: ${unscheduled.error}`,
        );
      }
      remoteNote = "Запись в CMS переведена из future в draft; удаления не было.";
    }

    await prisma.$transaction(async (tx) => {
      const updatedStatus = await tx.publication.updateMany({
        where: {
          id: publication.id,
          status: parsed.data.expectedStatus || publication.status,
        },
        data: {
          status: "draft",
          remoteStatus:
            publication.remoteStatus === "future" ? "draft" : publication.remoteStatus,
          confirmationNote: `Возврат на доработку: ${parsed.data.reason}${
            remoteNote ? `. ${remoteNote}` : ""
          }`,
        },
      });
      if (updatedStatus.count === 0) {
        throw new StaleStatusError(
          "публикации",
          parsed.data.expectedStatus || publication.status,
        );
      }
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "publication",
        entityId: publication.id,
        fromStatus: publication.status,
        toStatus: "draft",
        note: parsed.data.reason,
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "publication.return",
        entityType: "publication",
        entityId: publication.id,
        summary: "Публикация возвращена на доработку",
        details: { reason: parsed.data.reason, remoteStatus: publication.remoteStatus },
      });
    });

    revalidatePublications(publication.articleId);
    return actionOk(
      publication.remoteStatus === "publish"
        ? "Возвращено на доработку локально. Опубликованная версия в CMS не изменялась."
        : "Публикация возвращена на доработку.",
    );
  });
}

export async function uploadCmsImageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("cms.image.upload", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(cmsUploadImageSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const context = await getCmsAdapter(project.id);
    if (!context.ok) return actionFail(context.error);

    const publication = await prisma.publication.findFirst({
      where: { id: parsed.data.publicationId, projectId: project.id },
    });
    if (!publication) return actionFail("Публикация не найдена.");
    const staleUpload = stalePublicationStatus(publication, parsed.data.expectedStatus);
    if (staleUpload) return staleUpload;
    const image = await prisma.imageAsset.findFirst({
      where: {
        id: parsed.data.imageId,
        projectId: project.id,
        articleId: publication.articleId,
        status: "approved",
      },
    });
    if (!image) return actionFail("Утверждённое изображение статьи не найдено.");
    if (!image.filePath) return actionFail("У изображения нет файла.");

    const relative = image.filePath.replace(/^\//, "");
    const absolute = path.join(process.cwd(), "public", relative);
    let buffer: Buffer;
    try {
      buffer = await readFile(absolute);
    } catch {
      return actionFail(`Файл изображения не найден: public/${relative}`);
    }
    const extension = path.extname(relative).toLowerCase();
    if (![".png", ".jpg", ".jpeg", ".webp"].includes(extension)) {
      return actionFail("Поддерживаются PNG, JPEG и WebP.");
    }
    const mimeType =
      extension === ".png"
        ? "image/png"
        : extension === ".webp"
          ? "image/webp"
          : "image/jpeg";
    const uploaded = await context.adapter.uploadImage({
      buffer,
      fileName: path.basename(relative),
      mimeType,
      alt: image.alt,
      title: image.title,
      caption: image.caption,
    });
    if (!uploaded.ok) return actionFail(`Изображение не загружено: ${uploaded.error}`);

    await prisma.publication.update({
      where: { id: publication.id },
      data: {
        featuredMediaId: uploaded.data.id,
        responseJson: jsonResponse(uploaded.response),
        lastCheckedAt: new Date(),
        confirmationNote: `Изображение загружено в CMS: #${uploaded.data.id}`,
      },
    });

    revalidatePublications(publication.articleId);
    return actionOk(`Изображение загружено в CMS: #${uploaded.data.id}.`);
  });
}

export async function cancelPublicationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("publication.cancel", async () => {
    const project = await getDefaultProject();
    const publicationId = String(formData.get("publicationId") ?? "");
    const expectedStatus = String(formData.get("expectedStatus") ?? "");
    const publication = await prisma.publication.findFirst({
      where: { id: publicationId, projectId: project.id },
      include: { article: true },
    });
    if (!publication) return actionFail("Публикация не найдена.");
    const staleCancel = stalePublicationStatus(publication, expectedStatus || undefined);
    if (staleCancel) return staleCancel;
    if (publication.remoteStatus === "publish") {
      return actionFail("Опубликованную запись нельзя отменить локально. Материал в CMS не удаляется.");
    }
    if (!canTransitionPublication(publication.status, "cancelled")) {
      return actionFail("Эту публикацию нельзя отменить.");
    }

    let unscheduleNote = "В CMS ничего не удалялось.";
    if (publication.externalId && publication.remoteStatus === "future") {
      const context = await getCmsAdapter(project.id);
      if (!context.ok) return actionFail(context.error);
      const unscheduled = await context.adapter.updateDraft(
        publication.externalId,
        postInput(publication.article, "draft"),
      );
      if (!unscheduled.ok) {
        return actionFail(
          `Не удалось снять запись с запланированной публикации в CMS: ${unscheduled.error}`,
        );
      }
      unscheduleNote = "Запись в CMS переведена из future в draft; удаления не было.";
    }

    await prisma.$transaction(async (tx) => {
      const updatedStatus = await tx.publication.updateMany({
        where: { id: publication.id, status: expectedStatus || publication.status },
        data: {
          status: "cancelled",
          confirmationNote: `Локальная отмена. ${unscheduleNote}`,
        },
      });
      if (updatedStatus.count === 0) {
        throw new StaleStatusError("публикации", expectedStatus || publication.status);
      }
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "publication",
        entityId: publication.id,
        fromStatus: publication.status,
        toStatus: "cancelled",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "publication.cancel",
        entityType: "publication",
        entityId: publication.id,
        summary: "Публикация отменена локально; CMS не удалялась",
      });
    });

    revalidatePublications(publication.articleId);
    await refreshPublicationReadiness(publication.id, project.id);
    return actionOk("Публикация отменена локально. В CMS ничего не удалялось.");
  });
}
