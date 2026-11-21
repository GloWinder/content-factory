"use server";

import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ImageAsset } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import { actionFail, actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { StaleStatusError, staleStatusMessage } from "@/lib/status-guard";
import { refreshArticleReadiness } from "@/lib/readiness-service";
import { evaluateImageProductionReady } from "@/lib/readiness";
import { planArticleImages } from "@/lib/image-director";
import { getImageProviderSettings, imageApiKey, type ImageProviderSettings } from "@/lib/image-settings";
import { IMAGE_PROHIBITIONS } from "@/lib/image-types";
import { logger } from "@/lib/logger";
import { getDefaultProject } from "@/lib/project";
import {
  imageFindSchema,
  imageIdSchema,
  imagePlanSchema,
  imagePromptSchema,
  imageSchema,
  imageScreenshotSchema,
} from "@/lib/validation";

const IMAGE_TRANSITIONS: Record<string, readonly string[]> = {
  planned: ["prompt_ready", "search_requested", "rejected"],
  prompt_ready: ["search_requested", "generated", "ready", "approved", "rejected"],
  search_requested: ["ready", "generated", "rejected"],
  generated: ["approved", "rejected", "prompt_ready"],
  ready: ["approved", "rejected"],
  approved: ["rejected"],
  rejected: ["planned", "prompt_ready"],
};

const MIME_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

function revalidateImages(articleId?: string | null) {
  revalidatePath("/images");
  revalidatePath("/articles");
  if (articleId) revalidatePath(`/articles/${articleId}`);
}

async function saveImageFile(
  projectId: string,
  folder: string,
  buffer: Buffer,
  extension: string,
): Promise<{ relative: string; url: string }> {
  const directory = path.join(process.cwd(), "public", folder, projectId);
  await mkdir(directory, { recursive: true });
  const fileName = `${randomUUID()}.${extension}`;
  await writeFile(path.join(directory, fileName), buffer);
  const relative = `${folder}/${projectId}/${fileName}`;
  return { relative, url: `/${relative}` };
}

function sizeForAspect(aspectRatio: string): string {
  if (aspectRatio === "9:16") return "1024x1536";
  if (aspectRatio === "1:1") return "1024x1024";
  return "1536x1024";
}

async function generateForImage(
  image: ImageAsset,
  settings: ImageProviderSettings,
): Promise<ImageAsset> {
  if (!image.generationAllowed || image.useRealScreenshot) {
    throw new Error("Для этого изображения генерация запрещена: нужен реальный материал.");
  }
  if (!settings.generationEnabled) {
    throw new Error("Генерация отключена в настройках провайдера изображений.");
  }
  if (settings.provider === "none") {
    throw new Error("Провайдер изображений отключён.");
  }
  const key = imageApiKey(settings);
  if (!key) {
    throw new Error(
      `Секретный ключ не задан в .env (${settings.apiKeyEnv}). Генерация не запускается.`,
    );
  }
  if (!image.prompt?.trim()) {
    throw new Error("Не заполнен промпт изображения.");
  }

  const size = sizeForAspect(image.aspectRatio);
  const response = await fetch(`${settings.baseUrl.replace(/\/$/, "")}/images/generations`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: image.model || settings.model,
      prompt: [image.prompt, image.negativePrompt ? `Избегать: ${image.negativePrompt}` : ""]
        .filter(Boolean)
        .join("\n"),
      size,
      n: 1,
      response_format: "b64_json",
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(
      `Провайдер изображений вернул ${response.status}. ${text.slice(0, 300)}`.trim(),
    );
  }

  const payload = (await response.json()) as {
    data?: Array<{ b64_json?: string; url?: string }>;
  };
  const first = payload.data?.[0];
  let buffer: Buffer;
  if (first?.b64_json) {
    buffer = Buffer.from(first.b64_json, "base64");
  } else if (first?.url) {
    const imageResponse = await fetch(first.url);
    if (!imageResponse.ok) throw new Error("Не удалось скачать изображение по URL провайдера.");
    buffer = Buffer.from(await imageResponse.arrayBuffer());
  } else {
    throw new Error("Провайдер не вернул изображение.");
  }

  const saved = await saveImageFile(image.projectId, "generated", buffer, "png");
  const [width, height] = size.split("x").map(Number);
  return prisma.imageAsset.update({
    where: { id: image.id },
    data: {
      status: "generated",
      provider: settings.provider,
      sourceType: "GENERATED",
      productionReady: false,
      model: image.model || settings.model,
      parameters: JSON.stringify({
        size,
        aspectRatio: image.aspectRatio,
        model: image.model || settings.model,
        responseFormat: "b64_json",
      }),
      filePath: saved.relative,
      webFile: saved.relative,
      previewUrl: saved.url,
      width,
      height,
    },
  });
}

export async function createImageAssetAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("image.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(imageSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    if (parsed.data.articleId) {
      const article = await prisma.article.findFirst({
        where: { id: parsed.data.articleId, projectId: project.id },
      });
      if (!article) return actionFail("Статья не найдена.");
    }

    const image = await prisma.$transaction(async (tx) => {
      const created = await tx.imageAsset.create({
        data: {
          projectId: project.id,
          articleId: parsed.data.articleId ?? null,
          title: parsed.data.title,
          purpose: parsed.data.purpose,
          imageType: parsed.data.purpose,
          format: parsed.data.format,
          placement: parsed.data.placement ?? null,
          aspectRatio: parsed.data.aspectRatio,
          generationAllowed: parsed.data.useRealScreenshot
            ? false
            : parsed.data.generationAllowed,
          useRealScreenshot: parsed.data.useRealScreenshot,
          screenshotReason: parsed.data.screenshotReason ?? null,
          prompt: parsed.data.prompt ?? null,
          negativePrompt: parsed.data.negativePrompt ?? null,
          model: parsed.data.model ?? null,
          alt: parsed.data.alt ?? null,
          caption: parsed.data.caption ?? null,
          sourceUrl: parsed.data.sourceUrl ?? null,
          license: parsed.data.license ?? null,
          sourceType: parsed.data.sourceType,
          status: parsed.data.status,
          provider: "manual",
          testRunId: project.activeTestRunId ?? null,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "image.create",
        entityType: "imageAsset",
        entityId: created.id,
        summary: `Создан ассет «${created.title}» (${created.purpose})`,
      });
      return created;
    });

    revalidateImages(image.articleId);
    return actionOk(`Изображение «${image.title}» добавлено в план.`);
  });
}

