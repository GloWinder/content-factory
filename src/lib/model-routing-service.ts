import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type {
  ModelConfiguration,
  ModelDiagnosticRun,
  ModelRoleConfiguration,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  FAST_ALLOWED_TASK_TYPES,
  MODEL_ENVIRONMENTS,
  MODEL_ROLES,
  MODEL_ROLE_AGENTS,
  MODEL_ROLE_MODEL_REQUIRED,
  ROLE_RECOMMENDATIONS,
  SUGGESTED_AGENT_ROLE,
  TASK_TYPES_BY_ROLE,
  roleForTaskType,
  type ModelEnvironment,
  type ModelRole,
  type ModelRoleStatus,
} from "@/lib/model-routing-types";
import { getModelRoutingRule } from "@/lib/model-routing";
import { modelConfigurationStatus } from "@/lib/model-configuration";

export type AgentDescriptor = {
  agentId: string;
  displayName: string;
  description: string | null;
  mode: string | null;
  fileExists: boolean;
};

export type ModelCapabilities = {
  temperature: boolean;
  topP: boolean;
  reasoning: boolean;
  structuredOutput: boolean;
};

export type EffectiveRouting = {
  environment: string;
  agentId: string | null;
  taskType: string | null;
  mode: "FAST" | "BALANCED" | "QUALITY";
  role: ModelRole | null;
  source:
    | "AGENT_OVERRIDE"
    | "TASK_SPECIFIC_RULE"
    | "ROLE_PRIMARY"
    | "PROJECT_DEFAULT"
    | "SYSTEM_DEFAULT"
    | "FAST_BUDGET"
    | "MANUAL_SELECTION_REQUIRED"
    | "SERVICE_ONLY"
    | "NONE";
  primaryModelConfigurationId: string | null;
  primaryModelName: string | null;
  primaryProviderModelId: string | null;
  reviewerModelConfigurationId: string | null;
  reviewerModelName: string | null;
  effectiveModelConfigurationId: string | null;
  effectiveModelName: string | null;
  effectiveProviderModelId: string | null;
  fallbackChain: Array<{
    step: "PRIMARY" | "FALLBACK" | "BUDGET";
    modelConfigurationId: string;
    modelName: string;
    providerModelId: string | null;
    enabled: boolean;
  }>;
  reason: string[];
  parameters: Record<string, unknown>;
  unsupportedParameters: string[];
  limits: {
    maxOutputTokens: number | null;
    timeoutSeconds: number;
    maxRetries: number;
    concurrency: number;
    monthlyCallLimit: number | null;
    monthlyTokenLimit: number | null;
    monthlyCostLimit: number | null;
  };
  reviewerRequired: boolean;
  reviewerProblem: string | null;
  waitingFor: string | null;
  manualInstruction: string | null;
  taskSpecificEvidence: {
    taskType: string;
    status: string;
    primaryModelName: string | null;
    evidenceUrl: string | null;
  } | null;
  roleConfig: ModelRoleConfiguration | null;
  roleStatus: ModelRoleStatus;
};

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function isModelRole(value: string | null | undefined): value is ModelRole {
  return MODEL_ROLES.includes(value as ModelRole);
}

export function normalizeModelEnvironment(value: string | null | undefined): string {
  return MODEL_ENVIRONMENTS.includes(value as ModelEnvironment) ? String(value) : "TEST";
}

export function modelCapabilities(
  model: Pick<
    ModelConfiguration,
    "provider" | "supportsReasoning" | "supportsTemperature" | "supportsStructuredOutput"
  > | null | undefined,
): ModelCapabilities {
  if (!model) {
    return { temperature: false, topP: false, reasoning: false, structuredOutput: false };
  }
  if (model.provider === "heuristic" || model.provider === "mock") {
    return { temperature: false, topP: false, reasoning: false, structuredOutput: true };
  }
  return {
    temperature: model.supportsTemperature ?? true,
    topP: model.supportsTemperature ?? true,
    reasoning: model.supportsReasoning ?? false,
    structuredOutput: model.supportsStructuredOutput ?? true,
  };
}

