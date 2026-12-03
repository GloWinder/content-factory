"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { ACTIVE_PROJECT_COOKIE, getDefaultProject } from "@/lib/project";
import { regenerateBrand } from "@/lib/brand-service";
import { uniqueProjectSlug } from "@/lib/slugs";
import { parseEnabledBlocks, PROJECT_TYPES, PROJECT_BLOCKS } from "@/lib/project-types";
import { projectCreateSchema, projectSchema } from "@/lib/validation";

const COOKIE_OPTIONS = {
  path: "/",
  sameSite: "lax" as const,
  maxAge: 60 * 60 * 24 * 365,
};

export async function createProjectAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let createdId: string | null = null;

  const result = await runAction("project.create", async () => {
    const parsed = parseWith(projectCreateSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const slug = await uniqueProjectSlug(parsed.data.name);
    const project = await prisma.project.create({
      data: {
        name: parsed.data.name,
        slug,
        description: parsed.data.description ?? null,
        mission: parsed.data.mission ?? null,
        siteUrl: parsed.data.siteUrl ?? null,
        projectType: parsed.data.projectType ?? "PERSONAL_BLOG",
      },
    });

    await prisma.brandProfile.create({
      data: { projectId: project.id, siteUrl: project.siteUrl },
    });

    await prisma.$transaction(async (tx) => {
      await recordAudit(tx, {
        projectId: project.id,
        action: "project.create",
        entityType: "project",
        entityId: project.id,
        summary: `Создан проект «${project.name}»`,
      });
    });

    createdId = project.id;
    return actionOk("Проект создан.");
  });

  if (!result?.ok || !createdId) return result;

  const store = await cookies();
  store.set(ACTIVE_PROJECT_COOKIE, createdId, COOKIE_OPTIONS);

  await regenerateBrand(createdId, "Создан проект и база знаний").catch(() => null);

  revalidatePath("/", "layout");

  // После создания первого проекта пользователь сразу отвечает на первый
  // вопрос мастера («Что вы хотите вести?») — выбор типа проекта.
  redirect("/setup?type=1");
}

export async function setActiveProjectAction(formData: FormData): Promise<void> {
  const projectId = String(formData.get("projectId") ?? "");
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) return;

  const store = await cookies();
  store.set(ACTIVE_PROJECT_COOKIE, project.id, COOKIE_OPTIONS);
  revalidatePath("/", "layout");

  const redirectTo = String(formData.get("redirectTo") ?? "").trim();
  if (redirectTo.startsWith("/")) redirect(redirectTo);
}

export async function updateProjectAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const result = await runAction("project.update", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(projectSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    await prisma.$transaction(async (tx) => {
      await tx.project.update({
        where: { id: project.id },
        data: {
          name: parsed.data.name,
          description: parsed.data.description ?? null,
          mission: parsed.data.mission ?? null,
          siteUrl: parsed.data.siteUrl ?? null,
          defaultLocale: parsed.data.defaultLocale,
          environment: parsed.data.environment,
        },
      });
      await tx.brandProfile.updateMany({
        where: { projectId: project.id },
        data: { siteUrl: parsed.data.siteUrl ?? null },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "project.update",
        entityType: "project",
        entityId: project.id,
        summary: "Обновлены настройки проекта",
        details: parsed.data,
      });
    });

    await regenerateBrand(project.id, "Обновлена карточка проекта").catch(() => null);

    revalidatePath("/");
    revalidatePath("/project");
    revalidatePath("/brand");
    return actionOk("Проект обновлён. База знаний пересобрана.");
  });

  return result;
}

const renameSchema = z.object({
  name: z.string().trim().min(1, "Укажите название проекта.").max(120, "Слишком длинное название."),
});

/***
 * Переименование проекта: меняет только display name.
 * ID, slug, каталог brand/, историю и связи не меняются.
 */
export async function renameProjectAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("project.rename", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(renameSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const trimmed = parsed.data.name.trim();
    if (trimmed === project.name) {
      return actionOk("Название не изменилось.");
    }

    await prisma.$transaction(async (tx) => {
      await tx.project.update({
        where: { id: project.id },
        data: { name: trimmed },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "project.rename",
        entityType: "project",
        entityId: project.id,
        summary: `Проект переименован: «${project.name}» → «${trimmed}»`,
        details: { previousName: project.name, newName: trimmed },
      });
    });

    await regenerateBrand(project.id, "Проект переименован").catch(() => null);

    revalidatePath("/");
    revalidatePath("/project");
    revalidatePath("/projects");
    revalidatePath("/brand");
    return actionOk(
      `Проект переименован: «${trimmed}». ID, slug и история не изменились.`,
    );
  });
}

const projectTypeUpdateSchema = z.object({
  projectType: z.enum(PROJECT_TYPES),
});

/***
 * Смена типа проекта. Не удаляет существующие данные: базовые блоки
 * меняются, но заполненные поля дополнительных блоков сохраняются.
 */
export async function updateProjectTypeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("project.updateType", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(projectTypeUpdateSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const previousType = project.projectType;
    await prisma.$transaction(async (tx) => {
      await tx.project.update({
        where: { id: project.id },
        data: { projectType: parsed.data.projectType },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "project.updateType",
        entityType: "project",
        entityId: project.id,
        summary: `Тип проекта: ${previousType} → ${parsed.data.projectType}`,
        details: { previousType, projectType: parsed.data.projectType },
      });
    });

    revalidatePath("/");
    revalidatePath("/project");
    revalidatePath("/setup");
    return actionOk(
      "Тип проекта обновлён. Заполненные данные сохранены; поменялся только рекомендуемый набор блоков.",
    );
  });
}

const projectBlockToggleSchema = z.object({
  block: z.enum(PROJECT_BLOCKS),
  enable: z.enum(["on", "off"]),
});

/***
 * Включение/отключение дополнительного блока проекта.
 * Блоки поверх базового набора типа: коммерческие цели для блога,
 * экспертный контент для бизнеса и т.д.
 */
export async function toggleProjectBlockAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("project.toggleBlock", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(projectBlockToggleSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const current = parseEnabledBlocks(project.enabledBlocksJson);
    const block = parsed.data.block;
    const next = parsed.data.enable === "on"
      ? Array.from(new Set([...current, block]))
      : current.filter((item) => item !== block);

    await prisma.$transaction(async (tx) => {
      await tx.project.update({
        where: { id: project.id },
        data: { enabledBlocksJson: JSON.stringify(next) },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "project.toggleBlock",
        entityType: "project",
        entityId: project.id,
        summary: `Блок «${block}»: ${parsed.data.enable === "on" ? "включён" : "отключён"}`,
        details: { block, enable: parsed.data.enable, enabledBlocks: next },
      });
    });

    revalidatePath("/");
    revalidatePath("/project");
    revalidatePath("/setup");
    return actionOk(
      parsed.data.enable === "on"
        ? "Дополнительный блок включён. Поля блока не обязательны и не блокируют готовность."
        : "Дополнительный блок отключён. Заполненные данные сохранены.",
    );
  });
}
