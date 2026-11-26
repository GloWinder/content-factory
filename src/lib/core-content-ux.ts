export type EvidenceConfidence =
  | "CONFIRMED"
  | "PARTIALLY_CONFIRMED"
  | "HYPOTHESIS"
  | "INSUFFICIENT_DATA";

export type AutomationPresentationState =
  | "LEARNING"
  | "MANUAL_CONTROL"
  | "READY_TO_AUTOMATE"
  | "AUTOMATED"
  | "PAUSED"
  | "DEGRADED";

export type WorkspaceStageKey = "TOPIC" | "PREPARATION" | "ARTICLE" | "REVIEW" | "READY";

export type WorkspaceUxSnapshot = {
  demo: boolean;
  niches: Array<{ id: string; name: string; source: string; hasEvidence?: boolean }>;
  topics: Array<{ id: string; title: string; status: string }>;
  research: Array<{ id: string; topicId: string; status: string; approved: boolean; ready: boolean; stale?: boolean }>;
  titleVariants: Array<{ id: string; topicId: string; title: string; selected: boolean }>;
  briefs: Array<{ id: string; topicId: string; approved: boolean; ready: boolean; stale?: boolean }>;
  articles: Array<{
    id: string;
    topicId: string;
    title: string;
    status: string;
    finalApproved: boolean;
    criticPassed?: boolean;
    blockingReason?: string;
    stale?: boolean;
  }>;
};

export type UserFriendlyBlocker = {
  title: string;
  explanation: string;
  remediationLabel: string;
  remediationTarget: string;
  severity: "warning" | "blocking";
  technicalCode: string;
};

export type WorkspacePresentation = {
  currentUserStage: WorkspaceStageKey;
  currentState: string;
  title: string;
  summary: string;
  primaryAction: string;
  primaryActionLabel: string;
  secondaryActions: string[];
  blockingReason: UserFriendlyBlocker | null;
  remediationAction: { label: string; target: string } | null;
  nextRouteState: string;
  stages: Array<{ key: WorkspaceStageKey; label: string; complete: boolean; current: boolean }>;
  progress: number;
  completedSteps: number;
  staleResults: boolean;
  provenanceSummary: string;
  evidenceConfidence: EvidenceConfidence;
  demoStatus: "Тестовый режим" | "Реальные данные";
  automationPresentationState: AutomationPresentationState;
};

const SOURCES: Record<string, { label: string; confidence: EvidenceConfidence }> = {
  WORDSTAT: { label: "Источник: Wordstat", confidence: "INSUFFICIENT_DATA" },
  SERP: { label: "Источник: поисковая выдача", confidence: "INSUFFICIENT_DATA" },
  COMPETITOR: { label: "Источник: конкуренты", confidence: "INSUFFICIENT_DATA" },
  AUDIENCE: { label: "На основе данных проекта", confidence: "HYPOTHESIS" },
  PRODUCT: { label: "На основе данных проекта", confidence: "HYPOTHESIS" },
  BRAND_PROFILE: { label: "На основе данных проекта", confidence: "HYPOTHESIS" },
  USER_CREATED: { label: "Создано вами", confidence: "INSUFFICIENT_DATA" },
  MODEL_HYPOTHESIS: { label: "Гипотеза системы", confidence: "HYPOTHESIS" },
};

export function mapNicheProvenance(source: string): { label: string; technicalSource: string } {
  return { label: SOURCES[source]?.label ?? "Источник уточняется", technicalSource: source };
}

export function deriveEvidenceConfidence(input: {
  source: string;
  hasEvidence?: boolean;
  evidenceCurrent?: boolean;
  synthetic?: boolean;
  hasUnknowns?: boolean;
}): EvidenceConfidence {
  if (input.synthetic || input.source === "MODEL_HYPOTHESIS") return "HYPOTHESIS";
  if (["AUDIENCE", "PRODUCT", "BRAND_PROFILE"].includes(input.source)) return "HYPOTHESIS";
  if (!input.hasEvidence || !input.evidenceCurrent) {
    return input.hasEvidence ? "PARTIALLY_CONFIRMED" : (SOURCES[input.source]?.confidence ?? "INSUFFICIENT_DATA");
  }
  if (input.hasUnknowns) return "PARTIALLY_CONFIRMED";
  if (["WORDSTAT", "SERP", "COMPETITOR"].includes(input.source)) return "CONFIRMED";
  return "INSUFFICIENT_DATA";
}

