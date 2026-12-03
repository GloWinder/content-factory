"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { recordAudit } from "@/lib/audit";
import { actionFail, actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import {
  BRAND_FIELD_KEYS,
  BRAND_STEPS,
  BRAND_STEP_BY_ID,
  type BrandFieldKey,
} from "@/lib/brand-profile";
import { ensureBrandProfile, regenerateBrand, type BrandSnapshot } from "@/lib/brand-service";
import { importKnowledge } from "@/lib/brand-import";
import { PROJECT_TYPES } from "@/lib/project-types";
import { ACTIVE_PROJECT_COOKIE, getDefaultProject } from "@/lib/project";
import {
  brandProfileSaveSchema,
  channelSchema,
  knowledgeBundleSchema,
} from "@/lib/validation";

function revalidateBrand() {
  revalidatePath("/setup");
  revalidatePath("/brand");
  revalidatePath("/project");
  revalidatePath("/projects");
  revalidatePath("/market");
}

/***
 * Первый вопрос мастера: «Что вы хотите вести?» — сохранение типа проекта.
 * Тип задаёт рекомендуемый набор шагов; ничего не запрещает и не удаляет.
 */
export async function saveProjectTypeFormAction(formData: FormData): Promise<void> {
  const project = await getDefaultProject();
  const raw = String(formData.get("projectType") ?? "");
  const parsed = PROJECT_TYPES.includes(raw as (typeof PROJECT_TYPES)[number])
    ? (raw as (typeof PROJECT_TYPES)[number])
    : null;

  if (!parsed) redirect("/setup?error=step");

  const previousType = project.projectType;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.project.update({
        where: { id: project.id },
        data: { projectType: parsed },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "project.updateType",
        entityType: "project",
        entityId: project.id,
        summary: `Тип проекта: ${previousType} → ${parsed}`,
        details: { previousType, projectType: parsed, source: "setup-wizard" },
      });
    });
  } catch (error) {
    await logger.error("project.type.save.failed", {
      projectId: project.id,
      error: error instanceof Error ? error.message : String(error),
    });
    redirect("/setup?error=save");
  }

  redirect("/setup?step=project-name");
}

export async function saveBrandStepFormAction(formData: FormData): Promise<void> {
  const project = await getDefaultProject();
  const stepId = String(formData.get("stepId") ?? "");
  const rawValue = formData.get("value");
  const value = typeof rawValue === "string" ? rawValue.trim() : "";
  const step = BRAND_STEP_BY_ID.get(stepId);

  if (!step) redirect("/setup?error=step");
  if (step.field === "projectName" && value.length === 0) {
    redirect(`/setup?step=${step.id}&error=name`);
  }
  if (value.length > 20_000) {
    redirect(`/setup?step=${step.id}&error=long`);
  }

  try {
    const profile = await ensureBrandProfile(project.id, project.siteUrl);

    if (step.field === "projectName") {
      await prisma.project.update({
        where: { id: project.id },
        data: { name: value },
      });
    } else if (step.field === "siteUrl") {
      await prisma.$transaction([
        prisma.project.update({
          where: { id: project.id },
          data: { siteUrl: value || null },
        }),
        prisma.brandProfile.update({
          where: { projectId: project.id },
          data: { siteUrl: value || null },
        }),
      ]);
    } else {
      await prisma.brandProfile.update({
        where: { projectId: project.id },
        data: { [step.field]: value || null } as Prisma.BrandProfileUpdateInput,
      });
    }

    await prisma.$transaction(async (tx) => {
      await recordAudit(tx, {
        projectId: project.id,
        action: "brand.step.save",
        entityType: "brandProfile",
        entityId: profile.id,
        summary: `Мастер: шаг ${step.number} «${step.title}»`,
        details: { stepId: step.id, filled: value.length > 0 },
      });
    });

    await regenerateBrand(
      project.id,
      `Мастер: шаг ${step.number} — ${step.title}${value ? "" : " (TODO)"}`,
    );
  } catch (error) {
    await logger.error("brand.step.save.failed", {
      stepId: step.id,
      error: error instanceof Error ? error.message : String(error),
    });
    redirect(`/setup?step=${step.id}&error=save`);
  }

  // step.number нумеруется с 1; следующий шаг — элемент с этим индексом.
  const next = BRAND_STEPS[step.number];
  redirect(next ? `/setup?step=${next.id}` : "/setup?done=1");
}