export async function planImagesForArticleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("image.plan", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(imagePlanSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const article = await prisma.article.findFirst({
      where: { id: parsed.data.articleId, projectId: project.id },
      select: { id: true, title: true, markdown: true, excerpt: true },
    });
    if (!article) return actionFail("Статья не найдена.");

    const plan = planArticleImages(article);
    if (plan.length === 0) {
      return actionFail("Visual-director не нашёл смысловых блоков для изображений.");
    }

    const existing = await prisma.imageAsset.findMany({
      where: { projectId: project.id, articleId: article.id, provider: "visual-director" },
      select: { title: true },
    });
    const existingTitles = new Set(existing.map((item) => item.title));

    let created = 0;
    await prisma.$transaction(async (tx) => {
      for (const item of plan) {
        if (existingTitles.has(item.title)) continue;
        await tx.imageAsset.create({
          data: {
            projectId: project.id,
            articleId: article.id,
            title: item.title,
            purpose: item.purpose,
            imageType: item.purpose,
            format: item.format,
            placement: item.placement,
            aspectRatio: item.aspectRatio,
            generationAllowed: item.generationAllowed,
            useRealScreenshot: item.useRealScreenshot,
            screenshotReason: item.screenshotReason,
            prompt: item.prompt,
            negativePrompt: item.negativePrompt,
            alt: item.alt,
            caption: item.caption,
            status: "prompt_ready",
            provider: "visual-director",
            sourceType: "GENERATED",
            testRunId: project.activeTestRunId ?? null,
          },
        });
        created += 1;
      }

      await recordAudit(tx, {
        projectId: project.id,
        action: "image.plan",
        entityType: "article",
        entityId: article.id,
        summary: `Visual-director создал план изображений: ${created}`,
      });
    });

    revalidateImages(article.id);
    return actionOk(
      `План visual-director создан: ${created} изображений. Дубликаты пропущены: ${plan.length - created}.`,
    );
  });
}

