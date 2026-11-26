/** Семь основных модельных ролей. */
export const MAIN_MODEL_ROLES = [
  "RESEARCH_MODEL",
  "STRATEGY_MODEL",
  "WRITER_MODEL",
  "CRITIC_MODEL",
  "EDITOR_MODEL",
  "VISUAL_MODEL",
  "CODING_MODEL",
] as const;

/** Две служебные модельные роли: требуют ModelConfiguration. */
export const SERVICE_MODEL_ROLES = [
  "PREFERENCE_MODEL",
  "TOKEN_OPTIMIZER_MODEL",
] as const;

/** Техническая роль: не требует ModelConfiguration. */
export const TECHNICAL_MODEL_ROLES = ["SYSTEM_SERVICE"] as const;

export const MODEL_ROLES = [
  ...MAIN_MODEL_ROLES,
  ...SERVICE_MODEL_ROLES,
  ...TECHNICAL_MODEL_ROLES,
] as const;

export type ModelRole = (typeof MODEL_ROLES)[number];

export function isServiceModelRole(role: string | null | undefined): boolean {
  return SERVICE_MODEL_ROLES.includes(role as (typeof SERVICE_MODEL_ROLES)[number]);
}

export function isTechnicalModelRole(role: string | null | undefined): boolean {
  return TECHNICAL_MODEL_ROLES.includes(role as (typeof TECHNICAL_MODEL_ROLES)[number]);
}

export const MODEL_ENVIRONMENTS = ["TEST", "STAGING", "PRODUCTION"] as const;
export type ModelEnvironment = (typeof MODEL_ENVIRONMENTS)[number];

export const MODEL_ROLE_LABELS: Record<ModelRole, string> = {
  RESEARCH_MODEL: "Research Model",
  STRATEGY_MODEL: "Стратегическая модель",
  WRITER_MODEL: "Writer Model",
  CRITIC_MODEL: "Critic Model",
  EDITOR_MODEL: "Editor Model",
  VISUAL_MODEL: "Visual Model",
  CODING_MODEL: "Модель для кода",
  PREFERENCE_MODEL: "Preference Model",
  TOKEN_OPTIMIZER_MODEL: "Token Optimizer Model",
  SYSTEM_SERVICE: "System Service",
};

export const MODEL_ROLE_STATUSES = [
  "CONFIGURED",
  "PARTIALLY_CONFIGURED",
  "NOT_CONFIGURED",
  "CONNECTION_FAILED",
  "MODEL_MISMATCH",
  "MANUAL_SELECTION_REQUIRED",
  "SERVICE_ONLY",
] as const;

export type ModelRoleStatus = (typeof MODEL_ROLE_STATUSES)[number];

export const MODEL_ROLE_PURPOSE: Record<ModelRole, string> = {
  RESEARCH_MODEL:
    "Сбор и первичная обработка исследований: Wordstat, SERP, извлечение страниц, конкуренты, очистка и классификация.",
  STRATEGY_MODEL:
    "Боли, потребности, решения конкурентов, пробелы, направления, Topic Discovery, приоритизация и контент-план.",
  WRITER_MODEL:
    "ТЗ, вопросы эксперту, статьи, FAQ, метаданные, CTA и черновики.",
  CRITIC_MODEL:
    "Content Critic, originality, AI-style, added value, competitor challenge, Ground Truth Benchmark и смысловое сопоставление findings.",
  EDITOR_MODEL:
    "Фактчек, SEO-review, человеческая редактура, устранение шаблонности, понятность, структура и финальная доработка.",
  VISUAL_MODEL:
    "Необходимость визуала, визуальное задание, промпты, будущий поиск изображений, лицензии и Visual Critic. Рендеринг может идти через отдельный Image Provider.",
  CODING_MODEL:
    "Изменение Content Factory, Prisma, API, UI, тесты, debugging и длинные agentic-задачи. Обычно выбирается вручную в OpenCode.",
  PREFERENCE_MODEL:
    "Служебная роль обучения на человеческом выборе: анализ HumanPreferenceEvent, гипотезы, версии PreferenceProfile и объяснение предложенных изменений. Не заменяет семь рабочих ролей.",
  TOKEN_OPTIMIZER_MODEL:
    "Служебная роль оптимизации контекста и токенов: анализ ModelCallTrace, ContextManifest, cache usage, стоимости и A/B-экспериментов без ухудшения качества.",
  SYSTEM_SERVICE:
    "Технический сервис без обязательной модели: publisher выполняет CMS-мутации кодом, а LLM используется только через отдельный taskType для подготовки отсутствующих метаданных.",
};

