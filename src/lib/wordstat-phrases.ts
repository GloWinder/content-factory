export function normalizePhrase(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

export function hasWordstatOperators(value: string): boolean {
  return /["!]/.test(value) || /(^|\s)\+/.test(value);
}

export function parsePhraseList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const line of raw.split(/[\n;]+/)) {
    const phrase = line
      .replace(/^[-*•\d.\s]+/, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!phrase) continue;
    const key = normalizePhrase(phrase);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(phrase);
  }
  return result;
}

export const FREQUENCY_TYPE_LABELS: Record<string, string> = {
  broad: "Широкая",
  phrase: "Фразовая (порядок слов)",
  word_forms: "Словоформы",
  exact: "Точная",
};

export const FREQUENCY_TYPE_OPERATORS: Record<string, string> = {
  broad: "",
  phrase: '"..."',
  word_forms: "!",
  exact: '!"..."',
};

export function buildRefinedExpression(seed: string, type: string): string {
  const base = seed.replace(/^["!]+|["!]+$/g, "").trim();
  switch (type) {
    case "phrase":
      return `"${base}"`;
    case "word_forms":
      return base
        .split(/\s+/)
        .filter(Boolean)
        .map((word) => `!${word}`)
        .join(" ");
    case "exact":
      return `!"${base}"`;
    default:
      return base;
  }
}
