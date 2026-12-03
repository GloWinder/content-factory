import {
  CRITIC_METRICS,
  CRITIC_SECTION_TYPES,
  CRITIC_SEVERITIES,
  CRITIC_VERDICTS,
  type CriticCompleteness,
  type CriticFindingStatus,
  type CriticMode,
  type CriticRiskLevel,
  type CriticSectionType,
  type CriticSeverity,
  type CriticVerdict,
  extractHeadings,
  findExcerpt,
  jaccard,
  normalizeCriticText,
  percent,
  severityAtLeast,
  splitParagraphs,
  splitSentences,
  textSimilarity,
  tokenSet,
} from "@/lib/content-critic";
import { criticMetricLevel, type CriticSettings } from "@/lib/critic-settings";

export type CriticArticleInput = {
  id: string;
  title: string;
  slug: string;
  markdown: string;
  status: string;
  seoTitle?: string | null;
  seoDescription?: string | null;
  articleVersionId: string;
  articleVersion: number;
  testRunId?: string | null;
};

export type CriticBriefInput = {
  id: string;
  mainQuery?: string | null;
  additionalQueries?: string | null;
  searchIntent?: string | null;
  expectedResult?: string | null;
  pain?: string | null;
  need?: string | null;
  competitorSolutions?: string | null;
  competitorWeaknesses?: string | null;
  informationGap?: string | null;
  uniqueAngle?: string | null;
  outline?: string | null;
  faq?: string | null;
  practicalMaterials?: string | null;
  cta?: string | null;
  expertQuestions?: string | null;
  expertDataKind: string;
};

export type CriticExpertAnswerInput = {
  id: string;
  question: string;
  answer: string | null;
  expertName?: string | null;
  status: string;
  updatedAt?: string;
};

export type CriticSourceInput = {
  id: string;
  title: string;
  url?: string | null;
  notes?: string | null;
  type: string;
  competitorId?: string | null;
  updatedAt?: string;
};

export type CriticOtherArticleInput = {
  id: string;
  title: string;
  slug: string;
  markdown: string;
  status: string;
};

/**
 * Компактная сводка Research Decision Context для критика.
 * Отдельный структурный тип (не импорт из research-decision-context),
 * чтобы analyzer оставался независимым от Prisma-слоя.
 */
export type ResearchDecisionContextSummary = {
  researchId: string | null;
  researchType: string | null;
  audience: string;
  channel?: string | null;
  contentGoal?: string | null;
  region?: string | null;
  completedAt: string | null;
  evidenceStatus: string;
  limitations?: string[];
  pains: Array<{ title: string }>;
  needs: Array<{ title: string }>;
  queries: Array<{ title: string }>;
  gaps: Array<{ title: string }>;
  recommendations?: Array<{ title: string }>;
};

export type CriticInput = {
  mode: CriticMode;
  article: CriticArticleInput;
  brief: CriticBriefInput | null;
  expertAnswers: CriticExpertAnswerInput[];
  sources: CriticSourceInput[];
  competitorMaterials: CriticSourceInput[];
  otherArticles: CriticOtherArticleInput[];
  settings: CriticSettings;
  environment: string;
  researchContext?: ResearchDecisionContextSummary | null;
};

export type CriticMetricOutput = {
  key: string;
  label: string;
  direction: "HIGHER_BETTER" | "HIGHER_WORSE";
  value: number;
  level: CriticRiskLevel;
  explanation: string;
  evidence: Record<string, unknown>;
  completeness: CriticCompleteness;
};

export type CriticFindingOutput = {
  sectionType: CriticSectionType;
  category: string;
  severity: CriticSeverity;
  status: CriticFindingStatus;
  title: string;
  description: string;
  articleExcerpt?: string | null;
  articleStart?: number | null;
  articleEnd?: number | null;
  comparisonExcerpt?: string | null;
  sourceId?: string | null;
  sourceUrl?: string | null;
  competitorId?: string | null;
  evidence: Record<string, unknown>;
  recommendation?: string | null;
};

export type CriticSectionOutput = {
  sectionType: CriticSectionType;
  score: number;
  riskLevel: CriticRiskLevel;
  completeness: CriticCompleteness;
  summary: string;
  metrics: CriticMetricOutput[];
  recommendations: string[];
  findings: CriticFindingOutput[];
};

export type CriticAnalysis = {
  mode: CriticMode;
  sections: CriticSectionOutput[];
  overallVerdict: CriticVerdict;
  completeness: CriticCompleteness;
  summary: string;
  missingInputs: string[];
  modelInfo: Record<string, unknown>;
};

const LIMITATION_WORDS =
  /(ограничен|не работает|не подходит|риск|исключен|когда не|предел|минус|недостат)/i;
const PRACTICAL_WORDS =
  /(шаг|чек-лист|чеклист|критери|ошибк|пример|методик|сценарий|инструкц|как\s|что делать|последовательн|проверк)/i;
const EXPERT_WORDS = /(по опыту|на практике|я видел|мы внедряли|эксперт|наш опыт|в проекте)/i;
const VAGUE_SOURCE =
  /(многие компании|специалисты считают|исследования показывают|практика показывает|эксперты говорят|по данным исследований)/i;
const TEMPLATE_PHRASES = [
  /важно отметить/gi,
  /стоит отметить/gi,
  /следует учитывать/gi,
  /таким образом/gi,
  /в заключение/gi,
  /в современном мире/gi,
  /ключевым аспектом является/gi,
  /не просто .{1,40}, а /gi,
];
const OVERCONFIDENT = /(всегда|никогда|гарантированно|100\s*%|лучш(ий|ая|ее|ие)|самый\s+\w+)/gi;
const ABSTRACT_EXAMPLE = /(например, компания|некоторые компании|многие организации|один клиент)/gi;
const REPEATED_TRANSITIONS = /(кроме того|более того|однако|при этом|важно|следовательно|таким образом)/gi;

function metric(
  key: string,
  value: number,
  explanation: string,
  evidence: Record<string, unknown>,
  settings: CriticSettings,
  completeness: CriticCompleteness = "COMPLETE",
): CriticMetricOutput {
  const definition = CRITIC_METRICS.find((item) => item.key === key);
  const safeValue = percent(value);
  return {
    key,
    label: definition?.label ?? key,
    direction: definition?.direction ?? "HIGHER_BETTER",
    value: safeValue,
    level:
      completeness === "INSUFFICIENT_DATA"
        ? "GRAY"
        : criticMetricLevel(safeValue, definition?.direction ?? "HIGHER_BETTER", settings.thresholds),
    explanation,
    evidence,
    completeness,
  };
}

function collectPattern(
  markdown: string,
  pattern: RegExp,
): Array<{ match: string; excerpt: string; start: number; end: number; approximate: boolean }> {
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  const regex = new RegExp(pattern.source, flags);
  const results: Array<{ match: string; excerpt: string; start: number; end: number; approximate: boolean }> = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(markdown)) !== null) {
    const found = findExcerpt(markdown, match[0]);
    results.push({
      match: match[0],
      excerpt: found.excerpt ?? match[0],
      start: found.start ?? match.index,
      end: found.end ?? match.index + match[0].length,
      approximate: found.approximate,
    });
    if (results.length >= 50) break;
  }
  return results;
}

