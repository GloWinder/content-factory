import type { ResearchDecisionContext } from "@/lib/research-decision-context";

/**
 * Общий паттерн «предупреждение вместо запрета».
 *
 * Ручное отклонение от исследования не блокирует действие. Система:
 * 1) предупреждает, 2) объясняет основания, 3) описывает возможные последствия,
 * 4) предлагает варианты, 5) требует причину принятия риска, 6) сохраняет
 * provenance решения.
 *
 * Жёсткая блокировка (BLOCKER) допускается только для:
 * safety / legal / budget / publication guard / технической ошибки /
 * отсутствующего обязательного согласования.
 */

export type DeviationWarning = {
  code: string;
  title: string;
  /** Текст предупреждения (осторожная формулировка, без категоричности). */
  warning: string;
  /** Основания: на каких данных построено предупреждение. */
  grounds: string[];
  /** Возможные последствия — вероятностные, не категоричные. */
  consequences: string[];
  /** Рекомендуемые варианты действий. */
  options: string[];
};

export type RiskAcceptance = {
  acceptedAt: string;
  acceptedBy: string;
  reason: string;
  warningCodes: string[];
  provenance: {
    researchId: string | null;
    researchType: string | null;
    evidenceStatus: string | null;
    researchedAt: string | null;
  };
};

/** Категории, остающиеся жёсткой блокировкой. */
export const HARD_BLOCKER_CATEGORIES = [
  "safety",
  "legal",
  "budget",
  "publication_guard",
  "technical_error",
  "mandatory_consent",
] as const;
export type HardBlockerCategory = (typeof HARD_BLOCKER_CATEGORIES)[number];

const STOP_WORDS = new Set([
  "и", "в", "во", "не", "на", "я", "он", "она", "они", "оно", "мы", "вы", "ты",
  "с", "со", "а", "но", "да", "или", "что", "как", "для", "по", "из", "за",
  "от", "до", "при", "у", "к", "о", "об", "же", "бы", "ли", "же", "the", "a",
  "это", "этот", "эта", "эти", "тот", "та", "те", "чем", "только", "очень",
  "почему", "когда", "где", "кто", "чтобы", "если", "тоже", "так", "такой",
  "лучший", "лучшая", "лучшее", "самый", "самая", "самое", "просто", "нужно",
]);

const ABSOLUTE_CLAIM_PATTERN =
  /лучш(ий|ая|ее|ие)|сам(ый|ая|ое|ые)|№\s*1|топ[- ]?\d|гарантир|100\s*%|всегда|никогда|идеальн/i;

/**
 * Наивный стемминг русских окончаний (падеж/число/род), чтобы
 * «умный дом» совпадал с «умного дома», «простая» — с «простой»,
 * «устройства» — с «устройств». Без этого детектор даёт ложные
 * слабые совпадения на словоформах.
 */
const RUSSIAN_ENDINGS = [
  "ого", "его", "ому", "ему", "ыми", "ими", "ами", "ями",
  "ая", "яя", "ое", "ее", "ые", "ие", "ый", "ий", "ов", "ев",
  "ей", "ой", "ем", "ам", "ах", "ях", "ую", "юю", "ть", "ся", "сь",
  "а", "я", "о", "е", "у", "ю", "ы", "и", "й", "ь",
];

function stem(word: string): string {
  for (const ending of RUSSIAN_ENDINGS) {
    if (word.length - ending.length >= 3 && word.endsWith(ending)) {
      return word.slice(0, word.length - ending.length);
    }
  }
  return word;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word))
    .map(stem);
}

function overlapRatio(topicTokens: string[], referenceTokens: string[]): number {
  if (topicTokens.length === 0 || referenceTokens.length === 0) return 0;
  const referenceSet = new Set(referenceTokens);
  const hits = topicTokens.filter((token) => referenceSet.has(token));
  return hits.length / Math.min(topicTokens.length, referenceSet.size || 1);
}

/**
 * Покрытие темы данными исследования: доля токенов темы, найденная
 * в объединении токенов болей/потребностей/запросов. В отличие от
 * overlapRatio (который спасается частичным пересечением одной
 * категории), покрытие честно показывает, насколько тема в целом
 * опирается на исследование: «умный дом» в заголовке не спасает
 * тему про лампу накаливания, если остальное не подтверждено.
 */
function coverageRatio(topicTokens: string[], referenceTokens: string[]): number {
  if (topicTokens.length === 0) return 1;
  if (referenceTokens.length === 0) return 0;
  const referenceSet = new Set(referenceTokens);
  const hits = topicTokens.filter((token) => referenceSet.has(token)).length;
  return hits / topicTokens.length;
}

