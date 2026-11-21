import type { CriticFinding } from "@prisma/client";

const SAFE_REPLACEMENTS: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /(важно отметить,?\s*(что\s*)?)/gi, replacement: "По сути, " },
  { pattern: /(стоит отметить,?\s*(что\s*)?)/gi, replacement: "При этом " },
  { pattern: /(следует учитывать,?\s*(что\s*)?)/gi, replacement: "Учитывайте, что " },
  { pattern: /(таким образом,?\s*)/gi, replacement: "Итог: " },
  { pattern: /(в заключение,?\s*)/gi, replacement: "Итог: " },
  { pattern: /(в современном мире,?\s*)/gi, replacement: "" },
  { pattern: /(ключевым аспектом является\s*)/gi, replacement: "Ключевой аспект — " },
];

export type SafeFixResult =
  | { ok: true; markdown: string; note: string }
  | { ok: false; reason: string };

export function applySafeFindingFix(
  markdown: string,
  finding: Pick<CriticFinding, "category" | "articleExcerpt" | "severity">,
): SafeFixResult {
  if (!["TEMPLATE_TRANSITION", "TEMPLATE_INTRO", "TEMPLATE_CONCLUSION", "UNIFORM_RHYTHM"].includes(finding.category)) {
    return {
      ok: false,
      reason:
        "Для этой категории нет безопасного автоисправления: нужна ручная правка или эксперт. Content Critic не меняет факты и не выдумывает данные.",
    };
  }

  let next = markdown;
  let changed = false;
  for (const { pattern, replacement } of SAFE_REPLACEMENTS) {
    const before = next;
    next = next.replace(pattern, replacement);
    if (next !== before) changed = true;
  }

  if (!changed && finding.articleExcerpt) {
    const excerpt = finding.articleExcerpt.trim();
    if (excerpt && markdown.includes(excerpt)) {
      const cleaned = excerpt
        .replace(/^(важно отметить|стоит отметить|следует учитывать|таким образом|в заключение)[,\s]*/i, "")
        .replace(/^[,\s]+/, "");
      if (cleaned && cleaned !== excerpt) {
        next = markdown.replace(excerpt, cleaned);
        changed = true;
      }
    }
  }

  if (!changed) {
    return {
      ok: false,
      reason:
        "Безопасная автоматическая правка не найдена. Откройте фрагмент и исправьте вручную, чтобы не менять смысл.",
    };
  }

  return {
    ok: true,
    markdown: next.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n"),
    note: `Убраны шаблонные конструкции (${finding.category}). Факты и источники не изменялись.`,
  };
}

export function applySafeFindingFixes(
  markdown: string,
  findings: Array<Pick<CriticFinding, "category" | "articleExcerpt" | "severity">>,
): { markdown: string; applied: number; skipped: number } {
  let next = markdown;
  let applied = 0;
  let skipped = 0;
  for (const finding of findings) {
    const result = applySafeFindingFix(next, finding);
    if (result.ok) {
      next = result.markdown;
      applied += 1;
    } else {
      skipped += 1;
    }
  }
  return { markdown: next, applied, skipped };
}
