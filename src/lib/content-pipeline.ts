import { countWords } from "@/lib/markdown";
import { diffLines, diffSummary } from "@/lib/diff";

export const CONTENT_WORKFLOW_MODES = ["MANUAL", "SEMI_AUTOMATIC"] as const;
export type ContentWorkflowMode = (typeof CONTENT_WORKFLOW_MODES)[number];

export const FACT_CHECK_VERDICTS = [
  "SUPPORTED",
  "PARTIALLY_SUPPORTED",
  "UNSUPPORTED",
  "NEEDS_REVIEW",
] as const;
export type FactCheckVerdict = (typeof FACT_CHECK_VERDICTS)[number];

export const FACT_CHECK_VERDICT_LABELS: Record<FactCheckVerdict, string> = {
  SUPPORTED: "Подтверждено",
  PARTIALLY_SUPPORTED: "Подтверждено частично",
  UNSUPPORTED: "Не подтверждено",
  NEEDS_REVIEW: "Нужна проверка человеком",
};

export const FACT_CHECK_RUN_VERDICT_LABELS: Record<FactCheckResult["verdict"], string> = {
  PASS: "пройден",
  BLOCKING: "блокирующие утверждения",
  NEEDS_REVIEW: "есть замечания",
};

export const HUMAN_EDITING_MODES = ["MINIMAL", "BALANCED", "STRONG"] as const;
export type HumanEditingMode = (typeof HUMAN_EDITING_MODES)[number];

export const HUMAN_EDITING_MODE_LABELS: Record<HumanEditingMode, string> = {
  MINIMAL: "Минимальная: убрать канцелярит",
  BALANCED: "Сбалансированная: канцелярит + повторы",
  STRONG: "Сильная: плюс предложения по переписыванию",
};

export type FactCheckClaimResult = {
  claimId: string;
  text: string;
  verdict: FactCheckVerdict;
  blocking: boolean;
  reason: string;
  sourceTitle: string | null;
  sourceUrl: string | null;
};

export type FactCheckResult = {
  runAt: string;
  sourceVersion: number;
  markdownHash: string;
  results: FactCheckClaimResult[];
  counts: Record<FactCheckVerdict, number>;
  blockingCount: number;
  advisoryCount: number;
  verdict: "PASS" | "BLOCKING" | "NEEDS_REVIEW";
  stopsPipeline: boolean;
};

export type HumanEditingResult = {
  runAt: string;
  mode: HumanEditingMode;
  status: "PROPOSED" | "ACCEPTED" | "REJECTED";
  sourceVersion: number;
  sourceMarkdownHash: string;
  proposedMarkdown: string;
  summary: { added: number; removed: number; rules: string[]; suggestions: string[] };
  invariant: { ok: boolean; issues: string[] };
  decidedAt: string | null;
  decidedBy: string | null;
};

export type CoreWorkflowState = {
  pipelineVersion: 1;
  mode: ContentWorkflowMode;
  researchApprovedAt?: string;
  titleSelectedAt?: string;
  briefApprovedAt?: string;
  draft?: {
    generatedAt: string;
    sourceVersion: number;
    sections: string[];
    requestedModel: string | null;
    actualModel: string | null;
  };
  factCheck?: FactCheckResult;
  humanEditing?: HumanEditingResult;
  critic?: {
    reportId: string;
    verdict: string;
    completeness: string;
    at: string;
    sets: string[];
  };
  blockingRevision?: {
    at: string;
    attempt: number;
    sections: string[];
    claimsRechecked: number;
    criticReportId: string | null;
    waitingFor: "USER_REVIEW";
  };
  finalApproval?: {
    at: string;
    by: string;
    version: number;
    fingerprint: string;
    markdownHash: string;
  };
};

export function parseWorkflowJson(raw: string | null | undefined): {
  legacy: Record<string, unknown> | null;
  core: CoreWorkflowState | null;
} {
  if (!raw) return { legacy: null, core: null };
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const core = parsed.coreMvp as CoreWorkflowState | undefined;
    return {
      legacy: parsed,
      core: core && core.pipelineVersion === 1 ? normalizeWorkflowMode(core) : null,
    };
  } catch {
    return { legacy: null, core: null };
  }
}

