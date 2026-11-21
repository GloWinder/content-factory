import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import {
  deleteModelConfiguration,
  deleteAgentOverride,
  listHistory,
  productionConfirmation,
  recordJobModelAttempt,
  rollbackHistoryVersion,
  saveAgentOverride,
  saveRoleConfiguration,
  snapshotRoutingForJob,
} from "@/lib/model-routing-admin";
import {
  discoverAgents,
  getRoleConfiguration,
  normalizeModelEnvironment,
  resolveEffectiveRouting,
} from "@/lib/model-routing-service";
import { cleanupTestRunData } from "@/lib/test-run-service";

let prisma: PrismaClient;
let projectId: string;
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const ids: Record<string, string> = {};

function roleInput(environment: "TEST" | "STAGING" | "PRODUCTION", overrides: Record<string, unknown> = {}) {
  return {
    environment,
    enabled: true,
    fallbackEnabled: true,
    budgetFallbackEnabled: false,
    requireDifferentReviewer: true,
    reasoningMode: "STANDARD" as const,
    timeoutSeconds: 120,
    maxRetries: 0,
    concurrency: 1,
    autoAnalysisEnabled: false,
    humanApprovalRequired: true,
    ...overrides,
  };
}

async function createMockModel(name: string, slot: string, modelId: string, enabled = true) {
  const created = await prisma.modelConfiguration.create({
    data: {
      projectId,
      name,
      slot: `${slot}-${suffix}`,
      role: "WRITER",
      provider: "mock",
      modelId,
      enabled,
      supportsTemperature: true,
      supportsStructuredOutput: true,
      supportsReasoning: false,
    },
  });
  ids[slot] = created.id;
  return created;
}

beforeAll(async () => {
  process.loadEnvFile();
  const { PrismaClient: Client } = await import("@prisma/client");
  prisma = new Client();
  const project = await prisma.project.create({
    data: {
      name: `Model routing integration ${suffix}`,
      slug: `model-routing-${suffix}`,
      defaultLocale: "ru-RU",
      environment: "TEST",
    },
  });
  projectId = project.id;
  await createMockModel("Qwen4 Max", "qwen", "qwen4-max");
  await createMockModel("Kimi K3.1 Pro", "kimi", "kimi-k3.1-pro");
  await createMockModel("GPT-6 Luna", "gpt", "gpt-6-luna");
  await createMockModel("GLM-5.3", "glm", "glm-5.3");
  await createMockModel("Disabled model", "disabled", "disabled-model", false);
});

afterAll(async () => {
  if (projectId) await prisma.project.delete({ where: { id: projectId } }).catch(() => null);
  await prisma.$disconnect();
});

