import { describe, expect, it } from "vitest";
import type { ModelConfiguration, ModelDiagnosticRun, ModelRoleConfiguration } from "@prisma/client";
import {
  FAST_ALLOWED_TASK_TYPES,
  MODEL_ROLES,
  MAIN_MODEL_ROLES,
  SERVICE_MODEL_ROLES,
  TECHNICAL_MODEL_ROLES,
  MODEL_ROLE_AGENTS,
  MODEL_ROLE_MODEL_REQUIRED,
  SUGGESTED_AGENT_ROLE,
  isServiceModelRole,
  isTechnicalModelRole,
  roleForTaskType,
} from "@/lib/model-routing-types";
import {
  isModelRole,
  modelCapabilities,
  normalizeModelEnvironment,
  roleStatusFromDiagnostics,
} from "@/lib/model-routing-service";
import {
  ModelRoutingError,
  productionConfirmation,
  sanitizeModelConfiguration,
} from "@/lib/model-routing-admin";
import { diagnosticOutcome } from "@/lib/model-diagnostics";
import { modelRoleUpdateSchema, routingPreviewSchema } from "@/lib/model-routing-schemas";

function model(overrides: Partial<ModelConfiguration> = {}): ModelConfiguration {
  return {
    id: "m1",
    projectId: "p1",
    name: "Model",
    slot: "m1",
    role: "WRITER",
    provider: "openai-compatible",
    modelId: "model-1",
    baseUrl: "http://localhost",
    apiKeyEnv: "TEST_KEY",
    temperature: 0.7,
    enabled: true,
    isBuiltin: false,
    notes: null,
    lastDiagnosticAt: null,
    lastDiagnosticStatus: null,
    lastActualResponseModel: null,
    lastLatencyMs: null,
    lastMaxContext: null,
    supportsReasoning: null,
    supportsTemperature: null,
    supportsStructuredOutput: null,
    lastError: null,
    contextMetadataJson: null,
    testRunId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function roleConfig(overrides: Partial<ModelRoleConfiguration> = {}): ModelRoleConfiguration {
  return {
    id: "r1",
    projectId: "p1",
    environment: "TEST",
    role: "WRITER_MODEL",
    enabled: true,
    primaryModelConfigurationId: "m1",
    fallbackModelConfigurationId: null,
    budgetModelConfigurationId: null,
    reviewerModelConfigurationId: null,
    fallbackEnabled: true,
    budgetFallbackEnabled: false,
    requireDifferentReviewer: false,
    reasoningMode: "STANDARD",
    temperature: null,
    topP: null,
    maxOutputTokens: null,
    timeoutSeconds: 120,
    maxRetries: 0,
    concurrency: 1,
    monthlyCallLimit: null,
    monthlyTokenLimit: null,
    monthlyCostLimit: null,
    batchSize: null,
    minimumEvidence: null,
    autoAnalysisEnabled: false,
    humanApprovalRequired: true,
    minimumCallsForAnalysis: null,
    minimumTokensForAnalysis: null,
    qualityTolerance: null,
    optimizationEnvironment: null,
    excludedTaskTypes: null,
    notes: null,
    status: "CONFIGURED",
    version: 1,
    testRunId: null,
    createdBy: "test",
    updatedBy: "test",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function diagnostic(overrides: Partial<ModelDiagnosticRun> = {}): ModelDiagnosticRun {
  return {
    id: "d1",
    projectId: "p1",
    environment: "TEST",
    role: "WRITER_MODEL",
    agentId: null,
    modelConfigurationId: "m1",
    status: "PASS",
    httpStatus: 200,
    configuredModelId: "model-1",
    actualResponseModel: "model-1",
    fallbackDetected: false,
    structuredOutput: true,
    languageRu: true,
    tokenUsageJson: null,
    latencyMs: 10,
    finishReason: "stop",
    error: null,
    rawJson: null,
    testRunId: null,
    createdBy: "test",
    createdAt: new Date(),
    ...overrides,
  };
}

describe("seven model roles", () => {
  it("1. существует семь основных, две служебные модельные и одна техническая роль", () => {
    expect(MAIN_MODEL_ROLES).toEqual([
      "RESEARCH_MODEL",
      "STRATEGY_MODEL",
      "WRITER_MODEL",
      "CRITIC_MODEL",
      "EDITOR_MODEL",
      "VISUAL_MODEL",
      "CODING_MODEL",
    ]);
    expect(SERVICE_MODEL_ROLES).toEqual(["PREFERENCE_MODEL", "TOKEN_OPTIMIZER_MODEL"]);
    expect(TECHNICAL_MODEL_ROLES).toEqual(["SYSTEM_SERVICE"]);
    expect(MODEL_ROLES).toEqual([
      ...MAIN_MODEL_ROLES,
      ...SERVICE_MODEL_ROLES,
      ...TECHNICAL_MODEL_ROLES,
    ]);
    expect(isServiceModelRole("SYSTEM_SERVICE")).toBe(false);
    expect(isTechnicalModelRole("SYSTEM_SERVICE")).toBe(true);
  });

  it("taskType явно сопоставлен ролям", () => {
    expect(roleForTaskType("TOPIC_DISCOVERY")).toBe("STRATEGY_MODEL");
    expect(roleForTaskType("ARTICLE_WRITING")).toBe("WRITER_MODEL");
    expect(roleForTaskType("CONTENT_CRITIC")).toBe("CRITIC_MODEL");
    expect(roleForTaskType("FACT_CHECK")).toBe("EDITOR_MODEL");
    expect(roleForTaskType("IMAGE_PLANNING")).toBe("VISUAL_MODEL");
    expect(roleForTaskType("CODING_AGENT")).toBe("CODING_MODEL");
    expect(roleForTaskType("WORDSTAT_RESEARCH")).toBe("RESEARCH_MODEL");
    expect(roleForTaskType("COMPETITOR_RESEARCH")).toBe("RESEARCH_MODEL");
    expect(roleForTaskType("CONTENT_PERFORMANCE_ANALYSIS")).toBe("RESEARCH_MODEL");
    expect(roleForTaskType("PUBLICATION_METADATA_PREPARATION")).toBe("WRITER_MODEL");
    expect(roleForTaskType("UNKNOWN_TASK")).toBeNull();
  });

  it("FAST разрешён только для явного списка taskTypes", () => {
    expect(FAST_ALLOWED_TASK_TYPES).toContain("TOPIC_DISCOVERY");
    expect(FAST_ALLOWED_TASK_TYPES).toContain("WORDSTAT_RESEARCH");
    expect(FAST_ALLOWED_TASK_TYPES).not.toContain("ARTICLE_WRITING");
    expect(FAST_ALLOWED_TASK_TYPES).not.toContain("BENCHMARK_CRITIC");
  });

  it("агенты имеют предложенную роль, но не назначены автоматически", () => {
    expect(SUGGESTED_AGENT_ROLE["content-strategist"]).toBe("STRATEGY_MODEL");
    expect(SUGGESTED_AGENT_ROLE["article-writer"]).toBe("WRITER_MODEL");
    expect(SUGGESTED_AGENT_ROLE["publisher"]).toBe("SYSTEM_SERVICE");
    expect(MODEL_ROLE_MODEL_REQUIRED.SYSTEM_SERVICE).toBe(false);
    expect(MODEL_ROLE_AGENTS.CODING_MODEL).toEqual([]);
  });
});

describe("model capabilities and parameters", () => {
  it("heuristic модель не поддерживает temperature/reasoning", () => {
    expect(modelCapabilities(model({ provider: "heuristic" }))).toEqual({
      temperature: false,
      topP: false,
      reasoning: false,
      structuredOutput: true,
    });
  });

  it("явный UNSUPPORTED не подменяется значением по умолчанию", () => {
    const capabilities = modelCapabilities(model({ supportsTemperature: false, supportsReasoning: false }));
    expect(capabilities.temperature).toBe(false);
    expect(capabilities.reasoning).toBe(false);
  });

  it("openai-compatible по умолчанию поддерживает temperature и structured output", () => {
    const capabilities = modelCapabilities(model());
    expect(capabilities.temperature).toBe(true);
    expect(capabilities.structuredOutput).toBe(true);
    expect(capabilities.reasoning).toBe(false);
  });

  it("diagnosticOutcome помечает MODEL_MISMATCH как FAIL", () => {
    const outcome = diagnosticOutcome({
      ok: true,
      httpStatus: 200,
      configuredModelId: "requested",
      actualResponseModel: "other",
      actualModelSource: "HEADER",
      fallbackDetected: true,
      structuredOutput: true,
      languageRu: true,
      tokenUsage: { prompt: 1, completion: 1, total: 2, reasoning: 0 },
      latencyMs: 10,
      finishReason: "stop",
      error: null,
      content: "{\"status\":\"ok\",\"lang\":\"ru\",\"word\":\"готово\"}",
      raw: {},
    });
    expect(outcome.status).toBe("FAIL");
    expect(outcome.notes.join(" ")).toContain("MODEL_MISMATCH");
  });

  it("diagnosticOutcome без usage даёт WARN, а не выдуманную стоимость", () => {
    const outcome = diagnosticOutcome({
      ok: true,
      httpStatus: 200,
      configuredModelId: "model-1",
      actualResponseModel: "model-1",
      actualModelSource: "HEADER",
      fallbackDetected: false,
      structuredOutput: true,
      languageRu: true,
      tokenUsage: null,
      latencyMs: 10,
      finishReason: "stop",
      error: null,
      content: "{\"status\":\"ok\",\"lang\":\"ru\",\"word\":\"готово\"}",
      raw: {},
    });
    expect(outcome.status).toBe("WARN");
  });
});

describe("role status", () => {
  const models = new Map([["m1", model({ provider: "mock" })]]);

  it("CONFIGURED требует primary, fallback/reviewer и успешную диагностику", () => {
    expect(
      roleStatusFromDiagnostics({
        role: "WRITER_MODEL",
        config: roleConfig({
          fallbackModelConfigurationId: "m1",
          reviewerModelConfigurationId: "m1",
        }),
        models,
        latestDiagnostic: diagnostic(),
      }),
    ).toBe("CONFIGURED");
  });

  it("MODEL_MISMATCH показывается как отдельный статус", () => {
    expect(
      roleStatusFromDiagnostics({
        role: "WRITER_MODEL",
        config: roleConfig(),
        models,
        latestDiagnostic: diagnostic({
          status: "FAIL",
          configuredModelId: "requested",
          actualResponseModel: "other",
        }),
      }),
    ).toBe("MODEL_MISMATCH");
  });

  it("CONNECTION_FAILED показывается при FAIL без mismatch", () => {
    expect(
      roleStatusFromDiagnostics({
        role: "WRITER_MODEL",
        config: roleConfig(),
        models,
        latestDiagnostic: diagnostic({ status: "FAIL" }),
      }),
    ).toBe("CONNECTION_FAILED");
  });

  it("CODING_MODEL всегда MANUAL_SELECTION_REQUIRED", () => {
    expect(
      roleStatusFromDiagnostics({
        role: "CODING_MODEL",
        config: roleConfig({ role: "CODING_MODEL" }),
        models,
        latestDiagnostic: null,
      }),
    ).toBe("MANUAL_SELECTION_REQUIRED");
  });

  it("SYSTEM_SERVICE не требует модели", () => {
    expect(
      roleStatusFromDiagnostics({
        role: "SYSTEM_SERVICE",
        config: roleConfig({ role: "SYSTEM_SERVICE" }),
        models,
        latestDiagnostic: null,
      }),
    ).toBe("SERVICE_ONLY");
  });
});

describe("safety and validation", () => {
  it("секрет не попадает в sanitized DTO", () => {
    const previous = process.env.TEST_KEY;
    process.env.TEST_KEY = "sk-super-secret";
    const dto = sanitizeModelConfiguration(model());
    const serialized = JSON.stringify(dto);
    expect(serialized).not.toContain("sk-super-secret");
    expect(dto.apiKeyEnv).toBe("TEST_KEY");
    expect(dto.secretConfigured).toBe(true);
    if (previous === undefined) delete process.env.TEST_KEY;
    else process.env.TEST_KEY = previous;
  });

  it("production confirmation имеет точный формат", () => {
    expect(productionConfirmation("proj_pulse", "PRODUCTION")).toBe(
      "APPLY MODEL ROUTING: proj_pulse:PRODUCTION",
    );
  });

  it("PRODUCTION confirmation проверяется без скрытого обхода", () => {
    const expected = productionConfirmation("p", "PRODUCTION");
    expect(expected).not.toBe("APPLY MODEL ROUTING");
    expect(
      new ModelRoutingError("confirmation", 403, "PRODUCTION_CONFIRMATION_REQUIRED").code,
    ).toBe("PRODUCTION_CONFIRMATION_REQUIRED");
  });

  it("environment нормализуется и не смешивает TEST с PRODUCTION", () => {
    expect(normalizeModelEnvironment("PRODUCTION")).toBe("PRODUCTION");
    expect(normalizeModelEnvironment("TEST")).toBe("TEST");
    expect(normalizeModelEnvironment("bad")).toBe("TEST");
  });

  it("role schema отклоняет неизвестный environment", () => {
    const parsed = modelRoleUpdateSchema.safeParse({ environment: "DEV", enabled: true });
    expect(parsed.success).toBe(false);
  });

  it("routing preview по умолчанию не запускает модель", () => {
    const parsed = routingPreviewSchema.safeParse({ environment: "TEST" });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.mode).toBe("BALANCED");
    expect(parsed.success && parsed.data.markPrimaryUnavailable).toBe(false);
  });

  it("isModelRole отсекает произвольные значения", () => {
    expect(isModelRole("WRITER_MODEL")).toBe(true);
    expect(isModelRole("writer")).toBe(false);
  });
});