function normalizeWorkflowMode(state: CoreWorkflowState): CoreWorkflowState {
  return CONTENT_WORKFLOW_MODES.includes(state.mode) ? state : { ...state, mode: "SEMI_AUTOMATIC" };
}

export function serializeWorkflow(
  legacy: Record<string, unknown> | null,
  core: CoreWorkflowState,
): string {
  return JSON.stringify({ ...(legacy ?? {}), coreMvp: core });
}

export function emptyWorkflow(mode: ContentWorkflowMode = "SEMI_AUTOMATIC"): CoreWorkflowState {
  return { pipelineVersion: 1, mode };
}

/***
 * Простой стабильный хеш для сравнения версий текста (не криптография:
 * используется только для инвалидации, не для безопасности).
 */
export function hashText(input: string): string {
  let hash = 5381;
  for (let index = 0; index < input.length; index += 1) {
    hash = ((hash << 5) + hash + input.charCodeAt(index)) | 0;
  }
  return `h${(hash >>> 0).toString(36)}:${input.length}`;
}

export function normalizeMarkdown(input: string): string {
  return `${input
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()}\n`;
}

/***
 * Детерминированный факт-чек по утверждениям статьи. Без LLM:
 * вердикт выводится из связи Claim → Source и статуса утверждения.
 */
export function evaluateClaims(input: {
  claims: Array<{
    id: string;
    text: string;
    status: string;
    confidence: number | null;
    source: { title: string; url: string } | null;
  }>;
  markdown: string;
  sourceVersion: number;
}): FactCheckResult {
  const results: FactCheckClaimResult[] = input.claims.map((claim) => {
    const hasSource = Boolean(claim.source?.url);
    const inText = claimMentioned(claim.text, input.markdown);
    let verdict: FactCheckVerdict;
    let reason: string;

    if (!hasSource && claim.status === "unverified") {
      verdict = "UNSUPPORTED";
      reason = "Утверждение без источника и без проверки.";
    } else if (!hasSource) {
      verdict = "NEEDS_REVIEW";
      reason = `Источник не привязан; статус утверждения: ${claim.status}.`;
    } else if (claim.status === "verified" || claim.status === "supported") {
      verdict = "SUPPORTED";
      reason = "Источник привязан, утверждение проверено.";
    } else if (claim.status === "contradicted") {
      verdict = "UNSUPPORTED";
      reason = "Источник противоречит утверждению.";
    } else if (!inText) {
      verdict = "PARTIALLY_SUPPORTED";
      reason = "Источник есть, но формулировка в тексте не найдена дословно — проверьте связь.";
    } else {
      verdict = "PARTIALLY_SUPPORTED";
      reason = `Источник есть, статус утверждения: ${claim.status}.`;
    }

    const critical = /(стоимост|цен[аы]|руб|₽|\d+\s?%|гарант|закон|сертифик|лиценз|налог)/i.test(
      claim.text,
    );
    const blocking =
      verdict === "UNSUPPORTED" && (critical || claim.confidence === null || claim.confidence >= 3);

    return {
      claimId: claim.id,
      text: claim.text,
      verdict,
      blocking,
      reason,
      sourceTitle: claim.source?.title ?? null,
      sourceUrl: claim.source?.url ?? null,
    };
  });

  const counts: Record<FactCheckVerdict, number> = {
    SUPPORTED: 0,
    PARTIALLY_SUPPORTED: 0,
    UNSUPPORTED: 0,
    NEEDS_REVIEW: 0,
  };
  for (const result of results) counts[result.verdict] += 1;

  const blockingCount = results.filter((result) => result.blocking).length;
  const advisoryCount = results.filter(
    (result) => !result.blocking && result.verdict !== "SUPPORTED",
  ).length;
  const verdict: FactCheckResult["verdict"] =
    blockingCount > 0 ? "BLOCKING" : advisoryCount > 0 ? "NEEDS_REVIEW" : "PASS";

  return {
    runAt: new Date().toISOString(),
    sourceVersion: input.sourceVersion,
    markdownHash: hashText(input.markdown),
    results,
    counts,
    blockingCount,
    advisoryCount,
    verdict,
    stopsPipeline: blockingCount > 0,
  };
}