/** Для SYSTEM_SERVICE модель не обязательна; остальные роли требуют модельный маршрут. */
export const MODEL_ROLE_MODEL_REQUIRED: Record<ModelRole, boolean> = {
  RESEARCH_MODEL: true,
  STRATEGY_MODEL: true,
  WRITER_MODEL: true,
  CRITIC_MODEL: true,
  EDITOR_MODEL: true,
  VISUAL_MODEL: true,
  CODING_MODEL: true,
  PREFERENCE_MODEL: true,
  TOKEN_OPTIMIZER_MODEL: true,
  SYSTEM_SERVICE: false,
};

export const MODEL_ROLE_AGENTS: Record<ModelRole, string[]> = {
  RESEARCH_MODEL: [
    "wordstat-researcher",
    "serp-researcher",
    "audience-researcher",
    "competitor-researcher",
    "performance-analyst",
  ],
  STRATEGY_MODEL: [
    "pain-need-analyst",
    "competitor-analyst",
    "content-strategist",
    "content-director",
    "semantic-clusterer",
  ],
  WRITER_MODEL: ["brief-writer", "expert-interviewer", "article-writer"],
  CRITIC_MODEL: ["content-critic"],
  EDITOR_MODEL: ["fact-checker", "seo-reviewer", "human-editor"],
  VISUAL_MODEL: ["visual-director", "image-generator"],
  CODING_MODEL: [],
  PREFERENCE_MODEL: ["preference-learning-analyst"],
  TOKEN_OPTIMIZER_MODEL: ["token-efficiency-analyst"],
  SYSTEM_SERVICE: ["publisher"],
};

export const TASK_TYPES_BY_ROLE: Record<ModelRole, string[]> = {
  RESEARCH_MODEL: [
    "WORDSTAT_RESEARCH",
    "SERP_RESEARCH",
    "DATA_EXTRACTION",
    "AUDIENCE_RESEARCH",
    "COMPETITOR_RESEARCH",
    "CONTENT_PERFORMANCE_ANALYSIS",
    "KEYWORD_CLEANING",
    "PRELIMINARY_CLUSTERING",
  ],
  STRATEGY_MODEL: [
    "PAIN_DISCOVERY",
    "NEED_DISCOVERY",
    "COMPETITOR_ANALYSIS",
    "COMPETITOR_SOLUTION_ANALYSIS",
    "CONTENT_GAP",
    "DIRECTION_PLANNING",
    "TOPIC_DISCOVERY",
    "TOPIC_SCORING",
    "CONTENT_PLAN",
  ],
  WRITER_MODEL: [
    "CONTENT_BRIEF",
    "EXPERT_QUESTIONS",
    "ARTICLE_WRITING",
    "FAQ_WRITING",
    "META_WRITING",
    "PUBLICATION_METADATA_PREPARATION",
    "FACTORY_TITLES",
    "FACTORY_CONCEPTS",
    "FACTORY_BRIEF",
    "FACTORY_ARTICLE",
  ],
  CRITIC_MODEL: [
    "CONTENT_CRITIC",
    "ORIGINALITY",
    "AI_STYLE",
    "ADDED_VALUE",
    "COMPETITOR_CHALLENGE",
    "BENCHMARK_CRITIC",
  ],
  EDITOR_MODEL: ["FACT_CHECK", "SEO_REVIEW", "HUMAN_EDITING", "FINAL_EDITING"],
  VISUAL_MODEL: [
    "IMAGE_PLANNING",
    "VISUAL_PROMPT",
    "VISUAL_REVIEW",
    "IMAGE_SEARCH",
    "LICENSE_REVIEW",
  ],
  CODING_MODEL: [
    "CODING_AGENT",
    "ARCHITECTURE",
    "DATABASE_MIGRATION",
    "DEBUGGING",
    "TEST_GENERATION",
  ],
  PREFERENCE_MODEL: [
    "PREFERENCE_ANALYSIS",
    "PREFERENCE_CONTEXT",
    "PREFERENCE_EFFECTIVENESS",
    "PREFERENCE_DRIFT",
  ],
  TOKEN_OPTIMIZER_MODEL: [
    "TOKEN_EFFICIENCY_ANALYSIS",
    "TOKEN_CONTEXT_OPTIMIZATION",
    "TOKEN_EXPERIMENT_REVIEW",
    "TOKEN_BUDGET_REVIEW",
  ],
  SYSTEM_SERVICE: [],
};

export const TASK_TYPE_LABELS: Record<string, string> = Object.fromEntries(
  Object.entries(TASK_TYPES_BY_ROLE).flatMap(([, tasks]) =>
    tasks.map((task) => [
      task,
      task
        .toLowerCase()
        .split("_")
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" "),
    ]),
  ),
);

/** FAST разрешён только для задач с дешёвым черновым результатом. */
export const FAST_ALLOWED_TASK_TYPES: string[] = [
  ...TASK_TYPES_BY_ROLE.RESEARCH_MODEL,
  ...TASK_TYPES_BY_ROLE.STRATEGY_MODEL,
  "FACT_CHECK",
  "SEO_REVIEW",
];