function finding(
  sectionType: CriticSectionType,
  input: Omit<CriticFindingOutput, "sectionType" | "status"> & { status?: CriticFindingStatus },
  settings: CriticSettings,
): CriticFindingOutput {
  const evidence = input.evidence ?? {};
  const hasStrongEvidence = Boolean(input.articleExcerpt?.trim() || input.comparisonExcerpt?.trim());
  let severity = input.severity;
  if (severityAtLeast(severity, "HIGH") && (!hasStrongEvidence || settings.minEvidence < 1)) {
    severity = "MEDIUM";
  }
  if (!hasStrongEvidence && !Object.keys(evidence).length) {
    severity = "INFO";
  }
  return {
    ...input,
    sectionType,
    severity,
    status: input.status ?? "OPEN",
    evidence: {
      ...evidence,
      sufficient: hasStrongEvidence,
      minEvidence: settings.minEvidence,
    },
  };
}

function paragraphVariance(paragraphs: string[]): number {
  if (paragraphs.length < 3) return 1;
  const lengths = paragraphs.map((paragraph) => tokenSet(paragraph).size);
  const mean = lengths.reduce((sum, value) => sum + value, 0) / lengths.length;
  if (mean === 0) return 1;
  const variance =
    lengths.reduce((sum, value) => sum + (value - mean) ** 2, 0) / lengths.length;
  return Math.sqrt(variance) / mean;
}

function sentenceVariance(sentences: string[]): number {
  if (sentences.length < 4) return 1;
  const lengths = sentences.map((sentence) => sentence.split(/\s+/).length);
  const mean = lengths.reduce((sum, value) => sum + value, 0) / lengths.length;
  if (mean === 0) return 1;
  const variance = lengths.reduce((sum, value) => sum + (value - mean) ** 2, 0) / lengths.length;
  return Math.sqrt(variance) / mean;
}

function sectionCompleteness(
  inputs: { article: boolean; brief: boolean; comparison: boolean },
): CriticCompleteness {
  if (!inputs.article || !inputs.brief) return "INSUFFICIENT_DATA";
  if (!inputs.comparison) return "PARTIAL";
  return "COMPLETE";
}

function analyzeOriginality(input: CriticInput): CriticSectionOutput {
  const { article, brief, sources, competitorMaterials, otherArticles, settings } = input;
  const markdown = article.markdown;
  const findings: CriticFindingOutput[] = [];
  const missingInputs: string[] = [];
  const competitorScores: Array<{ material: CriticSourceInput; similarity: number }> = [];

  for (const material of competitorMaterials) {
    const content = `${material.title}\n${material.notes ?? ""}`.trim();
    if (!content || tokenSet(content).size < 20) continue;
    const similarity = textSimilarity(markdown, content);
    competitorScores.push({ material, similarity });
    if (similarity >= 0.16) {
      const firstHeading = extractHeadings(markdown)[0] ?? article.title;
      const excerpt = findExcerpt(markdown, firstHeading);
      findings.push(
        finding(
          "originality",
          {
            category: similarity >= 0.3 ? "TEXTUAL_SIMILARITY" : "DERIVATIVE_PARAPHRASE",
            severity: similarity >= 0.3 ? "HIGH" : "MEDIUM",
            title: "Сходство с материалом конкурента",
            description: `Обнаружено сходство с материалом «${material.title}». Это не доказательство плагиата, а сигнал проверить самостоятельность изложения и добавить собственный анализ.`,
            articleExcerpt: excerpt.excerpt,
            articleStart: excerpt.start,
            articleEnd: excerpt.end,
            comparisonExcerpt: content.slice(0, 500),
            sourceId: material.id,
            sourceUrl: material.url ?? null,
            competitorId: material.competitorId ?? null,
            evidence: {
              type: similarity >= 0.3 ? "TEXTUAL_SIMILARITY" : "DERIVATIVE_PARAPHRASE",
              similarity: Math.round(similarity * 100),
              competitorTitle: material.title,
              competitorUrl: material.url,
            },
            recommendation:
              "Переписать близкие фрагменты своими словами, добавить собственный вывод, данные или практический пример.",
          },
          settings,
        ),
      );
    }

    const competitorHeadings = extractHeadings(content);
    const ourHeadings = extractHeadings(markdown);
    if (competitorHeadings.length >= 4 && ourHeadings.length >= 4) {
      const headingOverlap = jaccard(
        new Set(competitorHeadings.map(normalizeCriticText)),
        new Set(ourHeadings.map(normalizeCriticText)),
      );
      if (headingOverlap >= 0.45) {
        findings.push(
          finding(
            "originality",
            {
              category: "STRUCTURAL_SIMILARITY",
              severity: "MEDIUM",
              title: "Слишком похожая структура",
              description: `Порядок и набор разделов совпадает с материалом «${material.title}» на ${Math.round(headingOverlap * 100)}%. Проверьте, есть ли содержательная причина для такой же структуры.`,
              articleExcerpt: ourHeadings.join(" → "),
              comparisonExcerpt: competitorHeadings.join(" → "),
              sourceUrl: material.url ?? null,
              competitorId: material.competitorId ?? null,
              evidence: {
                type: "STRUCTURAL_SIMILARITY",
                headingOverlap: Math.round(headingOverlap * 100),
                competitorHeadings,
                articleHeadings: ourHeadings,
              },
              recommendation: "Изменить порядок раскрытия или добавить собственный раздел, которого нет у конкурента.",
            },
            settings,
          ),
        );
      }
    }
  }

  if (competitorMaterials.length === 0) {
    missingInputs.push("CRITIC_MISSING_COMPETITORS");
  } else if (competitorScores.length === 0) {
    missingInputs.push("CRITIC_COMPETITOR_TEXT_MISSING");
  }

  let internalRisk = 0;
  for (const other of otherArticles) {
    if (!other.markdown.trim()) continue;
    const similarity = textSimilarity(markdown, other.markdown);
    internalRisk = Math.max(internalRisk, similarity);
    if (similarity >= 0.2) {
      const excerpt = findExcerpt(markdown, extractHeadings(markdown)[0] ?? article.title);
      findings.push(
        finding(
          "originality",
          {
            category: "INTERNAL_DUPLICATION",
            severity: similarity >= 0.35 ? "HIGH" : "MEDIUM",
            title: "Пересечение с другой статьёй проекта",
            description: `Статья пересекается с «${other.title}» на ${Math.round(similarity * 100)}%. Это риск каннибализации и повторения тезисов.`,
            articleExcerpt: excerpt.excerpt,
            articleStart: excerpt.start,
            articleEnd: excerpt.end,
            sourceUrl: `/articles/${other.id}`,
            evidence: {
              type: "INTERNAL_DUPLICATION",
              similarity: Math.round(similarity * 100),
              otherArticleId: other.id,
              otherArticleTitle: other.title,
            },
            recommendation: "Развести угол, убрать повторяющиеся блоки или объединить материалы.",
          },
          settings,
        ),
      );
    }
  }

  let sourceRisk = 0;
  for (const source of sources) {
    const content = `${source.title}\n${source.notes ?? ""}`.trim();
    if (!content || tokenSet(content).size < 25) {
      if (source.url) missingInputs.push(`CRITIC_SOURCE_TEXT_MISSING:${source.id}`);
      continue;
    }
    const similarity = textSimilarity(markdown, content);
    sourceRisk = Math.max(sourceRisk, similarity);
    if (similarity >= 0.22) {
      const excerpt = findExcerpt(markdown, extractHeadings(markdown)[0] ?? article.title);
      findings.push(
        finding(
          "originality",
          {
            category: "SOURCE_DERIVATION",
            severity: similarity >= 0.35 ? "HIGH" : "MEDIUM",
            title: "Близкий пересказ источника",
            description: `Текст близок к источнику «${source.title}». Добавьте самостоятельный анализ и объясните, какой вывод следует именно из ваших данных.`,
            articleExcerpt: excerpt.excerpt,
            articleStart: excerpt.start,
            articleEnd: excerpt.end,
            comparisonExcerpt: content.slice(0, 400),
            sourceId: source.id,
            sourceUrl: source.url ?? null,
            evidence: {
              type: "SOURCE_DERIVATION",
              similarity: Math.round(similarity * 100),
              sourceTitle: source.title,
            },
            recommendation: "Сократить пересказ, добавить атрибуцию и собственный вывод.",
          },
          settings,
        ),
      );
    }
  }

  const maxCompetitorRisk = competitorScores.reduce((max, item) => Math.max(max, item.similarity), 0);
  const competitorRiskScore = percent(maxCompetitorRisk * 220);
  const internalRiskScore = percent(internalRisk * 220);
  const sourceRiskScore = percent(sourceRisk * 220);

  const originalMarkers =
    (PRACTICAL_WORDS.test(markdown) ? 15 : 0) +
    (EXPERT_WORDS.test(markdown) ? 20 : 0) +
    (/\d+[%№]|\d{4}/.test(markdown) ? 10 : 0) +
    (brief?.uniqueAngle ? 15 : 0) +
    (input.expertAnswers.filter((answer) => answer.answer?.trim()).length > 0 ? 15 : 0);
  const originalValue = percent(72 + originalMarkers - competitorRiskScore * 0.35 - internalRiskScore * 0.2 - sourceRiskScore * 0.25);

  const comparisonAvailable = competitorScores.length > 0;
  const completeness = sectionCompleteness({
    article: Boolean(markdown.trim()),
    brief: Boolean(brief),
    comparison: comparisonAvailable,
  });

  const summary = [
    competitorScores.length
      ? `Проверено конкурентных материалов: ${competitorScores.length}. Максимальное текстовое сходство: ${Math.round(maxCompetitorRisk * 100)}%.`
      : "Конкурентные материалы с текстом не сохранены — сравнение неполное.",
    `Внутренних статей для сравнения: ${otherArticles.length}.`,
    sources.length
      ? `Источников с текстом: ${sources.filter((source) => (source.notes ?? "").trim()).length} из ${sources.length}.`
      : "Источники не сохранены.",
  ].join(" ");

  return {
    sectionType: "originality",
    score: originalValue,
    riskLevel:
      completeness === "INSUFFICIENT_DATA"
        ? "GRAY"
        : findings.some((item) => severityAtLeast(item.severity, "HIGH"))
          ? "RED"
          : findings.length > 0
            ? "YELLOW"
            : "GREEN",
    completeness,
    summary,
    metrics: [
      metric(
        "original-value",
        originalValue,
        "Внутренняя эвристика самостоятельности. Не является юридической проверкой уникальности.",
        { competitorRiskScore, internalRiskScore, sourceRiskScore, originalMarkers },
        settings,
        completeness,
      ),
      metric(
        "competitor-similarity-risk",
        competitorRiskScore,
        "Риск сходства с сохранёнными материалами конкурентов.",
        { maxCompetitorRisk, compared: competitorScores.length },
        settings,
        competitorScores.length ? "COMPLETE" : "INSUFFICIENT_DATA",
      ),
      metric(
        "internal-similarity-risk",
        internalRiskScore,
        "Риск пересечения с другими статьями проекта.",
        { maxInternalSimilarity: internalRisk, compared: otherArticles.length },
        settings,
        otherArticles.length ? "COMPLETE" : "PARTIAL",
      ),
      metric(
        "source-derivation-risk",
        sourceRiskScore,
        "Риск пересказа источников без самостоятельного анализа.",
        { maxSourceSimilarity: sourceRisk, compared: sources.length },
        settings,
        sources.some((source) => (source.notes ?? "").trim()) ? "COMPLETE" : "PARTIAL",
      ),
      metric(
        "source-coverage",
        competitorScores.length && sources.length ? 80 : competitorScores.length || sources.length ? 45 : 10,
        "Полнота сохранённых источников и конкурентных материалов.",
        { competitorMaterials: competitorMaterials.length, sources: sources.length },
        settings,
        completeness,
      ),
    ],
    recommendations: [
      "Добавить собственный вывод или данные, которых нет у конкурентов.",
      "Развести повторяющиеся тезисы с другими статьями проекта.",
      "Сократить близкий пересказ источников и указать атрибуцию.",
    ],
    findings,
  };
}

