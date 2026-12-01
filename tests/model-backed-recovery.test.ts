import { describe, expect, it } from "vitest";
import {
  FACTORY_STAGES,
  FACTORY_STAGE_LABELS,
  FACTORY_STAGE_TASK_TYPES,
  artifactCountFor,
  buildFactoryStagePlan,
  detectFactoryStageStates,
  duplicatePaidStageBlockers,
  type FactoryStageArtifactSnapshot,
} from "@/lib/model-backed/factory-stages";

function snapshot(overrides: Partial<FactoryStageArtifactSnapshot> = {}): FactoryStageArtifactSnapshot {
  return {
    titles: 0,
    concepts: 0,
    briefs: 0,
    briefsApproved: 0,
    articles: 0,
    paidCallsByTaskType: {},
    ...overrides,
  };
}

describe("factory stages: определение завершённых платных стадий", () => {
  it("фиксирует порядок и типы задач всех четырёх платных стадий", () => {
    expect(FACTORY_STAGES).toEqual(["TITLES", "CONCEPTS", "BRIEF", "ARTICLE"]);
    expect(FACTORY_STAGE_TASK_TYPES.BRIEF).toBe("FACTORY_BRIEF");
    expect(FACTORY_STAGE_LABELS.ARTICLE).toBe("Черновик статьи");
  });

  it("считает артефакт по каждой стадии", () => {
    const state = snapshot({ titles: 5, concepts: 3, briefs: 1, articles: 1 });
    expect(artifactCountFor("TITLES", state)).toBe(5);
    expect(artifactCountFor("CONCEPTS", state)).toBe(3);
    expect(artifactCountFor("BRIEF", state)).toBe(1);
    expect(artifactCountFor("ARTICLE", state)).toBe(1);
  });

  it("определяет completed/missing и подсказывает следующую стадию", () => {
    const states = detectFactoryStageStates(
      snapshot({
        titles: 5,
        articles: 1,
        paidCallsByTaskType: { FACTORY_TITLES: 1, FACTORY_ARTICLE: 1 },
      }),
    );
    const plan = buildFactoryStagePlan(states);
    expect(plan.completedStages).toEqual(["TITLES", "ARTICLE"]);
    expect(plan.remainingStages).toEqual(["CONCEPTS", "BRIEF"]);
    expect(plan.nextStage).toBe("CONCEPTS");
    expect(plan.paidStagesWithoutArtifact).toEqual([]);
  });

  it("помечает оплаченную стадию без артефакта (crash) отдельно от завершённых", () => {
    const states = detectFactoryStageStates(
      snapshot({
        titles: 5,
        paidCallsByTaskType: { FACTORY_TITLES: 1, FACTORY_CONCEPTS: 1 },
      }),
    );
    const plan = buildFactoryStagePlan(states);
    expect(plan.completedStages).toEqual(["TITLES"]);
    expect(plan.paidStagesWithoutArtifact).toEqual(["CONCEPTS"]);
    expect(plan.nextStage).toBe("CONCEPTS");
  });

  it("возвращает блокеры только при реальном пересечении с завершёнными стадиями", () => {
    const plan = buildFactoryStagePlan(
      detectFactoryStageStates(snapshot({ titles: 5, concepts: 3, briefs: 1, articles: 1 })),
    );
    expect(plan.remainingStages).toEqual([]);
    expect(duplicatePaidStageBlockers(plan, ["TITLES", "CONCEPTS"])).toHaveLength(1);
    expect(duplicatePaidStageBlockers(plan, ["TITLES", "CONCEPTS"])[0]).toContain("Заголовки");
    expect(duplicatePaidStageBlockers(plan, [])).toEqual([]);

    const partial = buildFactoryStagePlan(detectFactoryStageStates(snapshot({ titles: 5 })));
    expect(duplicatePaidStageBlockers(partial, ["CONCEPTS", "BRIEF"])).toEqual([]);
  });

  it("пустой запуск не содержит ни одного завершённого этапа", () => {
    const plan = buildFactoryStagePlan(detectFactoryStageStates(snapshot()));
    expect(plan.completedStages).toEqual([]);
    expect(plan.remainingStages).toEqual([...FACTORY_STAGES]);
    expect(plan.nextStage).toBe("TITLES");
    expect(plan.paidStagesWithoutArtifact).toEqual([]);
  });
});
