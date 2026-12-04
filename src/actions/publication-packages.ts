"use server";

import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { recordAudit } from "@/lib/audit";
import { actionOk, actionFail, runAction, type ActionState } from "@/lib/action-result";

/**
 * Публикационный комплект: подготовка к публикации БЕЗ отправки.
 * Реальная публикация на MAX/TG/VK не выполняется в этой фазе.
 * Идемпотентность: @@unique([slotId, channel]) + проверка перед create.
 */
export async function preparePublicationPackageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("publicationPackage.prepare", async () => {
    const project = await getDefaultProject();
    const slotId = String(formData.get("slotId") ?? "") || null;
    const articleId = String(formData.get("articleId") ?? "");
    const channel = String(formData.get("channel") ?? "");
    if (!articleId) return actionFail("Укажите материал.");
    if (!channel) return actionFail("Укажите канал.");

    const article = await prisma.article.findFirst({
      where: { id: articleId, projectId: project.id },
    });
    if (!article) return actionFail("Материал не найден.");

    const latestVersion = await prisma.articleVersion.findFirst({
      where: { articleId: article.id },
      orderBy: { version: "desc" },
    });

    if (slotId) {
      const slot = await prisma.contentPlanSlot.findFirst({
        where: { id: slotId, projectId: project.id },
      });
      if (!slot) return actionFail("Место плана не найдено.");
    }

    const existing = await prisma.publicationPackage.findFirst({
      where: slotId
        ? { slotId, channel, projectId: project.id }
        : { articleId, channel, projectId: project.id, slotId: null },
    });
    if (existing) {
      return actionOk("Публикационный комплект уже существует — дубликат не создан.");
    }

    const channelVariant = await prisma.channelVariant.findFirst({
      where: { sourceArticleId: article.id, channel: { name: channel }, projectId: project.id },
    });

    const pkg = await prisma.publicationPackage.create({
      data: {
        projectId: project.id,
        slotId,
        articleId: article.id,
        articleVersionId: latestVersion?.id ?? null,
        channelVariantId: channelVariant?.id ?? null,
        channel,
        title: article.title,
        excerpt: article.excerpt ?? null,
        ctaText: channelVariant?.ctaText ?? null,
        imagesJson: JSON.stringify([]),
        altTextsJson: JSON.stringify([]),
        campaignMetadataJson: JSON.stringify({}),
        status: "DRAFT",
        approvalStatus: "PENDING",
        provenanceJson: JSON.stringify({
          sourceArticleId: article.id,
          sourceVersionId: latestVersion?.id ?? null,
          channelVariantId: channelVariant?.id ?? null,
          preparedBy: "publicationPackage.prepare",
          note: "Черновик комплекта; реальная отправка не выполняется.",
        }),
      },
    });

    await recordAudit(prisma, {
      projectId: project.id,
      action: "publicationPackage.prepare",
      entityType: "publicationPackage",
      entityId: pkg.id,
      summary: `Подготовлен публикационный комплект (черновик) для «${article.title}» → ${channel}`,
      details: { slotId, articleId: article.id, channel },
    });

    return actionOk("Публикационный комплект подготовлен (черновик). Отправка не выполняется.");
  });
}

export async function approvePublicationPackageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("publicationPackage.approve", async () => {
    const project = await getDefaultProject();
    const packageId = String(formData.get("packageId") ?? "");
    if (!packageId) return actionFail("Укажите комплект.");

    const pkg = await prisma.publicationPackage.findFirst({
      where: { id: packageId, projectId: project.id },
    });
    if (!pkg) return actionFail("Комплект не найден.");

    await prisma.publicationPackage.update({
      where: { id: pkg.id },
      data: {
        approvalStatus: "APPROVED",
        approvedBy: "local-user",
        approvedAt: new Date(),
      },
    });

    await recordAudit(prisma, {
      projectId: project.id,
      action: "publicationPackage.approve",
      entityType: "publicationPackage",
      entityId: pkg.id,
      summary: `Комплект для «${pkg.title}» (${pkg.channel}) утверждён пользователем`,
    });

    return actionOk("Комплект утверждён. Публикация не выполняется на этом этапе.");
  });
}
