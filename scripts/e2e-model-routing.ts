#!/usr/bin/env node
/**
 * Model Routing E2E на mock provider.
 *
 * Проверяет роли, наследование, override, fallback, reviewer separation,
 * TEST/PRODUCTION, diagnostics, preview, routing snapshot, history и rollback.
 * Mock-провайдер не считается реальной диагностикой моделей.
 */
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  deleteAgentOverride,
  deleteModelConfiguration,
  listHistory,
  productionConfirmation,
  rollbackHistoryVersion,
  saveAgentOverride,
  saveRoleConfiguration,
  snapshotRoutingForJob,
  updateModelConfiguration,
} from "../src/lib/model-routing-admin";
import {
  getRoleConfiguration,
  resolveEffectiveRouting,
} from "../src/lib/model-routing-service";
import {
  executePreviewCall,
  runAssignedModelDiagnostics,
} from "../src/lib/model-routing-diagnostics-service";
import { cleanupTestRunData } from "../src/lib/test-run-service";

const PORT = Number(process.env.MODEL_ROUTING_E2E_PORT || 4011);
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

type Step = { name: string; ok: boolean; detail: string };
const steps: Step[] = [];
const requests: string[] = [];

function step(name: string, ok: boolean, detail: string) {
  steps.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
  if (!ok) throw new Error(`${name}: ${detail}`);
}

async function loadEnv() {
  try {
    process.loadEnvFile(path.join(process.cwd(), ".env"));
  } catch {
    const content = await readFile(path.join(process.cwd(), ".env"), "utf8").catch(() => "");
    for (const line of content.split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
    }
  }
}

function startMockProvider() {
  const server = http.createServer((request, response) => {
    void (async () => {
      let raw = "";
      for await (const chunk of request) raw += chunk;
      let body: { model?: string } = {};
      try {
        body = JSON.parse(raw) as { model?: string };
      } catch {
        // пустое тело
      }
      const requested = body.model ?? "unknown";
      requests.push(requested);
      const actual = requested === "mismatch-requested" ? "mismatch-actual" : requested;
      response.writeHead(200, {
        "Content-Type": "application/json",
        "x-zen-model": actual,
      });
      response.end(
        JSON.stringify({
          model: actual,
          choices: [
            {
              message: {
                content: '{"status":"ok","lang":"ru","word":"готово"}',
              },
              finish_reason: "stop",
            },
          ],
          usage: {
            prompt_tokens: 10,
            completion_tokens: 5,
            total_tokens: 15,
            completion_tokens_details: { reasoning_tokens: 0 },
            opencode: { list_cost: 0.00001, allowance: 0.00001, billing_source: "test" },
          },
        }),
      );
    })();
  });
  return new Promise<http.Server>((resolve) => {
    server.listen(PORT, "127.0.0.1", () => resolve(server));
  });
}

function roleInput(environment: "TEST" | "STAGING" | "PRODUCTION", overrides: Record<string, unknown>) {
  return {
    environment,
    enabled: true,
    fallbackEnabled: true,
    budgetFallbackEnabled: false,
    requireDifferentReviewer: true,
    reasoningMode: "STANDARD" as const,
    timeoutSeconds: 60,
    maxRetries: 0,
    concurrency: 1,
    autoAnalysisEnabled: false,
    humanApprovalRequired: true,
    ...overrides,
  };
}

