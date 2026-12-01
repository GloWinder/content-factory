import { diffLines, diffSummary, type DiffLine } from "@/lib/diff";
import { countWords, estimateReadingTime } from "@/lib/markdown";
import {
  checkInvariants,
  hashText,
  normalizeMarkdown,
  runHumanEditing,
  splitMarkdownSections,
  type HumanEditingMode,
} from "@/lib/content-pipeline";

/**
 * Редакторский контур MODEL_BACKED: детерминированный quality review по 11 осям
 * и детерминированная редакторская правка поверх уже существующего черновика.
 *
 * Модуль не делает model call и не обращается к БД: он только считает.
 * Персистенс — в editorial-revision-service.ts.
 */

export const QUALITY_AXES = [
  "LANGUAGE",
  "AUDIENCE",
  "CONCEPT",
  "BRIEF",
  "CTA",
  "MANDATORY_PROVISIONS",
  "FORBIDDEN_CLAIMS",
  "UNSUPPORTED_GENERALIZATIONS",
  "LENGTH",
  "CHANNEL",
  "MARKDOWN",
] as const;
export type QualityAxis = (typeof QUALITY_AXES)[number];

export const QUALITY_AXIS_LABELS: Record<QualityAxis, string> = {
  LANGUAGE: "Язык",
  AUDIENCE: "Аудитория",
  CONCEPT: "Концепция",
  BRIEF: "ТЗ (Brief)",
  CTA: "CTA",
  MANDATORY_PROVISIONS: "Обязательные положения",
  FORBIDDEN_CLAIMS: "Запрещённые утверждения",
  UNSUPPORTED_GENERALIZATIONS: "Неподтверждённые обобщения",
  LENGTH: "Длина",
  CHANNEL: "Канал",
  MARKDOWN: "Markdown",
};

export type QualityAxisStatus = "PASS" | "WARN" | "FAIL";
export type QualityAxisSeverity = "INFO" | "WARNING" | "BLOCKING";

export type QualityAxisResult = {
  axis: QualityAxis;
  label: string;
  status: QualityAxisStatus;
  severity: QualityAxisSeverity;
  findings: string[];
  evidence: string[];
  /** Проблему можно снять детерминированной правкой без модели. */
  autoFixable: boolean;
};

export type QualityReview = {
  runAt: string;
  language: string;
  channel: string;
  axes: QualityAxisResult[];
  summary: { pass: number; warn: number; fail: number };
  verdict: "PASS" | "NEEDS_REVISION" | "BLOCKING";
  blockingCount: number;
  humanRequiredCount: number;
};

export type QualityReviewInput = {
  markdown: string;
  title: string;
  language?: string | null;
  channel?: string | null;
  targetCharacters?: number | null;
  brief?: {
    targetAudience?: string | null;
    segment?: string | null;
    uniqueAngle?: string | null;
    outline?: string | null;
    keyPoints?: string | null;
    cta?: string | null;
    requiredSources?: string | null;
    forbiddenClaims?: string | null;
  } | null;
  concept?: {
    angle?: string | null;
    readerPromise?: string | null;
    structure?: string[] | null;
    cta?: string | null;
    targetCharacters?: number | null;
    format?: string | null;
  } | null;
  /** Подтверждённые human-снимки (Brief/Concept snapshot из FactoryVariant). */
  snapshots?: { briefSnapshot?: string | null; conceptSnapshot?: string | null } | null;
};

const CHANNEL_TARGETS: Record<string, { characters: number; min: number; max: number }> = {
  DZEN: { characters: 3700, min: 2600, max: 5200 },
  OWN_WEBSITE: { characters: 4000, min: 2600, max: 7000 },
};

export function normalizeChannel(channel: string | null | undefined): string {
  const value = (channel ?? "").toUpperCase();
  if (value.includes("DZEN") || value.includes("ДЗЕН")) return "DZEN";
  if (/(^|[^A-Z])OWN/.test(value) || value.includes("SITE") || value.includes("WEB") || value.includes("САЙТ")) {
    return "OWN_WEBSITE";
  }
  return value || "UNKNOWN";
}

/** Целевая длина канала из профиля канала (без обращения к БД). */
export function channelTargetCharacters(channel: string | null | undefined): number | null {
  return CHANNEL_TARGETS[normalizeChannel(channel)]?.characters ?? null;
}

function significantTokens(input: string | null | undefined, minLength = 5): string[] {
  if (!input) return [];
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const raw of input.toLowerCase().split(/[^\p{L}\p{N}-]+/u)) {
    const token = raw.trim();
    if (token.length < minLength) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    tokens.push(token);
  }
  return tokens;
}

function stemOf(token: string): string {
  return token.length <= 5 ? token : token.slice(0, Math.max(5, token.length - 2));
}