function analyzeAiStyle(input: CriticInput): CriticSectionOutput {
  const { article, settings } = input;
  const markdown = article.markdown;
  const paragraphs = splitParagraphs(markdown);
  const sentences = splitSentences(markdown);
  const findings: CriticFindingOutput[] = [];
  const totals: Record<string, number> = {};

  const templateMatches = TEMPLATE_PHRASES.flatMap((pattern) => collectPattern(markdown, pattern));
  totals.template = templateMatches.length;
  if (templateMatches.length > 0) {
    const first = templateMatches[0];
    findings.push(
      finding(
        "ai-style",
        {
          category: "TEMPLATE_TRANSITION",
          severity: templateMatches.length >= 5 ? "MEDIUM" : "LOW",
          title: "Шаблонные переходы и вводные конструкции",
          description: `Найдено шаблонных конструкций: ${templateMatches.length}. Это стилистический сигнал, а не определение авторства.`,
          articleExcerpt: first.excerpt,
          articleStart: first.start,
          articleEnd: first.end,
          evidence: {
            type: "TEMPLATE_STYLE",
            matches: templateMatches.slice(0, 10).map((item) => item.match),
            count: templateMatches.length,
          },
          recommendation: "Убрать часть вводных конструкций, оставить только те, которые несут смысл.",
        },
        settings,
      ),
    );
  }

  const vagueMatches = collectPattern(markdown, VAGUE_SOURCE);
  totals.vague = vagueMatches.length;
  if (vagueMatches.length > 0) {
    findings.push(
      finding(
        "ai-style",
        {
          category: "VAGUE_SOURCE",
          severity: vagueMatches.length >= 2 ? "HIGH" : "MEDIUM",
          title: "Неопределённые ссылки без источника",
          description: "В тексте есть ссылки на «многие компании» или «исследования» без конкретного источника. Читатель не может проверить утверждение.",
          articleExcerpt: vagueMatches[0].excerpt,
          articleStart: vagueMatches[0].start,
          articleEnd: vagueMatches[0].end,
          evidence: {
            type: "VAGUE_SOURCE",
            matches: vagueMatches.map((item) => item.match).slice(0, 10),
            count: vagueMatches.length,
          },
          recommendation: "Указать конкретный источник или переформулировать как экспертное наблюдение.",
        },
        settings,
      ),
    );
  }

  const overconfident = collectPattern(markdown, OVERCONFIDENT);
  totals.overconfident = overconfident.length;
  if (overconfident.length > 0) {
    findings.push(
      finding(
        "ai-style",
        {
          category: "OVERCONFIDENT",
          severity: "MEDIUM",
          title: "Избыточная уверенность без доказательств",
          description: "Найдены абсолютные утверждения. Добавьте ограничения или источник.",
          articleExcerpt: overconfident[0].excerpt,
          articleStart: overconfident[0].start,
          articleEnd: overconfident[0].end,
          evidence: { matches: overconfident.map((item) => item.match).slice(0, 10) },
          recommendation: "Заменить абсолютные формулировки на проверяемые и указать условия.",
        },
        settings,
      ),
    );
  }

  const abstract = collectPattern(markdown, ABSTRACT_EXAMPLE);
  totals.abstract = abstract.length;
  if (abstract.length > 0) {
    findings.push(
      finding(
        "ai-style",
        {
          category: "ABSTRACT_EXAMPLE",
          severity: "LOW",
          title: "Абстрактные примеры",
          description: "Примеры выглядят обобщёнными. Проверьте, можно ли заменить их реальным кейсом или конкретными данными.",
          articleExcerpt: abstract[0].excerpt,
          articleStart: abstract[0].start,
          articleEnd: abstract[0].end,
          evidence: { matches: abstract.map((item) => item.match).slice(0, 10) },
          recommendation: "Добавить конкретный пример с условиями, действиями и результатом.",
        },
        settings,
      ),
    );
  }

  const paragraphVarianceValue = paragraphVariance(paragraphs);
  totals.paragraphVariance = Math.round(paragraphVarianceValue * 100);
  if (paragraphs.length >= 4 && paragraphVarianceValue < 0.18) {
    findings.push(
      finding(
        "ai-style",
        {
          category: "UNIFORM_RHYTHM",
          severity: "LOW",
          title: "Однотипная длина абзацев",
          description: "Абзацы близки по размеру. Это создаёт механический ритм; проверьте, нужны ли все блоки одинаковой длины.",
          articleExcerpt: paragraphs[0]?.slice(0, 240) ?? null,
          evidence: {
            paragraphs: paragraphs.length,
            coefficientOfVariation: Number(paragraphVarianceValue.toFixed(2)),
          },
          recommendation: "Объединить или разбить абзацы там, где это помогает смыслу.",
        },
        settings,
      ),
    );
  }

  const sentenceVarianceValue = sentenceVariance(sentences);
  totals.sentenceVariance = Math.round(sentenceVarianceValue * 100);
  if (sentences.length >= 8 && sentenceVarianceValue < 0.22) {
    findings.push(
      finding(
        "ai-style",
        {
          category: "UNIFORM_RHYTHM",
          severity: "LOW",
          title: "Однотипный синтаксический ритм",
          description: "Предложения близки по длине и структуре. Проверьте, нет ли повторяющегося ритма.",
          articleExcerpt: sentences[0]?.slice(0, 240) ?? null,
          evidence: {
            sentences: sentences.length,
            coefficientOfVariation: Number(sentenceVarianceValue.toFixed(2)),
          },
          recommendation: "Чередовать короткие и длинные предложения только там, где это естественно.",
        },
        settings,
      ),
    );
  }

  const listLines = markdown.split(/\r?\n/).filter((line) => /^\s*[-*]\s+/.test(line));
  if (listLines.length >= 4) {
    const listLengths = listLines.map((line) => line.replace(/^\s*[-*]\s+/, "").split(/\s+/).length);
    const mean = listLengths.reduce((sum, value) => sum + value, 0) / listLengths.length;
    const spread = mean
      ? Math.sqrt(listLengths.reduce((sum, value) => sum + (value - mean) ** 2, 0) / listLengths.length) / mean
      : 1;
    if (spread < 0.2) {
      findings.push(
        finding(
          "ai-style",
          {
            category: "SYMMETRIC_LIST",
            severity: "LOW",
            title: "Симметричный список",
            description: "Пункты списка почти одинаковой длины. Проверьте, не добавлены ли они для формы, а не для содержания.",
            articleExcerpt: listLines.slice(0, 6).join("\n"),
            evidence: { items: listLines.length, spread: Number(spread.toFixed(2)) },
            recommendation: "Оставить только содержательные пункты, различающиеся по смыслу и глубине.",
          },
          settings,
        ),
      );
    }
  }

  const transitionMatches = collectPattern(markdown, REPEATED_TRANSITIONS);
  totals.transitions = transitionMatches.length;
  if (transitionMatches.length >= 8) {
    findings.push(
      finding(
        "ai-style",
        {
          category: "TEMPLATE_TRANSITION",
          severity: "LOW",
          title: "Частые однотипные переходы",
          description: `Найдено ${transitionMatches.length} повторяющихся переходов. Это может делать текст монотонным.`,
          articleExcerpt: transitionMatches[0].excerpt,
          evidence: { count: transitionMatches.length },
          recommendation: "Убрать часть переходов и перестроить связи между абзацами.",
        },
        settings,
      ),
    );
  }

  const mainQuery = input.brief?.mainQuery?.trim().toLowerCase();
  if (mainQuery) {
    const words = markdown.split(/\s+/).filter(Boolean).length;
    const occurrences = markdown.toLowerCase().split(mainQuery).length - 1;
    if (words > 0 && occurrences / words > 0.012) {
      findings.push(
        finding(
          "ai-style",
          {
            category: "SEO_REPETITION",
            severity: "MEDIUM",
            title: "Механическое повторение основного запроса",
            description: `Основной запрос встречается ${occurrences} раз на ${words} слов. Это может ухудшать естественность.`,
            articleExcerpt: mainQuery,
            evidence: { mainQuery, occurrences, words },
            recommendation: "Заменить часть вхождений синонимами и переформулировать без потери интента.",
          },
          settings,
        ),
      );
    }
  }

  if (!LIMITATION_WORDS.test(markdown) && markdown.split(/\s+/).length > 400) {
    findings.push(
      finding(
        "ai-style",
        {
          category: "NO_LIMITATIONS",
          severity: "MEDIUM",
          title: "Нет ограничений и условий",
          description: "Статья выглядит слишком гладкой: не указано, когда подход не работает и какие есть риски.",
          articleExcerpt: paragraphs[0]?.slice(0, 240) ?? null,
          evidence: { limitationMarkers: 0 },
          recommendation: "Добавить ограничения, условия применимости и возможные минусы.",
        },
        settings,
      ),
    );
  }

  if (!EXPERT_WORDS.test(markdown) && !/я\s|мы\s|наш\s/i.test(markdown)) {
    findings.push(
      finding(
        "ai-style",
        {
          category: "NO_AUTHOR_POSITION",
          severity: "LOW",
          title: "Нет авторской позиции",
          description: "В тексте нет явной профессиональной позиции или наблюдений от первого лица.",
          articleExcerpt: paragraphs[0]?.slice(0, 240) ?? null,
          evidence: { expertMarkers: 0 },
          recommendation: "Добавить профессиональное наблюдение или позицию, если она подтверждена опытом.",
        },
        settings,
      ),
    );
  }

  const risk = percent(
    Math.min(
      100,
      templateMatches.length * 8 +
        vagueMatches.length * 12 +
        overconfident.length * 6 +
        abstract.length * 4 +
        (paragraphs.length >= 4 && paragraphVarianceValue < 0.18 ? 10 : 0) +
        (sentences.length >= 8 && sentenceVarianceValue < 0.22 ? 10 : 0) +
        (transitionMatches.length >= 8 ? 6 : 0),
    ),
  );

  const completeness: CriticCompleteness = markdown.trim() ? "COMPLETE" : "INSUFFICIENT_DATA";
  return {
    sectionType: "ai-style",
    score: percent(100 - risk),
    riskLevel: completeness === "INSUFFICIENT_DATA" ? "GRAY" : risk >= 60 ? "RED" : risk >= 30 ? "YELLOW" : "GREEN",
    completeness,
    summary: `Найдено шаблонных признаков: ${templateMatches.length}; неопределённых ссылок: ${vagueMatches.length}. Это не определение авторства и не AI-detector.`,
    metrics: [
      metric(
        "template-style-risk",
        risk,
        "Внутренняя эвристика шаблонности. Не является AI-detector и не доказывает авторство.",
        { ...totals, templateMatches: templateMatches.length, vagueMatches: vagueMatches.length },
        settings,
        completeness,
      ),
    ],
    recommendations: [
      "Заменить общие ссылки на конкретные источники.",
      "Добавить ограничения и профессиональную позицию.",
      "Проверить, не повторяется ли один и тот же ритм и одни и те же переходы.",
    ],
    findings,
  };
}

