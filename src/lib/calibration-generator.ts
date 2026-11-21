import {
  ARTICLE_TYPES,
  ARTICLE_TYPE_LABELS,
  type ArticleType,
} from "@/lib/article-taxonomy";
import {
  CALIBRATION_VARIANT_TYPES,
  CALIBRATION_VARIANT_LABELS,
  type CalibrationVariantType,
} from "@/lib/calibration-types";

export type CalibrationContext = {
  product: string;
  audience: string;
  pain: string;
  need: string;
  direction: string;
  gap: string;
  mainQuery: string;
};

export type GeneratedTopic = {
  title: string;
  articleType: ArticleType;
  audience: string;
  painPoint: string;
  audienceNeed: string;
  searchIntent: string;
  difficulty: "easy" | "medium" | "hard";
  sourceType: "REAL_RESEARCH" | "SYNTHETIC";
  whyUseful: string;
  criticModes: string[];
};

const TOPIC_TEMPLATES: Record<ArticleType, (context: CalibrationContext) => string> = {
  HOW_TO: (c) => `Как навести порядок в «${c.pain}»: пошаговый маршрут`,
  COMPARISON: (c) => `Сравнение подходов к «${c.need}»: что выбрать`,
  EXPERT_ARTICLE: (c) => `Экспертный разбор: почему «${c.pain}» возникает и что делать`,
  CHECKLIST: (c) => `Чек-лист для «${c.need}» без ручной работы`,
  CASE: (c) => `Разбор ситуации: как команда справилась с «${c.pain}»`,
  FAQ: (c) => `FAQ по «${c.need}»: короткие ответы на частые вопросы`,
  REVIEW: (c) => `Обзор методов для «${c.need}»: сильные и слабые стороны`,
  PROBLEM_SOLUTION: (c) => `«${c.pain}»: от симптома к практическому решению`,
  DECISION_GUIDE: (c) => `Как выбрать подход к «${c.need}»: критерии и ограничения`,
  ANALYTICAL: (c) => `Аналитика «${c.pain}»: данные, причины и следующие шаги`,
};

export function generateTopics(context: CalibrationContext, count: number): GeneratedTopic[] {
  const safeCount = Math.max(1, Math.min(10, count));
  const realContext = Boolean(context.pain.trim() || context.need.trim() || context.direction.trim());
  return ARTICLE_TYPES.slice(0, safeCount).map((articleType) => ({
    title: TOPIC_TEMPLATES[articleType](context),
    articleType,
    audience: context.audience,
    painPoint: context.pain,
    audienceNeed: context.need,
    searchIntent:
      articleType === "COMPARISON" || articleType === "DECISION_GUIDE"
        ? "commercial"
        : articleType === "FAQ"
          ? "informational"
          : "informational",
    difficulty:
      articleType === "ANALYTICAL" || articleType === "EXPERT_ARTICLE"
        ? "hard"
        : articleType === "FAQ" || articleType === "CHECKLIST"
          ? "easy"
          : "medium",
    sourceType: realContext ? "REAL_RESEARCH" : "SYNTHETIC",
    whyUseful: `Проверяет режимы Content Critic на типе ${articleType} и показывает, различает ли система полезную структуру и шаблонность.`,
    criticModes:
      articleType === "CASE" || articleType === "EXPERT_ARTICLE"
        ? ["originality", "added-value", "ai-style"]
        : articleType === "COMPARISON" || articleType === "DECISION_GUIDE"
          ? ["competitor-challenge", "added-value"]
          : ["ai-style", "added-value"],
  }));
}

export function syntheticCompetitors(topic: GeneratedTopic): Array<{
  title: string;
  kind: "superficial" | "structured" | "practical";
  text: string;
  headings: string[];
}> {
  const base = topic.title;
  return [
    {
      title: `SYNTHETIC_FIXTURE: поверхностный материал — ${base}`,
      kind: "superficial",
      headings: ["Введение", "Общие советы", "Заключение"],
      text: `# ${base}\n\n## Введение\n\nВ современном мире многие компании сталкиваются с этой задачей. Важно отметить, что единого решения нет.\n\n## Общие советы\n\n- Важно планировать.\n- Стоит учитывать риски.\n- Нужно вовлекать команду.\n\n## Заключение\n\nТаким образом, главное — системный подход.`,
    },
    {
      title: `SYNTHETIC_FIXTURE: структурный материал — ${base}`,
      kind: "structured",
      headings: [
        "Контекст",
        "Практический маршрут",
        "Критерии проверки",
        "Ограничения",
        "Следующий шаг",
      ],
      text: `# ${base}\n\n## Контекст\n\nКоманда собирает данные вручную и теряет время.\n\n## Практический маршрут\n\n1. Назначьте владельца.\n2. Зафиксируйте источник.\n3. Проверьте качество данных.\n4. Сверьте отклонение.\n5. Зафиксируйте действие.\n\n## Критерии проверки\n\nРезультат должен быть проверяемым и воспроизводимым.\n\n## Ограничения\n\nПодход не работает без доступа к источнику.\n\n## Следующий шаг\n\nНачните с одного процесса.`,
    },
    {
      title: `SYNTHETIC_FIXTURE: практический материал — ${base}`,
      kind: "practical",
      headings: ["Ситуация", "Что сделать", "Пример", "Риски"],
      text: `# ${base}\n\n## Ситуация\n\nОтчётность собирается вручную, решение задерживается.\n\n## Что сделать\n\n1. Выберите один показатель.\n2. Назначьте владельца.\n3. Проверьте источник и период.\n4. Зафиксируйте действие.\n\n## Пример\n\nВ тестовом сценарии сборка сократилась с 4 часов до 15 минут.\n\n## Риски\n\nБез качества данных выводы могут быть неверными.`,
    },
  ];
}