/** Доля токенов, у которых в тексте есть словоформа по началу слова. */
function coverage(tokens: string[], markdown: string): { found: string[]; missing: string[] } {
  const lower = markdown.toLowerCase();
  const found: string[] = [];
  const missing: string[] = [];
  for (const token of tokens) {
    if (lower.includes(stemOf(token))) found.push(token);
    else missing.push(token);
  }
  return { found, missing };
}

function markdownLines(input: string | null | undefined): string[] {
  if (!input) return [];
  return input
    .split(/\r?\n|;/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((line) => line.length >= 6);
}

const CYRILLIC_AND_LATIN = "А-Яа-яЁёA-Za-z";

/**
 * Наличие фразы в тексте с учётом словоформ: сначала точное вхождение, затем
 * совпадение по началам значимых слов (экономия ↔ экономию).
 *
 * Осторожно: эвристика по токенам допустима только для оценки покрытия
 * (аудит), но НЕ для удаления текста.
 */
export function phrasePresent(phrase: string, text: string): boolean {
  const lowerPhrase = phrase.toLowerCase().trim();
  if (lowerPhrase.length === 0) return false;
  const lowerText = text.toLowerCase();
  if (lowerText.includes(lowerPhrase)) return true;
  const tokens = significantTokens(lowerPhrase, 5);
  if (tokens.length === 0) return false;
  const found = tokens.filter((token) => lowerText.includes(stemOf(token))).length;
  return found >= Math.max(1, Math.ceil(tokens.length * 0.6));
}

/** Кавычки, которыми в ТЗ выделяют дословно запрещённую формулировку. */
const QUOTE_PATTERNS: RegExp[] = [/«([^»]{3,})»/gu, /“([^”]{3,})”/gu, /"([^"]{3,})"/gu];

export type ForbiddenFragment = {
  fragment: string;
  /** true — искать строго дословно (цитата из ТЗ); false — с учётом словоформ. */
  literal: boolean;
};

/**
 * Дословно/устойчиво проверяемые фрагменты запрещённого утверждения.
 *
 * Длинное правило ТЗ («Любые статистические данные… если источник не
 * подтверждён») — это описание политики, а не фраза, которую можно искать
 * дословно. Поэтому:
 * - если в правиле есть цитата в кавычках — ищем только её, строго дословно;
 * - если правило короткое (до 6 значимых слов) — ищем его целиком по словоформам;
 * - иначе правило автоматически непроверяемо (human-required), чтобы эвристика
 *   не удалила законное предложение.
 */
export function forbiddenFragments(claim: string): ForbiddenFragment[] {
  const trimmed = claim.trim();
  if (trimmed.length === 0) return [];
  const quoted: ForbiddenFragment[] = [];
  for (const pattern of QUOTE_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of trimmed.matchAll(pattern)) {
      const fragment = match[1]?.trim();
      if (fragment && fragment.length >= 3 && !quoted.some((item) => item.fragment === fragment)) {
        quoted.push({ fragment, literal: true });
      }
    }
  }
  if (quoted.length > 0) return quoted;
  if (significantTokens(trimmed).length <= 6) return [{ fragment: trimmed, literal: false }];
  return [];
}

/** Наличие фрагмента в строке: строго дословно или по всем значимым словоформам. */
function fragmentPresent(fragment: ForbiddenFragment, text: string): boolean {
  const lower = text.toLowerCase();
  if (lower.includes(fragment.fragment.toLowerCase())) return true;
  if (fragment.literal) return false;
  const tokens = significantTokens(fragment.fragment);
  if (tokens.length === 0) return false;
  return tokens.every((token) => lower.includes(stemOf(token)));
}

export type ForbiddenMatch = { claim: string; fragment: string };

/** Вхождения запрещённых правил (дословные или по устойчивым словоформам). */
export function findForbiddenMatches(forbidden: string[], markdown: string): ForbiddenMatch[] {
  const matches: ForbiddenMatch[] = [];
  for (const claim of forbidden) {
    for (const fragment of forbiddenFragments(claim)) {
      if (fragmentPresent(fragment, markdown)) {
        matches.push({ claim, fragment: fragment.fragment });
        break;
      }
    }
  }
  return matches;
}

/** Запрещённые правила без проверяемого фрагмента — только человек. */
export function unverifiableForbiddenClaims(forbidden: string[]): string[] {
  return forbidden.filter((claim) => forbiddenFragments(claim).length === 0);
}

function scriptShare(markdown: string): { cyrillic: number; latin: number; share: number } {
  const cyrillic = (markdown.match(/[\u0400-\u04FF]/g) ?? []).length;
  const latin = (markdown.match(/[A-Za-z]/g) ?? []).length;
  const total = cyrillic + latin;
  return { cyrillic, latin, share: total === 0 ? 0 : cyrillic / total };
}