export async function saveBrandProfileAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("brand.profile.save", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const parsed = parseWith(brandProfileSaveSchema, raw);
    if (!parsed.success) return parsed.state;

    const data = Object.fromEntries(
      BRAND_FIELD_KEYS.map((key) => [key, parsed.data[key] || null]),
    ) as Record<BrandFieldKey, string | null>;

    const profile = await ensureBrandProfile(project.id, project.siteUrl);

    await prisma.$transaction(async (tx) => {
      await tx.project.update({
        where: { id: project.id },
        data: {
          name: parsed.data.projectName,
          siteUrl: parsed.data.siteUrl || null,
        },
      });
      await tx.brandProfile.update({
        where: { projectId: project.id },
        data: { ...data, siteUrl: parsed.data.siteUrl || null } as Prisma.BrandProfileUpdateInput,
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "brand.profile.save",
        entityType: "brandProfile",
        entityId: profile.id,
        summary: "База знаний отредактирована",
      });
    });

    await regenerateBrand(project.id, "Редактирование базы знаний");
    revalidateBrand();
    return actionOk("База знаний сохранена. Создана новая версия.");
  });
}

export async function createChannelAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("channel.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(channelSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const duplicate = await prisma.channel.findUnique({
      where: { projectId_name: { projectId: project.id, name: parsed.data.name } },
      select: { id: true },
    });
    if (duplicate) return actionFail("Канал с таким названием уже есть.");

    const channel = await prisma.channel.create({
      data: {
        projectId: project.id,
        name: parsed.data.name,
        type: parsed.data.type,
        url: parsed.data.url ?? null,
        platform: parsed.data.platform ?? null,
        description: parsed.data.description ?? null,
        audience: parsed.data.audience ?? null,
        status: parsed.data.status,
        priority: parsed.data.priority,
      },
    });

    await prisma.$transaction(async (tx) => {
      await recordAudit(tx, {
        projectId: project.id,
        action: "channel.create",
        entityType: "channel",
        entityId: channel.id,
        summary: `Добавлен канал публикации «${channel.name}»`,
      });
    });

    await regenerateBrand(project.id, `Добавлен канал: ${channel.name}`);
    revalidateBrand();
    return actionOk("Канал добавлен. Файл 20-channels.md обновлён.");
  });
}

export async function updateChannelAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("channel.update", async () => {
    const project = await getDefaultProject();
    const channelId = String(formData.get("channelId") ?? "");
    const parsed = parseWith(channelSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const channel = await prisma.channel.findFirst({
      where: { id: channelId, projectId: project.id },
    });
    if (!channel) return actionFail("Канал не найден.");

    await prisma.channel.update({
      where: { id: channel.id },
      data: {
        name: parsed.data.name,
        type: parsed.data.type,
        url: parsed.data.url ?? null,
        platform: parsed.data.platform ?? null,
        description: parsed.data.description ?? null,
        audience: parsed.data.audience ?? null,
        status: parsed.data.status,
        priority: parsed.data.priority,
      },
    });

    await prisma.$transaction(async (tx) => {
      await recordAudit(tx, {
        projectId: project.id,
        action: "channel.update",
        entityType: "channel",
        entityId: channel.id,
        summary: `Обновлён канал «${parsed.data.name}»`,
      });
    });

    await regenerateBrand(project.id, `Обновлён канал: ${parsed.data.name}`);
    revalidateBrand();
    return actionOk("Канал обновлён.");
  });
}

export async function deleteChannelAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("channel.delete", async () => {
    const project = await getDefaultProject();
    const channelId = String(formData.get("channelId") ?? "");
    const channel = await prisma.channel.findFirst({
      where: { id: channelId, projectId: project.id },
    });
    if (!channel) return actionFail("Канал не найден.");

    await prisma.channel.delete({ where: { id: channel.id } });
    await prisma.$transaction(async (tx) => {
      await recordAudit(tx, {
        projectId: project.id,
        action: "channel.delete",
        entityType: "channel",
        entityId: channel.id,
        summary: `Удалён канал «${channel.name}»`,
      });
    });

    await regenerateBrand(project.id, `Удалён канал: ${channel.name}`);
    revalidateBrand();
    return actionOk("Канал удалён.");
  });
}

