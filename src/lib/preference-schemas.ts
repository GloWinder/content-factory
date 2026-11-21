import { z } from "zod";
import { MODEL_ENVIRONMENTS } from "@/lib/model-routing-types";
import {
  PREFERENCE_EVENT_TYPES,
  PREFERENCE_EXAMPLE_STATUSES,
  PREFERENCE_HYPOTHESIS_STATUSES,
  PREFERENCE_REASONS,
  PREFERENCE_SOURCES,
} from "@/lib/preference-types";

const optionalText = (max = 5_000) =>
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

const jsonRecord = z.record(z.string(), z.unknown());

const optionalReason = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.enum(PREFERENCE_REASONS).optional(),
);

export const preferenceEventCreateSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS).default("TEST"),
  eventType: z.enum(PREFERENCE_EVENT_TYPES),
  entityType: z.string().trim().min(1).max(120),
  entityId: optionalId,
  entityVersionId: optionalId,
  comparisonGroupId: optionalId,
  selectedCandidateId: optionalId,
  rejectedCandidateIds: z.array(z.string().min(1)).max(50).default([]),
  modelConfigurationId: optionalId,
  agentId: optionalText(200),
  modelRole: optionalText(80),
  taskType: optionalText(120),
  reason: optionalReason,
  reasonText: optionalText(2_000),
  structuredReason: jsonRecord.optional(),
  source: z.enum(PREFERENCE_SOURCES).default("EXPLICIT_USER"),
  confidence: z.coerce.number().min(0).max(1).default(1),
  metadata: jsonRecord.optional(),
  articleId: optionalId,
  articleVersionId: optionalId,
  exampleStatus: z.enum(PREFERENCE_EXAMPLE_STATUSES).optional(),
  editorComment: optionalText(2_000),
  weight: optionalNumber(0, 5),
  temporary: z.coerce.boolean().optional(),
  dedupeKey: optionalText(300),
});

export const preferenceEventUpdateSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS).default("TEST"),
  expectedVersion: z.coerce.number().int().min(1).optional(),
  reason: optionalReason,
  reasonText: optionalText(2_000),
  correctedReason: optionalText(2_000),
  structuredReason: jsonRecord.optional(),
  learningExcluded: z.coerce.boolean().optional(),
  weight: optionalNumber(0, 5),
  temporary: z.coerce.boolean().optional(),
  exampleStatus: z.enum(PREFERENCE_EXAMPLE_STATUSES).optional(),
  editorComment: optionalText(2_000),
});

export const preferenceAnalyzeSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS).default("TEST"),
  force: z.coerce.boolean().default(false),
});

export const preferenceHypothesisUpdateSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS).default("TEST"),
  expectedVersion: z.coerce.number().int().min(1).optional(),
  status: z.enum(PREFERENCE_HYPOTHESIS_STATUSES).optional(),
  note: optionalText(2_000),
  reviewedBy: optionalText(200),
});

export const preferenceProfileApproveSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS),
  expectedStatus: optionalText(40),
  expectedVersion: z.coerce.number().int().min(1).optional(),
  confirmation: optionalText(200),
});

export const preferenceProfileRejectSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS),
  reason: optionalText(2_000),
});

export const preferenceContextQuerySchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS).default("TEST"),
  agentId: optionalText(200),
  taskType: optionalText(120),
  articleType: optionalText(120),
  audience: optionalText(300),
  intent: optionalText(120),
  maxChars: z.coerce.number().int().min(400).max(12_000).optional(),
});

export const preferenceEffectivenessSchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS).default("TEST"),
  profileId: z.string().trim().min(1),
  taskType: z.string().trim().min(1).max(120),
  agentId: optionalText(200),
  withoutProfileJson: jsonRecord.optional(),
  withProfileJson: jsonRecord.optional(),
  blindEvaluationJson: jsonRecord.optional(),
  notes: optionalText(5_000),
});

export const preferenceHistoryQuerySchema = z.object({
  environment: z.enum(MODEL_ENVIRONMENTS).default("TEST"),
  limit: z.coerce.number().int().min(1).max(300).default(100),
});