function textWithoutCode(markdown: string): string {
  return markdown.replace(/```[\s\S]*?```/g, " ").replace(/`[^`]*`/g, " ");
}

/**
 * Неподтверждённые обобщения: категоричные формулировки без опоры на источник.
 * Возвращает найденные фрагменты и «мягкую» замену для детерминированной правки.
 */
export const GENERALIZATION_RULES: Array<{ pattern: RegExp; replacement: string; label: string }> = (() => {
  const before = `(?<![${CYRILLIC_AND_LATIN}])`;
  const after = `(?![${CYRILLIC_AND_LATIN}])`;
  return [
    { pattern: /гарантированн(?:о|ый|ая|ое|ые|ых)\s+/giu, replacement: "", label: "Убрано «гарантированно»" },
    { pattern: /на\s+100\s?%\s+/giu, replacement: "", label: "Убрано «на 100%»" },
    {
      pattern: new RegExp(`${before}абсолютно\\s+(?:все|любые|любой|каждый)${after}`, "giu"),
      replacement: "многие",
      label: "Смягчено «абсолютно все»",
    },
    {
      pattern: new RegExp(`${before}все\\s+без\\s+исключения${after}`, "giu"),
      replacement: "многие",
      label: "Смягчено «все без исключения»",
    },
    {
      pattern: new RegExp(`${before}(все|любые)\\s+(клиенты|пользователи|компании|заказчики)${after}`, "giu"),
      replacement: "многие $2",
      label: "Смягчено категоричное «все»",
    },
    { pattern: new RegExp(`${before}всегда${after}`, "giu"), replacement: "как правило", label: "Смягчено «всегда»" },
    { pattern: new RegExp(`${before}никогда${after}`, "giu"), replacement: "редко", label: "Смягчено «никогда»" },
    {
      pattern: new RegExp(`${before}лучш(ий|ее|ая)\\s+(на\\s+рынке|в\\s+мире|решение|сервис)${after}`, "giu"),
      replacement: "подходящее $2",
      label: "Убрана оценка «лучший на рынке»",
    },
  ];
})();

const CTA_MARKERS =
  /(подпиш|оставьте|оставь|напишите|напиши|скачайте|попробуйте|попробуй|выбер|перейд|запишитесь|сравните|проверьте|проверь|начните|начни|закажите|запросите|изучите)/iu;

function buildAxis(
  axis: QualityAxis,
  status: QualityAxisStatus,
  severity: QualityAxisSeverity,
  findings: string[],
  evidence: string[],
  autoFixable = false,
): QualityAxisResult {
  return { axis, label: QUALITY_AXIS_LABELS[axis], status, severity, findings, evidence, autoFixable };
}

function languageAxis(input: QualityReviewInput): QualityAxisResult {
  const declared = (input.language ?? "ru").toLowerCase();
  const text = textWithoutCode(input.markdown);
  const { share, cyrillic, latin } = scriptShare(text);
  const evidence = [`кириллица: ${cyrillic}, латиница: ${latin}, доля кириллицы: ${share.toFixed(2)}`];
  if (declared.startsWith("ru")) {
    const latinWords = (text.match(/\b[A-Za-z]{5,}\b/g) ?? []).filter(
      (word) => !/^(https?|www|html|json|http)$/i.test(word),
    );
    if (cyrillic === 0) {
      return buildAxis("LANGUAGE", "FAIL", "BLOCKING", ["Текст без кириллицы при заявленном языке ru."], evidence);
    }
    if (share < 0.85 || latinWords.length > 12) {
      return buildAxis(
        "LANGUAGE",
        "WARN",
        "WARNING",
        ["Заявлен русский язык, но в тексте много латиницы — проверьте язык и незаменённые термины."],
        [...evidence, `латинских слов ≥5 букв: ${latinWords.length}`, ...latinWords.slice(0, 8)],
      );
    }
    return buildAxis("LANGUAGE", "PASS", "INFO", [], evidence);
  }
  return buildAxis("LANGUAGE", "PASS", "INFO", [`Заявленный язык «${declared}» — проверка script-share не применяется.`], evidence);
}

function audienceAxis(input: QualityReviewInput): QualityAxisResult {
  const audience = input.brief?.targetAudience ?? input.brief?.segment ?? null;
  const tokens = significantTokens(audience);
  if (tokens.length === 0) {
    return buildAxis("AUDIENCE", "WARN", "WARNING", ["Аудитория не задана в ТЗ — проверить соответствие вручную."], []);
  }
  const { found, missing } = coverage(tokens, input.markdown.toLowerCase());
  const ratio = found.length / tokens.length;
  const evidence = [`аудитория: ${audience}`, `совпало ${found.length}/${tokens.length}: ${found.join(", ") || "-"}`];
  if (ratio >= 0.5) return buildAxis("AUDIENCE", "PASS", "INFO", [], evidence);
  return buildAxis(
    "AUDIENCE",
    "WARN",
    "WARNING",
    ["Текст слабо адресует заявленную аудиторию: ключевые слова аудитории почти не встречаются."],
    [...evidence, `не найдено: ${missing.join(", ")}`],
  );
}

function conceptAxis(input: QualityReviewInput): QualityAxisResult {
  const concept = input.concept;
  if (!concept) {
    return buildAxis("CONCEPT", "WARN", "WARNING", ["Концепция не передана — соответствие концепции проверить нельзя."], []);
  }
  const tokens = [
    ...significantTokens(concept.angle),
    ...significantTokens(concept.readerPromise),
    ...(concept.structure ?? []).flatMap((item) => significantTokens(item)),
  ];
  const unique = [...new Set(tokens)];
  if (unique.length === 0) {
    return buildAxis("CONCEPT", "WARN", "WARNING", ["У концепции нет текстовых якорей для проверки."], []);
  }
  const { found } = coverage(unique, input.markdown.toLowerCase());
  const ratio = found.length / unique.length;
  const evidence = [
    `угол: ${concept.angle ?? "-"}`,
    `обещание читателю: ${concept.readerPromise ?? "-"}`,
    `совпало ${found.length}/${unique.length}`,
  ];
  if (ratio >= 0.4) return buildAxis("CONCEPT", "PASS", "INFO", [], evidence);
  return buildAxis(
    "CONCEPT",
    "WARN",
    "WARNING",
    ["Текст слабо воспроизводит выбранную концепцию (угол/обещание/структура)."],
    evidence,
  );
}

function briefAxis(input: QualityReviewInput): QualityAxisResult {
  const outline = markdownLines(input.brief?.outline);
  const keyPoints = markdownLines(input.brief?.keyPoints);
  const items = [...new Set([...outline, ...keyPoints])];
  const evidence = [`пунктов ТЗ: ${items.length} (outline ${outline.length}, keyPoints ${keyPoints.length})`];
  if (items.length === 0) {
    const angle = input.brief?.uniqueAngle;
    if (angle) {
      const { found } = coverage(significantTokens(angle), input.markdown.toLowerCase());
      return buildAxis(
        "BRIEF",
        found.length > 0 ? "PASS" : "WARN",
        found.length > 0 ? "INFO" : "WARNING",
        found.length > 0 ? [] : ["Уникальный угол ТЗ не отражён в тексте."],
        [`уникальный угол: ${angle}`, ...evidence],
      );
    }
    return buildAxis("BRIEF", "WARN", "WARNING", ["В ТЗ нет структуры/пунктов — соответствие проверить нельзя."], evidence);
  }
  const headings = splitMarkdownSections(input.markdown).map((section) => section.heading.toLowerCase());
  const lower = input.markdown.toLowerCase();
  const missing = items.filter((item) => {
    if (lower.includes(item.toLowerCase())) return false;
    const tokens = significantTokens(item, 6);
    return !tokens.some((token) => lower.includes(stemOf(token)) || headings.some((heading) => heading.includes(stemOf(token))));
  });
  const covered = items.length - missing.length;
  const ratio = covered / items.length;
  if (ratio >= 0.6) return buildAxis("BRIEF", "PASS", "INFO", [], [...evidence, `покрыто ${covered}/${items.length}`]);
  return buildAxis(
    "BRIEF",
    "WARN",
    "WARNING",
    ["Текст покрывает менее 60% пунктов ТЗ."],
    [...evidence, `покрыто ${covered}/${items.length}`, ...missing.slice(0, 6).map((item) => `не покрыто: ${item}`)],
  );
}

function ctaAxis(input: QualityReviewInput): QualityAxisResult {
  const expected = input.brief?.cta ?? input.concept?.cta ?? null;
  const tail = input.markdown.slice(Math.floor(input.markdown.length * 0.6));
  const hasMarker = CTA_MARKERS.test(tail);
  const evidence = [`ожидаемый CTA: ${expected ?? "-"}`, `маркер призыва в финале: ${hasMarker ? "да" : "нет"}`];
  if (expected) {
    const tokens = significantTokens(expected, 4);
    const found = coverage(tokens, input.markdown.toLowerCase()).found;
    if (found.length > 0 || hasMarker) {
      return buildAxis("CTA", "PASS", "INFO", [], [...evidence, `совпало токенов CTA: ${found.length}/${tokens.length}`]);
    }
    return buildAxis(
      "CTA",
      "WARN",
      "WARNING",
      ["CTA из ТЗ не воспроизведён и явного призыва к действию в финале нет."],
      evidence,
    );
  }
  return hasMarker
    ? buildAxis("CTA", "PASS", "INFO", [], evidence)
    : buildAxis("CTA", "WARN", "WARNING", ["Не найден явный следующий шаг для читателя."], evidence);
}

function mandatoryProvisionsAxis(input: QualityReviewInput): QualityAxisResult {
  const provisions = markdownLines(input.brief?.requiredSources);
  if (provisions.length === 0) {
    return buildAxis("MANDATORY_PROVISIONS", "PASS", "INFO", ["Обязательные положения в ТЗ не заданы."], []);
  }
  const perItem = provisions.map((provision) => {
    const tokens = significantTokens(provision);
    const found = tokens.filter((token) => input.markdown.toLowerCase().includes(stemOf(token)));
    const ratio = tokens.length === 0 ? 0 : found.length / tokens.length;
    return { provision, ratio, tokens: tokens.length, found: found.length };
  });
  const missing = perItem.filter((item) => item.ratio < 0.6);
  const evidence = [
    `обязательных положений: ${provisions.length}`,
    `покрыто ключевыми словоформами: ${provisions.length - missing.length}`,
    "метод: покрытие по значимым словоформам (эвристика, требует подтверждения человеком)",
  ];
  if (missing.length === 0) return buildAxis("MANDATORY_PROVISIONS", "PASS", "INFO", [], evidence);
  return buildAxis(
    "MANDATORY_PROVISIONS",
    "WARN",
    "WARNING",
    [
      "Часть обязательных положений ТЗ не подтверждается текстом. Детерминированная правка не может их добавить — нужен человек или новый источник данных.",
      ...missing.map((item) => `слабо покрыто (${item.found}/${item.tokens}): ${item.provision}`),
    ],
    evidence,
  );
}
function forbiddenClaimsAxis(input: QualityReviewInput): QualityAxisResult {
  const forbidden = markdownLines(input.brief?.forbiddenClaims);
  if (forbidden.length === 0) {
    return buildAxis("FORBIDDEN_CLAIMS", "PASS", "INFO", ["Запрещённые утверждения в ТЗ не заданы."], []);
  }
  const matches = findForbiddenMatches(forbidden, input.markdown);
  const unverifiable = unverifiableForbiddenClaims(forbidden);
  const evidence = [
    `запрещённых правил: ${forbidden.length}`,
    `дословно проверяемых: ${forbidden.length - unverifiable.length}`,
    `найдено в тексте: ${matches.length}`,
  ];
  if (matches.length > 0) {
    return buildAxis(
      "FORBIDDEN_CLAIMS",
      "FAIL",
      "BLOCKING",
      [
        "В тексте присутствуют запрещённые ТЗ утверждения — публиковать нельзя.",
        ...matches.map((match) => `найдено: «${match.fragment}» (правило: ${match.claim})`),
      ],
      evidence,
      true,
    );
  }
  if (unverifiable.length > 0) {
    return buildAxis(
      "FORBIDDEN_CLAIMS",
      "WARN",
      "WARNING",
      [
        "Дословных запрещённых формулировок в тексте нет, но часть правил ТЗ сформулирована как политика — проверить вручную.",
        ...unverifiable.map((claim) => `проверить вручную: ${claim}`),
      ],
      evidence,
    );
  }
  return buildAxis("FORBIDDEN_CLAIMS", "PASS", "INFO", [], evidence);
}

function unsupportedGeneralizationsAxis(input: QualityReviewInput): QualityAxisResult {
  const text = textWithoutCode(input.markdown);
  const found: string[] = [];
  const counts = new Map<string, number>();
  for (const rule of GENERALIZATION_RULES) {
    const matches = text.match(rule.pattern);
    if (matches && matches.length > 0) {
      counts.set(rule.label, matches.length);
      for (const match of matches.slice(0, 2)) found.push(match.trim());
    }
  }
  const total = [...counts.values()].reduce((sum, value) => sum + value, 0);
  const evidence = [...counts.entries()].map(([label, count]) => `${label}: ${count}`);
  if (total === 0) return buildAxis("UNSUPPORTED_GENERALIZATIONS", "PASS", "INFO", [], evidence);
  return buildAxis(
    "UNSUPPORTED_GENERALIZATIONS",
    "WARN",
    "WARNING",
    [`Найдено категоричных обобщений без источника: ${total}.`],
    [...evidence, ...found.slice(0, 8)],
    true,
  );
}

function lengthAxis(input: QualityReviewInput): QualityAxisResult {
  const channel = normalizeChannel(input.channel);
  const target =
    input.targetCharacters ??
    input.concept?.targetCharacters ??
    CHANNEL_TARGETS[channel]?.characters ??
    null;
  const actual = input.markdown.length;
  if (target == null) {
    return buildAxis("LENGTH", "WARN", "WARNING", ["Целевая длина не задана — длину проверить нельзя."], [`фактически: ${actual}`]);
  }
  const bounds = CHANNEL_TARGETS[channel] ?? { characters: target, min: Math.round(target * 0.7), max: Math.round(target * 1.4) };
  const evidence = [`фактически: ${actual}`, `цель: ${target}`, `допустимо: ${bounds.min}–${bounds.max}`, `слов: ${countWords(input.markdown)}`];
  if (actual >= bounds.min && actual <= bounds.max) return buildAxis("LENGTH", "PASS", "INFO", [], evidence);
  const direction = actual < bounds.min ? "короче" : "длиннее";
  return buildAxis(
    "LENGTH",
    "WARN",
    "WARNING",
    [`Текст ${direction} целевого диапазона (${actual} против ${bounds.min}–${bounds.max}).`],
    evidence,
  );
}

function channelAxis(input: QualityReviewInput): QualityAxisResult {
  const channel = normalizeChannel(input.channel);
  const findings: string[] = [];
  const evidence: string[] = [`канал: ${channel}`];
  const headings = (input.markdown.match(/^##\s+/gm) ?? []).length;
  evidence.push(`H2-секций: ${headings}`);
  if (channel === "UNKNOWN") {
    findings.push("Канал не задан — требования канала не проверяются.");
  }
  if (channel === "DZEN") {
    if (headings < 3) findings.push("Для Дзена слишком мало H2-секций (<3).");
    if (input.markdown.length < 2600) findings.push("Для Дзена текст короче комфортного минимума.");
    if (/\n\|.+\|\n\|[\s:-]+\|/.test(input.markdown)) findings.push("Таблица Markdown может плохо отображаться в Дзене.");
  }
  if (channel === "OWN_WEBSITE") {
    if (!/^#\s+/m.test(input.markdown)) findings.push("Для собственного сайта нужен H1.");
    const links = (input.markdown.match(/\[[^\]]+\]\([^)]+\)/g) ?? []).length;
    evidence.push(`внутренних/внешних ссылок: ${links}`);
  }
  if (findings.length === 0) return buildAxis("CHANNEL", "PASS", "INFO", [], evidence);
  return buildAxis("CHANNEL", "WARN", "WARNING", findings, evidence);
}

function markdownAxis(input: QualityReviewInput): QualityAxisResult {
  const findings: string[] = [];
  const evidence: string[] = [];
  const h1 = (input.markdown.match(/^#\s+/gm) ?? []).length;
  const fences = (input.markdown.match(/^```/gm) ?? []).length;
  const sections = splitMarkdownSections(input.markdown);
  const emptySections = sections.filter((section) => section.body.trim().length === 0);
  evidence.push(`H1: ${h1}`, `H2: ${sections.length}`, `code fences: ${fences}`, `пустых H2: ${emptySections.length}`);
  if (h1 === 0) findings.push("Нет H1-заголовка.");
  if (h1 > 1) findings.push(`Больше одного H1 (${h1}).`);
  if (fences % 2 !== 0) findings.push("Незакрытый блок кода (нечётное число ```).");
  if (emptySections.length > 0) findings.push(`Пустые секции: ${emptySections.map((section) => section.heading).join(", ")}.`);
  if (input.markdown.trim().length === 0) findings.push("Markdown пуст.");
  const blocking = input.markdown.trim().length === 0 || fences % 2 !== 0 || h1 === 0;
  if (findings.length === 0) return buildAxis("MARKDOWN", "PASS", "INFO", [], evidence);
  return buildAxis("MARKDOWN", "FAIL", blocking ? "BLOCKING" : "WARNING", findings, evidence);
}

