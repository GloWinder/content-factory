import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ModelRoutingRule } from "@prisma/client";
import { prisma } from "@/lib/db";

export const ROUTING_TASK_TYPES = [
  "TOPIC_DISCOVERY",
  "ARTICLE_WRITING",
  "CONTENT_CRITIC",
  "HUMAN_EDITING",
  "FACT_CHECK",
  "SEO_REVIEW",
  "COMPETITOR_ANALYSIS",
  "CONTENT_BRIEF",
] as const;

export const ROUTING_TASK_LABELS: Record<string, string> = {
  TOPIC_DISCOVERY: "Topic Discovery",
  ARTICLE_WRITING: "Article Writing",
  CONTENT_CRITIC: "Content Critic",
  HUMAN_EDITING: "Human Editing",
  FACT_CHECK: "Fact Check",
  SEO_REVIEW: "SEO Review",
  COMPETITOR_ANALYSIS: "Competitor Analysis",
  CONTENT_BRIEF: "Content Brief",
};

const TOPIC_DISCOVERY_ROUTING = {
  taskType: "TOPIC_DISCOVERY",
  primarySlot: "writer-qwen4-max",
  fallbackSlot: "writer-gpt-6-luna",
  budgetFallbackSlot: "writer-deepseek-flash",
  challengerSlot: "writer-kimi-k3-1-pro",
  status: "ACTIVE_USER_APPROVED",
  evidenceUrl: "docs/topic-discovery/smoke-test-result.md",
  rationale:
    "Qwen4 Max и Kimi K3.1 Pro получили по 38/40. Пользователь выбрал Qwen4 Max лучшим: лучше использовала evidence, частотность, конкурентные пробелы и границы между темами. list_cost Qwen4 Max существенно ниже, чем у Kimi K3.1 Pro. GPT-6 Luna — наиболее осторожная по выдумкам. DeepSeek Flash — наиболее поверхностный.",
} as const;

async function readSmokeEvidence() {
  try {
    const raw = await readFile(
      path.join(process.cwd(), "docs", "topic-discovery", "smoke-test-result.json"),
      "utf8",
    );
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function modelBySlot(projectId: string, slot: string) {
  return prisma.modelConfiguration.findUnique({
    where: { projectId_slot: { projectId, slot } },
  });
}

export async function getModelRoutingRule(projectId: string, taskType: string) {
  return prisma.modelRoutingRule.findUnique({
    where: { projectId_taskType: { projectId, taskType } },
  });
}

export async function listModelRoutingRules(projectId: string) {
  return prisma.modelRoutingRule.findMany({
    where: { projectId },
    orderBy: { taskType: "asc" },
  });
}

export async function ensureTopicDiscoveryRouting(projectId: string) {
  const [primary, fallback, budgetFallback, challenger, evidence] = await Promise.all([
    modelBySlot(projectId, TOPIC_DISCOVERY_ROUTING.primarySlot),
    modelBySlot(projectId, TOPIC_DISCOVERY_ROUTING.fallbackSlot),
    modelBySlot(projectId, TOPIC_DISCOVERY_ROUTING.budgetFallbackSlot),
    modelBySlot(projectId, TOPIC_DISCOVERY_ROUTING.challengerSlot),
    readSmokeEvidence(),
  ]);
  if (!primary || !fallback || !budgetFallback || !challenger) {
    throw new Error("Не все ModelConfiguration для TOPIC_DISCOVERY найдены.");
  }
  const existing = await prisma.modelRoutingRule.findUnique({
    where: { projectId_taskType: { projectId, taskType: "TOPIC_DISCOVERY" } },
  });
  if (
    existing &&
    existing.status === TOPIC_DISCOVERY_ROUTING.status &&
    existing.primaryModelId === primary.id &&
    existing.fallbackModelId === fallback.id &&
    existing.budgetFallbackModelId === budgetFallback.id &&
    existing.challengerModelId === challenger.id
  ) {
    return existing as ModelRoutingRule;
  }
  const humanEvaluation =
    (evidence?.scores as Record<string, unknown> | undefined) ?? null;
  const evidenceJson = {
    testId: evidence?.testId ?? "topic-smoke-2026-11-21T08-48-28-551Z",
    packageHash: evidence?.packageHash ?? null,
    reveal: evidence?.reveal ?? null,
    scores: humanEvaluation,
    ranking: evidence?.ranking ?? ["A", "D", "C", "B"],
    best: evidence?.best ?? "A",
    metrics: evidence?.metrics ?? null,
    artifacts: {
      package: "docs/topic-discovery/input-package.json",
      blindMarkdown: "docs/topic-discovery/smoke-test-blind.md",
      blindJson: "docs/topic-discovery/smoke-test-blind.json",
      resultMarkdown: "docs/topic-discovery/smoke-test-result.md",
      resultJson: "docs/topic-discovery/smoke-test-result.json",
    },
    selectedModels: {
      primary: primary.name,
      fallback: fallback.name,
      budgetFallback: budgetFallback.name,
      challenger: challenger.name,
    },
  };
  const humanEvaluationJson = {
    scores: humanEvaluation,
    ranking: evidence?.ranking ?? ["A", "D", "C", "B"],
    best: evidence?.best ?? "A",
    comment: evidence?.comment ?? null,
  };
  const rule = await prisma.modelRoutingRule.upsert({
    where: {
      projectId_taskType: { projectId, taskType: "TOPIC_DISCOVERY" },
    },
    create: {
      projectId,
      taskType: "TOPIC_DISCOVERY",
      primaryModelId: primary.id,
      primaryModelName: primary.name,
      fallbackModelId: fallback.id,
      fallbackModelName: fallback.name,
      budgetFallbackModelId: budgetFallback.id,
      budgetFallbackModelName: budgetFallback.name,
      challengerModelId: challenger.id,
      challengerModelName: challenger.name,
      status: TOPIC_DISCOVERY_ROUTING.status,
      evidenceUrl: TOPIC_DISCOVERY_ROUTING.evidenceUrl,
      evidenceJson: JSON.stringify(evidenceJson),
      humanEvaluationJson: JSON.stringify(humanEvaluationJson),
      rationale: TOPIC_DISCOVERY_ROUTING.rationale,
      approvedBy: "local-user",
      approvedAt: new Date(),
    },
    update: {
      primaryModelId: primary.id,
      primaryModelName: primary.name,
      fallbackModelId: fallback.id,
      fallbackModelName: fallback.name,
      budgetFallbackModelId: budgetFallback.id,
      budgetFallbackModelName: budgetFallback.name,
      challengerModelId: challenger.id,
      challengerModelName: challenger.name,
      status: TOPIC_DISCOVERY_ROUTING.status,
      evidenceUrl: TOPIC_DISCOVERY_ROUTING.evidenceUrl,
      evidenceJson: JSON.stringify(evidenceJson),
      humanEvaluationJson: JSON.stringify(humanEvaluationJson),
      rationale: TOPIC_DISCOVERY_ROUTING.rationale,
      approvedBy: "local-user",
      approvedAt: new Date(),
    },
  });
  return rule as ModelRoutingRule;
}

export function parseRoutingEvidence(rule: ModelRoutingRule | null) {
  if (!rule) return null;
  const parse = (raw: string | null) => {
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return null;
    }
  };
  return {
    evidence: parse(rule.evidenceJson),
    humanEvaluation: parse(rule.humanEvaluationJson),
  };
}
