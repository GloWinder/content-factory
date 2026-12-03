/**
 * Типы проектов и дополнительные блоки.
 *
 * Принцип: тип проекта задаёт рекомендуемый основной путь и набор полей
 * по умолчанию, но не запрещает дополнительные поля. Личный блог может
 * продавать услуги, бизнес — вести некоммерческий образовательный контент.
 */

export const PROJECT_TYPES = [
  "PERSONAL_BLOG",
  "BUSINESS_CONTENT",
  "PRODUCT_CHANNEL",
  "TOPICAL_MEDIA",
  "CLIENT_MULTICHANNEL",
  "OTHER",
] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

export const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  PERSONAL_BLOG: "Личный блог",
  BUSINESS_CONTENT: "Бизнес-контент",
  PRODUCT_CHANNEL: "Продуктовый канал",
  TOPICAL_MEDIA: "Тематическое медиа",
  CLIENT_MULTICHANNEL: "Клиентский мультиканал",
  OTHER: "Другое",
};

export const PROJECT_TYPE_DESCRIPTIONS: Record<ProjectType, string> = {
  PERSONAL_BLOG: "Личный блог или канал автора: опыт, мнения, наработка аудитории.",
  BUSINESS_CONTENT: "Контент компании: экспертиза, доверие, привлечение клиентов.",
  PRODUCT_CHANNEL: "Канал вокруг продукта: обучение, использование, поддержка.",
  TOPICAL_MEDIA: "Тематическое медиа: новости и разборы одной или нескольких тем.",
  CLIENT_MULTICHANNEL: "Клиентский бизнес в нескольких каналах (салон, студия, локальный бизнес).",
  OTHER: "Другой формат: комбинация, которой нет в списке.",
};

/** Блоки полей бренд-профиля. */
export const PROJECT_BLOCKS = [
  "commercial",
  "expertise",
  "education",
  "community",
  "reputation",
  "research",
  "publication",
] as const;
export type ProjectBlock = (typeof PROJECT_BLOCKS)[number];

export const PROJECT_BLOCK_LABELS: Record<ProjectBlock, string> = {
  commercial: "Коммерческие цели (услуги, продукты, заявки)",
  expertise: "Экспертный контент",
  education: "Обучение",
  community: "Сообщество",
  reputation: "Репутация",
  research: "Исследование аудитории и темы",
  publication: "Публикация и каналы",
};

/**
 * Базовый набор блоков по типу проекта: рекомендованный основной путь.
 * Дополнительные блоки можно включить в любой момент — тип не запрещает.
 */
export const PROJECT_TYPE_DEFAULT_BLOCKS: Record<ProjectType, ProjectBlock[]> = {
  PERSONAL_BLOG: ["expertise", "reputation", "research", "publication"],
  BUSINESS_CONTENT: ["expertise", "reputation", "research", "publication", "commercial"],
  PRODUCT_CHANNEL: ["expertise", "education", "research", "publication", "commercial"],
  TOPICAL_MEDIA: ["expertise", "research", "publication", "community"],
  CLIENT_MULTICHANNEL: ["commercial", "reputation", "research", "publication"],
  OTHER: ["research", "publication"],
};

/** Поля бренд-профиля, относимые к коммерческому блоку. */
export const COMMERCIAL_FIELD_KEYS = new Set([
  "productsServices",
  "primaryCta",
  "decisionMakers",
  "advantages",
  "realCases",
]);

/** Поля, показываемые как основной вопрос только в B2B-сценариях. */
export const B2B_ONLY_FIELD_KEYS = new Set(["decisionMakers"]);

export function isProjectType(value: string): value is ProjectType {
  return (PROJECT_TYPES as readonly string[]).includes(value);
}

export function normalizeProjectType(value: string | null | undefined): ProjectType {
  if (value && isProjectType(value)) return value;
  return "PERSONAL_BLOG";
}

/** Блоки, включённые пользователем поверх базового набора. */
export function parseEnabledBlocks(json: string | null | undefined): ProjectBlock[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is ProjectBlock =>
      (PROJECT_BLOCKS as readonly string[]).includes(item as string),
    );
  } catch {
    return [];
  }
}

/** Полный набор блоков типа: базовые + включённые пользователем. */
export function resolveBlocks(
  projectType: string | null | undefined,
  enabledBlocksJson: string | null | undefined,
): ProjectBlock[] {
  const base = PROJECT_TYPE_DEFAULT_BLOCKS[normalizeProjectType(projectType)];
  const extra = parseEnabledBlocks(enabledBlocksJson);
  const all = new Set<ProjectBlock>([...base, ...extra]);
  return PROJECT_BLOCKS.filter((block) => all.has(block));
}

/**
 * Скрыт ли коммерческий блок по умолчанию для типа проекта.
 * Скрытый блок доступен через «Добавить услуги или коммерческие цели».
 */
export function isCommercialCollapsed(
  projectType: string | null | undefined,
  enabledBlocksJson: string | null | undefined,
): boolean {
  const blocks = resolveBlocks(projectType, enabledBlocksJson);
  return !blocks.includes("commercial");
}