export function buildQualityReview(input: QualityReviewInput): QualityReview {
  const axes: QualityAxisResult[] = [
    languageAxis(input),
    audienceAxis(input),
    conceptAxis(input),
    briefAxis(input),
    ctaAxis(input),
    mandatoryProvisionsAxis(input),
    forbiddenClaimsAxis(input),
    unsupportedGeneralizationsAxis(input),
    lengthAxis(input),
    channelAxis(input),
    markdownAxis(input),
  ];
  const summary = {
    pass: axes.filter((axis) => axis.status === "PASS").length,
    warn: axes.filter((axis) => axis.status === "WARN").length,
    fail: axes.filter((axis) => axis.status === "FAIL").length,
  };
  const blockingCount = axes.filter((axis) => axis.severity === "BLOCKING" && axis.status !== "PASS").length;
  const humanRequiredCount = axes.filter((axis) => !axis.autoFixable && axis.status !== "PASS").length;
  const verdict: QualityReview["verdict"] =
    blockingCount > 0 ? "BLOCKING" : summary.warn + summary.fail > 0 ? "NEEDS_REVISION" : "PASS";
  return {
    runAt: new Date().toISOString(),
    language: (input.language ?? "ru").toLowerCase(),
    channel: normalizeChannel(input.channel),
    axes,
    summary,
    verdict,
    blockingCount,
    humanRequiredCount,
  };
}