describe("model routing integration", () => {
  it("2. агент наследует primary роли", async () => {
    await saveRoleConfiguration({
      projectId,
      role: "WRITER_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: ids.kimi,
        fallbackModelConfigurationId: ids.gpt,
        reviewerModelConfigurationId: ids.glm,
      }),
    });
    const routing = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
    });
    expect(routing.source).toBe("ROLE_PRIMARY");
    expect(routing.role).toBe("WRITER_MODEL");
    expect(routing.effectiveModelConfigurationId).toBe(ids.kimi);
    expect(routing.reviewerModelConfigurationId).toBe(ids.glm);
  });

  it("3. agent override имеет приоритет", async () => {
    await saveAgentOverride({
      projectId,
      agentId: "article-writer",
      data: {
        environment: "TEST",
        role: "WRITER_MODEL",
        modelConfigurationId: ids.qwen,
        reviewerModelConfigurationId: ids.glm,
        enabled: true,
        reason: "integration override",
      },
    });
    const routing = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
    });
    expect(routing.source).toBe("AGENT_OVERRIDE");
    expect(routing.effectiveModelConfigurationId).toBe(ids.qwen);
  });

  it("4. после удаления override снова используется роль", async () => {
    const override = await prisma.modelAgentOverride.findUniqueOrThrow({
      where: {
        projectId_environment_agentId: {
          projectId,
          environment: "TEST",
          agentId: "article-writer",
        },
      },
    });
    await deleteAgentOverride({
      projectId,
      agentId: "article-writer",
      data: { environment: "TEST", expectedVersion: override.version, reason: "integration" },
    });
    const routing = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
    });
    expect(routing.source).toBe("ROLE_PRIMARY");
    expect(routing.effectiveModelConfigurationId).toBe(ids.kimi);
  });

  it("5. project default применяется, если роль не настроена", async () => {
    await prisma.setting.upsert({
      where: { projectId_key: { projectId, key: "models.default_model_configuration_id" } },
      create: {
        projectId,
        key: "models.default_model_configuration_id",
        value: ids.qwen,
      },
      update: { value: ids.qwen },
    });
    const routing = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      taskType: "WORDSTAT_RESEARCH",
    });
    expect(routing.role).toBe("RESEARCH_MODEL");
    expect(routing.source).toBe("PROJECT_DEFAULT");
    expect(routing.effectiveModelConfigurationId).toBe(ids.qwen);
  });

  it("6. system default применяется, если нет project default", async () => {
    await prisma.setting.deleteMany({
      where: { projectId, key: "models.default_model_configuration_id" },
    });
    const routing = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      taskType: "WORDSTAT_RESEARCH",
    });
    expect(routing.source).toBe("SYSTEM_DEFAULT");
    expect(routing.effectiveModelConfigurationId).toBeTruthy();
  });

  it("7-8. скрытый fallback запрещён: disabled fallback не попадает в цепочку", async () => {
    await saveRoleConfiguration({
      projectId,
      role: "WRITER_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: ids.kimi,
        fallbackModelConfigurationId: ids.gpt,
        reviewerModelConfigurationId: ids.glm,
        fallbackEnabled: false,
      }),
    });
    const routing = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
      markPrimaryUnavailable: true,
    });
    expect(routing.fallbackChain.map((item) => item.step)).toEqual(["PRIMARY"]);
    expect(routing.effectiveModelConfigurationId).toBeNull();
    expect(routing.reason.join(" ")).toContain("остановка");
  });

  it("14. requireDifferentReviewer запрещает одинаковую writer и reviewer модели", async () => {
    await expect(
      saveRoleConfiguration({
        projectId,
        role: "WRITER_MODEL",
        data: roleInput("TEST", {
          primaryModelConfigurationId: ids.kimi,
          reviewerModelConfigurationId: ids.kimi,
        }),
      }),
    ).rejects.toMatchObject({ code: "REVIEWER_SAME_AS_PRIMARY" });
  });

  it("15. при отсутствии reviewer создаётся waiting-user", async () => {
    await saveRoleConfiguration({
      projectId,
      role: "WRITER_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: ids.kimi,
        fallbackModelConfigurationId: ids.gpt,
        requireDifferentReviewer: true,
      }),
    });
    const routing = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
    });
    expect(routing.reviewerModelConfigurationId).toBeNull();
    expect(routing.reviewerProblem).toContain("reviewer");
    expect(routing.waitingFor).toBe("MODEL_REVIEWER_REQUIRED");
  });

  it("11-13. TEST и PRODUCTION раздельны; PRODUCTION требует confirmation phrase", async () => {
    await expect(
      saveRoleConfiguration({
        projectId,
        role: "WRITER_MODEL",
        data: roleInput("PRODUCTION", {
          primaryModelConfigurationId: ids.gpt,
          confirmation: "APPLY MODEL ROUTING",
        }),
      }),
    ).rejects.toMatchObject({ code: "PRODUCTION_CONFIRMATION_REQUIRED" });

    await saveRoleConfiguration({
      projectId,
      role: "WRITER_MODEL",
      data: roleInput("PRODUCTION", {
        primaryModelConfigurationId: ids.gpt,
        confirmation: productionConfirmation(projectId, "PRODUCTION"),
      }),
    });
    const testRouting = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
    });
    const productionRouting = await resolveEffectiveRouting({
      projectId,
      environment: "PRODUCTION",
      agentId: "article-writer",
    });
    expect(testRouting.effectiveModelConfigurationId).toBe(ids.kimi);
    expect(productionRouting.effectiveModelConfigurationId).toBe(ids.gpt);

    await saveRoleConfiguration({
      projectId,
      role: "WRITER_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: ids.glm,
        reviewerModelConfigurationId: ids.qwen,
      }),
    });
    const productionAfterTestChange = await resolveEffectiveRouting({
      projectId,
      environment: "PRODUCTION",
      agentId: "article-writer",
    });
    expect(productionAfterTestChange.effectiveModelConfigurationId).toBe(ids.gpt);
  });

  it("22. отключённую модель нельзя назначить primary", async () => {
    await expect(
      saveRoleConfiguration({
        projectId,
        role: "EDITOR_MODEL",
        data: roleInput("TEST", { primaryModelConfigurationId: ids.disabled }),
      }),
    ).rejects.toThrow(/отключена/);
  });

  it("23. используемую ModelConfiguration нельзя удалить", async () => {
    await expect(
      deleteModelConfiguration({ projectId, modelConfigurationId: ids.glm }),
    ).rejects.toMatchObject({ code: "MODEL_IN_USE" });
  });

  it("28-29. TOPIC_DISCOVERY rule не применяется к ARTICLE_WRITING", async () => {
    await prisma.modelRoutingRule.create({
      data: {
        projectId,
        taskType: "TOPIC_DISCOVERY",
        primaryModelId: ids.qwen,
        primaryModelName: "Qwen4 Max",
        fallbackModelId: ids.gpt,
        fallbackModelName: "GPT-6 Luna",
        budgetFallbackModelId: ids.kimi,
        budgetFallbackModelName: "Kimi K3.1 Pro",
        challengerModelId: ids.glm,
        challengerModelName: "GLM-5.3",
        status: "ACTIVE_USER_APPROVED",
        evidenceUrl: "docs/topic-discovery/smoke-test-result.md",
        approvedBy: "integration",
        approvedAt: new Date(),
      },
    });
    const topic = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "content-strategist",
      taskType: "TOPIC_DISCOVERY",
    });
    expect(topic.source).toBe("TASK_SPECIFIC_RULE");
    expect(topic.effectiveModelConfigurationId).toBe(ids.qwen);

    await saveRoleConfiguration({
      projectId,
      role: "WRITER_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: ids.kimi,
        fallbackModelConfigurationId: ids.gpt,
        reviewerModelConfigurationId: ids.glm,
      }),
    });
    const article = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
    });
    expect(article.source).toBe("ROLE_PRIMARY");
    expect(article.effectiveModelConfigurationId).toBe(ids.kimi);
    expect(article.taskSpecificEvidence).toBeNull();
  });

  it("FAST использует budget model только для разрешённого taskType", async () => {
    await saveRoleConfiguration({
      projectId,
      role: "WRITER_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: ids.kimi,
        fallbackModelConfigurationId: ids.gpt,
        budgetModelConfigurationId: ids.glm,
        reviewerModelConfigurationId: ids.qwen,
        budgetFallbackEnabled: true,
      }),
    });
    const articleFast = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
      mode: "FAST",
    });
    expect(articleFast.effectiveModelConfigurationId).toBe(ids.kimi);
    expect(articleFast.reason.join(" ")).toContain("FAST не применяется");

    await saveRoleConfiguration({
      projectId,
      role: "STRATEGY_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: ids.glm,
        fallbackModelConfigurationId: ids.gpt,
        budgetModelConfigurationId: ids.kimi,
        reviewerModelConfigurationId: ids.qwen,
        budgetFallbackEnabled: true,
      }),
    });
    const topicFast = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "content-strategist",
      taskType: "TOPIC_DISCOVERY",
      mode: "FAST",
    });
    expect(topicFast.source).toBe("FAST_BUDGET");
    expect(topicFast.effectiveModelConfigurationId).toBe(ids.kimi);
  });

  it("QUALITY запрещает budget fallback по умолчанию", async () => {
    const routing = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
      mode: "QUALITY",
      markPrimaryUnavailable: true,
    });
    expect(routing.fallbackChain.map((item) => item.step)).toEqual(["PRIMARY"]);
    expect(routing.effectiveModelConfigurationId).toBeNull();
  });

  it("27. CODING_MODEL требует ручного выбора", async () => {
    const routing = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      taskType: "CODING_AGENT",
    });
    expect(routing.source).toBe("MANUAL_SELECTION_REQUIRED");
    expect(routing.roleStatus).toBe("MANUAL_SELECTION_REQUIRED");
    expect(routing.manualInstruction).toContain("/models");
  });

  it("18-19. Job сохраняет routing snapshot и не меняется вместе с настройками", async () => {
    await saveRoleConfiguration({
      projectId,
      role: "WRITER_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: ids.kimi,
        fallbackModelConfigurationId: ids.gpt,
        reviewerModelConfigurationId: ids.glm,
      }),
    });
    const { job, snapshot } = await snapshotRoutingForJob({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
      type: "model-routing-test",
      title: "Routing snapshot test",
      payload: { test: true },
    });
    expect(job.routingSnapshotJson).toContain("kimi-k3.1-pro");
    const originalSnapshot = job.routingSnapshotJson;
    await saveRoleConfiguration({
      projectId,
      role: "WRITER_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: ids.gpt,
        fallbackModelConfigurationId: ids.qwen,
        reviewerModelConfigurationId: ids.glm,
      }),
    });
    const unchanged = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(unchanged.routingSnapshotJson).toBe(originalSnapshot);
    expect(snapshot.requestedModel.providerModelId).toBe("kimi-k3.1-pro");
    ids.snapshotJob = job.id;
  });

  it("8-10. requested/actual/fallback сохраняются, mismatch виден в Job и AuditLog", async () => {
    const jobId = ids.snapshotJob;
    const result = await recordJobModelAttempt({
      projectId,
      jobId,
      requestedModelId: "kimi-k3.1-pro",
      actualResponseModel: "gpt-6-luna",
      fallbackReason: "PROVIDER_ROUTED",
      attempt: 2,
      status: "WARN",
    });
    expect(result.mismatch).toBe(true);
    const job = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.requestedModelId).toBe("kimi-k3.1-pro");
    expect(job.actualResponseModel).toBe("gpt-6-luna");
    expect(job.fallbackReason).toBe("PROVIDER_ROUTED");
    expect(job.modelAttempt).toBe(2);
    expect(job.error).toContain("MODEL_MISMATCH");
    const logs = await prisma.jobLog.findMany({ where: { jobId } });
    expect(logs.some((log) => log.message.includes("MODEL_MISMATCH"))).toBe(true);
    const audit = await prisma.auditLog.findFirst({
      where: { projectId, action: "job.model_attempt", entityId: jobId },
    });
    expect(audit).toBeTruthy();
  });

  it("20-21. история сохраняет before/after, rollback создаёт новую версию", async () => {
    const history = await listHistory({ projectId, environment: "TEST", role: "WRITER_MODEL", limit: 20 });
    const before = history.find((row) => row.beforeJson && row.afterJson);
    expect(before).toBeTruthy();
    const parsedBefore = JSON.parse(before!.beforeJson ?? "{}") as { primaryModelConfigurationId?: string };
    const parsedAfter = JSON.parse(before!.afterJson ?? "{}") as { primaryModelConfigurationId?: string };
    expect(parsedBefore.primaryModelConfigurationId).not.toBe(parsedAfter.primaryModelConfigurationId);

    const current = await getRoleConfiguration(projectId, "TEST", "WRITER_MODEL");
    const result = await rollbackHistoryVersion({
      projectId,
      historyId: before!.id,
      environment: "TEST",
      reason: "integration rollback",
    });
    const after = await getRoleConfiguration(projectId, "TEST", "WRITER_MODEL");
    expect(result.version).toBe((current?.version ?? 0) + 1);
    expect(after?.primaryModelConfigurationId).toBe(parsedBefore.primaryModelConfigurationId);
    const rollbackHistory = await prisma.modelRoutingHistory.findFirst({
      where: { projectId, action: "ROLLBACK", entityId: result.entityId },
    });
    expect(rollbackHistory).toBeTruthy();
  });

  it("агенты синхронизированы с файлами; запись БД не создаёт агента", async () => {
    const agents = await discoverAgents();
    expect(agents.some((agent) => agent.agentId === "content-strategist")).toBe(true);
    await expect(
      saveAgentOverride({
        projectId,
        agentId: "agent-that-does-not-exist",
        data: { environment: "TEST", role: "WRITER_MODEL", enabled: true },
      }),
    ).rejects.toMatchObject({ code: "AGENT_NOT_FOUND" });
  });

  it("30. cleanup удаляет только testRunId-данные и не трогает постоянные настройки", async () => {
    const testRun = await prisma.testRun.create({
      data: { projectId, label: `model-routing-cleanup-${suffix}`, status: "active" },
    });
    await prisma.modelRoleConfiguration.create({
      data: {
        projectId,
        environment: "TEST",
        role: "VISUAL_MODEL",
        enabled: true,
        primaryModelConfigurationId: ids.glm,
        status: "PARTIALLY_CONFIGURED",
        testRunId: testRun.id,
      },
    });
    const testModel = await prisma.modelConfiguration.create({
      data: {
        projectId,
        name: "Test-only model",
        slot: `test-only-${suffix}`,
        provider: "mock",
        modelId: "test-only",
        enabled: true,
        testRunId: testRun.id,
      },
    });
    const beforePermanent = await prisma.modelConfiguration.count({
      where: { projectId, testRunId: null },
    });
    const permanentWriter = await getRoleConfiguration(projectId, "TEST", "WRITER_MODEL");
    expect(permanentWriter).toBeTruthy();

    await cleanupTestRunData(projectId, testRun.id);

    const permanentAfter = await prisma.modelConfiguration.count({
      where: { projectId, testRunId: null },
    });
    expect(permanentAfter).toBe(beforePermanent);
    expect(await prisma.modelRoleConfiguration.findUnique({ where: { id: permanentWriter!.id } })).toBeTruthy();
    expect(await prisma.modelConfiguration.findUnique({ where: { id: testModel.id } })).toBeNull();
    expect(
      await prisma.modelRoleConfiguration.findFirst({
        where: { projectId, environment: "TEST", role: "VISUAL_MODEL", testRunId: testRun.id },
      }),
    ).toBeNull();
    expect(normalizeModelEnvironment("bad")).toBe("TEST");
  });
});
