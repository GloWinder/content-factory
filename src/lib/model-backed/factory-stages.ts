import {
  MODEL_BACKED_TASK_TYPES,
  type ModelBackedTaskType,
} from "@/lib/model-backed/prompt-registry";

/**
 * Порядок платных стадий model-backed Factory. Ровно в этом порядке они
 * выполняются впервые и только в этом порядке их можно продолжить (resume),
 * чтобы уже оплаченная стадия никогда не запускалась повторно.
 */
export const FACTORY_STAGES = ["TITLES", "CONCEPTS", "BRIEF", "ARTICLE"] as const;
export type FactoryStage = (typeof FACTORY_STAGES)[number];

export const FACTORY_STAGE_TASK_TYPES: Record<FactoryStage, ModelBackedTaskType> = {
  TITLES: MODEL_BACKED_TASK_TYPES.FACTORY_TITLES,
  CONCEPTS: MODEL_BACKED_TASK_TYPES.FACTORY_CONCEPTS,
  BRIEF: MODEL_BACKED_TASK_TYPES.FACTORY_BRIEF,
  ARTICLE: MODEL_BACKED_TASK_TYPES.FACTORY_ARTICLE,
};

export const FACTORY_STAGE_LABELS: Record<FactoryStage, string> = {
  TITLES: "Заголовки",
  CONCEPTS: "Концепции",
  BRIEF: "ТЗ (Brief)",
  ARTICLE: "Черновик статьи",
};

export const FACTORY_STAGE_ARTIFACT_LABELS: Record<FactoryStage, string> = {
  TITLES: "TitleVariant",
  CONCEPTS: "FactoryRun.conceptsJson",
  BRIEF: "Brief + FactoryVariant",
  ARTICLE: "Article + ArticleVersion v1",
};

export type FactoryStageArtifactSnapshot = {
  titles: number;
  concepts: number;
  briefs: number;
  briefsApproved: number;
  articles: number;
  /** Сколько оплаченных provider-вызовов уже зафиксировано по каждому типу задачи. */
  paidCallsByTaskType: Partial<Record<ModelBackedTaskType, number>>;
};

export type FactoryStageState = {
  stage: FactoryStage;
  taskType: ModelBackedTaskType;
  label: string;
  artifact: string;
  artifactPresent: boolean;
  artifactCount: number;
  paidCalls: number;
  status: "COMPLETED" | "MISSING";
};

export function artifactCountFor(stage: FactoryStage, snapshot: FactoryStageArtifactSnapshot): number {
  switch (stage) {
    case "TITLES":
      return snapshot.titles;
    case "CONCEPTS":
      return snapshot.concepts;
    case "BRIEF":
      return snapshot.briefs;
    case "ARTICLE":
      return snapshot.articles;
  }
}

export function detectFactoryStageStates(snapshot: FactoryStageArtifactSnapshot): FactoryStageState[] {
  return FACTORY_STAGES.map((stage) => {
    const artifactCount = artifactCountFor(stage, snapshot);
    const paidCalls = snapshot.paidCallsByTaskType[FACTORY_STAGE_TASK_TYPES[stage]] ?? 0;
    return {
      stage,
      taskType: FACTORY_STAGE_TASK_TYPES[stage],
      label: FACTORY_STAGE_LABELS[stage],
      artifact: FACTORY_STAGE_ARTIFACT_LABELS[stage],
      artifactPresent: artifactCount > 0,
      artifactCount,
      paidCalls,
      status: artifactCount > 0 ? "COMPLETED" : "MISSING",
    };
  });
}

export type FactoryStagePlan = {
  states: FactoryStageState[];
  completedStages: FactoryStage[];
  missingStages: FactoryStage[];
  nextStage: FactoryStage | null;
  remainingStages: FactoryStage[];
  /**
   * Стадии, по которым есть оплаченный provider-вызов, но артефакт не сохранён.
   * Это не «дубликат»: вызов был, а результат не материализовался (crash).
   * Такие стадии нельзя молча перезапускать — нужен явный выбор человека.
   */
  paidStagesWithoutArtifact: FactoryStage[];
};

export function buildFactoryStagePlan(states: FactoryStageState[]): FactoryStagePlan {
  const completedStages = states.filter((state) => state.status === "COMPLETED").map((state) => state.stage);
  const missingStages = states.filter((state) => state.status === "MISSING").map((state) => state.stage);
  const paidStagesWithoutArtifact = states
    .filter((state) => !state.artifactPresent && state.paidCalls > 0)
    .map((state) => state.stage);
  return {
    states,
    completedStages,
    missingStages,
    nextStage: missingStages[0] ?? null,
    remainingStages: missingStages,
    paidStagesWithoutArtifact,
  };
}

/**
 * Блокеры «повторной оплаты»: целевые стадии не должны пересекаться со
 * стадиями, у которых уже есть артефакт. Пустой массив = безопасный resume.
 */
export function duplicatePaidStageBlockers(
  plan: FactoryStagePlan,
  targetStages: FactoryStage[],
): string[] {
  const completed = new Set(plan.completedStages);
  const overlaps = targetStages.filter((stage) => completed.has(stage));
  if (overlaps.length === 0) return [];
  return [
    `Стадии уже выполнены и не будут запущены повторно: ${overlaps
      .map((stage) => FACTORY_STAGE_LABELS[stage])
      .join(", ")}.`,
  ];
}