const BLOCKERS: Record<string, Omit<UserFriendlyBlocker, "technicalCode">> = {
  MISSING_RESEARCH: {
    title: "Тема ещё не исследована",
    explanation: "Перед подготовкой плана нужно проверить доступные данные по теме.",
    remediationLabel: "Начать исследование",
    remediationTarget: "research",
    severity: "blocking",
  },
  STALE_RESEARCH: {
    title: "Исследование нужно обновить",
    explanation: "После изменения темы прежние результаты могут быть неактуальны.",
    remediationLabel: "Обновить исследование",
    remediationTarget: "research",
    severity: "blocking",
  },
  UNSUPPORTED_CLAIM: {
    title: "Для утверждения не найден надёжный источник",
    explanation: "Проверьте формулировку и источник, прежде чем продолжить.",
    remediationLabel: "Проверить утверждение",
    remediationTarget: "claims",
    severity: "blocking",
  },
  MISSING_SELECTED_TITLE: {
    title: "Выберите название статьи",
    explanation: "Заголовок нужен, чтобы подготовить план статьи.",
    remediationLabel: "Выбрать заголовок",
    remediationTarget: "title",
    severity: "blocking",
  },
  BRIEF_NOT_APPROVED: {
    title: "Проверьте и утвердите план статьи",
    explanation: "Черновик создаётся только после обязательного подтверждения плана.",
    remediationLabel: "Открыть план статьи",
    remediationTarget: "brief",
    severity: "blocking",
  },
  CRITIC_BLOCKING_FINDING: {
    title: "В статье есть замечания, которые нужно исправить",
    explanation: "Исправьте критические замечания перед финальным принятием.",
    remediationLabel: "Исправить замечания",
    remediationTarget: "revision",
    severity: "blocking",
  },
};

export function mapBlockingReasonToUserMessage(reason: string): UserFriendlyBlocker {
  const mapped = BLOCKERS[reason] ?? {
    title: "Нужно проверить этот этап",
    explanation: "Откройте подробности, чтобы увидеть доступные безопасные действия.",
    remediationLabel: "Открыть подробности",
    remediationTarget: "details",
    severity: "warning" as const,
  };
  return { ...mapped, technicalCode: reason };
}

const STAGES: Array<{ key: WorkspaceStageKey; label: string }> = [
  { key: "TOPIC", label: "Тема" },
  { key: "PREPARATION", label: "Подготовка" },
  { key: "ARTICLE", label: "Статья" },
  { key: "REVIEW", label: "Проверка" },
  { key: "READY", label: "Готово" },
];