export async function discoverAgents(): Promise<AgentDescriptor[]> {
  const directory = path.join(process.cwd(), ".opencode", "agents");
  let names: string[] = [];
  try {
    names = (await readdir(directory))
      .filter((name) => name.endsWith(".md"))
      .sort();
  } catch {
    return [];
  }
  const agents: AgentDescriptor[] = [];
  for (const name of names) {
    const raw = await readFile(path.join(directory, name), "utf8").catch(() => "");
    const description = raw.match(/^description:\s*(.+)$/m)?.[1]?.trim() ?? null;
    const mode = raw.match(/^mode:\s*(.+)$/m)?.[1]?.trim() ?? null;
    const agentId = name.replace(/\.md$/, "");
    agents.push({
      agentId,
      displayName:
        agentId === "preference-learning-analyst"
          ? "Редактор предпочтений"
          : agentId,
      description,
      mode,
      fileExists: true,
    });
  }
  return agents;
}

export async function listAgentOverrides(projectId: string, environment: string) {
  return prisma.modelAgentOverride.findMany({
    where: { projectId, environment: normalizeModelEnvironment(environment) },
    orderBy: { agentId: "asc" },
  });
}

function recommendedRoleConfig(
  projectId: string,
  environment: string,
  role: ModelRole,
): ModelRoleConfiguration {
  return {
    id: `virtual-${environment}-${role}`,
    projectId,
    environment,
    role,
    enabled: false,
    primaryModelConfigurationId: null,
    fallbackModelConfigurationId: null,
    budgetModelConfigurationId: null,
    reviewerModelConfigurationId: null,
    fallbackEnabled: true,
    budgetFallbackEnabled: false,
    requireDifferentReviewer: ["WRITER_MODEL", "CRITIC_MODEL", "EDITOR_MODEL"].includes(role),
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
    notes: ROLE_RECOMMENDATIONS[role].note ?? null,
    status: ROLE_RECOMMENDATIONS[role].status,
    version: 0,
    testRunId: null,
    createdBy: "system",
    updatedBy: "system",
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
}

export async function listRoleConfigurations(projectId: string, environment: string) {
  const env = normalizeModelEnvironment(environment);
  const rows = await prisma.modelRoleConfiguration.findMany({
    where: { projectId, environment: env, role: { in: [...MODEL_ROLES] } },
    orderBy: { role: "asc" },
  });
  return MODEL_ROLES.map(
    (role) => rows.find((item) => item.role === role) ?? recommendedRoleConfig(projectId, env, role),
  );
}

export async function getRoleConfiguration(
  projectId: string,
  environment: string,
  role: ModelRole,
) {
  return prisma.modelRoleConfiguration.findUnique({
    where: {
      projectId_environment_role: {
        projectId,
        environment: normalizeModelEnvironment(environment),
        role,
      },
    },
  });
}

export async function getModelConfigurationMap(projectId: string) {
  const models = await prisma.modelConfiguration.findMany({ where: { projectId } });
  return new Map(models.map((model) => [model.id, model]));
}

function modelName(model: ModelConfiguration | undefined | null) {
  return model?.name ?? null;
}

function providerModelId(model: ModelConfiguration | undefined | null) {
  return model?.modelId ?? null;
}

export function roleStatusFromDiagnostics(input: {
  role: ModelRole;
  config: ModelRoleConfiguration | null;
  models: Map<string, ModelConfiguration>;
  latestDiagnostic: ModelDiagnosticRun | null;
}): ModelRoleStatus {
  const { role, config, models, latestDiagnostic } = input;
  if (!MODEL_ROLE_MODEL_REQUIRED[role]) return "SERVICE_ONLY";
  if (role === "CODING_MODEL") return "MANUAL_SELECTION_REQUIRED";
  if (!config?.enabled || !config.primaryModelConfigurationId) return "NOT_CONFIGURED";
  const primary = models.get(config.primaryModelConfigurationId);
  if (!primary) return "NOT_CONFIGURED";
  const primaryStatus = modelConfigurationStatus(primary);
  if (primaryStatus.status !== "CONFIGURED") return "NOT_CONFIGURED";
  if (latestDiagnostic?.status === "FAIL") {
    if (
      latestDiagnostic.actualResponseModel &&
      latestDiagnostic.configuredModelId &&
      latestDiagnostic.actualResponseModel !== latestDiagnostic.configuredModelId
    ) {
      return "MODEL_MISMATCH";
    }
    return "CONNECTION_FAILED";
  }
  if (latestDiagnostic?.status === "WARN") return "PARTIALLY_CONFIGURED";
  const optionalIds = [
    config.fallbackModelConfigurationId,
    config.budgetModelConfigurationId,
    config.reviewerModelConfigurationId,
  ].filter((id): id is string => Boolean(id));
  if (optionalIds.length === 0) return "PARTIALLY_CONFIGURED";
  for (const id of optionalIds) {
    const model = models.get(id);
    if (!model || modelConfigurationStatus(model).status !== "CONFIGURED") {
      return "PARTIALLY_CONFIGURED";
    }
  }
  return "CONFIGURED";
}

export async function latestDiagnosticByModelConfigurationIds(
  projectId: string,
  environment: string,
  modelConfigurationIds: string[],
) {
  if (!modelConfigurationIds.length) return new Map<string, ModelDiagnosticRun>();
  const rows = await prisma.modelDiagnosticRun.findMany({
    where: {
      projectId,
      environment: normalizeModelEnvironment(environment),
      modelConfigurationId: { in: modelConfigurationIds },
    },
    orderBy: { createdAt: "desc" },
    take: Math.max(50, modelConfigurationIds.length * 8),
  });
  const map = new Map<string, ModelDiagnosticRun>();
  for (const row of rows) {
    if (row.modelConfigurationId && !map.has(row.modelConfigurationId)) {
      map.set(row.modelConfigurationId, row);
    }
  }
  return map;
}

export async function resolveEffectiveRouting(input: {
  projectId: string;
  environment: string;
  agentId?: string | null;
  taskType?: string | null;
  mode?: "FAST" | "BALANCED" | "QUALITY";
  markPrimaryUnavailable?: boolean;
}): Promise<EffectiveRouting> {
  const environment = normalizeModelEnvironment(input.environment);
  const mode = input.mode ?? "BALANCED";
  const taskType = input.taskType?.trim() || null;
  const models = await getModelConfigurationMap(input.projectId);
  const override = input.agentId
    ? await prisma.modelAgentOverride.findUnique({
        where: {
          projectId_environment_agentId: {
            projectId: input.projectId,
            environment,
            agentId: input.agentId,
          },
        },
      })
    : null;
  const overrideRole = override?.enabled && isModelRole(override.role) ? override.role : null;
  const taskRole = taskType ? roleForTaskType(taskType) : null;
  const role =
    overrideRole ??
    taskRole ??
    (input.agentId ? SUGGESTED_AGENT_ROLE[input.agentId] ?? null : null);
  const roleConfig = role ? await getRoleConfiguration(input.projectId, environment, role) : null;
  const taskRule =
    taskType === "TOPIC_DISCOVERY"
      ? await getModelRoutingRule(input.projectId, "TOPIC_DISCOVERY")
      : null;
  const settingRows = await prisma.setting.findMany({
    where: {
      projectId: input.projectId,
      key: {
        in: [
          "models.default_model_configuration_id",
          "models.system_default_model_configuration_id",
        ],
      },
    },
    select: { key: true, value: true },
  });
  const settings = Object.fromEntries(settingRows.map((row) => [row.key, row.value]));
  const projectDefault = settings["models.default_model_configuration_id"]
    ? models.get(settings["models.default_model_configuration_id"])
    : null;
  const configuredForDefault = [...models.values()].filter(
    (model) => model.enabled && modelConfigurationStatus(model).status === "CONFIGURED",
  );
  const systemDefault =
    (settings["models.system_default_model_configuration_id"]
      ? models.get(settings["models.system_default_model_configuration_id"])
      : null) ??
    configuredForDefault.find(
      (model) => !["heuristic", "mock"].includes(model.provider),
    ) ??
    configuredForDefault[0] ??
    null;

  const reason: string[] = [];
  let source: EffectiveRouting["source"] = "NONE";
  let selected: ModelConfiguration | null = null;
  let primary: ModelConfiguration | null = null;
  let reviewer: ModelConfiguration | null = null;
  let primaryConfigId: string | null = null;
  let reviewerConfigId: string | null = null;

  if (role && !MODEL_ROLE_MODEL_REQUIRED[role]) {
    source = "SERVICE_ONLY";
    reason.push(`${role}: modelRequired=false. Модель не выбирается; операция выполняется кодом.`);
  } else if (role === "CODING_MODEL") {
    source = "MANUAL_SELECTION_REQUIRED";
    reason.push("CODING_MODEL не переключается веб-приложением автоматически.");
  } else if (override?.enabled && override.modelConfigurationId) {
    selected = models.get(override.modelConfigurationId) ?? null;
    source = "AGENT_OVERRIDE";
    primary = selected;
    primaryConfigId = override.modelConfigurationId;
    reviewerConfigId = override.reviewerModelConfigurationId ?? null;
    reason.push("Agent override имеет приоритет над primary роли.");
  } else if (taskRule?.primaryModelId && taskRule.status === "ACTIVE_USER_APPROVED") {
    selected = models.get(taskRule.primaryModelId) ?? null;
    source = "TASK_SPECIFIC_RULE";
    primary = selected;
    primaryConfigId = taskRule.primaryModelId;
    reviewerConfigId = taskRule.challengerModelId ?? null;
    reason.push("Для TOPIC_DISCOVERY действует task-specific evidence rule.");
  } else if (roleConfig?.enabled && roleConfig.primaryModelConfigurationId) {
    selected = models.get(roleConfig.primaryModelConfigurationId) ?? null;
    source = "ROLE_PRIMARY";
    primary = selected;
    primaryConfigId = roleConfig.primaryModelConfigurationId;
    reviewerConfigId = override?.reviewerModelConfigurationId ?? roleConfig.reviewerModelConfigurationId ?? null;
    reason.push(`Используется primary роли ${role}.`);
  } else if (role && projectDefault) {
    selected = projectDefault;
    primary = projectDefault;
    primaryConfigId = projectDefault.id;
    source = "PROJECT_DEFAULT";
    reason.push("Роль не настроена, используется project default.");
  } else if (role && systemDefault) {
    selected = systemDefault;
    primary = systemDefault;
    primaryConfigId = systemDefault.id;
    source = "SYSTEM_DEFAULT";
    reason.push("Роль не настроена, используется system default.");
  } else if (!role) {
    reason.push("Роль не определена: агент UNASSIGNED. Модель не выбирается автоматически.");
  } else {
    reason.push("Нет доступной модели: primary, project default и system default отсутствуют.");
  }

  if (mode === "FAST" && roleConfig?.budgetModelConfigurationId) {
    if (!taskType || FAST_ALLOWED_TASK_TYPES.includes(taskType)) {
      const budget = models.get(roleConfig.budgetModelConfigurationId);
      if (budget) {
        selected = budget;
        source = "FAST_BUDGET";
        primaryConfigId = budget.id;
        reason.push("FAST использует budget model роли; конфигурация роли не изменяется.");
      }
    } else {
      reason.push(`FAST не применяется к taskType ${taskType}: бюджетная модель не используется.`);
    }
  }

  if (reviewerConfigId) reviewer = models.get(reviewerConfigId) ?? null;
  if (roleConfig?.reviewerModelConfigurationId && !reviewerConfigId) {
    reviewer = models.get(roleConfig.reviewerModelConfigurationId) ?? null;
    reviewerConfigId = roleConfig.reviewerModelConfigurationId;
  }

  const fallbackChain: EffectiveRouting["fallbackChain"] = [];
  const addFallback = (
    step: "PRIMARY" | "FALLBACK" | "BUDGET",
    model: ModelConfiguration | null | undefined,
  ) => {
    if (!model) return;
    if (fallbackChain.some((item) => item.modelConfigurationId === model.id)) return;
    fallbackChain.push({
      step,
      modelConfigurationId: model.id,
      modelName: model.name,
      providerModelId: model.modelId ?? null,
      enabled: model.enabled && modelConfigurationStatus(model).status === "CONFIGURED",
    });
  };
  addFallback("PRIMARY", primary);
  if (input.markPrimaryUnavailable) {
    reason.push("Primary искусственно отмечен как unavailable в Routing Preview.");
  }

  const taskFallbackAllowed = Boolean(taskRule?.fallbackModelId);
  const roleFallbackAllowed = Boolean(roleConfig?.enabled && roleConfig.fallbackEnabled);
  const fallbackAllowed =
    mode === "QUALITY" ? false : taskFallbackAllowed || roleFallbackAllowed;
  const budgetAllowed =
    mode !== "QUALITY" &&
    (Boolean(taskRule?.budgetFallbackModelId) ||
      Boolean(roleConfig?.enabled && roleConfig.budgetFallbackEnabled));

  if (fallbackAllowed) {
    addFallback(
      "FALLBACK",
      taskRule?.fallbackModelId ? models.get(taskRule.fallbackModelId) ?? null : null,
    );
    if (roleFallbackAllowed && roleConfig?.fallbackModelConfigurationId) {
      addFallback("FALLBACK", models.get(roleConfig.fallbackModelConfigurationId) ?? null);
    }
  }
  if (budgetAllowed) {
    addFallback(
      "BUDGET",
      taskRule?.budgetFallbackModelId ? models.get(taskRule.budgetFallbackModelId) ?? null : null,
    );
    if (roleConfig?.enabled && roleConfig.budgetFallbackEnabled && roleConfig.budgetModelConfigurationId) {
      addFallback("BUDGET", models.get(roleConfig.budgetModelConfigurationId) ?? null);
    }
  }

  if (input.markPrimaryUnavailable && source !== "MANUAL_SELECTION_REQUIRED") {
    const next = fallbackChain.find((item) => item.step !== "PRIMARY" && item.enabled);
    if (next) {
      selected = models.get(next.modelConfigurationId) ?? null;
      primaryConfigId = next.modelConfigurationId;
      source = next.step === "BUDGET" ? "FAST_BUDGET" : "ROLE_PRIMARY";
      reason.push(`Primary unavailable: выбран ${next.step} по разрешённой цепочке.`);
    } else {
      selected = null;
      reason.push("Primary unavailable и нет разрешённого fallback: остановка с ошибкой.");
    }
  }

  const reviewerRequired =
    Boolean(role && MODEL_ROLE_MODEL_REQUIRED[role]) &&
    (mode === "QUALITY" ||
      Boolean(roleConfig?.enabled && roleConfig.requireDifferentReviewer) ||
      (Boolean(roleConfig?.enabled) &&
        ["WRITER_MODEL", "CRITIC_MODEL", "EDITOR_MODEL"].includes(role ?? "")) ||
      taskType === "BENCHMARK_CRITIC");
  const reviewerProblem =
    roleConfig?.requireDifferentReviewer && selected && reviewer && selected.id === reviewer.id
      ? "requireDifferentReviewer: primary и reviewer совпадают."
      : reviewerRequired && !reviewer
        ? "requireDifferentReviewer: reviewer не настроен."
        : null;

  const capabilities = modelCapabilities(selected);
  const parameters: Record<string, unknown> = {};
  const unsupportedParameters: string[] = [];
  if (roleConfig?.temperature !== null && roleConfig?.temperature !== undefined) {
    if (capabilities.temperature) parameters.temperature = roleConfig.temperature;
    else unsupportedParameters.push("temperature");
  }
  if (roleConfig?.topP !== null && roleConfig?.topP !== undefined) {
    if (capabilities.topP) parameters.top_p = roleConfig.topP;
    else unsupportedParameters.push("top_p");
  }
  if (roleConfig?.maxOutputTokens) parameters.max_tokens = roleConfig.maxOutputTokens;
  if (roleConfig?.reasoningMode && roleConfig.reasoningMode !== "STANDARD") {
    if (capabilities.reasoning) parameters.reasoning_mode = roleConfig.reasoningMode;
    else unsupportedParameters.push("reasoning_mode");
  }

  const latestDiagnostics = primaryConfigId
    ? await latestDiagnosticByModelConfigurationIds(input.projectId, environment, [primaryConfigId])
    : new Map<string, ModelDiagnosticRun>();
  const roleStatus = role
    ? roleStatusFromDiagnostics({
        role,
        config: roleConfig,
        models,
        latestDiagnostic: primaryConfigId ? latestDiagnostics.get(primaryConfigId) ?? null : null,
      })
    : "NOT_CONFIGURED";

  return {
    environment,
    agentId: input.agentId ?? null,
    taskType,
    mode,
    role: role ?? null,
    source,
    primaryModelConfigurationId: primaryConfigId,
    primaryModelName: modelName(primary),
    primaryProviderModelId: providerModelId(primary),
    reviewerModelConfigurationId: reviewer?.id ?? reviewerConfigId,
    reviewerModelName: modelName(reviewer),
    effectiveModelConfigurationId: selected?.id ?? null,
    effectiveModelName: modelName(selected),
    effectiveProviderModelId: providerModelId(selected),
    fallbackChain,
    reason,
    parameters,
    unsupportedParameters,
    limits: {
      maxOutputTokens: roleConfig?.maxOutputTokens ?? null,
      timeoutSeconds: roleConfig?.timeoutSeconds ?? 120,
      maxRetries: roleConfig?.maxRetries ?? 0,
      concurrency: roleConfig?.concurrency ?? 1,
      monthlyCallLimit: roleConfig?.monthlyCallLimit ?? null,
      monthlyTokenLimit: roleConfig?.monthlyTokenLimit ?? null,
      monthlyCostLimit: roleConfig?.monthlyCostLimit ?? null,
    },
    reviewerRequired,
    reviewerProblem,
    waitingFor: reviewerProblem ? "MODEL_REVIEWER_REQUIRED" : null,
    manualInstruction:
      role === "CODING_MODEL"
        ? "В OpenCode выполните /models и выберите coding-модель вручную. Веб-приложение не переключает активную coding-модель."
        : null,
    taskSpecificEvidence: taskRule
      ? {
          taskType: taskRule.taskType,
          status: taskRule.status,
          primaryModelName: taskRule.primaryModelName,
          evidenceUrl: taskRule.evidenceUrl,
        }
      : null,
    roleConfig,
    roleStatus,
  };
}

export function roleAgents(role: ModelRole) {
  return MODEL_ROLE_AGENTS[role];
}

export function tasksForRole(role: ModelRole) {
  return TASK_TYPES_BY_ROLE[role];
}

export function parseStoredJson<T>(raw: string | null | undefined, fallback: T): T {
  return parseJson(raw, fallback);
}
