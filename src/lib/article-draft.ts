import type { KnowledgeBaseSnapshot } from "@/lib/knowledge-base";

type DraftBrief = {
  title: string | null;
  segment: string | null;
  readerSituation: string | null;
  pain: string | null;
  need: string | null;
  searchIntent: string | null;
  expectedResult: string | null;
  mainQuery: string | null;
  additionalQueries: string | null;
  competitorSolutions: string | null;
  competitorWeaknesses: string | null;
  informationGap: string | null;
  uniqueAngle: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  h1: string | null;
  outline: string | null;
  faq: string | null;
  requiredSources: string | null;
  practicalMaterials: string | null;
  internalLinks: string | null;
  cta: string | null;
  imagePlan: string | null;
  readinessCriteria: string | null;
  forbiddenClaims: string | null;
  expertQuestions: string | null;
};

type DraftExpertAnswer = {
  question: string;
  answer: string | null;
  expertName: string | null;
};

export type ArticleWorkflowStep = {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
};

export type ArticleDraft = {
  markdown: string;
  warnings: string[];
  seoWarnings: string[];
  workflow: ArticleWorkflowStep[];
  sourceFiles: string[];
};

const ABSTRACT_INTRO =
  /^(в современном мире|в наше время|сегодня всё больше|ни для кого не секрет|в условиях современного)/i;

const FORBIDDEN_PATTERNS: Array<{ pattern: RegExp; message: string }> = [
  { pattern: /№\s*1/i, message: "Обещание «№1» без источника." },
  { pattern: /лучш(ий|ая|ее|ие)\b/i, message: "Абсолютное утверждение «лучший»." },
  { pattern: /гарантир/i, message: "Гарантия результата." },
  { pattern: /(первая страница|топ[- ]?\d*|верх выдачи)/i, message: "Обещание места в поиске." },
  { pattern: /100\s*%/i, message: "Непроверяемое утверждение «100%»." },
  { pattern: /\bвсегда\b|\bникогда\b/i, message: "Абсолютное «всегда/никогда»." },
  { pattern: /самый\s+\w+/i, message: "Превосходная степень без доказательства." },
];

function outlineHeadings(outline: string | null): string[] {
  return (outline ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() && !/^Формат:/i.test(line.trim()))
    .filter((line) => !/^\d+\.\s*FAQ$/i.test(line.trim()))
    .filter((line) => !/^\d+\.\s*Что делать дальше/i.test(line.trim()));
}

function sectionContent(heading: string, brief: DraftBrief): string[] {
  const text = heading.toLowerCase();
  const parts: string[] = [];
  if (/(ситуац|контекст)/.test(text) && brief.readerSituation) {
    parts.push(brief.readerSituation);
  }
  if (/(почему|причин|проблем)/.test(text) && brief.pain) {
    parts.push(brief.pain);
  }
  if (/(подход|решени)/.test(text) && brief.uniqueAngle) {
    parts.push(brief.uniqueAngle);
  }
  if (/(практик|шаг)/.test(text) && brief.practicalMaterials) {
    parts.push(brief.practicalMaterials);
  }
  if (/(ошибк|ограничен)/.test(text)) {
    if (brief.competitorWeaknesses) parts.push(brief.competitorWeaknesses);
    if (brief.informationGap) parts.push(`Информационный пробел: ${brief.informationGap}`);
  }
  return parts;
}

