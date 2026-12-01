import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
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
import {
  buildRecoveryPreview,
  resumeFactoryFromStage,
  type StageRunner,
} from "@/lib/model-backed/recovery";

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

describe("resumeFactoryFromStage: не повторяет оплаченные стадии без артефакта", () => {
  const suffix = `recovery-resume-${process.pid}-${Date.now()}`;
  let projectId: string;

  beforeAll(async () => {
    const project = await prisma.project.create({
      data: { name: `Recovery resume ${suffix}`, slug: `recovery-resume-${suffix}`, environment: "TEST" },
    });
    projectId = project.id;
  });

  afterAll(async () => {
    await prisma.project.delete({ where: { id: projectId } }).catch(() => null);
  });

  function recordingRunner(): { runner: StageRunner; calls: string[] } {
    const calls: string[] = [];
    const runner: StageRunner = async (context) => {
      calls.push(context.stage);
      return { ok: true, status: "OK", artifact: "stub", providerCallAttempted: true };
    };
    return { runner, calls };
  }

  // Каждый запуск получает свой testRunId и тему: paidCallsByTaskType считается по
  // testRunId, поэтому общий testRunId «утекал» бы трассами между тестами.
  async function makeRun() {
    const testRun = await prisma.testRun.create({
      data: { projectId, label: `${suffix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, status: "active" },
    });
    const topic = await prisma.topic.create({
      data: { projectId, title: "Тема", slug: `topic-${suffix}-${testRun.id}`, testRunId: testRun.id },
    });
    const run = await prisma.factoryRun.create({
      data: {
        projectId,
        channel: "DZEN",
        primaryGoal: "PRACTICAL_SOLUTION",
        generationMode: "MODEL_BACKED",
        testRunId: testRun.id,
        selectedTopicId: topic.id,
      },
    });
    return { run, topic, testRun };
  }

  it("блокирует TITLES с оплаченным вызовом и без артефакта (8 гарантий)", async () => {
    const { run, testRun } = await makeRun();
    // 1. оплаченный вызов TITLES; 2. артефакт (TitleVariant) отсутствует.
    await prisma.modelCallTrace.create({ data: { projectId, testRunId: testRun.id, taskType: "FACTORY_TITLES", status: "OK" } });
    const tracesBefore = await prisma.modelCallTrace.count({ where: { testRunId: testRun.id } });
    const reservationsBefore = await prisma.modelGenerationReservation.count({ where: { testRunId: testRun.id } });

    const preview = await buildRecoveryPreview(run.id);
    expect(preview!.stages.find((stage) => stage.stage === "TITLES")!.artifactPresent).toBe(false);
    // 3. preview показывает оплаченную стадию без артефакта.
    expect(preview!.paidStagesWithoutArtifact).toContain("TITLES");
    expect(preview!.wouldReRunPaidStages).toContain("TITLES");

    const { runner, calls } = recordingRunner();
    const resume = await resumeFactoryFromStage({ factoryRunId: run.id, confirm: true, stageRunner: runner });
    // 4. resume блокируется с PAID_STAGE_WITHOUT_ARTIFACT.
    expect(resume!.blocked).toBe(true);
    expect(resume!.reason).toBe("PAID_STAGE_WITHOUT_ARTIFACT");
    expect(resume!.paidStagesBlocked).toContain("TITLES");
    // 5. provider не вызывался (runner не запущен → providerCallAttempted остался false).
    expect(calls).toHaveLength(0);
    expect(resume!.providerCalls).toBe(0);
    // 6. modelCalls не добавились; 7. новая reservation не создана.
    expect(await prisma.modelCallTrace.count({ where: { testRunId: testRun.id } })).toBe(tracesBefore);
    expect(await prisma.modelGenerationReservation.count({ where: { testRunId: testRun.id } })).toBe(reservationsBefore);
  });

  it("возобновляет стадию без оплаты (runner вызывается, providerCalls=1)", async () => {
    const { run } = await makeRun();
    // CONCEPTS уже завершены → единственная авто-стадия TITLES без оплаты.
    await prisma.factoryRun.update({ where: { id: run.id }, data: { conceptsJson: JSON.stringify([{ title: "c" }]) } });
    const { runner, calls } = recordingRunner();
    const resume = await resumeFactoryFromStage({ factoryRunId: run.id, confirm: true, stageRunner: runner });
    expect(resume!.blocked).toBe(false);
    expect(resume!.executedStages).toContain("TITLES");
    expect(resume!.providerCalls).toBe(1);
    expect(calls).toHaveLength(1);
  });

  it("BRIEF/ARTICLE остаются manual-only (autoTargets пуст → NO_AUTO_RESUMABLE_STAGE)", async () => {
    const { run, topic, testRun } = await makeRun();
    await prisma.titleVariant.create({ data: { projectId, topicId: topic.id, title: "Заголовок", slug: `t-${run.id}`, testRunId: testRun.id } });
    await prisma.factoryRun.update({ where: { id: run.id }, data: { conceptsJson: JSON.stringify([{ title: "c" }]) } });
    const { runner, calls } = recordingRunner();
    const resume = await resumeFactoryFromStage({ factoryRunId: run.id, confirm: true, stageRunner: runner });
    expect(resume!.blocked).toBe(true);
    expect(resume!.reason).toBe("NO_AUTO_RESUMABLE_STAGE");
    expect(calls).toHaveLength(0);
  });

  it("пропускает завершённую стадию с артефактом (ALL_STAGES_COMPLETE, без вызова)", async () => {
    const { run, topic, testRun } = await makeRun();
    await prisma.titleVariant.create({ data: { projectId, topicId: topic.id, title: "Заголовок", slug: `t2-${run.id}`, testRunId: testRun.id } });
    await prisma.factoryRun.update({ where: { id: run.id }, data: { conceptsJson: JSON.stringify([{ title: "c" }]) } });
    const brief = await prisma.brief.create({ data: { projectId, topicId: topic.id, title: "Brief", status: "draft", testRunId: testRun.id } });
    await prisma.factoryVariant.create({
      data: {
        projectId,
        factoryRunId: run.id,
        sourceTopicId: topic.id,
        topicId: topic.id,
        conceptId: "concept-1",
        conceptSnapshot: "{}",
        briefSnapshot: "{}",
        briefId: brief.id,
        channelProfileVersion: "dzen-v1",
      },
    });
    const variant = await prisma.factoryVariant.findFirstOrThrow({ where: { factoryRunId: run.id } });
    await prisma.article.create({
      data: { projectId, topicId: topic.id, title: "Статья", slug: `a-${run.id}`, status: "draft", markdown: "# Статья", testRunId: testRun.id, factoryVariantId: variant.id },
    });
    const { runner, calls } = recordingRunner();
    const resume = await resumeFactoryFromStage({ factoryRunId: run.id, confirm: true, stageRunner: runner });
    expect(resume!.noop).toBe(true);
    expect(resume!.reason).toBe("ALL_STAGES_COMPLETE");
    expect(resume!.providerCalls).toBe(0);
    expect(calls).toHaveLength(0);
  });
});