function analyzeAddedValue(input: CriticInput): CriticSectionOutput {
  const { article, brief, expertAnswers, settings, environment } = input;
  const markdown = article.markdown;
  const paragraphs = splitParagraphs(markdown);
  const findings: CriticFindingOutput[] = [];
  const missingInputs: string[] = [];
  const mainQuery = brief?.mainQuery?.trim().toLowerCase();
  const firstScreen = markdown.slice(0, 900).toLowerCase();
  const hasDirectAnswer = Boolean(
    (mainQuery && firstScreen.includes(mainQuery)) ||
      /(короткий ответ|прямой ответ|ответ:)/i.test(firstScreen) ||
      paragraphs[0]?.length > 200,
  );
  if (!hasDirectAnswer) {
    findings.push(
      finding(
        "added-value",
        {
          category: "MISSING_DIRECT_ANSWER",
          severity: "MEDIUM",
          title: "Нет прямого ответа в начале",
          description: "Читатель не получает короткий ответ на основной запрос в первом экране.",
          articleExcerpt: paragraphs[0]?.slice(0, 240) ?? null,
          evidence: { mainQuery: brief?.mainQuery ?? null, firstScreenLength: firstScreen.length },
          recommendation: "Добавить короткий ответ в первых 1–2 абзацах и затем раскрыть детали.",
        },
        settings,
      ),
    );
  }

  const practicalMarkers = (markdown.match(PRACTICAL_WORDS) ?? []).length;
  if (practicalMarkers < 3) {
    findings.push(
      finding(
        "added-value",
        {
          category: "MISSING_PRACTICAL_STEPS",
          severity: "MEDIUM",
          title: "Недостаточно практических шагов",
          description: "В статье мало конкретных действий, критериев или проверяемых шагов.",
          articleExcerpt: paragraphs[0]?.slice(0, 240) ?? null,
          evidence: { practicalMarkers },
          recommendation: "Добавить последовательность действий, чек-лист или критерии проверки.",
        },
        settings,
      ),
    );
  }

  if (!LIMITATION_WORDS.test(markdown)) {
    findings.push(
      finding(
        "added-value",
        {
          category: "NO_LIMITATIONS",
          severity: "MEDIUM",
          title: "Не указаны ограничения подхода",
          description: "Нет условий, при которых рекомендации не работают. Это снижает практическую ценность.",
          articleExcerpt: paragraphs[0]?.slice(0, 240) ?? null,
          evidence: { limitationMarkers: 0 },
          recommendation: "Добавить ограничения, риски и случаи, когда подход не подходит.",
        },
        settings,
      ),
    );
  }

  const hasExample = /(пример|кейс|например|в проекте|на практике)/i.test(markdown);
  if (!hasExample) {
    findings.push(
      finding(
        "added-value",
        {
          category: "MISSING_EXAMPLE",
          severity: "LOW",
          title: "Нет конкретного примера",
          description: "Пример или кейс не найден. Абстрактные рекомендации сложнее применить.",
          articleExcerpt: paragraphs[0]?.slice(0, 240) ?? null,
          evidence: { exampleMarkers: 0 },
          recommendation: "Добавить реальный пример с условиями, действиями и результатом.",
        },
        settings,
      ),
    );
  }

  const answered = expertAnswers.filter(
    (answer) => answer.status === "answered" && Boolean(answer.answer?.trim()),
  );
  const kind = brief?.expertDataKind ?? "NONE";
  const expertCap = kind === "REAL" ? 100 : kind === "TEST" ? 50 : kind === "SYNTHETIC" ? 25 : 10;
  let expertScore = Math.min(expertCap, answered.length * 18 + (EXPERT_WORDS.test(markdown) ? 15 : 0));
  if (brief?.expertQuestions && answered.length === 0) {
    missingInputs.push("CRITIC_EXPERT_INPUT");
    expertScore = Math.min(expertScore, 10);
  }
  if (kind !== "REAL") {
    findings.push(
      finding(
        "added-value",
        {
          category: "EXPERT_DATA_NOT_REAL",
          severity: environment === "PRODUCTION" ? "HIGH" : "INFO",
          title: "Экспертные данные не REAL",
          description: `Тип экспертных данных: ${kind}. Это не позволяет считать экспертный вклад достаточным для production.`,
          articleExcerpt: null,
          evidence: { expertDataKind: kind, answered: answered.length, required: Boolean(brief?.expertQuestions) },
          recommendation: "Получить реальные экспертные ответы или не использовать материал как production-ready.",
        },
        settings,
      ),
    );
  }

  const practicalScore = percent(
    (hasDirectAnswer ? 20 : 0) +
      Math.min(25, practicalMarkers * 5) +
      (LIMITATION_WORDS.test(markdown) ? 15 : 0) +
      (hasExample ? 15 : 0) +
      (/(критери|чек-лист|чеклист|шаг)/i.test(markdown) ? 15 : 0) +
      (brief?.practicalMaterials ? 10 : 0) +
      (brief?.expectedResult ? 5 : 0),
  );

  const completeness: CriticCompleteness = !markdown.trim()
    ? "INSUFFICIENT_DATA"
    : !brief
      ? "PARTIAL"
      : "COMPLETE";
  return {
    sectionType: "added-value",
    score: practicalScore,
    riskLevel:
      completeness === "INSUFFICIENT_DATA"
        ? "GRAY"
        : findings.some((item) => severityAtLeast(item.severity, "HIGH"))
          ? "RED"
          : findings.length > 0
            ? "YELLOW"
            : "GREEN",
    completeness,
    summary: `Практических маркеров: ${practicalMarkers}. Ответов эксперта: ${answered.length}. Тип экспертных данных: ${kind}.`,
    metrics: [
      metric(
        "expert-contribution",
        expertScore,
        "Вклад экспертного опыта. Ограничен типом expertDataKind и не может сделать TEST-материал productionReady.",
        { expertDataKind: kind, answered: answered.length, cap: expertCap },
        settings,
        completeness,
      ),
      metric(
        "practical-value",
        practicalScore,
        "Применимость рекомендаций, шагов, критериев и ограничений.",
        { practicalMarkers, hasDirectAnswer, hasExample },
        settings,
        completeness,
      ),
    ],
    recommendations: [
      "Добавить короткий прямой ответ в начало.",
      "Добавить конкретные шаги, критерии и ограничения.",
      "Если экспертный вклад обязателен, получить ответы реального эксперта.",
    ],
    findings,
  };
}

