export type DocSection = { title: string; file: string };

export const DOC_SECTIONS: Record<string, DocSection> = {
  settings: { title: "Настройки", file: "docs/ux/content-factory-ux-audit.md" },
  models: { title: "Модели", file: "docs/ux/content-factory-ux-audit.md" },
  budgets: { title: "Лимиты и стоимость", file: "docs/architecture.md" },
  "writer-profile": { title: "Профиль автора", file: "docs/writer-prompt-modifiers/architecture.md" },
  "style-references": { title: "Примеры стиля", file: "docs/writer-style-references/architecture.md" },
  prompts: { title: "Промпты", file: "docs/writer-prompt-modifiers/architecture.md" },
  "prompt-versions": { title: "Версии промптов", file: "docs/writer-prompt-modifiers/architecture.md" },
  "prompt-preview": { title: "Предпросмотр промпта", file: "docs/writer-prompt-modifiers/architecture.md" },
};