export type EditorialProvenance = {
  generationOrigin: "MODEL_BACKED" | "FIXTURE" | "UNKNOWN";
  revisionOrigin: "MANUAL" | "AUTOMATED";
  /** Сама правка детерминированная: modelCalls ровно 0. */
  transformation: "DETERMINISTIC";
  modelCalls: 0;
  model: null;
  promptId: null;
  promptVersion: null;
  writerProfileId: string | null;
  writerProfileVersion: string | null;
  modifiers: string[];
  sources: string[];
  claims: string[];
  generatedFromVersion: number;
  sourceMarkdownHash: string;
  targetVersion: number;
  reviewVerdictBefore: QualityReview["verdict"];
  reviewVerdictAfter: QualityReview["verdict"];
  appliedRules: string[];
  rationale: string;
  /** Какой связью найдено ТЗ: прямая связь статьи или контур FactoryVariant. */
  briefResolvedVia?: "ARTICLE_BRIEF" | "FACTORY_VARIANT_BRIEF" | "NONE";
  /** Как найден канал: у статьи, у FactoryRun или не найден. */
  channelResolvedVia?: "ARTICLE_CHANNEL" | "FACTORY_RUN" | "NONE";
};

export type EditorialRevision = {
  runAt: string;
  mode: HumanEditingMode;
  sourceVersion: number;
  targetVersion: number;
  sourceMarkdownHash: string;
  sourceMarkdown: string;
  proposedMarkdown: string;
  proposedTitle: string;
  /** Правку можно применить: инвариант соблюдён и нет блокирующих нарушений. */
  applied: boolean;
  blockers: string[];
  humanRequiredIssues: string[];
  reviewBefore: QualityReview;
  reviewAfter: QualityReview;
  diff: DiffLine[];
  diffSummary: { added: number; removed: number };
  invariant: { ok: boolean; issues: string[] };
  appliedRules: string[];
  provenance: EditorialProvenance;
};