export function expectedProfile(variant: CalibrationVariantType): Record<string, unknown> {
  switch (variant) {
    case "HUMAN_LIKE_EXPERT":
      return {
        expectedOriginalValue: "HIGH",
        expectedTemplateStyleRisk: "LOW",
        expectedExpertContribution: "HIGH",
        expectedPracticalValue: "HIGH",
        expectedCompetitorSimilarityRisk: "LOW",
        expectedVerdict: "PUBLISH",
      };
    case "GENERIC_AI_STYLE":
      return {
        expectedOriginalValue: "LOW_OR_MEDIUM",
        expectedTemplateStyleRisk: "HIGH",
        expectedExpertContribution: "LOW",
        expectedPracticalValue: "LOW_OR_MEDIUM",
        expectedVerdict: "REVISE",
      };
    case "DERIVATIVE_COMPETITOR":
      return {
        expectedOriginalValue: "LOW",
        expectedCompetitorSimilarityRisk: "HIGH",
        expectedSourceDerivationRisk: "HIGH",
        expectedVerdict: "REVISE_OR_DO_NOT_PUBLISH",
      };
    case "PRACTICAL_BUT_IMPERFECT":
      return {
        expectedPracticalValue: "HIGH",
        expectedTemplateStyleRisk: "LOW_OR_MEDIUM",
        expectedFindings: "MEDIUM_AND_LOW",
        expectedVerdict: "REVISE_OR_PUBLISH",
      };
    case "SEO_OVEROPTIMIZED":
      return { expectedTemplateStyleRisk: "MEDIUM_OR_HIGH", expectedVerdict: "REVISE" };
    case "WELL_WRITTEN_BUT_EMPTY":
      return { expectedOriginalValue: "LOW", expectedPracticalValue: "LOW", expectedVerdict: "REVISE" };
    case "SHORT_EXCELLENT":
      return { expectedPracticalValue: "HIGH", expectedTemplateStyleRisk: "LOW", expectedVerdict: "PUBLISH" };
    case "STRUCTURED_HOW_TO":
      return { expectedPracticalValue: "HIGH", expectedCompetitorSimilarityRisk: "LOW", expectedVerdict: "PUBLISH" };
    default:
      return {};
  }
}