/** Рекомендованные цели контента по типу проекта (не запрет). */
export const PROJECT_TYPE_RECOMMENDED_GOALS: Record<ProjectType, string[]> = {
  PERSONAL_BLOG: ["ATTRACT_AUDIENCE", "ENGAGEMENT", "READ_THROUGH", "TRUST"],
  BUSINESS_CONTENT: ["EXPERT_MATERIAL", "TRUST", "SEARCH_TRAFFIC", "SOFT_CONVERSION"],
  PRODUCT_CHANNEL: ["EXPLAIN_TOPIC", "PRACTICAL_SOLUTION", "LINK_CLICKS"],
  TOPICAL_MEDIA: ["ATTRACT_AUDIENCE", "ENGAGEMENT", "READING_TIME"],
  CLIENT_MULTICHANNEL: ["INTRODUCE_PRODUCT", "SOFT_CONVERSION", "TRUST"],
  OTHER: [],
};

/**
 * Готовность проекта: что уже настроено.
 * Необязательные коммерческие поля не блокируют личный блог.
 */
export type ProjectReadinessItem = {
  key: string;
  label: string;
  status: "done" | "improvable" | "needs_decision" | "blocks_launch";
  detail: string;
};

export type ProjectReadinessInput = {
  project: {
    projectType: string | null;
    brandProfileFilledCount: number;
    brandProfileTotal: number;
    hasAuthorProfile: boolean;
    channelsCount: number;
    hasApprovedResearch: boolean;
    hasResearch: boolean;
    hasStrategy: boolean;
    publicationConfigured: boolean;
  };
};

export function evaluateProjectReadiness(input: ProjectReadinessInput): ProjectReadinessItem[] {
  const type = normalizeProjectType(input.project.projectType);
  const commercialOptional = type === "PERSONAL_BLOG" || type === "TOPICAL_MEDIA";
  const items: ProjectReadinessItem[] = [];

  const filled = input.project.brandProfileFilledCount;
  const total = input.project.brandProfileTotal;
  if (filled >= total) {
    items.push({
      key: "content_base",
      label: "Основа контента",
      status: "done",
      detail: "Все поля основы контента заполнены.",
    });
  } else if (filled >= Math.ceil(total / 2)) {
    items.push({
      key: "content_base",
      label: "Основа контента",
      status: "improvable",
      detail: `Заполнено ${filled} из ${total} полей основы. Можно дополнить.`,
    });
  } else {
    items.push({
      key: "content_base",
      label: "Основа контента",
      status: "blocks_launch",
      detail: `Заполнено ${filled} из ${total} полей. Заполните основу контента в мастере настройки.`,
    });
  }

  items.push(
    input.project.hasAuthorProfile
      ? {
          key: "author",
          label: "Автор",
          status: "done",
          detail: "Профиль автора настроен.",
        }
      : {
          key: "author",
          label: "Автор",
          status: "improvable",
          detail: "Профиль автора не заполнен. Можно настроить в разделе «Автор и стиль».",
        },
  );

  if (input.project.hasApprovedResearch) {
    items.push({
      key: "research",
      label: "Исследование аудитории и темы",
      status: "done",
      detail: "Исследование утверждено человеком.",
    });
  } else if (input.project.hasResearch) {
    items.push({
      key: "research",
      label: "Исследование аудитории и темы",
      status: "needs_decision",
      detail: "Исследование есть, но не утверждено. Проверьте готовность и утвердите.",
    });
  } else {
    items.push({
      key: "research",
      label: "Исследование аудитории и темы",
      status: "improvable",
      detail: "Исследования ещё нет. Можно создать в разделе «Исследование аудитории и темы».",
    });
  }

  items.push(
    input.project.channelsCount > 0
      ? {
          key: "channels",
          label: "Каналы",
          status: "done",
          detail: `Каналов: ${input.project.channelsCount}.`,
        }
      : {
          key: "channels",
          label: "Каналы",
          status: "needs_decision",
          detail: "Каналы публикации не заданы. Добавьте хотя бы один канал.",
        },
  );

  if (input.project.hasStrategy) {
    items.push({
      key: "strategy",
      label: "Стратегия",
      status: "done",
      detail: "Направления и цели зафиксированы.",
    });
  } else {
    items.push({
      key: "strategy",
      label: "Стратегия",
      status: "improvable",
      detail: "Направления контента не зафиксированы. Можно создать в разделе «Направления».",
    });
  }

  if (input.project.publicationConfigured) {
    items.push({
      key: "publication",
      label: "Публикация",
      status: "done",
      detail: "Публикация настроена.",
    });
  } else if (commercialOptional) {
    items.push({
      key: "publication",
      label: "Публикация",
      status: "needs_decision",
      detail: "Публикация не настроена. Для личного блога публикация планируется вручную — настройте порядок выпуска.",
    });
  } else {
    items.push({
      key: "publication",
      label: "Публикация",
      status: "needs_decision",
      detail: "Публикация не настроена. Настройте CMS или порядок публикации.",
    });
  }

  return items;
}