export type EditorialRevisionInput = {
  markdown: string;
  title: string;
  sourceVersion: number;
  mode?: HumanEditingMode;
  language?: string | null;
  channel?: string | null;
  targetCharacters?: number | null;
  brief?: QualityReviewInput["brief"];
  concept?: QualityReviewInput["concept"];
  writerProfileId?: string | null;
  writerProfileVersion?: string | null;
  modifiers?: string[];
  sources?: string[];
  claims?: string[];
  generationOrigin?: EditorialProvenance["generationOrigin"];
  /** Откуда взяты ТЗ и канал — для трассируемости связи с контуром MODEL_BACKED. */
  briefResolvedVia?: EditorialProvenance["briefResolvedVia"];
  channelResolvedVia?: EditorialProvenance["channelResolvedVia"];
  rationale?: string;
};

/**
 * Детерминированное снятие неподтверждённых обобщений. Возвращает текст и
 * список применённых правил. Правила не трогают числа, ссылки и цитаты —
 * это дополнительно подтверждается checkInvariants.
 */
export function neutralizeGeneralizations(markdown: string): { markdown: string; rules: string[] } {
  let next = markdown;
  const rules: string[] = [];
  for (const rule of GENERALIZATION_RULES) {
    const before = next;
    next = next.replace(rule.pattern, rule.replacement);
    if (next !== before && !rules.includes(rule.label)) rules.push(rule.label);
  }
  return { markdown: next, rules };
}

