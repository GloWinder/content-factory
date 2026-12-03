import { cookies } from "next/headers";
import { prisma } from "@/lib/db";

export const ACTIVE_PROJECT_COOKIE = "cf_project";

export async function listProjects() {
  return prisma.project.findMany({ orderBy: { createdAt: "asc" } });
}

export async function getActiveProjectId(): Promise<string | null> {
  const store = await cookies();
  return store.get(ACTIVE_PROJECT_COOKIE)?.value ?? null;
}

/**
 * Активный проект выбирается cookie. Если cookie нет или проект удалён,
 * возвращается первый созданный проект. Функция сохраняет прежнее имя,
 * чтобы все существующие страницы автоматически поддерживали мультипроектность.
 */
export async function getDefaultProject() {
  const activeId = await getActiveProjectId();
  const active = activeId
    ? await prisma.project.findUnique({ where: { id: activeId } })
    : null;
  if (active) return active;

  const first = await prisma.project.findFirst({ orderBy: { createdAt: "asc" } });
  if (!first) {
    throw new Error("Проект не найден. Создайте проект в разделе «Проекты».");
  }
  return first;
}

/**
 * nullable-вариант getDefaultProject: возвращает null вместо throw на пустой БД.
 * Страницы с empty state («Проектов пока нет») проверяют null и показывают
 * экран онбординга вместо падения с ошибкой «Проект не найден».
 */
export async function getDefaultProjectOrNull() {
  const activeId = await getActiveProjectId();
  const active = activeId
    ? await prisma.project.findUnique({ where: { id: activeId } })
    : null;
  if (active) return active;

  return prisma.project.findFirst({ orderBy: { createdAt: "asc" } });
}