export function resolveWorkspaceNextStep(snapshot: WorkspaceUxSnapshot): WorkspacePresentation {
  const activeArticle = [...snapshot.articles].sort((a, b) => {
    const activePriority = Number(!a.finalApproved);
    const otherPriority = Number(!b.finalApproved);
    return otherPriority - activePriority;
  })[0];
  const topic = activeArticle
    ? snapshot.topics.find((item) => item.id === activeArticle.topicId)
    : snapshot.topics.find((item) => item.status !== "archived");
  let stage: WorkspaceStageKey = "TOPIC";
  let state = "entry";
  let title = "Что вы хотите сделать?";
  let summary = "Выберите тему или укажите свою. Система исследует её, подготовит план и поможет проверить статью.";
  let action = "create";
  let actionLabel = "Создать статью";
  let blocker: UserFriendlyBlocker | null = null;
  let route = "start";

  if (activeArticle?.finalApproved) {
    stage = "READY"; state = "approved"; title = activeArticle.title;
    summary = "Статья принята. Её можно скачать в Markdown.";
    action = "markdown"; actionLabel = "Скачать Markdown"; route = `article:${activeArticle.id}`;
  } else if (activeArticle?.blockingReason) {
    stage = "REVIEW"; state = "blocked"; title = activeArticle.title;
    blocker = mapBlockingReasonToUserMessage(activeArticle.blockingReason);
    summary = blocker.explanation; action = blocker.remediationTarget; actionLabel = blocker.remediationLabel;
    route = `article:${activeArticle.id}`;
  } else if (activeArticle && activeArticle.criticPassed) {
    stage = "REVIEW"; state = "awaiting-final-approval"; title = activeArticle.title;
    summary = "Проверки завершены. Финальное решение остаётся за вами.";
    action = "final-approval"; actionLabel = "Принять статью"; route = `article:${activeArticle.id}`;
  } else if (activeArticle) {
    stage = activeArticle.status === "draft" ? "ARTICLE" : "REVIEW";
    state = "draft"; title = activeArticle.title;
    summary = "Черновик готов. Проверьте факты и качество перед принятием.";
    action = "review"; actionLabel = "Проверить и улучшить"; route = `article:${activeArticle.id}`;
  } else if (topic) {
    const research = snapshot.research.find((item) => item.topicId === topic.id);
    const selectedTitle = snapshot.titleVariants.find((item) => item.topicId === topic.id && item.selected);
    const brief = snapshot.briefs.find((item) => item.topicId === topic.id);
    stage = "PREPARATION"; state = "prepare"; title = topic.title;
    route = `topic:${topic.id}`;
    if (!research) {
      action = "research"; actionLabel = "Подготовить материал";
      blocker = mapBlockingReasonToUserMessage("MISSING_RESEARCH"); summary = blocker.explanation;
    } else if (research.stale || !research.ready) {
      blocker = mapBlockingReasonToUserMessage("STALE_RESEARCH");
      action = blocker.remediationTarget; actionLabel = blocker.remediationLabel; summary = blocker.explanation;
    } else if (!research.approved) {
      action = "research-review"; actionLabel = "Проверить исследование";
      summary = "Исследование подготовлено. Проверьте, что подтверждено, что предполагается и чего не хватает.";
    } else if (!selectedTitle) {
      action = "titles"; actionLabel = "Выбрать заголовок";
      summary = "Исследование утверждено. Выберите название статьи.";
    } else if (!brief || !brief.approved) {
      action = "brief"; actionLabel = brief?.ready ? "Утвердить план статьи" : "Подготовить план статьи";
      summary = "Выберите название и проверьте план статьи. Утверждение плана — отдельное обязательное решение.";
      if (!brief) blocker = mapBlockingReasonToUserMessage("BRIEF_NOT_APPROVED");
    } else {
      stage = "ARTICLE"; action = "draft"; actionLabel = "Создать черновик";
      summary = "План утверждён. Можно подготовить первый черновик.";
    }
  } else if (snapshot.niches.length > 0) {
    action = "topics"; actionLabel = "Выбрать тему"; route = "ideas";
    summary = "Посмотрите идеи проекта и выберите конкретную тему статьи.";
  }

  const current = STAGES.findIndex((item) => item.key === stage);
  const completedSteps = current;
  return {
    currentUserStage: stage, currentState: state, title, summary,
    primaryAction: action, primaryActionLabel: actionLabel,
    secondaryActions: ["Найти ещё", "Создать вручную", "Редактировать", "Перегенерировать", "Сравнить версии", "Отказаться"],
    blockingReason: blocker,
    remediationAction: blocker ? { label: blocker.remediationLabel, target: blocker.remediationTarget } : null,
    nextRouteState: route,
    stages: STAGES.map((item, index) => ({ key: item.key, label: item.label, complete: index < current, current: index === current })),
    progress: Math.round((completedSteps / STAGES.length) * 100), completedSteps,
    staleResults: Boolean(snapshot.research.some((item) => item.stale) || snapshot.briefs.some((item) => item.stale) || activeArticle?.stale),
    provenanceSummary: snapshot.niches[0] ? mapNicheProvenance(snapshot.niches[0].source).label : "Источник появится после выбора идеи",
    evidenceConfidence: snapshot.niches[0] ? deriveEvidenceConfidence({ source: snapshot.niches[0].source, hasEvidence: snapshot.niches[0].hasEvidence, evidenceCurrent: snapshot.niches[0].hasEvidence, synthetic: snapshot.demo }) : "INSUFFICIENT_DATA",
    demoStatus: snapshot.demo ? "Тестовый режим" : "Реальные данные",
    automationPresentationState: "MANUAL_CONTROL",
  };
}