function competitorTopics(materials: CriticSourceInput[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const material of materials) {
    const headings = extractHeadings(`${material.title}\n${material.notes ?? ""}`);
    for (const heading of new Set(headings.map(normalizeCriticText))) {
      counts.set(heading, (counts.get(heading) ?? 0) + 1);
    }
  }
  return counts;
}

function analyzeCompetitorChallenge(input: CriticInput): CriticSectionOutput {
  const { article, brief, competitorMaterials, settings } = input;
  const markdown = article.markdown;
  const findings: CriticFindingOutput[] = [];
  const missingInputs: string[] = [];
  const topics = competitorTopics(competitorMaterials);
  const ourText = normalizeCriticText(`${article.title}\n${markdown}`);
  const totalMaterials = competitorMaterials.length;

  for (const [topic, count] of topics.entries()) {
    if (count < 2 && totalMaterials > 2) continue;
    if (!ourText.includes(topic)) {
      findings.push(
        finding(
          "competitor-challenge",
          {
            category: "MISSING_COMPETITOR_COVERAGE",
            severity: count >= Math.max(2, Math.ceil(totalMaterials * 0.6)) ? "HIGH" : "MEDIUM",
            title: "Конкурентный блок не покрыт",
            description: `Тема «${topic}» встречается у конкурентов, но не раскрыта в статье.`,
            articleExcerpt: markdown.slice(0, 240),
            comparisonExcerpt: topic,
            evidence: {
              type: "COMPETITOR_HEADING_GAP",
              topic,
              competitorCount: count,
              totalMaterials,
            },
            recommendation: `Добавить раздел или абзац по теме «${topic}» либо объяснить, почему она не нужна.`,
          },
          settings,
        ),
      );
    }
  }

  const painTerms = tokenSet(`${brief?.pain ?? ""} ${brief?.need ?? ""}`);
  const coveredPain = [...painTerms].filter((term) => ourText.includes(term)).length;
  if (painTerms.size > 0 && coveredPain / painTerms.size < 0.4) {
    findings.push(
      finding(
        "competitor-challenge",
        {
          category: "MISSING_COMPETITOR_COVERAGE",
          severity: "MEDIUM",
          title: "Боль и потребность раскрыты слабо",
          description: "Статья мало использует формулировки боли и потребности из ТЗ.",
          articleExcerpt: markdown.slice(0, 240),
          evidence: {
            painTerms: [...painTerms].slice(0, 20),
            covered: coveredPain,
            total: painTerms.size,
          },
          recommendation: "Связать решение с болью и потребностью читателя явно.",
        },
        settings,
      ),
    );
  }

  const expertAnswers = input.expertAnswers.filter(
    (answer) => answer.status === "answered" && answer.answer?.trim(),
  );
  const onlyWeHave = [
    expertAnswers.length > 0 ? `экспертные ответы: ${expertAnswers.length}` : null,
    brief?.uniqueAngle ? "уникальный угол из ТЗ" : null,
    brief?.practicalMaterials ? "практические материалы проекта" : null,
    /\d+[%№]|\d{4}/.test(markdown) ? "собственные числовые данные" : null,
  ].filter(Boolean);

  const unanswered = (brief?.faq ?? "")
    .split("\n")
    .map((line) => line.replace(/^\d+\.\s*/, "").trim())
    .filter((line) => line.length > 15)
    .filter((question) => {
      const tokens = tokenSet(question);
      const covered = [...tokens].filter((token) => ourText.includes(token)).length;
      return tokens.size > 0 && covered / tokens.size < 0.35;
    });

  for (const question of unanswered.slice(0, 8)) {
    findings.push(
      finding(
        "competitor-challenge",
        {
          category: "UNANSWERED_QUESTION",
          severity: "LOW",
          title: "Вопрос из ТЗ остался без ответа",
          description: `В статье не найден явный ответ на вопрос: «${question}».`,
          articleExcerpt: markdown.slice(0, 240),
          comparisonExcerpt: question,
          evidence: { question },
          recommendation: "Добавить ответ или вынести вопрос в отдельный раздел.",
        },
        settings,
      ),
    );
  }

  if (totalMaterials === 0) {
    missingInputs.push("CRITIC_MISSING_COMPETITORS");
  } else if (topics.size === 0) {
    missingInputs.push("CRITIC_COMPETITOR_TEXT_MISSING");
  }

  const completeness: CriticCompleteness =
    !markdown.trim() || !brief
      ? "INSUFFICIENT_DATA"
      : totalMaterials === 0 || topics.size === 0
        ? "PARTIAL"
        : "COMPLETE";

  const coveragePenalty = Math.min(
    45,
    findings.filter((item) => item.category === "MISSING_COMPETITOR_COVERAGE").length * 10,
  );
  const advantage = percent(
    55 +
      Math.min(25, onlyWeHave.length * 8) +
      (expertAnswers.length ? 10 : 0) +
      (brief?.uniqueAngle ? 10 : 0) -
      coveragePenalty -
      unanswered.length * 3,
  );

  const hasCritical = findings.some((item) => severityAtLeast(item.severity, "CRITICAL"));
  const hasHigh = findings.some((item) => severityAtLeast(item.severity, "HIGH"));
  const verdict: CriticVerdict =
    hasCritical || completeness === "INSUFFICIENT_DATA"
      ? "RESEARCH_MORE"
      : hasHigh || advantage < 45
        ? "REVISE"
        : "PUBLISH";

  const summary = [
    `Сохранённых конкурентных материалов: ${totalMaterials}.`,
    `Общих конкурентных тем: ${topics.size}.`,
    `Что есть только у нас: ${onlyWeHave.length ? onlyWeHave.join(", ") : "не найдено"}.`,
    `Вердикт: ${verdict}.`,
  ].join(" ");

  return {
    sectionType: "competitor-challenge",
    score: advantage,
    riskLevel: completeness === "INSUFFICIENT_DATA" ? "GRAY" : advantage >= 60 ? "GREEN" : advantage >= 40 ? "YELLOW" : "RED",
    completeness,
    summary,
    metrics: [
      metric(
        "competitor-advantage",
        advantage,
        "Внутренняя оценка содержательного преимущества над сохранёнными материалами конкурентов.",
        { totalMaterials, topics: topics.size, onlyWeHave, unanswered: unanswered.length },
        settings,
        completeness,
      ),
      metric(
        "source-coverage",
        totalMaterials === 0 ? 10 : topics.size > 0 ? Math.min(100, 40 + totalMaterials * 10) : 35,
        "Полнота конкурентных материалов для challenge-анализа.",
        { totalMaterials, topics: topics.size },
        settings,
        completeness,
      ),
    ],
    recommendations: [
      "Добавить блоки, которые есть у большинства конкурентов, если они релевантны запросу.",
      "Усилить то, чего нет у конкурентов: экспертный опыт, данные, ограничения.",
      "Ответить на оставшиеся вопросы из ТЗ.",
    ],
    findings,
  };
}

