import type { BrandProfile, Channel, Project } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getMarketOverview } from "@/lib/market";
import { writeBrandFiles } from "@/lib/brand-files";
import { BRAND_FIELD_KEYS, type BrandFieldKey } from "@/lib/brand-profile";

export type BrandSnapshot = {
  project: {
    name: string;
    slug: string;
    siteUrl: string | null;
    description: string | null;
    mission: string | null;
    defaultLocale: string;
  };
  brand: Record<BrandFieldKey, string | null>;
  channels: {
    name: string;
    type: string;
    url: string | null;
    platform: string | null;
    description: string | null;
    audience: string | null;
    status: string;
    priority: number;
  }[];
};

export function toSnapshot(
  project: Pick<Project, "name" | "slug" | "siteUrl" | "description" | "mission" | "defaultLocale">,
  profile: BrandProfile | null,
  channels: Channel[],
): BrandSnapshot {
  const brand = Object.fromEntries(
    BRAND_FIELD_KEYS.map((key) => [key, profile?.[key] ?? null]),
  ) as Record<BrandFieldKey, string | null>;

  return {
    project: {
      name: project.name,
      slug: project.slug,
      siteUrl: project.siteUrl,
      description: project.description,
      mission: project.mission,
      defaultLocale: project.defaultLocale,
    },
    brand,
    channels: channels.map((channel) => ({
      name: channel.name,
      type: channel.type,
      url: channel.url,
      platform: channel.platform,
      description: channel.description,
      audience: channel.audience,
      status: channel.status,
      priority: channel.priority,
    })),
  };
}

export async function ensureBrandProfile(projectId: string, siteUrl?: string | null) {
  const existing = await prisma.brandProfile.findUnique({ where: { projectId } });
  if (existing) return existing;
  return prisma.brandProfile.create({
    data: { projectId, siteUrl: siteUrl ?? null, completedSteps: "[]" },
  });
}

/**
 * Пересобирает Markdown-файлы каталога brand/<slug>/ и сохраняет версию
 * базы знаний. Вызывается после любого изменения профиля, каналов или
 * проекта.
 */
export async function regenerateBrand(
  projectId: string,
  changeNote: string,
  actor = "local-user",
) {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new Error("Проект не найден.");

  const profile = await ensureBrandProfile(projectId, project.siteUrl);
  const [channels, market, last] = await Promise.all([
    prisma.channel.findMany({ where: { projectId }, orderBy: { createdAt: "asc" } }),
    getMarketOverview(projectId),
    prisma.brandVersion.aggregate({ where: { projectId }, _max: { version: true } }),
  ]);

  const bundle = await writeBrandFiles({ project, profile, channels, market });
  const version = (last._max.version ?? 0) + 1;

  await prisma.brandVersion.create({
    data: {
      projectId,
      version,
      changeNote,
      actor,
      snapshot: JSON.stringify(toSnapshot(project, profile, channels)),
      markdown: bundle.markdown,
    },
  });

  await prisma.brandProfile.update({
    where: { projectId },
    data: {
      completedSteps: JSON.stringify(
        BRAND_FIELD_KEYS.filter((key) => Boolean(profile[key]?.trim())),
      ),
    },
  });

  return { project, profile, version, directory: bundle.directory };
}