export async function setImageStatusAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("image.transition", async () => {
    const project = await getDefaultProject();
    const imageId = String(formData.get("imageId") ?? "");
    const toStatus = String(formData.get("toStatus") ?? "");
    const expectedStatus = String(formData.get("expectedStatus") ?? "");
    const image = await prisma.imageAsset.findFirst({
      where: { id: imageId, projectId: project.id },
    });
    if (!image) return actionFail("Изображение не найдено.");
    if (expectedStatus && image.status !== expectedStatus) {
      return actionFail(staleStatusMessage("изображения", expectedStatus, image.status));
    }
    if (!IMAGE_TRANSITIONS[image.status]?.includes(toStatus)) {
      return actionFail("Этот переход статуса изображения не разрешён.");
    }
    if (toStatus === "approved" && !image.filePath) {
      return actionFail("Нельзя утвердить изображение без файла.");
    }

    await prisma.$transaction(async (tx) => {
      const updatedStatus = await tx.imageAsset.updateMany({
        where: {
          id: image.id,
          projectId: project.id,
          ...(expectedStatus ? { status: expectedStatus } : {}),
        },
        data: {
          status: toStatus,
          productionReady:
            toStatus === "approved"
              ? evaluateImageProductionReady({ ...image, status: "approved" })
              : false,
          approvedAt: toStatus === "approved" ? new Date() : image.approvedAt,
          approvedBy: toStatus === "approved" ? "local-user" : image.approvedBy,
        },
      });
      if (updatedStatus.count === 0) {
        throw new StaleStatusError("изображения", expectedStatus || image.status);
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "image.transition",
        entityType: "imageAsset",
        entityId: image.id,
        summary: `Изображение «${image.title}»: ${image.status} → ${toStatus}`,
      });
    });

    revalidateImages(image.articleId);
    if (image.articleId) {
      await refreshArticleReadiness(image.articleId, project.id);
    }
    return actionOk(
      toStatus === "approved" ? "Изображение утверждено." : "Статус изображения обновлён.",
    );
  });
}

export async function updateImagePromptAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("image.prompt.update", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(imagePromptSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const image = await prisma.imageAsset.findFirst({
      where: { id: parsed.data.imageId, projectId: project.id },
    });
    if (!image) return actionFail("Изображение не найдено.");

    await prisma.$transaction(async (tx) => {
      await tx.imageAsset.update({
        where: { id: image.id },
        data: {
          prompt: parsed.data.prompt ?? null,
          negativePrompt: parsed.data.negativePrompt ?? null,
          alt: parsed.data.alt ?? null,
          caption: parsed.data.caption ?? null,
          placement: parsed.data.placement ?? null,
          aspectRatio: parsed.data.aspectRatio,
          purpose: parsed.data.purpose,
          imageType: parsed.data.purpose,
          status: image.status === "planned" ? "prompt_ready" : image.status,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "image.prompt.update",
        entityType: "imageAsset",
        entityId: image.id,
        summary: `Обновлён промпт изображения «${image.title}»`,
      });
    });

    revalidateImages(image.articleId);
    return actionOk("Промпт и параметры изображения обновлены.");
  });
}

export async function generateImageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("image.generate", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(imageIdSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const image = await prisma.imageAsset.findFirst({
      where: { id: parsed.data.imageId, projectId: project.id },
    });
    if (!image) return actionFail("Изображение не найдено.");

    const settings = await getImageProviderSettings(project.id);
    try {
      const updated = await generateForImage(image, settings);
      revalidateImages(updated.articleId);
      return actionOk("Изображение сгенерировано и сохранено.");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await logger.error("image.generate.failed", { imageId: image.id, message });
      return actionFail(`Генерация не выполнена: ${message}`);
    }
  });
}