function faqMarkdown(faq: string | null): string {
  const lines = (faq ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return "";

  const blocks: string[] = [];
  let current = "";
  for (const line of lines) {
    if (/^\d+\.\s*/.test(line)) {
      if (current) blocks.push(current);
      current = line.replace(/^\d+\.\s*/, "");
    } else if (current) {
      current += `\n${line}`;
    }
  }
  if (current) blocks.push(current);

  return blocks
    .map((block) => {
      const [question, ...rest] = block.split("\n");
      const answer = rest.join(" ").trim();
      return `### ${question}\n${answer || "TODO: ответить после экспертной проверки."}`;
    })
    .join("\n\n");
}

function expertQuotes(answers: DraftExpertAnswer[]): string {
  return answers
    .filter((answer) => answer.answer?.trim())
    .map(
      (answer) =>
        `> ${answer.answer!.trim()}\n>\n> — ${answer.expertName ?? "эксперт проекта"}`,
    )
    .join("\n\n");
}

export function auditArticleDraft(input: {
  markdown: string;
  title: string;
  seoTitle: string | null;
  seoDescription: string | null;
  mainQuery: string | null;
}): { warnings: string[]; seoWarnings: string[] } {
  const warnings: string[] = [];
  const firstBlock = input.markdown.replace(/^#.*$/m, "").trim().slice(0, 500);
  if (ABSTRACT_INTRO.test(firstBlock)) {
    warnings.push("Абстрактное вступление: начните с ситуации читателя.");
  }
  for (const { pattern, message } of FORBIDDEN_PATTERNS) {
    if (pattern.test(input.markdown)) warnings.push(message);
  }
  if (!input.markdown.trim()) warnings.push("Черновик пуст.");

  const seoWarnings: string[] = [];
  const title = input.seoTitle ?? input.title;
  if (title.length < 30 || title.length > 60) {
    seoWarnings.push("SEO title: рекомендуется 30–60 символов.");
  }
  if (!input.seoDescription || input.seoDescription.length < 70 || input.seoDescription.length > 160) {
    seoWarnings.push("SEO description: рекомендуется 70–160 символов.");
  }
  if (!/^#\s+/m.test(input.markdown)) {
    seoWarnings.push("В тексте нет H1.");
  }
  if ((input.markdown.match(/^##\s+/gm) ?? []).length < 3) {
    seoWarnings.push("Слишком мало H2: структура не покрывает тему.");
  }
  if (input.mainQuery) {
    const normalized = input.mainQuery.toLowerCase().trim();
    const haystack = `${title}\n${input.seoDescription ?? ""}\n${input.markdown}`.toLowerCase();
    if (!haystack.includes(normalized)) {
      seoWarnings.push(`Основной запрос «${input.mainQuery}» не встречается в тексте.`);
    }
    const occurrences = input.markdown.toLowerCase().split(normalized).length - 1;
    const words = input.markdown.split(/\s+/).filter(Boolean).length;
    if (words > 0 && occurrences / words > 0.01) {
      seoWarnings.push("Возможна механическая переспамленность основного запроса.");
    }
  }
  return { warnings, seoWarnings };
}

export function buildArticleDraft(input: {
  brief: DraftBrief;
  expertAnswers: DraftExpertAnswer[];
  knowledgeBase: KnowledgeBaseSnapshot;
  researchContext?: string | null;
}): ArticleDraft {
  const { brief, expertAnswers, knowledgeBase, researchContext } = input;
  const title = brief.h1 ?? brief.title ?? "Черновик статьи";
  const blocks: string[] = [`# ${title}`, ""];

  const directAnswer = brief.uniqueAngle ?? brief.expectedResult;
  if (directAnswer) {
    blocks.push(`**Короткий ответ.** ${directAnswer}`, "");
  }
  if (researchContext?.trim()) {
    blocks.push("## Данные исследования", "", researchContext.trim(), "");
  }
  if (brief.readerSituation) {
    blocks.push(brief.readerSituation, "");
  }

  for (const heading of outlineHeadings(brief.outline)) {
    const isSubheading = /^\s{2,}/.test(heading);
    const label = heading.trim().replace(/^\d+(\.\d+)*\.\s*/, "");
    blocks.push(`${isSubheading ? "###" : "##"} ${label}`, "");
    const content = sectionContent(heading, brief);
    if (content.length) blocks.push(...content, "");
  }

  const quotes = expertQuotes(expertAnswers);
  if (quotes) {
    blocks.push("## Экспертный комментарий", "", quotes, "");
  }

  if (brief.informationGap || brief.competitorWeaknesses) {
    blocks.push("## Ограничения", "");
    if (brief.informationGap) blocks.push(`Что важно проверить: ${brief.informationGap}`, "");
    if (brief.competitorWeaknesses) blocks.push(brief.competitorWeaknesses, "");
  }

  if (brief.practicalMaterials) {
    blocks.push("## Практический шаг", "", brief.practicalMaterials, "");
  }

  const faq = faqMarkdown(brief.faq);
  if (faq) blocks.push("## FAQ", "", faq, "");

  if (brief.requiredSources) {
    blocks.push("## Источники и проверка", "", brief.requiredSources, "");
  }

  if (brief.cta) {
    blocks.push("## Что сделать дальше", "", brief.cta, "");
  }

  const markdown = `${blocks.join("\n").replace(/\n{3,}/g, "\n\n").trim()}\n`;
  const audit = auditArticleDraft({
    markdown,
    title,
    seoTitle: brief.metaTitle,
    seoDescription: brief.metaDescription,
    mainQuery: brief.mainQuery,
  });

  const workflow: ArticleWorkflowStep[] = [
    {
      key: "knowledge-base",
      label: "База знаний прочитана",
      ok: knowledgeBase.files.length > 0,
      detail: knowledgeBase.files.length
        ? `Файлы: ${knowledgeBase.files.join(", ")}`
        : "Файлы базы знаний не найдены.",
    },
    {
      key: "research-context",
      label: "Исследование прочитано",
      ok: Boolean(researchContext?.trim()),
      detail: researchContext?.trim()
        ? "Research Decision Context добавлен в черновик с provenance."
        : "Утверждённого исследования нет; черновик создан без данных исследования.",
    },
    { key: "brief", label: "ТЗ прочитано", ok: true, detail: "Поля ТЗ перенесены в черновик." },
    {
      key: "expert",
      label: "Экспертные ответы прочитаны",
      ok: true,
      detail: `Ответов: ${expertAnswers.filter((answer) => answer.answer?.trim()).length}.`,
    },
    {
      key: "sources",
      label: "Источники проверены",
      ok: Boolean(brief.requiredSources?.trim()),
      detail: brief.requiredSources?.trim()
        ? "Список источников взят из ТЗ; ссылки и даты проверить вручную."
        : "В ТЗ нет списка источников.",
    },
    {
      key: "direct-answer",
      label: "Прямой ответ сформулирован",
      ok: Boolean(directAnswer?.trim()),
      detail: directAnswer ? "Короткий ответ добавлен в начало." : "Нужен уникальный угол или результат.",
    },
    { key: "draft", label: "Первый черновик подготовлен", ok: true, detail: "Создана версия v1." },
    {
      key: "claims",
      label: "Утверждения проверены",
      ok: audit.warnings.length === 0,
      detail: audit.warnings.length
        ? `Предупреждения: ${audit.warnings.join("; ")}`
        : "Запрещённых утверждений не найдено.",
    },
    {
      key: "seo",
      label: "SEO проверено",
      ok: audit.seoWarnings.length === 0,
      detail: audit.seoWarnings.length
        ? `Замечания: ${audit.seoWarnings.join("; ")}`
        : "Метаданные и структура в порядке.",
    },
    {
      key: "human",
      label: "Человеческая редактура",
      ok: false,
      detail: "Выполняется редактором в Markdown-редакторе.",
    },
    {
      key: "final",
      label: "Итоговая версия",
      ok: false,
      detail: "Нужно утвердить статью после проверки.",
    },
  ];

  return {
    markdown,
    warnings: [...audit.warnings, ...audit.seoWarnings],
    seoWarnings: audit.seoWarnings,
    workflow,
    sourceFiles: knowledgeBase.files,
  };
}
