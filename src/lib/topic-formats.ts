export const TOPIC_FORMATS = [
  "article",
  "instruction",
  "comparison",
  "checklist",
  "template",
  "case",
  "faq",
  "research",
  "review",
  "calculator",
  "landing",
] as const;

export type TopicFormat = (typeof TOPIC_FORMATS)[number];

export const TOPIC_FORMAT_LABELS: Record<string, string> = {
  article: "Статья",
  instruction: "Пошаговая инструкция",
  comparison: "Сравнение",
  checklist: "Чек-лист",
  template: "Шаблон",
  case: "Кейс",
  faq: "FAQ",
  research: "Исследование",
  review: "Обзор",
  calculator: "Калькулятор",
  landing: "Посадочная страница",
};

export const TOPIC_FORMAT_HINTS: Record<string, string> = {
  article: "Разбор темы с аргументами и источниками.",
  instruction: "Пошаговый процесс с проверяемым результатом.",
  comparison: "Критерии выбора и честное сравнение вариантов.",
  checklist: "Проверяемый список действий или условий.",
  template: "Готовый артефакт, который можно применить.",
  case: "Реальный кейс с задачей, действиями и результатом.",
  faq: "Короткие ответы на повторяющиеся вопросы.",
  research: "Данные, методология и выводы.",
  review: "Обзор рынка, инструментов или подходов.",
  calculator: "Интерактивный расчёт с понятными допущениями.",
  landing: "Страница под коммерческий интент и целевое действие.",
};

export function isTopicFormat(value: string): value is TopicFormat {
  return (TOPIC_FORMATS as readonly string[]).includes(value);
}

type FormatSuggestionInput = {
  query?: string | null;
  intent?: string | null;
  hasCase?: boolean;
  hasData?: boolean;
};

export function suggestTopicFormat(input: FormatSuggestionInput): TopicFormat {
  const query = (input.query ?? "").toLowerCase();

  if (/(калькулятор|рассчита|сколько стоит|стоимость|затраты|цена)/.test(query)) {
    return "calculator";
  }
  if (/(чек-лист|чеклист|проверк|аудит)/.test(query)) {
    return "checklist";
  }
  if (/(шаблон|образец|форма)/.test(query)) {
    return "template";
  }
  if (/(сравн|vs|или выбрать|что лучше|альтернатив)/.test(query)) {
    return "comparison";
  }
  if (/(как |инструкц|этапы|пошагов|настро|запуск|внедрен|миграц)/.test(query)) {
    return "instruction";
  }
  if (/(кейс|опыт|результат|история)/.test(query) || input.hasCase) {
    return "case";
  }
  if (/(исследован|статистик|данные|аналитика рынка)/.test(query) || input.hasData) {
    return "research";
  }
  if (/(обзор|рейтинг|топ-|топ )/.test(query)) {
    return "review";
  }
  if (/(faq|частые вопросы|вопрос-ответ)/.test(query)) {
    return "faq";
  }
  if (input.intent === "transactional") {
    return "landing";
  }
  return "article";
}