export async function generateImageVariantAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("image.generate.variant", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(imageIdSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const source = await prisma.imageAsset.findFirst({
      where: { id: parsed.data.imageId, projectId: project.id },
    });
    if (!source) return actionFail("Изображение не найдено.");

    const settings = await getImageProviderSettings(project.id);
    const siblings = await prisma.imageAsset.count({
      where: { projectId: project.id, variantOfId: source.id },
    });
    const variant = await prisma.imageAsset.create({
      data: {
        projectId: project.id,
        articleId: source.articleId,
        variantOfId: source.id,
        variantNumber: siblings + 2,
        title: `${source.title} · вариант ${siblings + 2}`,
        purpose: source.purpose,
        imageType: source.imageType,
        format: source.format,
        placement: source.placement,
        aspectRatio: source.aspectRatio,
        generationAllowed: source.generationAllowed,
        useRealScreenshot: source.useRealScreenshot,
        screenshotReason: source.screenshotReason,
        prompt: source.prompt,
        negativePrompt: source.negativePrompt,
        model: source.model,
        alt: source.alt,
        caption: source.caption,
        status: "prompt_ready",
        provider: source.provider,
        sourceType: source.sourceType,
        testRunId: project.activeTestRunId ?? null,
      },
    });

    try {
      const generated = await generateForImage(variant, settings);
      revalidateImages(generated.articleId);
      return actionOk(`Вариант ${generated.variantNumber} сгенерирован и сохранён.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      revalidateImages(variant.articleId);
      return actionFail(`Вариант создан, но генерация не выполнена: ${message}`);
    }
  });
}

export async function findImageOnlineAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("image.find", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(imageFindSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const image = await prisma.imageAsset.findFirst({
      where: { id: parsed.data.imageId, projectId: project.id },
      include: { article: { select: { id: true, title: true } } },
    });
    if (!image) return actionFail("Изображение не найдено.");

    const job = await prisma.$transaction(async (tx) => {
      const created = await tx.job.create({
        data: {
          projectId: project.id,
          type: "image.search",
          status: "queued",
          title: `Найти изображение: ${image.title}`,
          testRunId: project.activeTestRunId ?? null,
          payload: JSON.stringify({
            imageId: image.id,
            articleId: image.articleId,
            articleTitle: image.article?.title ?? null,
            query: parsed.data.query ?? image.prompt ?? image.title,
            purpose: image.purpose,
            aspectRatio: image.aspectRatio,
            constraints: IMAGE_PROHIBITIONS,
            resultEndpoint: `/api/images/${image.id}`,
          }),
        },
      });
      await tx.imageAsset.update({
        where: { id: image.id },
        data: { status: "search_requested", provider: "web-search", sourceType: "STOCK" },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "image.find",
        entityType: "imageAsset",
        entityId: image.id,
        summary: `Поиск изображения «${image.title}» поставлен в очередь`,
      });
      return created;
    });

    revalidateImages(image.articleId);
    return actionOk(`Задание на поиск создано: ${job.id}. Агент проверит источники и лицензию.`);
  });
}

export async function useRealScreenshotAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("image.screenshot", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(imageScreenshotSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const image = await prisma.imageAsset.findFirst({
      where: { id: parsed.data.imageId, projectId: project.id },
      include: { article: { select: { id: true, title: true } } },
    });
    if (!image) return actionFail("Изображение не найдено.");

    await prisma.$transaction(async (tx) => {
      await tx.imageAsset.update({
        where: { id: image.id },
        data: {
          useRealScreenshot: true,
          generationAllowed: false,
          screenshotReason:
            parsed.data.reason ?? "Требуется реальный скриншот вместо генерации.",
          sourceUrl: parsed.data.sourceUrl ?? image.sourceUrl,
          provider: "screenshot",
          sourceType: "SCREENSHOT",
          status: "planned",
        },
      });
      await tx.job.create({
        data: {
          projectId: project.id,
          type: "image.screenshot",
          status: "queued",
          title: `Реальный скриншот: ${image.title}`,
          testRunId: project.activeTestRunId ?? null,
          payload: JSON.stringify({
            imageId: image.id,
            articleId: image.articleId,
            articleTitle: image.article?.title ?? null,
            sourceUrl: parsed.data.sourceUrl ?? null,
            reason:
              parsed.data.reason ?? "Требуется реальный скриншот вместо генерации интерфейса.",
            constraints: [
              "Использовать только реальный интерфейс с доступом.",
              "Не подделывать скриншоты и не дорисовывать данные.",
            ],
          }),
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "image.screenshot",
        entityType: "imageAsset",
        entityId: image.id,
        summary: `Для изображения «${image.title}» требуется реальный скриншот`,
      });
    });

    revalidateImages(image.articleId);
    return actionOk("Отмечено: нужен реальный скриншот. Задание поставлено в очередь.");
  });
}

export async function uploadImageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("image.upload", async () => {
    const project = await getDefaultProject();
    const imageId = String(formData.get("imageId") ?? "");
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return actionFail("Выберите файл изображения.");
    }
    const extension = MIME_EXTENSIONS[file.type];
    if (!extension) {
      return actionFail("Поддерживаются PNG, JPEG и WebP.");
    }
    const settings = await getImageProviderSettings(project.id);
    if (file.size > settings.maxFileMb * 1024 * 1024) {
      return actionFail(`Файл больше ${settings.maxFileMb} МБ.`);
    }

    const image = await prisma.imageAsset.findFirst({
      where: { id: imageId, projectId: project.id },
    });
    if (!image) return actionFail("Изображение не найдено.");

    const saved = await saveImageFile(
      project.id,
      "uploads",
      Buffer.from(await file.arrayBuffer()),
      extension,
    );
    const alt = String(formData.get("alt") ?? "").trim();
    const caption = String(formData.get("caption") ?? "").trim();

    await prisma.$transaction(async (tx) => {
      await tx.imageAsset.update({
        where: { id: image.id },
        data: {
          filePath: saved.relative,
          webFile: saved.relative,
          previewUrl: saved.url,
          provider: "upload",
          sourceType: "UPLOADED",
          status: "ready",
          alt: alt || image.alt,
          caption: caption || image.caption,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "image.upload",
        entityType: "imageAsset",
        entityId: image.id,
        summary: `Загружено своё изображение «${image.title}»`,
      });
    });

    revalidateImages(image.articleId);
    return actionOk("Изображение загружено. Его можно утвердить.");
  });
}
