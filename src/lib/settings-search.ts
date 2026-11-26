export type SettingsSearchEntry = {
  key: string;
  title: string;
  aliases: string[];
  route: string;
};

export const SETTINGS_SEARCH_ENTRIES: SettingsSearchEntry[] = [
  { key: "model.temperature", title: "Вариативность ответа", aliases: ["модель", "ИИ", "нейросеть", "температура", "креативность"], route: "/settings/models" },
  { key: "model.maxOutputTokens", title: "Максимальный объём ответа", aliases: ["длина текста", "объём статьи", "максимальный ответ", "максимум токенов", "лимит ответа"], route: "/settings/models" },
  { key: "budget.limit", title: "Лимиты и стоимость", aliases: ["бюджет", "лимит", "стоимость", "токены", "расходы", "cost"], route: "/token-efficiency?tab=budgets" },
  { key: "prompt.registry", title: "Промпты", aliases: ["промпт", "инструкция", "запрос модели", "правила генерации"], route: "/settings" },
  { key: "writer.profile", title: "Профиль автора", aliases: ["автор", "стиль", "тон", "манера", "writer", "длина текста", "объём статьи", "целевой объём"], route: "/writer-profile" },
  { key: "style.reference", title: "Примеры стиля", aliases: ["примеры стиля", "пример стиля", "референс", "референсы"], route: "/style-references" },
  { key: "research.depth", title: "Исследование", aliases: ["исследование", "поиск", "конкуренты", "спрос", "research"], route: "/research" },
];

export function searchSettings(query: string): SettingsSearchEntry[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return SETTINGS_SEARCH_ENTRIES;
  return SETTINGS_SEARCH_ENTRIES.filter((entry) => {
    const haystack = [entry.key, entry.title, ...entry.aliases].join(" ").toLowerCase();
    return haystack.includes(normalized);
  });
}