export const SUGGESTED_AGENT_ROLE: Record<string, ModelRole> = {
  "wordstat-researcher": "RESEARCH_MODEL",
  "serp-researcher": "RESEARCH_MODEL",
  "audience-researcher": "RESEARCH_MODEL",
  "competitor-researcher": "RESEARCH_MODEL",
  "performance-analyst": "RESEARCH_MODEL",
  "pain-need-analyst": "STRATEGY_MODEL",
  "competitor-analyst": "STRATEGY_MODEL",
  "content-strategist": "STRATEGY_MODEL",
  "content-director": "STRATEGY_MODEL",
  "semantic-clusterer": "STRATEGY_MODEL",
  "brief-writer": "WRITER_MODEL",
  "expert-interviewer": "WRITER_MODEL",
  "article-writer": "WRITER_MODEL",
  "content-critic": "CRITIC_MODEL",
  "fact-checker": "EDITOR_MODEL",
  "seo-reviewer": "EDITOR_MODEL",
  "human-editor": "EDITOR_MODEL",
  "visual-director": "VISUAL_MODEL",
  "image-generator": "VISUAL_MODEL",
  "preference-learning-analyst": "PREFERENCE_MODEL",
  "token-efficiency-analyst": "TOKEN_OPTIMIZER_MODEL",
  "publisher": "SYSTEM_SERVICE",
};

export function roleForTaskType(taskType: string): ModelRole | null {
  for (const role of MODEL_ROLES) {
    if (TASK_TYPES_BY_ROLE[role].includes(taskType)) return role;
  }
  return null;
}

export const ROLE_RECOMMENDATIONS: Record<
  ModelRole,
  {
    status: ModelRoleStatus;
    primarySlot?: string;
    fallbackSlot?: string;
    budgetSlot?: string;
    reviewerSlot?: string;
    candidateSlots?: string[];
    note?: string;
  }
> = {
  RESEARCH_MODEL: {
    status: "PARTIALLY_CONFIGURED",
    primarySlot: "writer-deepseek-flash",
    fallbackSlot: "writer-gpt-6-luna",
  },
  STRATEGY_MODEL: {
    status: "PARTIALLY_CONFIGURED",
    primarySlot: "writer-qwen4-max",
    fallbackSlot: "writer-gpt-6-luna",
    budgetSlot: "writer-deepseek-flash",
    reviewerSlot: "glm-5-3",
  },
  WRITER_MODEL: {
    status: "PARTIALLY_CONFIGURED",
    candidateSlots: [
      "writer-qwen4-max",
      "writer-kimi-k3-1-pro",
      "writer-gpt-6-luna",
      "glm-5-3",
    ],
    note: "NOT_CONFIGURED_UNTIL_BENCHMARK",
  },
  CRITIC_MODEL: {
    status: "PARTIALLY_CONFIGURED",
    candidateSlots: [
      "critic-heuristic",
      "writer-qwen4-max",
      "writer-kimi-k3-1-pro",
      "glm-5-3",
    ],
    note: "NOT_CONFIGURED_UNTIL_GROUND_TRUTH_BENCHMARK",
  },
  EDITOR_MODEL: {
    status: "PARTIALLY_CONFIGURED",
    candidateSlots: ["writer-gpt-6-luna", "writer-qwen4-max", "glm-5-3"],
    note: "NOT_CONFIGURED_UNTIL_BENCHMARK",
  },
  VISUAL_MODEL: {
    status: "NOT_CONFIGURED",
    note: "Генерация изображения может использовать отдельный Image Provider.",
  },
  CODING_MODEL: {
    status: "MANUAL_SELECTION_REQUIRED",
    candidateSlots: [
      "glm-5-3",
      "step-5-preview",
      "deepseek-v4-pro",
      "writer-kimi-k3-1-pro",
    ],
    note: "Выбор coding-модели выполняется вручную в OpenCode.",
  },
  PREFERENCE_MODEL: {
    status: "NOT_CONFIGURED",
    candidateSlots: ["glm-5-3", "writer-qwen4-max"],
    note: "Служебная роль. humanApprovalRequired=true; модель не назначается автоматически.",
  },
  TOKEN_OPTIMIZER_MODEL: {
    status: "NOT_CONFIGURED",
    candidateSlots: ["glm-5-3", "writer-qwen4-max"],
    note: "Служебная роль. humanApprovalRequired=true; оптимизации не применяются автоматически.",
  },
  SYSTEM_SERVICE: {
    status: "SERVICE_ONLY",
    note: "modelRequired=false. CMS-мутации выполняет код; LLM допускается только через taskType PUBLICATION_METADATA_PREPARATION.",
  },
};
