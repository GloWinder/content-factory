import { z } from "zod";
import { MODEL_ENVIRONMENTS, MODEL_ROLES } from "@/lib/model-routing-types";

const optionalText = (max = 10_000) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().max(max).optional(),
  );

const optionalId = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().min(1).optional(),
);

const optionalNumber = (min: number, max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.coerce.number().min(min).max(max).optional(),
  );

const optionalInt = (min: number, max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.coerce.number().int().min(min).max(max).optional(),
  );

const bool = (defaultValue = false) =>
  z.preprocess((value) => {
    if (value === undefined) return defaultValue;
    if (typeof value === "boolean") return value;
    if (value === "true" || value === "on" || value === "1") return true;
    if (value === "false" || value === "off" || value === "0") return false;
    return value;
  }, z.boolean());

export const modelRoleUpdateSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS).default("TEST"),
  expectedVersion: z.coerce.number().int().min(0).optional(),
  expectedStatus: optionalText(40),
  enabled: bool(false),
  primaryModelConfigurationId: optionalId,
  fallbackModelConfigurationId: optionalId,
  budgetModelConfigurationId: optionalId,
  reviewerModelConfigurationId: optionalId,
  fallbackEnabled: bool(true),
  budgetFallbackEnabled: bool(false),
  requireDifferentReviewer: bool(false),
  reasoningMode: z.enum(["OFF", "MINIMAL", "STANDARD", "HIGH"]).default("STANDARD"),
  temperature: optionalNumber(0, 2),
  topP: optionalNumber(0, 1),
  maxOutputTokens: optionalInt(1, 1_000_000),
  timeoutSeconds: z.coerce.number().int().min(1).max(3_600).default(120),
  maxRetries: z.coerce.number().int().min(0).max(10).default(0),
  concurrency: z.coerce.number().int().min(1).max(50).default(1),
  monthlyCallLimit: optionalInt(0, 100_000_000),
  monthlyTokenLimit: optionalInt(0, 10_000_000_000),
  monthlyCostLimit: optionalNumber(0, 10_000_000),
  batchSize: optionalInt(1, 500),
  minimumEvidence: optionalInt(1, 1_000),
  autoAnalysisEnabled: bool(false),
  humanApprovalRequired: bool(true),
  minimumCallsForAnalysis: optionalInt(1, 100_000),
  minimumTokensForAnalysis: optionalInt(1, 1_000_000_000),
  qualityTolerance: optionalNumber(0, 1),
  optimizationEnvironment: optionalText(40),
  excludedTaskTypes: optionalText(5_000),
  notes: optionalText(5_000),
  reason: optionalText(2_000),
  confirmation: optionalText(200),
});

export const modelAgentUpdateSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS).default("TEST"),
  role: z.enum(MODEL_ROLES),
  modelConfigurationId: optionalId,
  reviewerModelConfigurationId: optionalId,
  enabled: bool(true),
  reason: optionalText(2_000),
  expectedVersion: z.coerce.number().int().min(0).optional(),
  confirmation: optionalText(200),
});

export const modelAgentDeleteSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS).default("TEST"),
  expectedVersion: z.coerce.number().int().min(0).optional(),
  reason: optionalText(2_000),
  confirmation: optionalText(200),
});

export const modelConfigurationSchema = z.object({
  name: z.string().trim().min(1, "Укажите имя модели.").max(160),
  slot: z
    .string()
    .trim()
    .min(1, "Укажите slot.")
    .max(120)
    .regex(/^[a-z0-9][a-z0-9-]*$/, "Slot: строчные латинские буквы, цифры и дефис."),
  provider: z.string().trim().min(1).max(80).default("none"),
  modelId: optionalText(200),
  baseUrl: optionalText(500),
  apiKeyEnv: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z
      .string()
      .trim()
      .regex(/^[A-Z][A-Z0-9_]*$/, "apiKeyEnv — только имя переменной окружения.")
      .max(120)
      .optional(),
  ),
  temperature: z.coerce.number().min(0).max(2).default(0.7),
  enabled: bool(true),
  notes: optionalText(5_000),
  supportsReasoning: z.preprocess(
    (value) => (value === "" || value === undefined ? undefined : value),
    bool(false).optional(),
  ),
  supportsTemperature: z.preprocess(
    (value) => (value === "" || value === undefined ? undefined : value),
    bool(true).optional(),
  ),
  supportsStructuredOutput: z.preprocess(
    (value) => (value === "" || value === undefined ? undefined : value),
    bool(true).optional(),
  ),
  reason: optionalText(2_000),
});

export const modelConfigurationUpdateSchema = modelConfigurationSchema.partial().extend({
  reason: optionalText(2_000),
});

export const diagnosticsRequestSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS).default("TEST"),
  role: z.enum(MODEL_ROLES).optional(),
  modelConfigurationIds: z.array(z.string().min(1)).max(20).optional(),
  timeoutSeconds: z.coerce.number().int().min(1).max(120).optional(),
});

export const routingPreviewSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS).default("TEST"),
  agentId: optionalText(200),
  taskType: optionalText(120),
  mode: z.enum(["FAST", "BALANCED", "QUALITY"]).default("BALANCED"),
  markPrimaryUnavailable: bool(false),
});

export const historyRollbackSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS),
  confirmation: optionalText(200),
  reason: optionalText(2_000),
});

export const historyQuerySchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS).default("TEST"),
  role: z.enum(MODEL_ROLES).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
