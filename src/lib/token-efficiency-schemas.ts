import { z } from "zod";
import { MODEL_ENVIRONMENTS } from "@/lib/model-routing-types";
import {
  BUDGET_ACTIONS,
  BUDGET_LIMIT_TYPES,
  BUDGET_PERIOD_TYPES,
  BUDGET_SCOPE_TYPES,
  CONTEXT_ITEM_TYPES,
  TOKEN_RECOMMENDATION_STATUSES,
} from "@/lib/token-efficiency-types";

const optionalText = (max = 5_000) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().max(max).optional(),
  );

const optionalNumber = (min: number, max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.coerce.number().min(min).max(max).optional(),
  );

const jsonRecord = z.record(z.string(), z.unknown());

export const tokenAnalyzeSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS).default("TEST"),
  periodDays: z.coerce.number().int().min(1).max(365).default(30),
});

export const tokenRecommendationStatusSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS),
  expectedStatus: optionalText(40),
  expectedVersion: z.coerce.number().int().min(1).optional(),
  status: z.enum(TOKEN_RECOMMENDATION_STATUSES),
  confirmation: optionalText(200),
});

export const tokenExperimentCreateSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS).default("TEST"),
  recommendationId: z.string().trim().min(1),
  factorChanged: z.string().trim().min(1).max(200),
  baseline: jsonRecord.optional(),
  optimized: jsonRecord.optional(),
  metrics: jsonRecord.optional(),
  sampleSize: z.coerce.number().int().min(0).default(0),
  notes: optionalText(5_000),
});

export const tokenExperimentEvaluateSchema = z.object({
  metrics: jsonRecord,
});

export const tokenBudgetSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS).default("TEST"),
  scopeType: z.enum(BUDGET_SCOPE_TYPES),
  scopeValue: optionalText(200),
  periodType: z.enum(BUDGET_PERIOD_TYPES),
  limitType: z.enum(BUDGET_LIMIT_TYPES),
  limitValue: z.coerce.number().min(0),
  warningThreshold: z.coerce.number().min(0).max(1).default(0.8),
  action: z.enum(BUDGET_ACTIONS),
  enabled: z.coerce.boolean().default(true),
  expectedVersion: z.coerce.number().int().min(1).optional(),
});

export const contextPackageItemSchema = z.object({
  type: z.enum(CONTEXT_ITEM_TYPES),
  sourceEntityId: optionalText(300),
  tokenEstimate: optionalNumber(0, 10_000_000),
  reason: optionalText(1_000),
});

export const contextPackageCreateSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS).default("TEST"),
  taskType: z.string().trim().min(1).max(120),
  agentId: optionalText(200),
  modelRole: optionalText(80),
  staticPrefix: z.string().trim().min(1),
  dynamicContext: z.string().default(""),
  requiredItems: z.array(contextPackageItemSchema).min(1),
  optionalItems: z.array(contextPackageItemSchema).default([]),
  tokenBudget: optionalNumber(1, 10_000_000),
  outputBudget: optionalNumber(1, 10_000_000),
  qualityPolicy: jsonRecord.optional(),
  cachePolicy: jsonRecord.optional(),
  status: z.enum(["DRAFT", "PROPOSED"]).default("PROPOSED"),
});

export const contextPackageApproveSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS),
  expectedStatus: optionalText(40),
  expectedVersion: z.coerce.number().int().min(1).optional(),
  confirmation: optionalText(200),
});

export const contextPackageRollbackSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS),
  confirmation: optionalText(200),
  reason: optionalText(2_000),
});
