export type UxHelpEntry = {
  key: string;
  title: string;
  short: string;
  effect?: string;
  whenToChange?: string;
  safeDefault?: string;
  risk?: string;
  scope?: string;
  costImpact?: string;
  docsRoute?: string;
};

export const UX_HELP_REGISTRY: Record<string, UxHelpEntry> = {
  "model.temperature": {
    key: "model.temperature",
    title: "Вариативность ответа",
    short: "Низкое значение делает ответы стабильнее и строже. Высокое добавляет разнообразие, но повышает риск отклонения от ТЗ.",
    effect: "Влияет на стиль и предсказуемость генерации.",
    whenToChange: "Для фактических и структурированных материалов обычно подходит низкая или средняя вариативность.",
    safeDefault: "0.2",
    risk: "Высокая вариативность может нарушить структуру и фактические ограничения.",
    scope: "Текущая модель и роль.",
    costImpact: "Не влияет на стоимость.",
    docsRoute: "/docs",
  },
  "writer.profile": {
    key: "writer.profile",
    title: "Профиль автора",
    short: "Определяет тон, структуру, аудиторию и запрещённые формулировки.",
    effect: "Влияет на все новые генерации статей в проекте.",
    whenToChange: "Когда нужно изменить стиль или правила написания.",
    safeDefault: "Базовый профиль проекта",
    risk: "Не меняет уже сохранённые версии статей.",
    scope: "Проект.",
    costImpact: "Не влияет на стоимость.",
    docsRoute: "/writer-profile",
  },
};

export function getUxHelp(key: string): UxHelpEntry | null {
  return UX_HELP_REGISTRY[key] ?? null;
}