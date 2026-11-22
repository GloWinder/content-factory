import { prisma } from "@/lib/db";
import { slugify } from "@/lib/format";

async function uniqueSlug(
  base: string,
  exists: (slug: string) => Promise<boolean>,
): Promise<string> {
  const normalized = base || `item-${Date.now()}`;
  let candidate = normalized;
  let suffix = 2;
  while (await exists(candidate)) {
    candidate = `${normalized}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

export async function uniqueProjectSlug(name: string) {
  return uniqueSlug(slugify(name), async (slug) => {
    const found = await prisma.project.findUnique({ where: { slug }, select: { id: true } });
    return Boolean(found);
  });
}

export async function uniqueArticleSlug(projectId: string, title: string) {
  return uniqueSlug(slugify(title), async (slug) => {
    const found = await prisma.article.findUnique({
      where: { projectId_slug: { projectId, slug } },
      select: { id: true },
    });
    return Boolean(found);
  });
}

export async function uniqueTopicSlug(projectId: string, title: string) {
  return uniqueSlug(slugify(title), async (slug) => {
    const found = await prisma.topic.findUnique({
      where: { projectId_slug: { projectId, slug } },
      select: { id: true },
    });
    return Boolean(found);
  });
}

export async function uniqueDirectionSlug(projectId: string, name: string) {
  return uniqueSlug(slugify(name), async (slug) => {
    const found = await prisma.direction.findUnique({
      where: { projectId_slug: { projectId, slug } },
      select: { id: true },
    });
    return Boolean(found);
  });
}

export async function uniqueNicheSlug(projectId: string, name: string) {
  return uniqueSlug(slugify(name), async (slug) => {
    const found = await prisma.niche.findUnique({
      where: { projectId_slug: { projectId, slug } },
      select: { id: true },
    });
    return Boolean(found);
  });
}