/**
 * Проверяет, покрывает ли множество токенов статьи значимую часть фразы
 * (боль/потребность/запрос из исследования). Порог ~40% значимых слов.
 */
function textCoversTokens(articleTokens: Set<string>, phrase: string): boolean {
  const phraseTokens = tokenSet(phrase);
  if (phraseTokens.size === 0) return false;
  let hits = 0;
  for (const token of phraseTokens) {
    if (articleTokens.has(token)) hits += 1;
  }
  return hits / phraseTokens.size >= 0.4;
}

/**
 * Секция «Соответствие исследованию»: сверяет материал с Research Decision Context.
 *
 * Принципы формулировок (UX Phase B):
 * - вероятностные последствия («может снизить ожидаемый отклик»),
 * - «слабо соответствует» вместо категоричных «не соответствует»,
 * - «рекомендуется проверить» вместо требования.
 * Критик не утверждает про низкий охват/отписки — только про возможное
 * снижение отклика и слабое соответствие интересам аудитории.
 */
function analyzeResearchFit(input: CriticInput): CriticSectionOutput {
  const research = input.researchContext ?? null;
  const findings: CriticFindingOutput[] = [];

  const findingsSection = (
    summary: string,
    metrics: CriticMetricOutput[],
    recommendations: string[],
    completeness: CriticCompleteness,
  ): CriticSectionOutput => {
    const score = metrics.length
      ? Math.round(
          metrics.reduce((acc, item) => acc + item.value, 0) / metrics.length,
        )
      : completeness === "INSUFFICIENT_DATA"
        ? 0
        : 50;
    const riskLevel: CriticRiskLevel =
      completeness === "INSUFFICIENT_DATA"
        ? "GRAY"
        : score >= 70
          ? "GREEN"
          : score >= 45
            ? "YELLOW"
            : "RED";
    return {
      sectionType: "research-fit",
      score,
      riskLevel,
      completeness,
      summary,
      metrics,
      recommendations,
      findings,
    };
  };

  if (!research) {
    const missing = metric(
      "research-audience-fit",
      0,
      "Исследование аудитории и темы отсутствует. Проверить соответствие материала интересам аудитории не по чему. Это не блокирует публикацию: раздел сообщает об ограничении проверки.",
      { researchContext: "missing" },
      input.settings,
      "PARTIAL",
    );
    findings.push({
      sectionType: "research-fit",
      category: "CRITIC_MISSING_RESEARCH_CONTEXT",
      severity: "INFO",
      status: "OPEN",
      title: "Исследование аудитории и темы отсутствует",
      description:
        "У проекта нет завершённого исследования, по которому можно проверить соответствие материала интересам аудитории. Это ограничение проверки, а не проблема материала.",
      evidence: { researchContext: "missing" },
      recommendation:
        "Запустить исследование аудитории и темы, чтобы критик мог сверять материалы с подтверждёнными данными.",
    });
    return findingsSection(
      "Исследование аудитории и темы не найдено. Проверка соответствия не выполнена.",
      [missing],
      [
        "Запустить исследование аудитории и темы.",
        "Проверить материал вручную: для кого он написан и какие боли закрывает.",
      ],
      "PARTIAL",
    );
  }

  const title = input.article.title;
  const markdown = input.article.markdown;
  const articleTokens = tokenSet(`${title}\n${markdown}`);

  const researchPains = research.pains.map((item) => item.title);
  const researchNeeds = research.needs.map((item) => item.title);
  const researchQueries = research.queries.map((item) => item.title);
  const researchGaps = research.gaps.map((item) => item.title);

  const audienceTokens = tokenSet(research.audience);
  const queryText = researchQueries.join("\n");

  const coveredPains = researchPains.filter((pain) => textCoversTokens(articleTokens, pain));
  const coveredNeeds = researchNeeds.filter((need) => textCoversTokens(articleTokens, need));

  const audienceOverlap = jaccard(articleTokens, audienceTokens);
  const painCoverage = researchPains.length
    ? coveredPains.length / researchPains.length
    : null;
  const needCoverage = researchNeeds.length
    ? coveredNeeds.length / researchNeeds.length
    : null;
  const queryOverlap = researchQueries.length ? jaccard(articleTokens, tokenSet(queryText)) : null;
  const gapCoverage = researchGaps.length
    ? researchGaps.filter((gap) => textCoversTokens(articleTokens, gap)).length /
      researchGaps.length
    : null;

  const metrics: CriticMetricOutput[] = [];
  const evidence: Record<string, unknown> = {
    researchId: research.researchId,
    researchType: research.researchType,
    evidenceStatus: research.evidenceStatus,
    completedAt: research.completedAt,
    audience: research.audience,
    painsTotal: researchPains.length,
    needsTotal: researchNeeds.length,
    queriesTotal: researchQueries.length,
    gapsTotal: researchGaps.length,
  };

  const audienceFitValue = Math.round(audienceOverlap * 100);
  metrics.push(
    metric(
      "research-audience-fit",
      audienceFitValue,
      `Пересечение материала с описанием аудитории исследования: ${audienceFitValue}%. ${research.pains.length || research.needs.length ? "Оценка вероятностная." : ""}`,
      { ...evidence, audienceOverlap, coveredPains: coveredPains.length },
      input.settings,
      research.pains.length || research.needs.length ? "COMPLETE" : "PARTIAL",
    ),
  );

  const topicalFitParts: number[] = [];
  if (painCoverage !== null) topicalFitParts.push(painCoverage);
  if (needCoverage !== null) topicalFitParts.push(needCoverage);
  if (queryOverlap !== null) topicalFitParts.push(queryOverlap);
  const topicalFitValue =
    topicalFitParts.length > 0
      ? Math.round((topicalFitParts.reduce((a, b) => a + b, 0) / topicalFitParts.length) * 100)
      : null;
  if (topicalFitValue !== null) {
    metrics.push(
      metric(
        "research-topical-fit",
        topicalFitValue,
        `Среднее покрытие подтверждённых болей, потребностей и запросов: ${topicalFitValue}%.`,
        {
          ...evidence,
          painCoverage,
          needCoverage,
          queryOverlap,
          coveredPains: coveredPains.map((pain) => pain.slice(0, 80)),
          coveredNeeds: coveredNeeds.map((need) => need.slice(0, 80)),
        },
        input.settings,
        "COMPLETE",
      ),
    );
  }

  if (painCoverage !== null && painCoverage < 0.3) {
    findings.push({
      sectionType: "research-fit",
      category: "RESEARCH_PAIN_COVERAGE_LOW",
      severity: "MEDIUM",
      status: "OPEN",
      title: "Подтверждённые боли аудитории раскрыты слабо",
      description: `Материал раскрывает ${coveredPains.length} из ${researchPains.length} подтверждённых болей аудитории. Это может снизить ожидаемый отклик.`,
      articleExcerpt: null,
      comparisonExcerpt: coveredPains.length
        ? coveredPains.slice(0, 3).join("; ")
        : researchPains.slice(0, 3).join("; "),
      evidence: { ...evidence, painCoverage, coveredPains: coveredPains.length },
      recommendation:
        "Рекомендуется проверить, какие боли из исследования должен закрывать материал, и усилить их раскрытие.",
    });
  }
  if (needCoverage !== null && needCoverage < 0.3) {
    findings.push({
      sectionType: "research-fit",
      category: "RESEARCH_NEED_COVERAGE_LOW",
      severity: "MEDIUM",
      status: "OPEN",
      title: "Подтверждённые потребности покрыты слабо",
      description: `Материал закрывает ${coveredNeeds.length} из ${researchNeeds.length} подтверждённых потребностей. Это может снизить ожидаемый отклик.`,
      articleExcerpt: null,
      comparisonExcerpt: coveredNeeds.length
        ? coveredNeeds.slice(0, 3).join("; ")
        : researchNeeds.slice(0, 3).join("; "),
      evidence: { ...evidence, needCoverage, coveredNeeds: coveredNeeds.length },
      recommendation:
        "Рекомендуется проверить, какие потребности из исследования обещает закрыть материал.",
    });
  }
  if (gapCoverage !== null && researchGaps.length > 0 && gapCoverage < 0.34) {
    findings.push({
      sectionType: "research-fit",
      category: "RESEARCH_GAP_UNADDRESSED",
      severity: "LOW",
      status: "OPEN",
      title: "Пробелы исследования не закрыты",
      description: `Материал не затрагивает большинство выявленных пробелов (${researchGaps.filter((gap) => markdown.toLowerCase().includes(gap.toLowerCase().slice(0, 20))).length} из ${researchGaps.length}). Материал может повторять уже имеющиеся в выдаче ответы, а не закрывать пробел.`,
      comparisonExcerpt: researchGaps.slice(0, 3).join("; "),
      evidence: { ...evidence, gapCoverage },
      recommendation: "Рекомендуется закрыть хотя бы один пробел из исследования как уникальный угол.",
    });
  }

  if (research.completedAt) {
    const ageDays = Math.floor(
      (Date.now() - Date.parse(research.completedAt)) / 86_400_000,
    );
    if (ageDays > 90) {
      findings.push({
        sectionType: "research-fit",
        category: "RESEARCH_DATA_STALE",
        severity: "INFO",
        status: "OPEN",
        title: "Данные исследования могли устареть",
        description: `Исследование завершено ${research.completedAt.slice(0, 10)} (${ageDays} дн. назад). Текущие интересы аудитории могли измениться; рекомендуется проверить актуальность.`,
        evidence: { ...evidence, ageDays },
        recommendation: "Обновить исследование и перепроверить выводы по материалу.",
      });
    }
  }
  if ((research.limitations ?? []).length > 0) {
    findings.push({
      sectionType: "research-fit",
      category: "RESEARCH_LIMITATIONS_PRESENT",
      severity: "INFO",
      status: "OPEN",
      title: "У исследования есть ограничения",
      description: `Ограничения исследования: ${(research.limitations ?? []).join("; ")}. Выводы раздела следует воспринимать с этими ограничениями.`,
      evidence: { ...evidence, limitations: research.limitations },
      recommendation: "Учесть ограничения при принятии решения по материалу.",
    });
  }

  const completeness: CriticCompleteness =
    research.pains.length === 0 && research.needs.length === 0 && research.queries.length === 0
      ? "INSUFFICIENT_DATA"
      : research.gaps.length === 0 || (research.limitations ?? []).length > 0
        ? "PARTIAL"
        : "COMPLETE";

  const summary = research
    ? `Аудитория: ${research.audience.slice(0, 140)}. Боли: ${researchPains.length}, потребности: ${researchNeeds.length}, запросы: ${researchQueries.length}, пробелы: ${researchGaps.length}. ${completeness === "INSUFFICIENT_DATA" ? "Данных для полной проверки мало." : ""}`
    : "Исследование отсутствует.";

  return findingsSection(
    summary,
    metrics,
    [
      painCoverage !== null && painCoverage < 0.3
        ? "Усилить раскрытие подтверждённых болей из исследования."
        : "",
      gapCoverage !== null && gapCoverage < 0.34 && researchGaps.length > 0
        ? "Закрыть пробел из исследования как уникальный угол."
        : "",
      "Проверить формулировки аудитории: для кого написан материал.",
    ].filter(Boolean),
    completeness,
  );
}