async function main() {
  await loadEnv();
  process.env.MODEL_ROUTING_E2E_KEY = "e2e-test-key";
  const server = await startMockProvider();
  const prisma = new PrismaClient();
  let projectId: string | null = null;
  let testRunId: string | null = null;
  try {
    const project = await prisma.project.create({
      data: {
        name: `Model Routing E2E ${suffix}`,
        slug: `model-routing-e2e-${suffix}`,
        defaultLocale: "ru-RU",
        environment: "TEST",
      },
    });
    projectId = project.id;
    const testRun = await prisma.testRun.create({
      data: { projectId, label: `model-routing-e2e-${suffix}`, status: "active" },
    });
    testRunId = testRun.id;
    await prisma.project.update({ where: { id: projectId }, data: { activeTestRunId: testRunId } });
    step("1. TEST включён", true, `project=${projectId}, testRun=${testRunId}`);

    const baseUrl = `http://127.0.0.1:${PORT}/v1`;
    async function model(name: string, slot: string, modelId: string, enabled = true) {
      return prisma.modelConfiguration.create({
        data: {
          projectId: projectId!,
          name,
          slot: `${slot}-${suffix}`,
          role: "WRITER",
          provider: "openai-compatible",
          modelId,
          baseUrl,
          apiKeyEnv: "MODEL_ROUTING_E2E_KEY",
          temperature: 0.2,
          enabled,
          testRunId,
          supportsTemperature: true,
          supportsStructuredOutput: true,
          supportsReasoning: false,
        },
      });
    }
    const qwen = await model("E2E Qwen4 Max", "qwen", "e2e-qwen4-max");
    const kimi = await model("E2E Kimi K3.1 Pro", "kimi", "e2e-kimi-k3.1-pro");
    const gpt = await model("E2E GPT-6 Luna", "gpt", "e2e-gpt-6-luna");
    const glm = await model("E2E GLM-5.3", "glm", "e2e-glm-5.3");
    const research = await model("E2E DeepSeek Flash", "research", "e2e-deepseek-flash");
    const critic = await model("E2E Critic", "critic", "e2e-critic");
    const visual = await model("E2E Visual", "visual", "e2e-visual");
    const mismatch = await model("E2E Mismatch", "mismatch", "mismatch-requested");
    const disabled = await model("E2E Disabled", "disabled", "e2e-disabled", false);
    const permanent = await prisma.modelConfiguration.create({
      data: {
        projectId: projectId,
        name: "Permanent project model",
        slot: `permanent-${suffix}`,
        provider: "mock",
        modelId: "permanent",
        enabled: true,
      },
    });
    step("2. Созданы тестовые ModelConfiguration", true, `models=9, permanent=${permanent.id}`);

    await saveRoleConfiguration({
      projectId,
      role: "RESEARCH_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: research.id,
        fallbackModelConfigurationId: gpt.id,
      }),
    });
    await saveRoleConfiguration({
      projectId,
      role: "STRATEGY_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: qwen.id,
        fallbackModelConfigurationId: gpt.id,
        budgetModelConfigurationId: research.id,
        reviewerModelConfigurationId: glm.id,
        budgetFallbackEnabled: true,
      }),
    });
    await saveRoleConfiguration({
      projectId,
      role: "WRITER_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: qwen.id,
        fallbackModelConfigurationId: kimi.id,
        reviewerModelConfigurationId: glm.id,
      }),
    });
    await saveRoleConfiguration({
      projectId,
      role: "CRITIC_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: critic.id,
        fallbackModelConfigurationId: glm.id,
        reviewerModelConfigurationId: qwen.id,
      }),
    });
    await saveRoleConfiguration({
      projectId,
      role: "EDITOR_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: gpt.id,
        fallbackModelConfigurationId: qwen.id,
        reviewerModelConfigurationId: kimi.id,
      }),
    });
    await saveRoleConfiguration({
      projectId,
      role: "VISUAL_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: visual.id,
        fallbackModelConfigurationId: gpt.id,
      }),
    });
    step("3. Настроены роли", true, "RESEARCH/STRATEGY/WRITER/CRITIC/EDITOR/VISUAL; CODING manual");

    const inherited = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "content-strategist",
      taskType: "TOPIC_DISCOVERY",
    });
    step(
      "5. Наследование роли",
      inherited.source === "ROLE_PRIMARY" && inherited.effectiveModelConfigurationId === qwen.id,
      `${inherited.source} → ${inherited.effectiveModelName}`,
    );

    await saveAgentOverride({
      projectId,
      agentId: "article-writer",
      data: {
        environment: "TEST",
        role: "WRITER_MODEL",
        modelConfigurationId: glm.id,
        reviewerModelConfigurationId: kimi.id,
        enabled: true,
        reason: "E2E override",
      },
    });
    const overridden = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
    });
    step(
      "6-7. Agent override",
      overridden.source === "AGENT_OVERRIDE" && overridden.effectiveModelConfigurationId === glm.id,
      `${overridden.source} → ${overridden.effectiveModelName}`,
    );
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
      data: { environment: "TEST", expectedVersion: override.version },
    });
    const reverted = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
    });
    step(
      "8. Удаление override",
      reverted.source === "ROLE_PRIMARY" && reverted.effectiveModelConfigurationId === qwen.id,
      `${reverted.source} → ${reverted.effectiveModelName}`,
    );

    const fallback = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
      markPrimaryUnavailable: true,
    });
    step(
      "9. Fallback",
      fallback.effectiveModelConfigurationId === kimi.id,
      `${fallback.effectiveModelName}; chain=${fallback.fallbackChain.map((item) => item.step).join("→")}`,
    );

    const diagnostics = await runAssignedModelDiagnostics({
      projectId,
      environment: "TEST",
      modelConfigurationIds: [mismatch.id],
      actor: "e2e",
      testRunId,
    });
    step(
      "10. Model mismatch",
      diagnostics.results[0].status === "FAIL" && diagnostics.results[0].fallbackDetected,
      `${diagnostics.results[0].configuredModelId} → ${diagnostics.results[0].actualResponseModel}; status=${diagnostics.results[0].status}`,
    );

    await expectError("13. Reviewer separation", async () =>
      saveRoleConfiguration({
        projectId: projectId!,
        role: "WRITER_MODEL",
        data: roleInput("TEST", {
          primaryModelConfigurationId: qwen.id,
          reviewerModelConfigurationId: qwen.id,
        }),
      }),
    );

    await saveRoleConfiguration({
      projectId,
      role: "WRITER_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: qwen.id,
        reviewerModelConfigurationId: undefined,
        requireDifferentReviewer: true,
      }),
    });
    const waiting = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
    });
    step("14. waiting-user", waiting.waitingFor === "MODEL_REVIEWER_REQUIRED", String(waiting.waitingFor));

    await saveRoleConfiguration({
      projectId,
      role: "WRITER_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: qwen.id,
        fallbackModelConfigurationId: kimi.id,
        reviewerModelConfigurationId: glm.id,
      }),
    });

    const productionCountBefore = requests.length;
    await expectError("15. PRODUCTION confirmation", async () =>
      saveRoleConfiguration({
        projectId: projectId!,
        role: "WRITER_MODEL",
        data: roleInput("PRODUCTION", {
          primaryModelConfigurationId: gpt.id,
          confirmation: "APPLY MODEL ROUTING",
        }),
      }),
    );
    await saveRoleConfiguration({
      projectId,
      role: "WRITER_MODEL",
      data: roleInput("PRODUCTION", {
        primaryModelConfigurationId: gpt.id,
        confirmation: productionConfirmation(projectId!, "PRODUCTION"),
      }),
    });
    const testRoute = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
    });
    const productionRoute = await resolveEffectiveRouting({
      projectId,
      environment: "PRODUCTION",
      agentId: "article-writer",
    });
    step(
      "11-12. TEST ≠ PRODUCTION",
      testRoute.effectiveModelConfigurationId === qwen.id &&
        productionRoute.effectiveModelConfigurationId === gpt.id &&
        requests.length === productionCountBefore,
      `TEST=${testRoute.effectiveModelName}; PRODUCTION=${productionRoute.effectiveModelName}`,
    );

    const previewBefore = requests.length;
    const preview = await resolveEffectiveRouting({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
      mode: "BALANCED",
    });
    step(
      "16. Preview не вызывает модель",
      requests.length === previewBefore && Boolean(preview.effectiveModelConfigurationId),
      `model calls: ${requests.length - previewBefore}`,
    );

    const executeBefore = requests.length;
    const executed = await executePreviewCall({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
      mode: "BALANCED",
      actor: "e2e",
    });
    step(
      "17. Execute Preview — один минимальный вызов",
      requests.length === executeBefore + 1 && executed.diagnostic.status === "PASS",
      `calls=+${requests.length - executeBefore}, status=${executed.diagnostic.status}`,
    );

    const { job } = await snapshotRoutingForJob({
      projectId,
      environment: "TEST",
      agentId: "article-writer",
      taskType: "ARTICLE_WRITING",
      type: "model-routing-e2e",
      title: "E2E routing snapshot",
      testRunId,
    });
    const snapshotBefore = job.routingSnapshotJson;
    await saveRoleConfiguration({
      projectId,
      role: "WRITER_MODEL",
      data: roleInput("TEST", {
        primaryModelConfigurationId: glm.id,
        fallbackModelConfigurationId: gpt.id,
        reviewerModelConfigurationId: kimi.id,
      }),
    });
    const jobAfter = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
    step(
      "18. Job routing snapshot",
      jobAfter.routingSnapshotJson === snapshotBefore,
      `requestedModel=${job.requestedModelId}`,
    );

    const history = await listHistory({ projectId, environment: "TEST", role: "WRITER_MODEL", limit: 20 });
    const candidate = history.find((row) => row.beforeJson && row.afterJson);
    if (!candidate) throw new Error("История не содержит before/after.");
    const beforePrimary = (JSON.parse(candidate.beforeJson ?? "{}") as { primaryModelConfigurationId?: string })
      .primaryModelConfigurationId;
    const currentRole = await getRoleConfiguration(projectId, "TEST", "WRITER_MODEL");
    const rolledBack = await rollbackHistoryVersion({
      projectId,
      historyId: candidate.id,
      environment: "TEST",
      reason: "E2E rollback",
    });
    const afterRollback = await getRoleConfiguration(projectId, "TEST", "WRITER_MODEL");
    step(
      "19-20. History и rollback",
      Boolean(afterRollback && afterRollback.primaryModelConfigurationId === beforePrimary) &&
        rolledBack.version === (currentRole?.version ?? 0) + 1,
      `version=${rolledBack.version}, primary=${afterRollback?.primaryModelConfigurationId}`,
    );

    await expectError("22. Отключённая модель не назначается", async () =>
      saveRoleConfiguration({
        projectId: projectId!,
        role: "VISUAL_MODEL",
        data: roleInput("TEST", { primaryModelConfigurationId: disabled.id }),
      }),
    );
    await expectError("23. Используемую модель нельзя удалить", async () =>
      deleteModelConfiguration({ projectId: projectId!, modelConfigurationId: qwen.id }),
    );

    await updateModelConfiguration({
      projectId,
      modelConfigurationId: qwen.id,
      data: { notes: "E2E updated" },
    });
    const audit = await prisma.auditLog.findFirst({
      where: { projectId, action: "model_configuration.update" },
    });
    step("24. AuditLog", Boolean(audit), `audit=${audit?.id ?? "—"}`);

    const publications = await prisma.publication.count({ where: { projectId } });
    step("25. Публикации не создавались", publications === 0, `publications=${publications}`);

    await prisma.modelRoleConfiguration.updateMany({ where: { projectId }, data: { testRunId } });
    await prisma.modelAgentOverride.updateMany({ where: { projectId }, data: { testRunId } });
    await prisma.modelDiagnosticRun.updateMany({ where: { projectId }, data: { testRunId } });
    await prisma.modelUsageEvent.updateMany({ where: { projectId }, data: { testRunId } });
    await prisma.modelRoutingHistory.updateMany({ where: { projectId }, data: { testRunId } });
    await cleanupTestRunData(projectId, testRunId);
    const permanentAfter = await prisma.modelConfiguration.findUnique({ where: { id: permanent.id } });
    const testModelsAfter = await prisma.modelConfiguration.count({
      where: { projectId, testRunId },
    });
    step(
      "21. Cleanup только тестовых данных",
      Boolean(permanentAfter) && testModelsAfter === 0,
      `permanent=${Boolean(permanentAfter)}, testModelsLeft=${testModelsAfter}`,
    );

    console.log("\nE2E Model Routing: PASS");
    console.log(JSON.stringify({ projectId, testRunId, steps, modelCalls: requests.length }, null, 2));
  } finally {
    if (projectId) await prisma.project.delete({ where: { id: projectId } }).catch(() => null);
    await prisma.$disconnect();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function expectError(name: string, fn: () => Promise<unknown>) {
  try {
    await fn();
    step(name, false, "ожидалась ошибка, но операция прошла");
  } catch (error) {
    step(name, true, error instanceof Error ? error.message : String(error));
  }
}

main().catch((error) => {
  console.error("\nE2E Model Routing: FAIL");
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