/**
 * Детерминированное удаление запрещённых ТЗ утверждений: удаляется предложение,
 * в котором найдена запрещённая фраза. Если после удаления нарушается инвариант
 * (например, пропадает число), правка не применяется и попадает в blockers.
 */
export function removeForbiddenClaims(
  markdown: string,
  forbidden: string[],
): { markdown: string; removed: string[] } {
  if (forbidden.length === 0) return { markdown, removed: [] };
  const removed: string[] = [];
  // Ищем только дословные фрагменты (цитаты из ТЗ или короткие фразы).
  // Длинные правила-политики не удаляются автоматически: это human-required.
  const fragments = forbidden.flatMap((claim) =>
    forbiddenFragments(claim).map((fragment) => ({ claim, fragment })),
  );
  if (fragments.length === 0) return { markdown, removed: [] };

  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const output: string[] = [];

  for (const line of lines) {
    // Заголовки не удаляем: их состав — часть структуры и инварианта.
    if (/^#{1,6}\s/.test(line)) {
      output.push(line);
      continue;
    }
    let next = line;
    let removedInLine = false;
    for (const { claim, fragment } of fragments) {
      if (!fragmentPresent(fragment, next)) continue;
      const parts = next.split(/(?<=[.!?])\s+/);
      const kept: string[] = [];
      let removedHere = false;
      for (const part of parts) {
        if (!removedHere && fragmentPresent(fragment, part)) {
          removedHere = true;
          removed.push(claim.trim());
          continue;
        }
        kept.push(part);
      }
      if (removedHere) {
        next = kept.join(" ").trim();
        removedInLine = true;
      }
    }
    // Строка-обёртка без содержимого (в т.ч. осиротевший маркер списка) не сохраняется.
    if (removedInLine && /^\s*(?:[-*•]|\d+[.)])?\s*$/.test(next)) continue;
    output.push(next);
  }

  return { markdown: output.join("\n"), removed };
}

