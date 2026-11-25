import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { estimateTokensFromText, periodStart } from "@/lib/token-efficiency-types";
import { evaluateTokenBudgets } from "@/lib/token-efficiency-service";
import { isModelBackedOptInEnabled } from "@/lib/model-backed/generation-config";

export type BudgetDecisionStatus = "ALLOW" | "BLOCK" | "BLOCKED_BY_BUDGET_CONFIGURATION" | "DUPLICATE_OPERATION";

export type BudgetAssessment = {
  status: BudgetDecisionStatus;
  blockers: string[];
  notes: string[];
  estimatedInputTokens: number;
  requestedOutputTokens: number;
  estimateStatus: "ESTIMATED";
  pendingCalls: number;
  pendingInputTokens: number;
  pendingOutputTokens: number;
  maxProviderCalls: number;
  monthlyCallsUsed: number;
  monthlyTokensUsed: number;
  evaluation: Awaited<ReturnType<typeof evaluateTokenBudgets>>;
};

type AssessInput = {
  projectId: string;
  environment: string;
  role: string;
  taskType: string;
  modelConfigurationId: string | null;
  system: string;
  user: string;
  roleLimits: {
    maxOutputTokens: number | null;
    monthlyCallLimit: number | null;
    monthlyTokenLimit: number | null;
    timeoutSeconds: number;
    maxRetries: number;
    concurrency: number;
  };
  client?: Prisma.TransactionClient;
};

const STALE_AFTER_MS = 10 * 60 * 1000;

function estimateInputTokens(system: string, user: string) {
  const raw = estimateTokensFromText(`${system}\n${user}`);
  return Math.ceil(raw * 1.25) + 128;
}

function hasHardBlockBudget(evaluation: Awaited<ReturnType<typeof evaluateTokenBudgets>>) {
  return evaluation.budgets.some((budget) => budget.action === "BLOCK");
}

async function buildAssessment(input: AssessInput, client: Prisma.TransactionClient | undefined): Promise<BudgetAssessment> {
  const db = client ?? prisma;
  const estimatedInputTokens = estimateInputTokens(input.system, input.user);
  const requestedOutputTokens = input.roleLimits.maxOutputTokens ?? 1200;
  const pendingReservations = await db.modelGenerationReservation.findMany({
    where: {
      projectId: input.projectId,
      environment: input.environment,
      status: { in: ["ACTIVE", "STALE"] },
    },
    select: { estimatedInputTokens: true, requestedOutputTokens: true },
  });
  // Текущий вызов тоже является ожидающим расходом: evaluateTokenBudgets
  // добавляет estimatedTokens отдельно, но не добавляет +1 CALL_COUNT и output cap.
  const pendingCalls = pendingReservations.length + 1;
  const pendingInputTokens = pendingReservations.reduce((sum, item) => sum + item.estimatedInputTokens, 0);
  const pendingOutputTokens = pendingReservations.reduce((sum, item) => sum + item.requestedOutputTokens, 0) + requestedOutputTokens;
  const evaluation = await evaluateTokenBudgets({
    projectId: input.projectId,
    environment: input.environment,
    role: input.role,
    taskType: input.taskType,
    modelConfigurationId: input.modelConfigurationId,
    estimatedTokens: estimatedInputTokens,
    pendingCalls,
    pendingInputTokens,
    pendingOutputTokens,
    zeroWhenNoTraces: true,
    client: db,
  });
  const monthStart = periodStart("MONTH");
  const monthTraces = await db.modelCallTrace.findMany({
    where: { projectId: input.projectId, environment: input.environment, createdAt: { gte: monthStart } },
    select: { inputTokens: true, totalTokens: true },
  });
  const monthlyCallsUsed = monthTraces.length;
  const monthlyTokensUsed = monthTraces.reduce((sum, trace) => sum + (trace.totalTokens ?? trace.inputTokens ?? 0), 0);

  const blockers: string[] = [];
  const notes: string[] = [];
  if (!isModelBackedOptInEnabled()) blockers.push("CONTENT_FACTORY_MODEL_BACKED_ENABLED не включён.");
  if (input.roleLimits.maxOutputTokens == null) blockers.push("Для роли не задан maxOutputTokens — жёсткий output cap обязателен.");
  if (!hasHardBlockBudget(evaluation)) {
    blockers.push("Для MODEL_BACKED не настроен активный TokenBudget с action=BLOCK.");
  }
  if (evaluation.status === "BLOCK" || evaluation.status === "PAUSE" || evaluation.status === "REQUIRE_APPROVAL") {
    blockers.push(`evaluateTokenBudgets: ${evaluation.status}.`);
  }
  if (evaluation.status === "UNKNOWN") {
    const unknownTokenBudget = evaluation.budgets.some((budget) =>
      budget.status === "UNKNOWN" && ["CALL_COUNT", "INPUT_TOKENS", "OUTPUT_TOKENS", "TOTAL_TOKENS"].includes(budget.limitType ?? ""),
    );
    if (unknownTokenBudget) blockers.push("UNKNOWN usage в token/call budget: вызов запрещён.");
    else notes.push("UNKNOWN monetary usage: cost status остаётся UNKNOWN, стоимость не равна нулю.");
  }
  if (input.roleLimits.monthlyCallLimit != null && monthlyCallsUsed + pendingCalls > input.roleLimits.monthlyCallLimit) {
    blockers.push(`monthlyCallLimit превышен: ${monthlyCallsUsed + pendingCalls} > ${input.roleLimits.monthlyCallLimit}.`);
  }
  if (input.roleLimits.monthlyTokenLimit != null &&
    monthlyTokensUsed + pendingInputTokens + pendingOutputTokens + estimatedInputTokens > input.roleLimits.monthlyTokenLimit) {
    blockers.push("monthlyTokenLimit превышен с учётом резерваций.");
  }
  if (input.roleLimits.maxRetries > 0) notes.push(`maxRetries=${input.roleLimits.maxRetries}: каждый retry является отдельным вызовом.`);

  const configurationBlockers = blockers.filter((item) => item.includes("CONTENT_FACTORY_") || item.includes("maxOutputTokens") || item.includes("не настроен активный TokenBudget"));
  const status: BudgetDecisionStatus = configurationBlockers.length
    ? "BLOCKED_BY_BUDGET_CONFIGURATION"
    : blockers.length
      ? "BLOCK"
      : "ALLOW";
  return {
    status,
    blockers,
    notes,
    estimatedInputTokens,
    requestedOutputTokens,
    estimateStatus: "ESTIMATED",
    pendingCalls,
    pendingInputTokens,
    pendingOutputTokens,
    maxProviderCalls: 1,
    monthlyCallsUsed,
    monthlyTokensUsed,
    evaluation,
  };
}

