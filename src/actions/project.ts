"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { recordAudit } from "@/lib/audit";
import { actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { ACTIVE_PROJECT_COOKIE, getDefaultProject } from "@/lib/project";
import { regenerateBrand } from "@/lib/brand-service";
import { uniqueProjectSlug } from "@/lib/slugs";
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
  redirect("/setup");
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