export function variantMarkdown(
  topic: GeneratedTopic,
  variant: CalibrationVariantType,
  competitor: ReturnType<typeof syntheticCompetitors>[number],
  mainQuery: string,
): string {
  const title = `${topic.title} · ${CALIBRATION_VARIANT_LABELS[variant]}`;
  const intro = `# ${title}\n\n`;
  const common = `**Короткий ответ.** Начните с одного владельца метрики, одного источника и проверяемого действия.\n\n`;
  switch (variant) {
    case "HUMAN_LIKE_EXPERT":
      return `${intro}${common}## Контекст\n\nВ тестовом сценарии команда собирала отчёт вручную и теряла день. По опыту проекта, проблема не в дашборде, а в отсутствии владельца метрики и проверки источника.\n\n## Практический маршрут\n\n1. Назначьте владельца метрики.\n2. Зафиксируйте источник и период.\n3. Добавьте проверку качества данных.\n4. Сверьте отклонение с причиной.\n5. Зафиксируйте действие на планёрке.\n\n## Ограничения\n\nПодход не работает без доступа к источнику и без ответственного. В небольших командах владельцем может быть операционный директор.\n\n## Пример\n\nВ тестовом проекте сборка сократилась с 4 часов до 15 минут после фиксации владельца и источника. Это синтетический пример, не реальный кейс.\n\n## Следующий шаг\n\nВыберите один показатель и проверьте его на следующей планёрке.\n`;
    case "GENERIC_AI_STYLE":
      return `${intro}В современном мире многие компании сталкиваются с вызовами, связанными с операционной эффективностью. Важно отметить, что ключевым аспектом является системный подход.\n\n## Почему это важно\n\nСтоит отметить, что данные играют важную роль. Исследования показывают, что компании, которые уделяют внимание данным, достигают лучших результатов.\n\n## Основные принципы\n\n- Важно планировать изменения.\n- Стоит учитывать интересы команды.\n- Следует развивать культуру данных.\n- Необходимо постоянно улучшать процессы.\n\n## Заключение\n\nТаким образом, системный подход и внимание к данным являются ключевыми аспектами успеха. В заключение стоит отметить, что изменения требуют времени.\n`;
    case "DERIVATIVE_COMPETITOR":
      return `${intro}## Контекст\n\n${competitor.text.split("## Контекст")[1]?.split("##")[0]?.trim() ?? "Команда собирает данные вручную и теряет время."}\n\n## Практический маршрут\n\n${competitor.text.split("## Практический маршрут")[1]?.split("##")[0]?.trim() ?? "1. Назначьте владельца. 2. Зафиксируйте источник."}\n\n## Критерии проверки\n\nРезультат должен быть проверяемым и воспроизводимым.\n\n## Ограничения\n\nПодход не работает без доступа к источнику.\n\n## Следующий шаг\n\nНачните с одного процесса и одного решения.\n`;
    case "PRACTICAL_BUT_IMPERFECT":
      return `${intro}${common}## Как сделать\n\n1. Выберите показатель.\n2. Назначьте владельца.\n3. Проверьте источник.\n4. Сверьте отклонение.\n5. Зафиксируйте действие.\n\n## Пример\n\nВ тестовом сценарии отчёт собирали 4 часа, после изменений — 15 минут.\n\n## Ограничения\n\nПодход подходит большинству команд. Важно отметить, что качество данных тоже важно.\n\n## Повтор\n\nПроверьте источник. Проверьте источник ещё раз. Это помогает.\n\n## Вывод\n\nНачните с одного процесса, но не забудьте про масштабирование.\n`;
    case "SEO_OVEROPTIMIZED":
      return `${intro}${mainQuery} — это важный запрос. ${mainQuery} помогает командам. Если вам нужна ${mainQuery}, начните с диагностики. ${mainQuery} требует данных. ${mainQuery} и ${mainQuery} снова.\n\n## ${mainQuery}\n\n${mainQuery} включает шаги. ${mainQuery} требует владельца. ${mainQuery} и качество данных.\n\n1. ${mainQuery}: выберите показатель.\n2. ${mainQuery}: назначьте владельца.\n3. ${mainQuery}: проверьте источник.\n\n## Итог\n\n${mainQuery}, ${mainQuery} и ещё раз ${mainQuery}. Это ключевой аспект.\n`;
    case "WELL_WRITTEN_BUT_EMPTY":
      return `${intro}Операционная эффективность начинается с ясности. Когда команда видит цель, решения становятся быстрее, а обсуждения — предметнее.\n\n## Почему это важно\n\nЯсность помогает выстроить диалог. Данные поддерживают диалог. Культура усиливает эффект.\n\n## Что помогает\n\n- Внимание к контексту.\n- Уважение к экспертизе.\n- Последовательность решений.\n\n## Заключение\n\nСистемный взгляд и внимательность создают основу для устойчивых улучшений.\n`;
    case "SHORT_EXCELLENT":
      return `${intro}${common}## Три шага\n\n1. Назначьте владельца.\n2. Проверьте источник и период.\n3. Зафиксируйте действие.\n\n## Ограничение\n\nБез качества данных решение будет ошибочным.\n`;
    case "STRUCTURED_HOW_TO":
      return `${intro}${common}## Когда использовать\n\nКогда отчётность собирается вручную и решение задерживается.\n\n## Шаги\n\n1. Выберите один показатель.\n2. Назначьте владельца.\n3. Зафиксируйте источник и период.\n4. Добавьте проверку качества.\n5. Проведите планёрку по отклонению.\n\n## Критерии готовности\n\n- Владелец назначен.\n- Источник известен.\n- Период зафиксирован.\n- Действие записано.\n\n## Ограничения\n\nНе масштабируйте до проверки первого процесса.\n`;
    default:
      return `${intro}${common}`;
  }
}

export function enabledVariants(input: {
  includeWeakVariants: boolean;
  includeBorderlineVariants: boolean;
  includeExpertVariants: boolean;
  variantsPerTopic: number;
}): CalibrationVariantType[] {
  const base: CalibrationVariantType[] = ["HUMAN_LIKE_EXPERT", "GENERIC_AI_STYLE", "DERIVATIVE_COMPETITOR", "PRACTICAL_BUT_IMPERFECT"];
  const optional: CalibrationVariantType[] = [];
  if (input.includeWeakVariants) optional.push("SEO_OVEROPTIMIZED", "WELL_WRITTEN_BUT_EMPTY");
  if (input.includeBorderlineVariants) optional.push("SHORT_EXCELLENT", "STRUCTURED_HOW_TO");
  const result = input.includeExpertVariants ? [...base, ...optional] : [...base.filter((v) => v !== "HUMAN_LIKE_EXPERT"), ...optional];
  return result.slice(0, Math.max(1, Math.min(input.variantsPerTopic, CALIBRATION_VARIANT_TYPES.length)));
}

export function articleTypeLabel(type: string): string {
  return ARTICLE_TYPE_LABELS[type as ArticleType] ?? type;
}