const locks = new Map<string, Promise<unknown>>();

async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const chained = previous.then(() => gate);
  locks.set(key, chained.catch(() => undefined));
  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(key) === chained) locks.delete(key);
  }
}

/** Read-only оценка для UI/preview: не создаёт резервацию и не пишет AuditLog. */
export async function assessModelBackedReadiness(input: AssessInput) {
  return buildAssessment(input, undefined);
}

export type ReservationResult =
  | { ok: true; reservationId: string; assessment: BudgetAssessment }
  | { ok: false; status: BudgetDecisionStatus; assessment: BudgetAssessment };

/**
 * Атомарная резервация одного provider call.
 * Внутри процесса вызовы сериализуются по (projectId, environment);
 * operationId уникален и защищает от повторного submit.
 */
export async function reserveModelGeneration(input: AssessInput & {
  operationId: string;
  testRunId?: string | null;
}): Promise<ReservationResult> {
  return withLock(`${input.projectId}:${input.environment}`, async () => {
    const result = await prisma.$transaction(async (tx) => {
      await tx.modelGenerationReservation.updateMany({
        where: {
          projectId: input.projectId,
          environment: input.environment,
          status: "ACTIVE",
          createdAt: { lt: new Date(Date.now() - STALE_AFTER_MS) },
        },
        data: { status: "STALE", resolvedAt: new Date() },
      });
      const assessment = await buildAssessment(input, tx);
      if (assessment.status !== "ALLOW") {
        await recordAudit(tx, {
          projectId: input.projectId,
          action: "model.generation.budget_block",
          entityType: "modelGenerationReservation",
          entityId: input.operationId,
          summary: `MODEL_BACKED вызов заблокирован: ${assessment.status}`,
          details: {
            operationId: input.operationId,
            taskType: input.taskType,
            role: input.role,
            blockers: assessment.blockers,
            estimatedInputTokens: assessment.estimatedInputTokens,
            requestedOutputTokens: assessment.requestedOutputTokens,
          },
        });
        return { ok: false as const, status: assessment.status, assessment };
      }
      try {
        const reservation = await tx.modelGenerationReservation.create({
          data: {
            projectId: input.projectId,
            operationId: input.operationId,
            environment: input.environment,
            role: input.role,
            taskType: input.taskType,
            modelConfigurationId: input.modelConfigurationId,
            estimatedInputTokens: assessment.estimatedInputTokens,
            requestedOutputTokens: assessment.requestedOutputTokens,
            testRunId: input.testRunId ?? null,
          },
        });
        return { ok: true as const, reservationId: reservation.id, assessment };
      } catch (error) {
        const duplicate = typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";
        if (!duplicate) throw error;
        await recordAudit(tx, {
          projectId: input.projectId,
          action: "model.generation.budget_duplicate",
          entityType: "modelGenerationReservation",
          entityId: input.operationId,
          summary: "Повторный submit с тем же operationId; бюджет не резервируется повторно.",
          details: { operationId: input.operationId, taskType: input.taskType },
        });
        return {
          ok: false as const,
          status: "DUPLICATE_OPERATION" as BudgetDecisionStatus,
          assessment: { ...assessment, status: "DUPLICATE_OPERATION" as BudgetDecisionStatus, blockers: ["operationId уже зарезервирован."] },
        };
      }
    });
    return result;
  });
}

export async function commitReservation(input: {
  operationId: string;
  usage: { inputTokens: number | null; outputTokens: number | null; costStatus: string };
}) {
  await prisma.modelGenerationReservation.updateMany({
    where: { operationId: input.operationId, status: "ACTIVE" },
    data: {
      status: "COMMITTED",
      resolvedAt: new Date(),
      actualInputTokens: input.usage.inputTokens,
      actualOutputTokens: input.usage.outputTokens,
      costStatus: input.usage.costStatus,
    },
  });
}

export async function releaseReservation(input: { operationId: string; reason: string }) {
  await prisma.modelGenerationReservation.updateMany({
    where: { operationId: input.operationId, status: "ACTIVE" },
    data: { status: "RELEASED", resolvedAt: new Date(), blockersJson: JSON.stringify([input.reason.slice(0, 500)]) },
  });
}
