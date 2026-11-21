import { prisma } from "@/lib/db";

const JUNK_QUERY_PATTERNS = [
  /скачать/i,
  /торрент/i,
  /бесплатно/i,
  /ваканс/i,
  /резюме/i,
  /реферат/i,
  /диплом/i,
  /гдз/i,
  /порно/i,
  /смотреть онлайн/i,
  /на русском/i,
];

export function normalizeQuery(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

export function isJunkQuery(value: string): boolean {
  const normalized = normalizeQuery(value);
  if (normalized.length < 3) return true;
  if (!/[a-zа-яё0-9]/i.test(normalized)) return true;
  return JUNK_QUERY_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function cleanQueries(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const normalized = normalizeQuery(value);
    if (!normalized || isJunkQuery(normalized) || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(value.trim());
  }
  return result;
}

export function suggestComplexity(format: string): number {
  switch (format) {
    case "research":
    case "case":
    case "instruction":
    case "landing":
      return 4;
    case "comparison":
    case "review":
      return 3;
    case "checklist":
    case "template":
    case "calculator":
    case "faq":
      return 2;
    default:
      return 3;
  }
}

export async function findTopicConflict(
  projectId: string,
  query: string | null | undefined,
  excludeTopicId?: string,
) {
  const normalized = query ? normalizeQuery(query) : "";
  if (!normalized) return null;

  const topics = await prisma.topic.findMany({
    where: {
      projectId,
      targetQuery: { not: null },
      status: { not: "archived" },
      ...(excludeTopicId ? { id: { not: excludeTopicId } } : {}),
    },
    select: { id: true, title: true, targetQuery: true, status: true, format: true },
    take: 500,
  });

  return (
    topics.find(
      (topic) => topic.targetQuery && normalizeQuery(topic.targetQuery) === normalized,
    ) ?? null
  );
}