function claimMentioned(claimText: string, markdown: string): boolean {
  const normalized = claimText.trim().toLowerCase();
  if (normalized.length < 12) return markdown.toLowerCase().includes(normalized);
  const head = normalized.slice(0, 40);
  return markdown.toLowerCase().includes(head);
}

const TEMPLATE_REPLACEMENTS: Array<{ pattern: RegExp; to: string; rule: string }> = [
  { pattern: /(важно отметить,?\s*(что\s*)?)/gi, to: "", rule: "Убрано «важно отметить»" },
  { pattern: /(стоит отметить,?\s*(что\s*)?)/gi, to: "", rule: "Убрано «стоит отметить»" },
  { pattern: /(следует учитывать,?\s*(что\s*)?)/gi, to: "", rule: "Убрано «следует учитывать»" },
  { pattern: /(в современном мире,?\s*)/gi, to: "", rule: "Убрано «в современном мире»" },
  { pattern: /(как известно,?\s*)/gi, to: "", rule: "Убрано «как известно»" },
  { pattern: /(не секрет,?\s*(что\s*)?)/gi, to: "", rule: "Убрано «не секрет»" },
  { pattern: /(в заключение,?\s*)/gi, to: "Итог: ", rule: "Заменено «в заключение»" },
  { pattern: /(таким образом,?\s*)/gi, to: "Итог: ", rule: "Заменено «таким образом»" },
  { pattern: /(?<![А-Яа-яЁёA-Za-z])(данный|данная|данное)(?![А-Яа-яЁёA-Za-z])\s+/gi, to: "", rule: "Убрано «данный»" },
  { pattern: /(осуществляет|осуществляют)\s+/gi, to: "делает ", rule: "Заменён канцелярит «осуществляет»" },
  { pattern: /(является)\s+/gi, to: "— ", rule: "Упрощено «является»" },
];

function removeDuplicateSentences(markdown: string): { markdown: string; removed: number } {
  const lines = markdown.split("\n");
  const seen = new Set<string>();
  let removed = 0;
  const output: string[] = [];
  for (const line of lines) {
    const key = line.trim().toLowerCase();
    if (key.length > 40 && !key.startsWith("#") && !key.startsWith(">") && !key.startsWith("-")) {
      if (seen.has(key)) {
        removed += 1;
        continue;
      }
      seen.add(key);
    }
    output.push(line);
  }
  return { markdown: output.join("\n"), removed };
}

/***
 * Детерминированная «человеческая редактура»: только стилистические правки.
 * Факты, числа, ссылки и цитаты эксперта не изменяются — это проверяется инвариантом.
 */
export function runHumanEditing(input: {
  markdown: string;
  mode: HumanEditingMode;
  sourceVersion: number;
}): HumanEditingResult {
  const rules: string[] = [];
  const suggestions: string[] = [];
  let next = normalizeMarkdown(input.markdown);

  for (const { pattern, to, rule } of TEMPLATE_REPLACEMENTS) {
    const before = next;
    next = next.replace(pattern, to);
    if (next !== before && !rules.includes(rule)) rules.push(rule);
  }
  next = next.replace(/[ \t]{2,}/g, " ").replace(/ +([,.;:!?])/g, "$1");

  if (input.mode !== "MINIMAL") {
    const deduped = removeDuplicateSentences(next);
    if (deduped.removed > 0) {
      next = deduped.markdown;
      rules.push(`Удалены дословные повторы строк: ${deduped.removed}`);
    }
  }

  if (input.mode === "STRONG") {
    const longSentences = next
      .split(/(?<=[.!?])\s+/)
      .filter((sentence) => sentence.length > 220);
    for (const sentence of longSentences.slice(0, 5)) {
      suggestions.push(
        `Разбейте длинное предложение (${sentence.length} символов): «${sentence.slice(0, 80)}…»`,
      );
    }
    if (suggestions.length === 0) {
      suggestions.push("Длинных предложений не найдено — структура предложений в норме.");
    }
  }

  next = normalizeMarkdown(next);
  const invariant = checkInvariants(input.markdown, next);
  const diff = diffLines(input.markdown, next);
  const stats = diffSummary(diff);

  return {
    runAt: new Date().toISOString(),
    mode: input.mode,
    status: "PROPOSED",
    sourceVersion: input.sourceVersion,
    sourceMarkdownHash: hashText(input.markdown),
    proposedMarkdown: next,
    summary: { added: stats.added, removed: stats.removed, rules, suggestions },
    invariant,
    decidedAt: null,
    decidedBy: null,
  };
}