function combineVerdict(sections: CriticSectionOutput[], missingInputs: string[]): CriticVerdict {
  const all = sections.flatMap((section) => section.findings);
  if (all.some((item) => item.severity === "CRITICAL")) return "DO_NOT_PUBLISH";
  if (
    missingInputs.length > 0 ||
    sections.some((section) => section.completeness === "INSUFFICIENT_DATA")
  ) {
    return "RESEARCH_MORE";
  }
  if (
    all.some((item) => item.severity === "HIGH") ||
    sections.some((section) => section.riskLevel === "RED") ||
    sections.some((section) => section.score < 45)
  ) {
    return "REVISE";
  }
  return "PUBLISH";
}

function combineCompleteness(sections: CriticSectionOutput[]): CriticCompleteness {
  if (sections.some((section) => section.completeness === "INSUFFICIENT_DATA")) {
    return "PARTIAL";
  }
  if (sections.some((section) => section.completeness === "PARTIAL")) return "PARTIAL";
  return "COMPLETE";
}

export function analyzeArticleForCritic(input: CriticInput): CriticAnalysis {
  const mode = input.mode;
  const sectionBuilders: Record<CriticSectionType, (input: CriticInput) => CriticSectionOutput> = {
    originality: analyzeOriginality,
    "ai-style": analyzeAiStyle,
    "added-value": analyzeAddedValue,
    "competitor-challenge": analyzeCompetitorChallenge,
    "research-fit": analyzeResearchFit,
  };
  const requestedSections: CriticSectionType[] =
    mode === "full-review" ? [...CRITIC_SECTION_TYPES] : [mode as CriticSectionType];
  const sections = requestedSections.map((sectionType) => sectionBuilders[sectionType](input));
  const missingInputs: string[] = [];
  const needsComparison =
    mode === "originality" || mode === "competitor-challenge" || mode === "full-review";
  const needsAddedValue = mode === "added-value" || mode === "full-review";
  const needsResearch = mode === "research-fit" || mode === "full-review";
  if (needsComparison && input.competitorMaterials.length === 0) {
    missingInputs.push("CRITIC_MISSING_COMPETITORS");
  }
  if (needsComparison && input.sources.length === 0) {
    missingInputs.push("CRITIC_SOURCES_MISSING");
  }
  if (needsAddedValue && !input.brief) missingInputs.push("CRITIC_BRIEF_MISSING");
  if (needsResearch && !input.researchContext) {
    // Принцип «предупреждение вместо запрета»: отсутствие исследования —
    // не блокер. Вердикт RESEARCH_MORE сообщает о неполноте проверки
    // (секция research-fit уже PARTIAL + INFO), но не запрещает публикацию
    // и не переводит материал в DO_NOT_PUBLISH.
    missingInputs.push("CRITIC_MISSING_RESEARCH_CONTEXT");
  }
  if (
    needsAddedValue &&
    sections.some((section) =>
      section.findings.some((item) => item.category === "EXPERT_DATA_NOT_REAL"),
    )
  ) {
    missingInputs.push("CRITIC_EXPERT_INPUT");
  }

  const completeness = combineCompleteness(sections);
  const overallVerdict = combineVerdict(sections, missingInputs);
  const critical = sections
    .flatMap((section) => section.findings)
    .filter((item) => item.severity === "CRITICAL").length;
  const high = sections
    .flatMap((section) => section.findings)
    .filter((item) => item.severity === "HIGH").length;

  const summary = [
    `Режим: ${mode}. Полнота: ${completeness}.`,
    `Разделов: ${sections.length}. CRITICAL: ${critical}. HIGH: ${high}.`,
    sections.map((section) => `${section.sectionType}: ${section.summary}`).join(" "),
  ].join(" ");

  return {
    mode,
    sections,
    overallVerdict,
    completeness,
    summary,
    missingInputs: [...new Set(missingInputs)],
    modelInfo: {
      analyzer: "content-critic-heuristics",
      rulesVersion: input.settings.rulesVersion,
      mode,
      environment: input.environment,
      note: "Внутренние эвристики. Не AI-detector, не юридическая проверка плагиата и не прогноз поисковых позиций.",
    },
  };
}

export function criticFindingsHaveEvidence(findings: CriticFindingOutput[]): boolean {
  return findings.every(
    (item) =>
      Boolean(item.articleExcerpt?.trim() || item.comparisonExcerpt?.trim()) ||
      Object.keys(item.evidence ?? {}).length > 0,
  );
}

export function countBySeverity(findings: CriticFindingOutput[]): Record<string, number> {
  return findings.reduce<Record<string, number>>((acc, item) => {
    acc[item.severity] = (acc[item.severity] ?? 0) + 1;
    return acc;
  }, {});
}

export function severityRank(severity: string): number {
  return CRITIC_SEVERITIES.indexOf(severity as CriticSeverity);
}

export function verdictIsBlocking(verdict: string): boolean {
  return CRITIC_VERDICTS.includes(verdict as CriticVerdict) && verdict !== "PUBLISH";
}

export function completenessRank(completeness: string): number {
  return ["INSUFFICIENT_DATA", "PARTIAL", "COMPLETE"].indexOf(completeness);
}

export function isKnownSection(value: string): value is CriticSectionType {
  return CRITIC_SECTION_TYPES.includes(value as CriticSectionType);
}