function isSnapshot(value: unknown): value is BrandSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Partial<BrandSnapshot>;
  return Boolean(snapshot.project && typeof snapshot.project.name === "string" && snapshot.brand);
}

export async function restoreBrandVersionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("brand.version.restore", async () => {
    const project = await getDefaultProject();
    const versionId = String(formData.get("versionId") ?? "");
    const version = await prisma.brandVersion.findFirst({
      where: { id: versionId, projectId: project.id },
    });
    if (!version) return actionFail("Версия не найдена.");

    let snapshot: unknown;
    try {
      snapshot = JSON.parse(version.snapshot);
    } catch {
      return actionFail("Снимок версии повреждён.");
    }
    if (!isSnapshot(snapshot)) return actionFail("Снимок версии имеет неверный формат.");

    const brandData = Object.fromEntries(
      BRAND_FIELD_KEYS.map((key) => [key, snapshot.brand[key] ?? null]),
    ) as Record<BrandFieldKey, string | null>;

    await prisma.$transaction(async (tx) => {
      await tx.project.update({
        where: { id: project.id },
        data: {
          name: snapshot.project.name,
          siteUrl: snapshot.project.siteUrl ?? null,
          description: snapshot.project.description ?? null,
          mission: snapshot.project.mission ?? null,
          defaultLocale: snapshot.project.defaultLocale || "ru-RU",
        },
      });
      await tx.brandProfile.update({
        where: { projectId: project.id },
        data: brandData as Prisma.BrandProfileUpdateInput,
      });

      for (const channel of snapshot.channels) {
        await tx.channel.upsert({
          where: { projectId_name: { projectId: project.id, name: channel.name } },
          create: {
            projectId: project.id,
            name: channel.name,
            type: channel.type,
            url: channel.url,
            platform: channel.platform,
            description: channel.description,
            audience: channel.audience,
            status: channel.status,
            priority: channel.priority,
          },
          update: {
            type: channel.type,
            url: channel.url,
            platform: channel.platform,
            description: channel.description,
            audience: channel.audience,
            status: channel.status,
            priority: channel.priority,
          },
        });
      }

      await recordAudit(tx, {
        projectId: project.id,
        action: "brand.version.restore",
        entityType: "brandVersion",
        entityId: version.id,
        summary: `Восстановлена версия базы знаний v${version.version}`,
        details: { version: version.version },
      });
    });

    await regenerateBrand(project.id, `Восстановлена версия v${version.version}`);
    revalidateBrand();
    return actionOk(`Восстановлена версия v${version.version}. Создана новая версия.`);
  });
}

export async function importBrandKnowledgeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let importedProjectId: string | null = null;

  const result = await runAction("brand.import", async () => {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return actionFail("Выберите JSON-файл базы знаний.");
    }
    if (file.size > 10_000_000) {
      return actionFail("Файл слишком большой (лимит 10 МБ).");
    }

    let json: unknown;
    try {
      json = JSON.parse(await file.text());
    } catch {
      return actionFail("Файл не является корректным JSON.");
    }

    const parsed = knowledgeBundleSchema.safeParse(json);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return actionFail(
        `Формат базы знаний не распознан: ${first?.path.join(".") || "корень"} — ${first?.message ?? "ошибка валидации"}.`,
      );
    }

    const stats = await importKnowledge(parsed.data);
    importedProjectId = stats.projectId;

    await prisma.$transaction(async (tx) => {
      await recordAudit(tx, {
        projectId: stats.projectId,
        action: "brand.import",
        entityType: "project",
        entityId: stats.projectId,
        summary: `Импорт базы знаний: ${stats.topics} тем, ${stats.articles} статей, ${stats.channels} каналов`,
        details: stats,
      });
    });

    await regenerateBrand(stats.projectId, "Импорт базы знаний");

    return actionOk(
      `Импорт завершён: ${stats.research} исследований, ${stats.topics} тем, ${stats.articles} статей, ${stats.channels} каналов.`,
    );
  });

  if (result?.ok && importedProjectId) {
    const store = await cookies();
    store.set(ACTIVE_PROJECT_COOKIE, importedProjectId, {
      path: "/",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 365,
    });
    revalidatePath("/", "layout");
    redirect("/brand?imported=1");
  }

  return result;
}