export function buildEditorialRevision(input: EditorialRevisionInput): EditorialRevision {
  const mode: HumanEditingMode = input.mode ?? "BALANCED";
  const base = normalizeMarkdown(input.markdown);
  const reviewBefore = buildQualityReview({
    markdown: base,
    title: input.title,
    language: input.language,
    channel: input.channel,
    targetCharacters: input.targetCharacters,
    brief: input.brief,
    concept: input.concept,
  });

  const appliedRules: string[] = [];
  const blockers: string[] = [];

  // 1. Существующий детерминированный Human Editing (стилистика).
  const styled = runHumanEditing({ markdown: base, mode, sourceVersion: input.sourceVersion });
  appliedRules.push(...styled.summary.rules);

  // 2. Снятие неподтверждённых обобщений.
  const hedged = neutralizeGeneralizations(styled.proposedMarkdown);
  appliedRules.push(...hedged.rules.filter((rule) => !appliedRules.includes(rule)));

  // 3. Удаление запрещённых ТЗ утверждений.
  const forbidden = markdownLines(input.brief?.forbiddenClaims);
  const cleaned = removeForbiddenClaims(hedged.markdown, forbidden);
  for (const item of cleaned.removed) appliedRules.push(`Удалено запрещённое утверждение: «${item.slice(0, 60)}»`);

  const candidate = normalizeMarkdown(cleaned.markdown);
  const invariant = checkInvariants(base, candidate);
  if (!invariant.ok) {
    blockers.push(...invariant.issues.map((issue) => `Инвариант правки: ${issue}`));
  }

  const reviewAfter = buildQualityReview({
    markdown: candidate,
    title: input.title,
    language: input.language,
    channel: input.channel,
    targetCharacters: input.targetCharacters,
    brief: input.brief,
    concept: input.concept,
  });

  // Блокирующие оси, которые правка не сняла, остаются блокерами.
  for (const axis of reviewAfter.axes) {
    if (axis.severity === "BLOCKING" && axis.status !== "PASS") {
      blockers.push(`${axis.label}: ${axis.findings.join(" ")}`);
    }
  }

  const humanRequiredIssues = reviewAfter.axes
    .filter((axis) => !axis.autoFixable && axis.status !== "PASS")
    .map((axis) => `${axis.label}: ${axis.findings.join(" ")}`);

  const changed = candidate !== base;
  const safeCandidate = invariant.ok && blockers.length === 0 ? candidate : base;
  const applied = invariant.ok && blockers.length === 0 && changed;
  if (!applied && changed && blockers.length > 0) {
    blockers.push("Правка не применена: предложенный текст оставлен без изменений до решения человека.");
  }

  const provenance: EditorialProvenance = {
    generationOrigin: input.generationOrigin ?? "UNKNOWN",
    revisionOrigin: "MANUAL",
    transformation: "DETERMINISTIC",
    modelCalls: 0,
    model: null,
    promptId: null,
    promptVersion: null,
    writerProfileId: input.writerProfileId ?? null,
    writerProfileVersion: input.writerProfileVersion ?? null,
    modifiers: input.modifiers ?? [],
    sources: input.sources ?? [],
    claims: input.claims ?? [],
    generatedFromVersion: input.sourceVersion,
    sourceMarkdownHash: hashText(base),
    targetVersion: input.sourceVersion + 1,
    reviewVerdictBefore: reviewBefore.verdict,
    reviewVerdictAfter: reviewAfter.verdict,
    appliedRules,
    rationale:
      input.rationale ??
      "MANUAL_EDITORIAL_REVISION: детерминированная редакторская правка поверх существующего черновика MODEL_BACKED без model call.",
    briefResolvedVia: input.briefResolvedVia ?? "NONE",
    channelResolvedVia: input.channelResolvedVia ?? "NONE",
  };

  const diff = diffLines(base, safeCandidate);
  return {
    runAt: new Date().toISOString(),
    mode,
    sourceVersion: input.sourceVersion,
    targetVersion: input.sourceVersion + 1,
    sourceMarkdownHash: hashText(base),
    sourceMarkdown: base,
    proposedMarkdown: safeCandidate,
    proposedTitle: input.title,
    applied,
    blockers,
    humanRequiredIssues,
    reviewBefore,
    reviewAfter,
    diff,
    diffSummary: diffSummary(diff),
    invariant,
    appliedRules,
    provenance,
  };
}

export function readingTimeFor(markdown: string): number {
  return estimateReadingTime(markdown);
}
