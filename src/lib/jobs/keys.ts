export const DANGEROUS_JOB_TYPES = new Set([
  "cms-draft",
  "cms-publish",
  "content-refresh",
]);

export function inferDedupeKey(type: string, payload: string | null | undefined): string | null {
  if (!DANGEROUS_JOB_TYPES.has(type) || !payload) return null;
  try {
    const parsed = JSON.parse(payload) as Record<string, unknown>;
    const identity =
      parsed.publicationId ?? parsed.externalId ?? parsed.articleId ?? parsed.slug ?? null;
    return identity ? `${type}:${String(identity)}` : null;
  } catch {
    return null;
  }
}