/**
 * Оценка соответствия ручной темы исследования.
 * Детерминированная, без LLM. Возвращает предупреждения (не блокеры).
 *
 * Формулировки по контракту UX Phase B:
 * - «может снизить ожидаемый отклик»;
 * - «слабо соответствует текущим данным исследования»;
 * - «рекомендуется проверить».
 */
export function evaluateTopicResearchFit(input: {
  title: string;
  angle?: string | null;
  targetQuery?: string | null;
  context: ResearchDecisionContext | null;
}): {
  verdict: "NO_RESEARCH" | "FITS" | "PARTIAL" | "WEAK";
  warnings: DeviationWarning[];
} {
  const { context } = input;
  if (!context) {
    return {
      verdict: "NO_RESEARCH",
      warnings: [
        {
          code: "RESEARCH_CONTEXT_MISSING",
          title: "Исследование аудитории и темы отсутствует",
          warning:
            "Материал создаётся без контекста исследования. Рекомендуется проверить тему по данным исследования, когда оно появится.",
          grounds: ["У проекта нет утверждённого завершённого исследования с находками."],
          consequences: [
            "Соответствие материала интересам аудитории не проверено; это может снизить ожидаемый отклик.",
          ],
          options: [
            "Запустить исследование аудитории и темы.",
            "Продолжить без исследования, осознавая ограничение.",
          ],
        },
      ],
    };
  }

  const titleTokens = tokenize(`${input.title} ${input.angle ?? ""} ${input.targetQuery ?? ""}`);
  const painTokens = context.pains.flatMap((item) => tokenize(item.title));
  const needTokens = context.needs.flatMap((item) => tokenize(item.title));
  const queryTokens = context.queries.flatMap((item) => tokenize(item.title));
  const audienceTokens = tokenize(context.audience);

  const painOverlap = overlapRatio(titleTokens, painTokens);
  const needOverlap = overlapRatio(titleTokens, needTokens);
  const queryOverlap = overlapRatio(titleTokens, queryTokens);
  const audienceOverlap = overlapRatio(titleTokens, audienceTokens);
  // Покрытие: доля темы, подтверждённая исследованием в целом
  // (боли + потребности + запросы вместе, а не максимум по одной категории).
  const researchCoverage = coverageRatio(titleTokens, [...painTokens, ...needTokens, ...queryTokens]);

  const warnings: DeviationWarning[] = [];
  const hasPains = context.pains.length > 0;
  const hasNeeds = context.needs.length > 0;

  if ((hasPains || hasNeeds) && researchCoverage < 0.7) {
    const examples = [
      ...context.pains.slice(0, 3).map((item) => item.title),
      ...context.needs.slice(0, 3).map((item) => item.title),
    ];
    warnings.push({
      code: "TOPIC_WEAKLY_MATCHES_RESEARCH",
      title: "Тема слабо соответствует текущим данным исследования",
      warning:
        "Тема слабо соответствует подтверждённым болям, потребностям и запросам аудитории из исследования. Это может снизить ожидаемый отклик.",
      grounds: [
        `Тема покрыта данными исследования на ${Math.round(researchCoverage * 100)}% (совпадение с болями: ${Math.round(painOverlap * 100)}%, с потребностями: ${Math.round(needOverlap * 100)}%, с запросами: ${Math.round(queryOverlap * 100)}%).`,
        ...(examples.length ? [`Подтверждённые данные: ${examples.join("; ")}.`] : []),
      ],
      consequences: [
        "Материал может слабее откликаться у основной аудитории.",
        "Потребуется больше усилий на продвижение, чем у тем из исследования.",
      ],
      options: researchFitOptions(context),
    });
  }

  if (audienceTokens.length > 0 && audienceOverlap < 0.1) {
    warnings.push({
      code: "TOPIC_AUDIENCE_MISMATCH",
      title: "Аудитория темы отличается от аудитории исследования",
      warning:
        "Формулировка темы не пересекается с описанием аудитории исследования. Рекомендуется проверить, для кого написан материал.",
      grounds: [`Аудитория исследования: ${context.audience}.`],
      consequences: [
        "Материал может попасть не в тот сегмент; это может снизить ожидаемый отклик.",
      ],
      options: [`Проверить, для кого написан материал: аудитория исследования — «${context.audience}».`],
    });
  }

  if (ABSOLUTE_CLAIM_PATTERN.test(input.title)) {
    warnings.push({
      code: "ABSOLUTE_CLAIM_NEEDS_PROOF",
      title: "Формулировка содержит абсолютное утверждение",
      warning:
        "Тема содержит утверждение уровня «лучший/самый/№1». Для такого утверждения нужно подтверждение источником или сравнением — рекомендуется проверить.",
      grounds: [`Заголовок: «${input.title}».`],
      consequences: [
        "Неподтверждённое превосходство может снизить доверие читателей.",
        "Риск негативной реакции на категоричность без доказательства.",
      ],
      options: [
        "Подтвердить утверждение источником или сравнением в тексте.",
        "Смягчить формулировку: описать условия, при которых выбор лучший.",
        "Продолжить без изменений после принятия риска.",
      ],
    });
  }

  const staleAfterDays = 90;
  if (context.completedAt) {
    const ageDays = Math.floor((Date.now() - Date.parse(context.completedAt)) / 86_400_000);
    if (ageDays > staleAfterDays) {
      warnings.push({
        code: "RESEARCH_OUTDATED",
        title: "Данные исследования могли устареть",
        warning:
          `Исследование завершено ${context.completedAt.slice(0, 10)} (${ageDays} дн. назад). Текущие интересы аудитории могли измениться — рекомендуется обновить исследование или проверить тему.`,
        grounds: [`Дата завершения исследования: ${context.completedAt}.`],
        consequences: ["Решения по устаревшим данным могут слабее соответствовать текущему спросу."],
        options: ["Обновить исследование и перепроверить тему."],
      });
    }
  }

  if (warnings.length === 0) {
    return { verdict: "FITS", warnings: [] };
  }
  const weakCodes = new Set(["TOPIC_WEAKLY_MATCHES_RESEARCH", "TOPIC_AUDIENCE_MISMATCH"]);
  const hasWeak = warnings.some((warning) => weakCodes.has(warning.code));
  return { verdict: hasWeak ? "WEAK" : "PARTIAL", warnings };
}

