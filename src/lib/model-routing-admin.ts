import type {
  ModelAgentOverride,
  ModelConfiguration,
  ModelRoleConfiguration,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import {
  MODEL_ROLES,
  MODEL_ROLE_MODEL_REQUIRED,
  ROLE_RECOMMENDATIONS,
  type ModelRole,
} from "@/lib/model-routing-types";
import {
  discoverAgents,
  isModelRole,
  modelCapabilities,
  normalizeModelEnvironment,
  resolveEffectiveRouting,
  roleStatusFromDiagnostics,
} from "@/lib/model-routing-service";
import { modelConfigurationStatus } from "@/lib/model-configuration";
import { preferenceContextForJob } from "@/lib/preference-context";
import { getApprovedContextPackage } from "@/lib/token-efficiency-service";
import type {
  modelAgentDeleteSchema,
  modelAgentUpdateSchema,
  modelConfigurationSchema,
  modelConfigurationUpdateSchema,
  modelRoleUpdateSchema,
} from "@/lib/model-routing-schemas";
import type { z } from "zod";

export class ModelRoutingError extends Error {
  constructor(
    message: string,
    public readonly statusCode = 400,
    public readonly code = "MODEL_ROUTING_ERROR",
  ) {
    super(message);
    this.name = "ModelRoutingError";
  }
}

export function productionConfirmation(projectId: string, environment: string) {
  return `APPLY MODEL ROUTING: ${projectId}:${environment}`;
}

export function assertProductionConfirmation(input: {
  projectId: string;
  environment: string;
  confirmation?: string | null;
}) {
  if (input.environment !== "PRODUCTION") return;
  const expected = productionConfirmation(input.projectId, input.environment);
  if ((input.confirmation ?? "").trim() !== expected) {
    throw new ModelRoutingError(
      `Для PRODUCTION требуется точное подтверждение: ${expected}`,
      403,
      "PRODUCTION_CONFIRMATION_REQUIRED",
    );
  }
}

export function sanitizeModelConfiguration(model: ModelConfiguration) {
  return {
    id: model.id,
    projectId: model.projectId,
    name: model.name,
    slot: model.slot,
    role: model.role,
    provider: model.provider,
    modelId: model.modelId,
    baseUrl: model.baseUrl,
    apiKeyEnv: model.apiKeyEnv,
    secretConfigured: model.apiKeyEnv ? Boolean(process.env[model.apiKeyEnv]?.trim()) : false,
    temperature: model.temperature,
    enabled: model.enabled,
    isBuiltin: model.isBuiltin,
    notes: model.notes,
    supportsReasoning: model.supportsReasoning,
    supportsTemperature: model.supportsTemperature,
    supportsStructuredOutput: model.supportsStructuredOutput,
    capabilities: modelCapabilities(model),
    status: modelConfigurationStatus(model).status,
    statusReason: modelConfigurationStatus(model).reason,
    lastDiagnosticAt: model.lastDiagnosticAt?.toISOString() ?? null,
    lastDiagnosticStatus: model.lastDiagnosticStatus,
    lastActualResponseModel: model.lastActualResponseModel,
    lastLatencyMs: model.lastLatencyMs,
    lastMaxContext: model.lastMaxContext,
    lastError: model.lastError,
    contextMetadataJson: model.contextMetadataJson,
    createdAt: model.createdAt.toISOString(),
    updatedAt: model.updatedAt.toISOString(),
  };
}

function json(value: unknown): string {
  return JSON.stringify(value);
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function roleStatusForConfig(
  role: ModelRole,
  config: ModelRoleConfiguration,
  models: Map<string, ModelConfiguration>,
): string {
  if (!MODEL_ROLE_MODEL_REQUIRED[role]) return "SERVICE_ONLY";
  if (role === "CODING_MODEL") return "MANUAL_SELECTION_REQUIRED";
  if (!config.enabled || !config.primaryModelConfigurationId) return "NOT_CONFIGURED";
  const primary = models.get(config.primaryModelConfigurationId);
  if (!primary || modelConfigurationStatus(primary).status !== "CONFIGURED") {
    return "NOT_CONFIGURED";
  }
  const optional = [
    config.fallbackModelConfigurationId,
    config.budgetModelConfigurationId,
    config.reviewerModelConfigurationId,
  ].filter((id): id is string => Boolean(id));
  if (optional.length === 0) return "PARTIALLY_CONFIGURED";
  return optional.every((id) => {
    const model = models.get(id);
    return Boolean(model && modelConfigurationStatus(model).status === "CONFIGURED");
  })
    ? "CONFIGURED"
    : "PARTIALLY_CONFIGURED";
}

async function validateModelReferences(
  projectId: string,
  ids: Array<string | undefined>,
  label: string,
  options: { requireEnabled?: boolean } = {},
) {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!unique.length) return new Map<string, ModelConfiguration>();
  const models = await prisma.modelConfiguration.findMany({
    where: { projectId, id: { in: unique } },
  });
  const map = new Map(models.map((model) => [model.id, model]));
  for (const id of unique) {
    const model = map.get(id);
    if (!model) throw new ModelRoutingError(`${label}: модель ${id} не найдена.`);
    if (options.requireEnabled !== false && !model.enabled) {
      throw new ModelRoutingError(`${label}: модель <${model.name}> отключена.`);
    }
  }
  return map;
}

type RoleUpdateInput = z.infer<typeof modelRoleUpdateSchema>;

export async function saveRoleConfiguration(input: {
  projectId: string;
  role: ModelRole;
  actor?: string;
  data: RoleUpdateInput;
}) {
  const environment = normalizeModelEnvironment(input.data.environment);
  assertProductionConfirmation({
    projectId: input.projectId,
    environment,
    confirmation: input.data.confirmation,
  });
  if (!isModelRole(input.role)) {
    throw new ModelRoutingError("Неизвестная модельная роль.", 400, "UNKNOWN_ROLE");
  }
  const existing = await prisma.modelRoleConfiguration.findUnique({
    where: {
      projectId_environment_role: {
        projectId: input.projectId,
        environment,
        role: input.role,
      },
    },
  });
  if (
    input.data.expectedVersion !== undefined &&
    (existing?.version ?? 0) !== input.data.expectedVersion
  ) {
    throw new ModelRoutingError(
      `Stale state: ожидалась версия ${input.data.expectedVersion}, текущая ${existing?.version ?? 0}. Обновите страницу.`,
      409,
      "STALE_VERSION",
    );
  }
  if (
    input.data.expectedStatus &&
    existing &&
    existing.status !== input.data.expectedStatus
  ) {
    throw new ModelRoutingError(
      `Stale state: ожидался статус ${input.data.expectedStatus}, текущий ${existing.status}.`,
      409,
      "STALE_STATUS",
    );
  }
  const models = await validateModelReferences(
    input.projectId,
    [
      input.data.primaryModelConfigurationId,
      input.data.fallbackModelConfigurationId,
      input.data.budgetModelConfigurationId,
      input.data.reviewerModelConfigurationId,
    ],
    `Роль ${input.role}`,
  );
  if (
    input.data.enabled &&
    MODEL_ROLE_MODEL_REQUIRED[input.role] &&
    !input.data.primaryModelConfigurationId
  ) {
    throw new ModelRoutingError("Включённая роль требует primary model.");
  }
  if (
    !MODEL_ROLE_MODEL_REQUIRED[input.role] &&
    (input.data.primaryModelConfigurationId ||
      input.data.fallbackModelConfigurationId ||
      input.data.budgetModelConfigurationId ||
      input.data.reviewerModelConfigurationId)
  ) {
    throw new ModelRoutingError(
      "SYSTEM_SERVICE не использует модельный маршрут.",
      422,
      "MODEL_NOT_REQUIRED",
    );
  }
  if (
    input.data.requireDifferentReviewer &&
    input.data.primaryModelConfigurationId &&
    input.data.reviewerModelConfigurationId &&
    input.data.primaryModelConfigurationId === input.data.reviewerModelConfigurationId
  ) {
    throw new ModelRoutingError(
      "requireDifferentReviewer: primary и reviewer не могут совпадать.",
      422,
      "REVIEWER_SAME_AS_PRIMARY",
    );
  }

  const draft: ModelRoleConfiguration = {
    id: existing?.id ?? "pending",
    projectId: input.projectId,
    environment,
    role: input.role,
    enabled: input.data.enabled,
    primaryModelConfigurationId: input.data.primaryModelConfigurationId ?? null,
    fallbackModelConfigurationId: input.data.fallbackModelConfigurationId ?? null,
    budgetModelConfigurationId: input.data.budgetModelConfigurationId ?? null,
    reviewerModelConfigurationId: input.data.reviewerModelConfigurationId ?? null,
    fallbackEnabled: input.data.fallbackEnabled,
    budgetFallbackEnabled: input.data.budgetFallbackEnabled,
    requireDifferentReviewer: input.data.requireDifferentReviewer,
    reasoningMode: input.data.reasoningMode,
    temperature: input.data.temperature ?? null,
    topP: input.data.topP ?? null,
    maxOutputTokens: input.data.maxOutputTokens ?? null,
    timeoutSeconds: input.data.timeoutSeconds,
    maxRetries: input.data.maxRetries,
    concurrency: input.data.concurrency,
    monthlyCallLimit: input.data.monthlyCallLimit ?? null,
    monthlyTokenLimit: input.data.monthlyTokenLimit ?? null,
    monthlyCostLimit: input.data.monthlyCostLimit ?? null,
    batchSize: input.data.batchSize ?? null,
    minimumEvidence: input.data.minimumEvidence ?? null,
    autoAnalysisEnabled: input.data.autoAnalysisEnabled,
    humanApprovalRequired: input.data.humanApprovalRequired,
    minimumCallsForAnalysis: input.data.minimumCallsForAnalysis ?? null,
    minimumTokensForAnalysis: input.data.minimumTokensForAnalysis ?? null,
    qualityTolerance: input.data.qualityTolerance ?? null,
    optimizationEnvironment: input.data.optimizationEnvironment ?? null,
    excludedTaskTypes: input.data.excludedTaskTypes ?? null,
    notes: input.data.notes ?? null,
    status: existing?.status ?? "NOT_CONFIGURED",
    version: existing?.version ?? 0,
    testRunId: existing?.testRunId ?? null,
    createdBy: existing?.createdBy ?? input.actor ?? "local-user",
    updatedBy: input.actor ?? "local-user",
    createdAt: existing?.createdAt ?? new Date(),
    updatedAt: new Date(),
  };
  draft.status = roleStatusForConfig(input.role, draft, models);

  const before = existing ? safeRoleSnapshot(existing) : null;
  const result = await prisma.$transaction(async (tx) => {
    const saved = existing
      ? await tx.modelRoleConfiguration.update({
          where: { id: existing.id },
          data: {
            enabled: draft.enabled,
            primaryModelConfigurationId: draft.primaryModelConfigurationId,
            fallbackModelConfigurationId: draft.fallbackModelConfigurationId,
            budgetModelConfigurationId: draft.budgetModelConfigurationId,
            reviewerModelConfigurationId: draft.reviewerModelConfigurationId,
            fallbackEnabled: draft.fallbackEnabled,
            budgetFallbackEnabled: draft.budgetFallbackEnabled,
            requireDifferentReviewer: draft.requireDifferentReviewer,
            reasoningMode: draft.reasoningMode,
            temperature: draft.temperature,
            topP: draft.topP,
            maxOutputTokens: draft.maxOutputTokens,
            timeoutSeconds: draft.timeoutSeconds,
            maxRetries: draft.maxRetries,
            concurrency: draft.concurrency,
            monthlyCallLimit: draft.monthlyCallLimit,
            monthlyTokenLimit: draft.monthlyTokenLimit,
            monthlyCostLimit: draft.monthlyCostLimit,
            batchSize: draft.batchSize,
            minimumEvidence: draft.minimumEvidence,
            autoAnalysisEnabled: draft.autoAnalysisEnabled,
            humanApprovalRequired: draft.humanApprovalRequired,
            minimumCallsForAnalysis: draft.minimumCallsForAnalysis,
            minimumTokensForAnalysis: draft.minimumTokensForAnalysis,
            qualityTolerance: draft.qualityTolerance,
            optimizationEnvironment: draft.optimizationEnvironment,
            excludedTaskTypes: draft.excludedTaskTypes,
            notes: draft.notes,
            status: draft.status,
            version: { increment: 1 },
            updatedBy: input.actor ?? "local-user",
          },
        })
      : await tx.modelRoleConfiguration.create({
          data: {
            projectId: input.projectId,
            environment,
            role: input.role,
            enabled: draft.enabled,
            primaryModelConfigurationId: draft.primaryModelConfigurationId,
            fallbackModelConfigurationId: draft.fallbackModelConfigurationId,
            budgetModelConfigurationId: draft.budgetModelConfigurationId,
            reviewerModelConfigurationId: draft.reviewerModelConfigurationId,
            fallbackEnabled: draft.fallbackEnabled,
            budgetFallbackEnabled: draft.budgetFallbackEnabled,
            requireDifferentReviewer: draft.requireDifferentReviewer,
            reasoningMode: draft.reasoningMode,
            temperature: draft.temperature,
            topP: draft.topP,
            maxOutputTokens: draft.maxOutputTokens,
            timeoutSeconds: draft.timeoutSeconds,
            maxRetries: draft.maxRetries,
            concurrency: draft.concurrency,
            monthlyCallLimit: draft.monthlyCallLimit,
            monthlyTokenLimit: draft.monthlyTokenLimit,
            monthlyCostLimit: draft.monthlyCostLimit,
            batchSize: draft.batchSize,
            minimumEvidence: draft.minimumEvidence,
            autoAnalysisEnabled: draft.autoAnalysisEnabled,
            humanApprovalRequired: draft.humanApprovalRequired,
            minimumCallsForAnalysis: draft.minimumCallsForAnalysis,
            minimumTokensForAnalysis: draft.minimumTokensForAnalysis,
            qualityTolerance: draft.qualityTolerance,
            optimizationEnvironment: draft.optimizationEnvironment,
            excludedTaskTypes: draft.excludedTaskTypes,
            notes: draft.notes,
            status: draft.status,
            version: 1,
            createdBy: input.actor ?? "local-user",
            updatedBy: input.actor ?? "local-user",
          },
        });
    const after = safeRoleSnapshot(saved);
    await tx.modelRoutingHistory.create({
      data: {
        projectId: input.projectId,
        environment,
        entityType: "ModelRoleConfiguration",
        entityId: saved.id,
        role: input.role,
        action: existing ? "UPDATE" : "CREATE",
        beforeJson: before ? json(before) : null,
        afterJson: json(after),
        reason: input.data.reason ?? null,
        entityVersion: saved.version,
        createdBy: input.actor ?? "local-user",
      },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      action: existing ? "model_routing.role.update" : "model_routing.role.create",
      entityType: "ModelRoleConfiguration",
      entityId: saved.id,
      summary: `Модель роли ${input.role} (${environment}) обновлена.`,
      details: { before, after, environment, role: input.role, reason: input.data.reason ?? null },
      actor: input.actor ?? "local-user",
    });
    return saved;
  });
  return { config: result, status: result.status };
}

function safeRoleSnapshot(config: ModelRoleConfiguration) {
  return {
    id: config.id,
    environment: config.environment,
    role: config.role,
    enabled: config.enabled,
    primaryModelConfigurationId: config.primaryModelConfigurationId,
    fallbackModelConfigurationId: config.fallbackModelConfigurationId,
    budgetModelConfigurationId: config.budgetModelConfigurationId,
    reviewerModelConfigurationId: config.reviewerModelConfigurationId,
    fallbackEnabled: config.fallbackEnabled,
    budgetFallbackEnabled: config.budgetFallbackEnabled,
    requireDifferentReviewer: config.requireDifferentReviewer,
    reasoningMode: config.reasoningMode,
    temperature: config.temperature,
    topP: config.topP,
    maxOutputTokens: config.maxOutputTokens,
    timeoutSeconds: config.timeoutSeconds,
    maxRetries: config.maxRetries,
    concurrency: config.concurrency,
    monthlyCallLimit: config.monthlyCallLimit,
    monthlyTokenLimit: config.monthlyTokenLimit,
    monthlyCostLimit: config.monthlyCostLimit,
    batchSize: config.batchSize,
    minimumEvidence: config.minimumEvidence,
    autoAnalysisEnabled: config.autoAnalysisEnabled,
    humanApprovalRequired: config.humanApprovalRequired,
    minimumCallsForAnalysis: config.minimumCallsForAnalysis,
    minimumTokensForAnalysis: config.minimumTokensForAnalysis,
    qualityTolerance: config.qualityTolerance,
    optimizationEnvironment: config.optimizationEnvironment,
    excludedTaskTypes: config.excludedTaskTypes,
    notes: config.notes,
    status: config.status,
    version: config.version,
  };
}

type AgentUpdateInput = z.infer<typeof modelAgentUpdateSchema>;

export async function saveAgentOverride(input: {
  projectId: string;
  agentId: string;
  actor?: string;
  data: AgentUpdateInput;
}) {
  const environment = normalizeModelEnvironment(input.data.environment);
  assertProductionConfirmation({
    projectId: input.projectId,
    environment,
    confirmation: input.data.confirmation,
  });
  const agents = await discoverAgents();
  if (!agents.some((agent) => agent.agentId === input.agentId)) {
    throw new ModelRoutingError(
      `Агент ${input.agentId} не найден в .opencode/agents. Запись БД не создаёт агента.`,
      404,
      "AGENT_NOT_FOUND",
    );
  }
  const existing = await prisma.modelAgentOverride.findUnique({
    where: {
      projectId_environment_agentId: {
        projectId: input.projectId,
        environment,
        agentId: input.agentId,
      },
    },
  });
  if (
    input.data.expectedVersion !== undefined &&
    (existing?.version ?? 0) !== input.data.expectedVersion
  ) {
    throw new ModelRoutingError(
      `Stale state: ожидалась версия ${input.data.expectedVersion}, текущая ${existing?.version ?? 0}.`,
      409,
      "STALE_VERSION",
    );
  }
  await validateModelReferences(
    input.projectId,
    [input.data.modelConfigurationId, input.data.reviewerModelConfigurationId],
    `Agent override ${input.agentId}`,
  );
  const before = existing ? safeAgentSnapshot(existing) : null;
  const result = await prisma.$transaction(async (tx) => {
    const saved = existing
      ? await tx.modelAgentOverride.update({
          where: { id: existing.id },
          data: {
            role: input.data.role,
            modelConfigurationId: input.data.modelConfigurationId ?? null,
            reviewerModelConfigurationId: input.data.reviewerModelConfigurationId ?? null,
            enabled: input.data.enabled,
            reason: input.data.reason ?? null,
            version: { increment: 1 },
            updatedBy: input.actor ?? "local-user",
          },
        })
      : await tx.modelAgentOverride.create({
          data: {
            projectId: input.projectId,
            environment,
            agentId: input.agentId,
            role: input.data.role,
            modelConfigurationId: input.data.modelConfigurationId ?? null,
            reviewerModelConfigurationId: input.data.reviewerModelConfigurationId ?? null,
            enabled: input.data.enabled,
            reason: input.data.reason ?? null,
            version: 1,
            createdBy: input.actor ?? "local-user",
            updatedBy: input.actor ?? "local-user",
          },
        });
    await tx.modelRoutingHistory.create({
      data: {
        projectId: input.projectId,
        environment,
        entityType: "ModelAgentOverride",
        entityId: saved.id,
        role: input.data.role,
        agentId: input.agentId,
        action: existing ? "UPDATE" : "CREATE",
        beforeJson: before ? json(before) : null,
        afterJson: json(safeAgentSnapshot(saved)),
        reason: input.data.reason ?? null,
        entityVersion: saved.version,
        createdBy: input.actor ?? "local-user",
      },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      action: existing ? "model_routing.agent.update" : "model_routing.agent.create",
      entityType: "ModelAgentOverride",
      entityId: saved.id,
      summary: `Override агента ${input.agentId} (${environment}) обновлён.`,
      details: { before, after: safeAgentSnapshot(saved), environment },
      actor: input.actor ?? "local-user",
    });
    return saved;
  });
  return result;
}

function safeAgentSnapshot(override: ModelAgentOverride) {
  return {
    id: override.id,
    environment: override.environment,
    agentId: override.agentId,
    role: override.role,
    modelConfigurationId: override.modelConfigurationId,
    reviewerModelConfigurationId: override.reviewerModelConfigurationId,
    enabled: override.enabled,
    reason: override.reason,
    version: override.version,
  };
}

export async function deleteAgentOverride(input: {
  projectId: string;
  agentId: string;
  actor?: string;
  data: z.infer<typeof modelAgentDeleteSchema>;
}) {
  const environment = normalizeModelEnvironment(input.data.environment);
  assertProductionConfirmation({
    projectId: input.projectId,
    environment,
    confirmation: input.data.confirmation,
  });
  const existing = await prisma.modelAgentOverride.findUnique({
    where: {
      projectId_environment_agentId: {
        projectId: input.projectId,
        environment,
        agentId: input.agentId,
      },
    },
  });
  if (!existing) {
    throw new ModelRoutingError("Override не найден.", 404, "OVERRIDE_NOT_FOUND");
  }
  if (
    input.data.expectedVersion !== undefined &&
    existing.version !== input.data.expectedVersion
  ) {
    throw new ModelRoutingError(
      `Stale state: ожидалась версия ${input.data.expectedVersion}, текущая ${existing.version}.`,
      409,
      "STALE_VERSION",
    );
  }
  await prisma.$transaction(async (tx) => {
    await tx.modelAgentOverride.delete({ where: { id: existing.id } });
    await tx.modelRoutingHistory.create({
      data: {
        projectId: input.projectId,
        environment,
        entityType: "ModelAgentOverride",
        entityId: existing.id,
        role: existing.role,
        agentId: existing.agentId,
        action: "DELETE",
        beforeJson: json(safeAgentSnapshot(existing)),
        afterJson: null,
        reason: input.data.reason ?? "Override удалён пользователем.",
        entityVersion: existing.version + 1,
        createdBy: input.actor ?? "local-user",
      },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      action: "model_routing.agent.delete",
      entityType: "ModelAgentOverride",
      entityId: existing.id,
      summary: `Override агента ${existing.agentId} удалён; агент снова наследует роль.`,
      details: { before: safeAgentSnapshot(existing), environment },
      actor: input.actor ?? "local-user",
    });
  });
  return { deleted: true, agentId: input.agentId };
}

type ModelCreateInput = z.infer<typeof modelConfigurationSchema>;
type ModelUpdateInput = z.infer<typeof modelConfigurationUpdateSchema>;

export async function createModelConfiguration(input: {
  projectId: string;
  actor?: string;
  data: ModelCreateInput;
}) {
  const existing = await prisma.modelConfiguration.findUnique({
    where: { projectId_slot: { projectId: input.projectId, slot: input.data.slot } },
  });
  if (existing) {
    throw new ModelRoutingError(`Slot ${input.data.slot} уже занят.`, 409, "SLOT_EXISTS");
  }
  const created = await prisma.$transaction(async (tx) => {
    const model = await tx.modelConfiguration.create({
      data: {
        projectId: input.projectId,
        name: input.data.name,
        slot: input.data.slot,
        role: "WRITER",
        provider: input.data.provider,
        modelId: input.data.modelId ?? null,
        baseUrl: input.data.baseUrl ?? null,
        apiKeyEnv: input.data.apiKeyEnv ?? null,
        temperature: input.data.temperature,
        enabled: input.data.enabled,
        notes: input.data.notes ?? null,
        supportsReasoning: input.data.supportsReasoning ?? null,
        supportsTemperature: input.data.supportsTemperature ?? null,
        supportsStructuredOutput: input.data.supportsStructuredOutput ?? null,
      },
    });
    await tx.modelRoutingHistory.create({
      data: {
        projectId: input.projectId,
        environment: "GLOBAL",
        entityType: "ModelConfiguration",
        entityId: model.id,
        action: "CREATE",
        afterJson: json(sanitizeModelConfiguration(model)),
        reason: input.data.reason ?? null,
        entityVersion: 1,
        createdBy: input.actor ?? "local-user",
      },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      action: "model_configuration.create",
      entityType: "ModelConfiguration",
      entityId: model.id,
      summary: `Создана ModelConfiguration <${model.name}>.`,
      details: { after: sanitizeModelConfiguration(model) },
      actor: input.actor ?? "local-user",
    });
    return model;
  });
  return sanitizeModelConfiguration(created);
}

export async function updateModelConfiguration(input: {
  projectId: string;
  modelConfigurationId: string;
  actor?: string;
  data: ModelUpdateInput;
}) {
  const existing = await prisma.modelConfiguration.findFirst({
    where: { id: input.modelConfigurationId, projectId: input.projectId },
  });
  if (!existing) throw new ModelRoutingError("ModelConfiguration не найдена.", 404, "MODEL_NOT_FOUND");
  if (input.data.slot && input.data.slot !== existing.slot) {
    const slotOwner = await prisma.modelConfiguration.findUnique({
      where: { projectId_slot: { projectId: input.projectId, slot: input.data.slot } },
    });
    if (slotOwner) throw new ModelRoutingError(`Slot ${input.data.slot} уже занят.`, 409);
  }
  const before = sanitizeModelConfiguration(existing);
  const updated = await prisma.$transaction(async (tx) => {
    const model = await tx.modelConfiguration.update({
      where: { id: existing.id },
      data: {
        name: input.data.name,
        slot: input.data.slot,
        provider: input.data.provider,
        modelId: input.data.modelId,
        baseUrl: input.data.baseUrl,
        apiKeyEnv: input.data.apiKeyEnv,
        temperature: input.data.temperature,
        enabled: input.data.enabled,
        notes: input.data.notes,
        supportsReasoning: input.data.supportsReasoning,
        supportsTemperature: input.data.supportsTemperature,
        supportsStructuredOutput: input.data.supportsStructuredOutput,
      },
    });
    await tx.modelRoutingHistory.create({
      data: {
        projectId: input.projectId,
        environment: "GLOBAL",
        entityType: "ModelConfiguration",
        entityId: model.id,
        action: "UPDATE",
        beforeJson: json(before),
        afterJson: json(sanitizeModelConfiguration(model)),
        reason: input.data.reason ?? null,
        entityVersion: 1,
        createdBy: input.actor ?? "local-user",
      },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      action: "model_configuration.update",
      entityType: "ModelConfiguration",
      entityId: model.id,
      summary: `ModelConfiguration <${model.name}> обновлена.`,
      details: { before, after: sanitizeModelConfiguration(model) },
      actor: input.actor ?? "local-user",
    });
    return model;
  });
  return sanitizeModelConfiguration(updated);
}

export async function deleteModelConfiguration(input: {
  projectId: string;
  modelConfigurationId: string;
  actor?: string;
}) {
  const model = await prisma.modelConfiguration.findFirst({
    where: { id: input.modelConfigurationId, projectId: input.projectId },
  });
  if (!model) throw new ModelRoutingError("ModelConfiguration не найдена.", 404, "MODEL_NOT_FOUND");
  const [roleRefs, overrideRefs, variantRefs, criticRefs] = await Promise.all([
    prisma.modelRoleConfiguration.count({
      where: {
        projectId: input.projectId,
        OR: [
          { primaryModelConfigurationId: model.id },
          { fallbackModelConfigurationId: model.id },
          { budgetModelConfigurationId: model.id },
          { reviewerModelConfigurationId: model.id },
        ],
      },
    }),
    prisma.modelAgentOverride.count({
      where: {
        projectId: input.projectId,
        OR: [
          { modelConfigurationId: model.id },
          { reviewerModelConfigurationId: model.id },
        ],
      },
    }),
    prisma.writerArenaVariant.count({ where: { modelConfigurationId: model.id } }),
    prisma.benchmarkCriticResult.count({ where: { criticModelConfigurationId: model.id } }),
  ]);
  const usage = roleRefs + overrideRefs + variantRefs + criticRefs;
  if (usage > 0) {
    throw new ModelRoutingError(
      `Модель используется (${usage} ссылок: roles ${roleRefs}, overrides ${overrideRefs}, benchmark ${variantRefs + criticRefs}). Удаление запрещено.`,
      409,
      "MODEL_IN_USE",
    );
  }
  const before = sanitizeModelConfiguration(model);
  await prisma.$transaction(async (tx) => {
    await tx.modelConfiguration.delete({ where: { id: model.id } });
    await tx.modelRoutingHistory.create({
      data: {
        projectId: input.projectId,
        environment: "GLOBAL",
        entityType: "ModelConfiguration",
        entityId: model.id,
        action: "DELETE",
        beforeJson: json(before),
        afterJson: null,
        reason: "ModelConfiguration удалена.",
        entityVersion: 1,
        createdBy: input.actor ?? "local-user",
      },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      action: "model_configuration.delete",
      entityType: "ModelConfiguration",
      entityId: model.id,
      summary: `ModelConfiguration <${model.name}> удалена.`,
      details: { before },
      actor: input.actor ?? "local-user",
    });
  });
  return { deleted: true };
}

export async function cloneModelConfiguration(input: {
  projectId: string;
  modelConfigurationId: string;
  slot: string;
  name: string;
  actor?: string;
}) {
  const source = await prisma.modelConfiguration.findFirst({
    where: { id: input.modelConfigurationId, projectId: input.projectId },
  });
  if (!source) throw new ModelRoutingError("ModelConfiguration не найдена.", 404, "MODEL_NOT_FOUND");
  return createModelConfiguration({
    projectId: input.projectId,
    actor: input.actor,
    data: {
      name: input.name,
      slot: input.slot,
      provider: source.provider,
      modelId: source.modelId ?? undefined,
      baseUrl: source.baseUrl ?? undefined,
      apiKeyEnv: source.apiKeyEnv ?? undefined,
      temperature: source.temperature,
      enabled: false,
      notes: `Клон ${source.name}.`,
      supportsReasoning: source.supportsReasoning ?? undefined,
      supportsTemperature: source.supportsTemperature ?? undefined,
      supportsStructuredOutput: source.supportsStructuredOutput ?? undefined,
      reason: `Клонировано из ${source.name}.`,
    },
  });
}

export async function listHistory(input: {
  projectId: string;
  environment: string;
  role?: ModelRole;
  limit?: number;
}) {
  const environment = normalizeModelEnvironment(input.environment);
  return prisma.modelRoutingHistory.findMany({
    where: {
      projectId: input.projectId,
      environment: { in: [environment, "GLOBAL"] },
      ...(input.role ? { role: input.role } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: input.limit ?? 50,
  });
}

export async function rollbackHistoryVersion(input: {
  projectId: string;
  historyId: string;
  environment: string;
  confirmation?: string | null;
  reason?: string | null;
  actor?: string;
}) {
  const environment = normalizeModelEnvironment(input.environment);
  assertProductionConfirmation({
    projectId: input.projectId,
    environment,
    confirmation: input.confirmation,
  });
  const history = await prisma.modelRoutingHistory.findFirst({
    where: { id: input.historyId, projectId: input.projectId, environment },
  });
  if (!history) throw new ModelRoutingError("Версия истории не найдена.", 404, "HISTORY_NOT_FOUND");
  const before = parseJson<Record<string, unknown> | null>(history.beforeJson, null);
  if (!before) {
    throw new ModelRoutingError(
      "У этой версии нет previous state: rollback удалил бы сущность. Выберите другую версию.",
      422,
      "NO_PREVIOUS_STATE",
    );
  }
  if (history.entityType === "ModelRoleConfiguration") {
    const role = history.role as ModelRole | null;
    if (!role || !isModelRole(role)) {
      throw new ModelRoutingError("В истории не указана роль.", 422);
    }
    const result = await saveRoleConfiguration({
      projectId: input.projectId,
      role,
      actor: input.actor,
      data: {
        environment: environment as "TEST" | "STAGING" | "PRODUCTION",
        expectedVersion: undefined,
        expectedStatus: undefined,
        enabled: Boolean(before.enabled),
        primaryModelConfigurationId: (before.primaryModelConfigurationId as string | null) ?? undefined,
        fallbackModelConfigurationId: (before.fallbackModelConfigurationId as string | null) ?? undefined,
        budgetModelConfigurationId: (before.budgetModelConfigurationId as string | null) ?? undefined,
        reviewerModelConfigurationId: (before.reviewerModelConfigurationId as string | null) ?? undefined,
        fallbackEnabled: Boolean(before.fallbackEnabled),
        budgetFallbackEnabled: Boolean(before.budgetFallbackEnabled),
        requireDifferentReviewer: Boolean(before.requireDifferentReviewer),
        reasoningMode: String(before.reasoningMode ?? "STANDARD") as "OFF" | "MINIMAL" | "STANDARD" | "HIGH",
        temperature: typeof before.temperature === "number" ? before.temperature : undefined,
        topP: typeof before.topP === "number" ? before.topP : undefined,
        maxOutputTokens: typeof before.maxOutputTokens === "number" ? before.maxOutputTokens : undefined,
        timeoutSeconds: Number(before.timeoutSeconds ?? 120),
        maxRetries: Number(before.maxRetries ?? 0),
        concurrency: Number(before.concurrency ?? 1),
        monthlyCallLimit: typeof before.monthlyCallLimit === "number" ? before.monthlyCallLimit : undefined,
        monthlyTokenLimit: typeof before.monthlyTokenLimit === "number" ? before.monthlyTokenLimit : undefined,
        monthlyCostLimit: typeof before.monthlyCostLimit === "number" ? before.monthlyCostLimit : undefined,
        batchSize: typeof before.batchSize === "number" ? before.batchSize : undefined,
        minimumEvidence: typeof before.minimumEvidence === "number" ? before.minimumEvidence : undefined,
        autoAnalysisEnabled: Boolean(before.autoAnalysisEnabled),
        humanApprovalRequired: before.humanApprovalRequired === undefined ? true : Boolean(before.humanApprovalRequired),
        minimumCallsForAnalysis: typeof before.minimumCallsForAnalysis === "number" ? before.minimumCallsForAnalysis : undefined,
        minimumTokensForAnalysis: typeof before.minimumTokensForAnalysis === "number" ? before.minimumTokensForAnalysis : undefined,
        qualityTolerance: typeof before.qualityTolerance === "number" ? before.qualityTolerance : undefined,
        optimizationEnvironment: typeof before.optimizationEnvironment === "string" ? before.optimizationEnvironment : undefined,
        excludedTaskTypes: typeof before.excludedTaskTypes === "string" ? before.excludedTaskTypes : undefined,
        notes: typeof before.notes === "string" ? before.notes : undefined,
        reason: input.reason ?? `Rollback версии ${history.id}.`,
        confirmation: input.confirmation ?? undefined,
      },
    });
    const after = safeRoleSnapshot(result.config);
    await prisma.$transaction(async (tx) => {
      await tx.modelRoutingHistory.create({
        data: {
          projectId: input.projectId,
          environment,
          entityType: "ModelRoleConfiguration",
          entityId: result.config.id,
          role,
          action: "ROLLBACK",
          beforeJson: json(before),
          afterJson: json(after),
          reason: input.reason ?? `Rollback к версии ${history.id}.`,
          entityVersion: result.config.version,
          createdBy: input.actor ?? "local-user",
        },
      });
      await recordAudit(tx, {
        projectId: input.projectId,
        action: "model_routing.rollback",
        entityType: "ModelRoleConfiguration",
        entityId: result.config.id,
        summary: `Rollback роли ${role} (${environment}) к версии ${history.id}.`,
        details: { historyId: history.id, before, after },
        actor: input.actor ?? "local-user",
      });
    });
    return { entityType: history.entityType, entityId: result.config.id, version: result.config.version };
  }
  if (history.entityType === "ModelAgentOverride") {
    const agentId = history.agentId;
    const role = history.role;
    if (!agentId || !role || !isModelRole(role)) {
      throw new ModelRoutingError("В истории override не хватает agentId или role.", 422);
    }
    const saved = await saveAgentOverride({
      projectId: input.projectId,
      agentId,
      actor: input.actor,
      data: {
        environment: environment as "TEST" | "STAGING" | "PRODUCTION",
        role,
        modelConfigurationId: (before.modelConfigurationId as string | null) ?? undefined,
        reviewerModelConfigurationId:
          (before.reviewerModelConfigurationId as string | null) ?? undefined,
        enabled: Boolean(before.enabled),
        reason: input.reason ?? `Rollback версии ${history.id}.`,
        expectedVersion: undefined,
        confirmation: input.confirmation ?? undefined,
      },
    });
    await prisma.modelRoutingHistory.create({
      data: {
        projectId: input.projectId,
        environment,
        entityType: "ModelAgentOverride",
        entityId: saved.id,
        role,
        agentId,
        action: "ROLLBACK",
        beforeJson: json(before),
        afterJson: json(safeAgentSnapshot(saved)),
        reason: input.reason ?? `Rollback к версии ${history.id}.`,
        entityVersion: saved.version,
        createdBy: input.actor ?? "local-user",
      },
    });
    return { entityType: history.entityType, entityId: saved.id, version: saved.version };
  }
  throw new ModelRoutingError(
    `Rollback для ${history.entityType} не поддерживается через эту версию.`,
    422,
    "ROLLBACK_UNSUPPORTED",
  );
}

export async function getUsageSummary(input: {
  projectId: string;
  environment: string;
  days?: number;
}) {
  const environment = normalizeModelEnvironment(input.environment);
  const days = input.days ?? 30;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const events = await prisma.modelUsageEvent.findMany({
    where: { projectId: input.projectId, environment, createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    take: 5_000,
  });
  const byRole = new Map<
    string,
    {
      role: string;
      calls: number;
      errors: number;
      inputTokens: number;
      outputTokens: number;
      costUsd: number;
      latencySum: number;
      latencyCount: number;
      lastAt: string | null;
      lastActualResponseModel: string | null;
      lastStatus: string | null;
      fallbackCount: number;
      mismatchCount: number;
    }
  >();
  for (const event of events) {
    const key = event.role ?? "UNASSIGNED";
    const row =
      byRole.get(key) ??
      {
        role: key,
        calls: 0,
        errors: 0,
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        latencySum: 0,
        latencyCount: 0,
        lastAt: null,
        lastActualResponseModel: null,
        lastStatus: null,
        fallbackCount: 0,
        mismatchCount: 0,
      };
    row.calls += 1;
    if (event.status === "FAIL" || event.status === "ERROR") row.errors += 1;
    row.inputTokens += event.inputTokens ?? 0;
    row.outputTokens += event.outputTokens ?? 0;
    row.costUsd += event.costUsd ?? 0;
    if (event.latencyMs !== null && event.latencyMs !== undefined) {
      row.latencySum += event.latencyMs;
      row.latencyCount += 1;
    }
    if (!row.lastAt || event.createdAt.toISOString() > row.lastAt) {
      row.lastAt = event.createdAt.toISOString();
      row.lastActualResponseModel = event.actualResponseModel;
      row.lastStatus = event.status;
    }
    if (event.fallbackReason) row.fallbackCount += 1;
    if (
      event.requestedModelId &&
      event.actualResponseModel &&
      event.requestedModelId !== event.actualResponseModel
    ) {
      row.mismatchCount += 1;
    }
    byRole.set(key, row);
  }
  return {
    days,
    since: since.toISOString(),
    roles: [...byRole.values()].map((row) => ({
      ...row,
      averageLatencyMs: row.latencyCount ? Math.round(row.latencySum / row.latencyCount) : null,
      costUsd: Number(row.costUsd.toFixed(6)),
    })),
  };
}

export async function getRoleOverview(projectId: string, environment: string) {
  const env = normalizeModelEnvironment(environment);
  const [configs, models, usage, diagnostics] = await Promise.all([
    prisma.modelRoleConfiguration.findMany({
      where: { projectId, environment: env, role: { in: [...MODEL_ROLES] } },
    }),
    prisma.modelConfiguration.findMany({ where: { projectId } }),
    getUsageSummary({ projectId, environment: env, days: 30 }),
    prisma.modelDiagnosticRun.findMany({
      where: { projectId, environment: env },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);
  const modelMap = new Map(models.map((model) => [model.id, model]));
  const latest = new Map<string, (typeof diagnostics)[number]>();
  for (const row of diagnostics) {
    if (row.modelConfigurationId && !latest.has(row.modelConfigurationId)) {
      latest.set(row.modelConfigurationId, row);
    }
  }
  return MODEL_ROLES.map((role) => {
    const config = configs.find((row) => row.role === role);
    const virtual: ModelRoleConfiguration =
      config ?? {
        id: `virtual-${env}-${role}`,
        projectId,
        environment: env,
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
    const primary = virtual.primaryModelConfigurationId
      ? modelMap.get(virtual.primaryModelConfigurationId) ?? null
      : null;
    const latestDiagnostic = primary ? latest.get(primary.id) ?? null : null;
    const status = isModelRole(role)
      ? roleStatusFromDiagnostics({ role, config: config ?? null, models: modelMap, latestDiagnostic })
      : "NOT_CONFIGURED";
    return {
      role,
      config: virtual,
      isPersisted: Boolean(config),
      status,
      primary: primary ? sanitizeModelConfiguration(primary) : null,
      fallback: virtual.fallbackModelConfigurationId
        ? modelMap.get(virtual.fallbackModelConfigurationId)
          ? sanitizeModelConfiguration(ModelConfigurationMapGet(modelMap, virtual.fallbackModelConfigurationId))
          : null
        : null,
      budget: virtual.budgetModelConfigurationId
        ? modelMap.get(virtual.budgetModelConfigurationId)
          ? sanitizeModelConfiguration(ModelConfigurationMapGet(modelMap, virtual.budgetModelConfigurationId))
          : null
        : null,
      reviewer: virtual.reviewerModelConfigurationId
        ? modelMap.get(virtual.reviewerModelConfigurationId)
          ? sanitizeModelConfiguration(ModelConfigurationMapGet(modelMap, virtual.reviewerModelConfigurationId))
          : null
        : null,
      latestDiagnostic,
      usage: usage.roles.find((row) => row.role === role) ?? null,
      evidence: null,
    };
  });
}

function ModelConfigurationMapGet(
  map: Map<string, ModelConfiguration>,
  id: string | null,
): ModelConfiguration {
  const model = id ? map.get(id) : null;
  if (!model) throw new ModelRoutingError("Модель не найдена.", 404, "MODEL_NOT_FOUND");
  return model;
}

export async function snapshotRoutingForJob(input: {
  projectId: string;
  environment: string;
  agentId?: string | null;
  taskType?: string | null;
  mode?: "FAST" | "BALANCED" | "QUALITY";
  type: string;
  title: string;
  payload?: unknown;
  relatedType?: string | null;
  relatedId?: string | null;
  testRunId?: string | null;
}) {
  const routing = await resolveEffectiveRouting({
    projectId: input.projectId,
    environment: input.environment,
    agentId: input.agentId,
    taskType: input.taskType,
    mode: input.mode,
  });
  const preference = await preferenceContextForJob({
    projectId: input.projectId,
    environment: input.environment,
    agentId: input.agentId,
    taskType: input.taskType,
  }).catch(() => null);
  const contextPackage = input.taskType
    ? await getApprovedContextPackage({
        projectId: input.projectId,
        environment: input.environment,
        taskType: input.taskType,
        agentId: input.agentId,
        modelRole: routing.role,
      }).catch(() => null)
    : null;
  const snapshot = {
    capturedAt: new Date().toISOString(),
    role: routing.role,
    agentId: routing.agentId,
    taskType: routing.taskType,
    mode: routing.mode,
    environment: routing.environment,
    source: routing.source,
    requestedModel: {
      configurationId: routing.effectiveModelConfigurationId,
      providerModelId: routing.effectiveProviderModelId,
      name: routing.effectiveModelName,
    },
    reviewer: {
      configurationId: routing.reviewerModelConfigurationId,
      name: routing.reviewerModelName,
    },
    fallbackChain: routing.fallbackChain,
    parameters: routing.parameters,
    limits: routing.limits,
    roleVersion: routing.roleConfig?.version ?? 0,
    waitingFor: routing.waitingFor,
    preferenceProfileVersion: preference?.preferenceProfileVersion ?? null,
    preferenceContextHash: preference?.preferenceContextHash ?? null,
    preferenceRules: preference?.context.rulesUsed ?? [],
    contextPackageId: contextPackage?.id ?? null,
    contextPackageVersion: contextPackage?.version ?? null,
  };
  const job = await prisma.job.create({
    data: {
      projectId: input.projectId,
      type: input.type,
      status: "queued",
      title: input.title,
      payload: input.payload === undefined ? null : json(input.payload),
      requestedModelId: routing.effectiveProviderModelId,
      routingSnapshotJson: json(snapshot),
      preferenceProfileVersion: preference?.preferenceProfileVersion ?? null,
      preferenceContextHash: preference?.preferenceContextHash ?? null,
      preferenceContextJson: preference?.preferenceContextJson ?? null,
      contextPackageId: contextPackage?.id ?? null,
      contextPackageVersion: contextPackage?.version ?? null,
      relatedType: input.relatedType ?? null,
      relatedId: input.relatedId ?? null,
      testRunId: input.testRunId ?? null,
    },
  });
  return { job, routing, snapshot, preference: preference?.context ?? null };
}

export async function recordJobModelAttempt(input: {
  projectId: string;
  jobId: string;
  requestedModelId: string | null;
  actualResponseModel: string | null;
  fallbackReason?: string | null;
  attempt: number;
  status: "PASS" | "WARN" | "FAIL" | "UNKNOWN";
}) {
  const mismatch = Boolean(
    input.requestedModelId &&
      input.actualResponseModel &&
      input.requestedModelId !== input.actualResponseModel,
  );
  await prisma.$transaction(async (tx) => {
    await tx.job.update({
      where: { id: input.jobId },
      data: {
        requestedModelId: input.requestedModelId,
        actualResponseModel: input.actualResponseModel,
        fallbackReason: input.fallbackReason ?? null,
        modelAttempt: input.attempt,
        ...(mismatch
          ? {
              error: `MODEL_MISMATCH: requested ${input.requestedModelId}, actual ${input.actualResponseModel}`,
              waitingFor: "MODEL_MISMATCH",
            }
          : {}),
      },
    });
    await tx.jobLog.create({
      data: {
        jobId: input.jobId,
        level: mismatch ? "warn" : input.status === "FAIL" ? "error" : "info",
        message: mismatch
          ? `MODEL_MISMATCH: requested ${input.requestedModelId}, actual ${input.actualResponseModel}`
          : `Model call attempt ${input.attempt}: ${input.status}`,
        data: json({
          requestedModelId: input.requestedModelId,
          actualResponseModel: input.actualResponseModel,
          fallbackReason: input.fallbackReason ?? null,
          attempt: input.attempt,
        }),
      },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      action: "job.model_attempt",
      entityType: "Job",
      entityId: input.jobId,
      summary: mismatch
        ? "MODEL_MISMATCH при вызове модели."
        : `Попытка вызова модели ${input.attempt}: ${input.status}.`,
      details: input,
    });
  });
  return { mismatch };
}