/***
 * Инвариант редактуры: числа, ссылки, цитаты и заголовки сохраняются.
 * Нарушение инварианта блокирует применение правки.
 */
export function checkInvariants(before: string, after: string): { ok: boolean; issues: string[] } {
  const issues: string[] = [];
  const numbersBefore = extractNumbers(before);
  const numbersAfter = extractNumbers(after);
  const missingNumbers = [...numbersBefore].filter((value) => !numbersAfter.has(value));
  if (missingNumbers.length > 0) {
    issues.push(`Пропали числа: ${missingNumbers.slice(0, 5).join(", ")}.`);
  }

  const linksBefore = new Set(before.match(/https?:\/\/[^\s)\]"]+/g) ?? []);
  const linksAfter = new Set(after.match(/https?:\/\/[^\s)\]"]+/g) ?? []);
  const missingLinks = [...linksBefore].filter((link) => !linksAfter.has(link));
  if (missingLinks.length > 0) {
    issues.push(`Пропали ссылки: ${missingLinks.length}.`);
  }

  const quotesBefore = (before.match(/^>.*$/gm) ?? []).length;
  const quotesAfter = (after.match(/^>.*$/gm) ?? []).length;
  if (quotesBefore !== quotesAfter) {
    issues.push(`Изменилось число цитат: было ${quotesBefore}, стало ${quotesAfter}.`);
  }

  const headingsBefore = (before.match(/^#{1,3}\s+/gm) ?? []).length;
  const headingsAfter = (after.match(/^#{1,3}\s+/gm) ?? []).length;
  if (headingsBefore !== headingsAfter) {
    issues.push(`Изменилось число заголовков: было ${headingsBefore}, стало ${headingsAfter}.`);
  }

  if (countWords(after) < countWords(before) * 0.6) {
    issues.push("Текст сократился более чем на 40% — вероятна потеря содержания.");
  }

  return { ok: issues.length === 0, issues };
}

function extractNumbers(input: string): Set<string> {
  return new Set((input.match(/\d+(?:[.,]\d+)?/g) ?? []).map((value) => value.replace(",", ".")));
}

/***
 * Разбирает Markdown на секции H2 для точечной переработки.
 */
export type MarkdownSection = { heading: string; body: string; index: number };

export function splitMarkdownSections(markdown: string): MarkdownSection[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const sections: MarkdownSection[] = [];
  let current: { heading: string; lines: string[] } | null = null;

  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      if (current) sections.push({ heading: current.heading, body: current.lines.join("\n").trim(), index: sections.length });
      current = { heading: line.replace(/^##\s+/, "").trim(), lines: [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) sections.push({ heading: current.heading, body: current.lines.join("\n").trim(), index: sections.length });
  return sections;
}

/***
 * Blocking Revision: правит только затронутые секции, сохраняя остальной текст дословно.
 */
export function applySectionEdits(
  markdown: string,
  edits: Array<{ heading: string; replacement: string }>,
): { markdown: string; applied: string[]; skipped: string[] } {
  const sections = splitMarkdownSections(markdown);
  const applied: string[] = [];
  const skipped: string[] = [];
  let result = markdown;

  for (const edit of edits) {
    const section = sections.find((item) => item.heading === edit.heading);
    if (!section) {
      skipped.push(edit.heading);
      continue;
    }
    const pattern = new RegExp(
      `(^##\\s+${escapeRegex(section.heading)}\\s*$)([\\s\\S]*?)(?=^##\\s+|$(?![\\s\\S]))`,
      "m",
    );
    const next = result.replace(pattern, `$1\n${edit.replacement.trim()}\n\n`);
    if (next === result) {
      skipped.push(edit.heading);
      continue;
    }
    result = next;
    applied.push(edit.heading);
  }

  return { markdown: normalizeMarkdown(result), applied, skipped };
}

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export type PipelineStepKey =
  | "draft"
  | "fact-check"
  | "human-editing"
  | "critic"
  | "blocking-revision"
  | "final";

export type PipelineStep = {
  key: PipelineStepKey;
  title: string;
  status: "DONE" | "READY" | "BLOCKED" | "WAITING_USER" | "TODO";
  blocking: string[];
  detail: string;
};

/***
 * Состояние контура статьи: что готово, что блокирует, какое действие дальше.
 * Только детерминированные проверки (без LLM).
 */
export function computePipelineSteps(input: {
  workflow: CoreWorkflowState;
  articleStatus: string;
  articleVersion: number;
  markdownHash: string;
  claimsTotal: number;
  criticReport: { id: string; verdict: string | null; completeness: string; status: string } | null;
  draftReady: boolean;
}): { steps: PipelineStep[]; nextAction: PipelineStepKey | null } {
  const { workflow } = input;
  const steps: PipelineStep[] = [];

  steps.push({
    key: "draft",
    title: "Черновик статьи",
    status: !input.draftReady ? "BLOCKED" : workflow.draft ? "DONE" : "READY",
    blocking: input.draftReady ? [] : ["Нужно утверждённое ТЗ и выбранный заголовок."],
    detail: workflow.draft
      ? `Версия ${workflow.draft.sourceVersion}, секций: ${workflow.draft.sections.length}.`
      : "Черновик ещё не сформирован из утверждённого ТЗ.",
  });

  const factCheckFresh =
    workflow.factCheck && workflow.factCheck.markdownHash === input.markdownHash;
  steps.push({
    key: "fact-check",
    title: "Факт-чек",
    status: !workflow.draft
      ? "BLOCKED"
      : workflow.factCheck
        ? workflow.factCheck.blockingCount > 0
          ? "WAITING_USER"
          : factCheckFresh
            ? "DONE"
            : "READY"
        : "READY",
    blocking: workflow.draft ? [] : ["Сначала нужен черновик."],
    detail: workflow.factCheck
      ? `Вердикт: ${workflow.factCheck.verdict}. Блокирующих: ${workflow.factCheck.blockingCount}, замечаний: ${workflow.factCheck.advisoryCount}.${factCheckFresh ? "" : " Текст изменился — нужен повторный прогон."}`
      : `Утверждений в статье: ${input.claimsTotal}.`,
  });

  const editing = workflow.humanEditing;
  steps.push({
    key: "human-editing",
    title: "Человеческая редактура",
    status: !workflow.factCheck
      ? "BLOCKED"
      : workflow.factCheck.blockingCount > 0
        ? "BLOCKED"
        : editing?.status === "ACCEPTED"
          ? "DONE"
          : editing?.status === "PROPOSED"
            ? "WAITING_USER"
            : "READY",
    blocking: !workflow.factCheck
      ? ["Сначала факт-чек."]
      : workflow.factCheck.blockingCount > 0
        ? ["Факт-чек нашёл блокирующие утверждения."]
        : [],
    detail: editing
      ? `Режим ${editing.mode}, статус ${editing.status}. Правки: +${editing.summary.added}/−${editing.summary.removed}.`
      : "Редактура ещё не запускалась. По умолчанию BALANCED.",
  });

  steps.push({
    key: "critic",
    title: "Content Critic",
    status: !workflow.factCheck || workflow.factCheck.blockingCount > 0
      ? "BLOCKED"
      : input.criticReport?.status === "completed"
        ? "DONE"
        : input.criticReport
          ? "WAITING_USER"
          : "READY",
    blocking:
      !workflow.factCheck || workflow.factCheck.blockingCount > 0
        ? ["Сначала факт-чек без блокирующих замечаний."]
        : [],
    detail: input.criticReport
      ? `Отчёт ${input.criticReport.id}: ${input.criticReport.verdict ?? "—"} (${input.criticReport.completeness}).`
      : "Critic ещё не запускался.",
  });

  const criticNeedsRevision =
    Boolean(input.criticReport) &&
    input.criticReport?.status === "completed" &&
    input.criticReport?.verdict !== "PUBLISH";

  steps.push({
    key: "blocking-revision",
    title: "Блокирующая доработка",
    status: workflow.blockingRevision
      ? "DONE"
      : criticNeedsRevision
        ? "READY"
        : input.criticReport?.verdict === "PUBLISH"
          ? "DONE"
          : "BLOCKED",
    blocking:
      workflow.blockingRevision || input.criticReport?.verdict === "PUBLISH"
        ? []
        : criticNeedsRevision
          ? []
          : ["Нужен завершённый Content Critic."],
    detail: workflow.blockingRevision
      ? `Выполнена ${workflow.blockingRevision.at}: секций ${workflow.blockingRevision.sections.length}, утверждений перепроверено ${workflow.blockingRevision.claimsRechecked}. Попытка ${workflow.blockingRevision.attempt} из 1.`
      : criticNeedsRevision
        ? "Critic требует доработки: доступна одна блокирующая доработка затронутых секций."
        : "Доработка нужна только при вердикте Critic, отличном от PUBLISH.",
  });

  const finalBlocking: string[] = [];
  if (!workflow.factCheck) finalBlocking.push("Нет факт-чека.");
  else if (workflow.factCheck.blockingCount > 0) finalBlocking.push("Есть блокирующие утверждения.");
  if (!input.criticReport || input.criticReport.status !== "completed") {
    finalBlocking.push("Нет завершённого Content Critic.");
  } else if (input.criticReport.verdict !== "PUBLISH" && !workflow.blockingRevision) {
    finalBlocking.push("Critic не дал вердикт PUBLISH, а доработка не выполнена.");
  }
  if (workflow.humanEditing?.status === "PROPOSED") {
    finalBlocking.push("Предложенная редактура не принята и не отклонена.");
  }
  if (workflow.factCheck && workflow.factCheck.markdownHash !== input.markdownHash) {
    finalBlocking.push("Текст изменился после факт-чека — прогоните проверку повторно.");
  }

  steps.push({
    key: "final",
    title: "Финальное утверждение",
    status: workflow.finalApproval
      ? "DONE"
      : finalBlocking.length === 0
        ? "READY"
        : "BLOCKED",
    blocking: finalBlocking,
    detail: workflow.finalApproval
      ? `Утверждено ${workflow.finalApproval.at} (${workflow.finalApproval.by}), версия ${workflow.finalApproval.version}.`
      : "Утверждение всегда выполняет человек — вручную.",
  });

  const nextAction =
    steps.find((step) => step.status === "WAITING_USER" || step.status === "READY")?.key ?? null;
  return { steps, nextAction };
}

/***
 * Стоимость и токены статьи. Только реально атрибутируемые вызовы;
 * если данных нет — UNKNOWN, а не 0.
 */
export type CostAttribution = {
  calls: number;
  totalTokens: number | null;
  estimatedCost: number | null;
  status: "KNOWN" | "PARTIAL" | "UNKNOWN";
  unattributedCalls: number;
  warning: string | null;
};

export function summarizeCost(input: {
  traces: Array<{
    totalTokens: number | null;
    estimatedCost: number | null;
    status: string;
    articleIdMatches: boolean;
  }>;
}): CostAttribution {
  const attributed = input.traces.filter((trace) => trace.articleIdMatches);
  const unattributedCalls = input.traces.length - attributed.length;

  if (attributed.length === 0) {
    return {
      calls: 0,
      totalTokens: null,
      estimatedCost: null,
      status: "UNKNOWN",
      unattributedCalls,
      warning:
        unattributedCalls > 0
          ? `Вызовов модели: ${unattributedCalls}, но ни один не атрибутирован статье — стоимость UNKNOWN.`
          : null,
    };
  }

  const tokensKnown = attributed.every((trace) => trace.totalTokens !== null);
  const costKnown = attributed.every((trace) => trace.estimatedCost !== null);
  const totalTokens = tokensKnown
    ? attributed.reduce((sum, trace) => sum + (trace.totalTokens ?? 0), 0)
    : null;
  const estimatedCost = costKnown
    ? attributed.reduce((sum, trace) => sum + (trace.estimatedCost ?? 0), 0)
    : null;

  const status: CostAttribution["status"] =
    unattributedCalls > 0 || !tokensKnown || !costKnown ? "PARTIAL" : "KNOWN";
  const warning =
    unattributedCalls > 0
      ? `Часть вызовов (${unattributedCalls}) не атрибутирована статье: стоимость неполная.`
      : !tokensKnown || !costKnown
        ? "Не все вызовы вернули токены и стоимость: часть значений UNKNOWN."
        : null;

  return {
    calls: attributed.length,
    totalTokens,
    estimatedCost,
    status,
    unattributedCalls,
    warning,
  };
}