/**
 * Варианты действий по предупреждению, собранные из данных исследования:
 * близкие боли/потребности/пробелы + осознанное продолжение.
 * Финальная опция — осознанное продолжение после принятия риска
 * (не «оставить тему»: продолжение фиксирует причину принятия риска).
 */
export function researchFitOptions(context: ResearchDecisionContext | null): string[] {
  if (!context) {
    return [
      "Продолжить без исследования после принятия риска.",
      "Запустить исследование аудитории и темы, чтобы проверить тему по данным.",
      "Скорректировать тему вручную по известным данным проекта.",
    ];
  }
  const options: string[] = [];
  for (const gap of context.gaps.slice(0, 2)) {
    options.push(`Закрыть пробел исследования: «${gap.title}».`);
  }
  for (const need of context.needs.slice(0, 2)) {
    options.push(`Ответить на подтверждённую потребность: «${need.title}».`);
  }
  for (const pain of context.pains.slice(0, 2)) {
    options.push(`Разобрать подтверждённую боль: «${pain.title}».`);
  }
  if (options.length === 0 && context.queries.length > 0) {
    for (const query of context.queries.slice(0, 2)) {
      options.push(`Ответить на подтверждённый запрос: «${query.title}».`);
    }
  }
  // Финальная опция обязательна: осознанное продолжение всегда доступно.
  return [...options.slice(0, 4), "Продолжить без изменений после принятия риска."];
}

/**
 * Формирует снимок принятия риска для журнала аудита и БД.
 */
export function buildRiskAcceptance(input: {
  reason: string;
  acceptedBy?: string;
  warnings: DeviationWarning[];
  context: ResearchDecisionContext | null;
}): RiskAcceptance {
  return {
    acceptedAt: new Date().toISOString(),
    acceptedBy: input.acceptedBy ?? "local-user",
    reason: input.reason,
    warningCodes: input.warnings.map((warning) => warning.code),
    provenance: {
      researchId: input.context?.researchId ?? null,
      researchType: input.context?.researchType ?? null,
      evidenceStatus: input.context?.evidenceStatus ?? null,
      researchedAt: input.context?.completedAt ?? null,
    },
  };
}

/**
 * Форматирование предупреждений для сообщения действия (не блокирующего).
 * Рендерит основания, возможные последствия и варианты действий:
 * специфичные для предупреждения + собранные из данных исследования.
 */
export function formatDeviationWarnings(warnings: DeviationWarning[], context: ResearchDecisionContext | null): string {
  if (warnings.length === 0) return "";
  const lines: string[] = [];
  lines.push("Предупреждение (действие не блокируется):");
  for (const warning of warnings) {
    lines.push(`— ${warning.title}: ${warning.warning}`);
    if (warning.grounds.length > 0) {
      lines.push(`  Основания: ${warning.grounds.join(" ")}`);
    }
    if (warning.consequences.length > 0) {
      lines.push(`  Возможные последствия: ${warning.consequences.join(" ")}`);
    }
  }
  const options = [
    ...new Set([
      ...researchFitOptions(context),
      ...warnings.flatMap((warning) => warning.options),
    ]),
  ].slice(0, 6);
  if (options.length > 0) {
    lines.push(`Варианты: ${options.map((option, index) => `${index + 1}) ${option}`).join(" ")}`);
  }
  return lines.join("\n");
}
