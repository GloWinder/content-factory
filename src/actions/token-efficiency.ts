"use server";

import { revalidatePath } from "next/cache";
import { actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { getDefaultProject } from "@/lib/project";
import { prisma } from "@/lib/db";
import {
  runTokenEfficiencyAnalysis,
  createInitialTokenReviewJob,
} from "@/lib/token-efficiency-analysis";
import {
  approveContextPackage,
  createContextPackage,
  createTokenExperiment,
  evaluateTokenExperimentById,
  rollbackContextPackage,
  updateRecommendationStatus,
  setTokenBudgetEnabled,
  upsertTokenBudget,
} from "@/lib/token-efficiency-service";
import {
  contextPackageApproveSchema,
  contextPackageCreateSchema,
  contextPackageRollbackSchema,
  tokenAnalyzeSchema,
  tokenBudgetSchema,
  tokenExperimentEvaluateSchema,
} from "@/lib/token-efficiency-schemas";
import { TOKEN_INBOX_WAITING } from "@/lib/token-efficiency-types";

function revalidateToken() {
  revalidatePath("/token-efficiency");
  revalidatePath("/inbox");
  revalidatePath("/settings/models");
}

export async function analyzeTokenEfficiencyAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("token.analyze", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(tokenAnalyzeSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const result = await runTokenEfficiencyAnalysis({
      projectId: project.id,
      environment: parsed.data.environment,
      periodDays: parsed.data.periodDays,
      actorId: "local-user",
    });
    revalidateToken();
    return actionOk(
      result.status === "INSUFFICIENT_DATA"
        ? "INSUFFICIENT_DATA: реальных calls/токенов недостаточно. Рекомендации не создавались."
        : `Анализ завершён: calls=${result.analysis.callCount}, recommendations=${result.recommendations.length}.`,
    );
  });
}

export async function createInitialTokenReviewAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("token.initial_review", async () => {
    const project = await getDefaultProject();
    const environment = formToObject(formData).environment || project.environment;
    const job = await createInitialTokenReviewJob({
      projectId: project.id,
      environment,
    });
    revalidateToken();
    return actionOk(`Начальный обзор создан: ${job.id}, waitingFor=${TOKEN_INBOX_WAITING.INITIAL_REVIEW}.`);
  });
}

export async function acceptTokenRecommendationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("token.recommendation.accept_test", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    if (!raw.recommendationId) return { ok: false, message: "Не указана рекомендация." };
    const environment = raw.environment || project.environment;
    const recommendation = await updateRecommendationStatus({
      projectId: project.id,
      recommendationId: raw.recommendationId,
      environment,
      status: "ACCEPTED_FOR_TEST",
      expectedVersion: raw.expectedVersion ? Number(raw.expectedVersion) : undefined,
      actorId: "local-user",
    });
    const experiment = await createTokenExperiment({
      projectId: project.id,
      environment,
      recommendationId: recommendation.id,
      factorChanged: recommendation.recommendationType,
      notes: "Создан для A/B; baseline и optimized заполняются вручную.",
      actorId: "local-user",
    });
    await prisma.job.create({
      data: {
        projectId: project.id,
        type: "token-efficiency-analysis",
        status: "waiting-user",
        title: "Token A/B experiment ожидает review",
        waitingFor: TOKEN_INBOX_WAITING.EXPERIMENT_REVIEW,
        relatedType: "tokenOptimizationExperiment",
        relatedId: experiment.id,
        payload: JSON.stringify({ recommendationId: recommendation.id, experimentId: experiment.id, environment }),
        currentStage: "Token experiment review",
      },
    });
    revalidateToken();
    return actionOk(`Рекомендация принята для теста; experiment ${experiment.id} создан.`);
  });
}

export async function rejectTokenRecommendationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("token.recommendation.reject", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    if (!raw.recommendationId) return { ok: false, message: "Не указана рекомендация." };
    await updateRecommendationStatus({
      projectId: project.id,
      recommendationId: raw.recommendationId,
      environment: raw.environment || project.environment,
      status: "REJECTED",
      expectedVersion: raw.expectedVersion ? Number(raw.expectedVersion) : undefined,
      actorId: "local-user",
    });
    revalidateToken();
    return actionOk("Рекомендация отклонена. История сохранена.");
  });
}

export async function evaluateTokenExperimentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("token.experiment.evaluate", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    if (!raw.experimentId) return { ok: false, message: "Не указан experiment." };
    let metrics: unknown;
    try {
      metrics = JSON.parse(raw.metricsJson ?? "{}");
    } catch {
      return { ok: false, message: "metricsJson должен быть валидным JSON." };
    }
    const parsed = parseWith(tokenExperimentEvaluateSchema, { metrics });
    if (!parsed.success) return parsed.state;
    const result = await evaluateTokenExperimentById({
      projectId: project.id,
      experimentId: raw.experimentId,
      metrics: parsed.data.metrics as never,
      actorId: "local-user",
    });
    revalidateToken();
    return actionOk(
      `A/B verdict: ${result.evaluation.verdict}. Gates: ${result.evaluation.gates.filter((gate) => !gate.ok).map((gate) => gate.gate).join(", ") || "all passed"}.`,
    );
  });
}

export async function approveTokenExperimentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("token.experiment.approve", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    if (!raw.experimentId) return { ok: false, message: "Не указан experiment." };
    const experiment = await prisma.tokenOptimizationExperiment.findFirst({
      where: { id: raw.experimentId, projectId: project.id },
    });
    if (!experiment) return { ok: false, message: "Experiment не найден." };
    const evaluation = await evaluateTokenExperimentById({
      projectId: project.id,
      experimentId: experiment.id,
      actorId: "local-user",
    });
    if (evaluation.evaluation.verdict !== "PASSED") {
      return { ok: false, message: `Нельзя утвердить: ${evaluation.evaluation.verdict}.` };
    }
    const environment = raw.environment || experiment.environment;
    const status = `APPROVED_${environment}`;
    await updateRecommendationStatus({
      projectId: project.id,
      recommendationId: experiment.recommendationId,
      environment,
      status,
      confirmation: raw.confirmation,
      actorId: "local-user",
    });
    await prisma.tokenOptimizationExperiment.update({
      where: { id: experiment.id },
      data: { status, verdict: "PASSED", approvedBy: "local-user", approvedAt: new Date() },
    });
    revalidateToken();
    return actionOk(`Experiment утверждён: ${status}. Routing и production settings не изменялись.`);
  });
}

export async function upsertTokenBudgetAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("token.budget.upsert", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const parsed = parseWith(tokenBudgetSchema, raw);
    if (!parsed.success) return parsed.state;
    const environment = parsed.data.environment;
    const existing = raw.budgetId
      ? await prisma.tokenBudget.findFirst({ where: { id: raw.budgetId, projectId: project.id } })
      : await prisma.tokenBudget.findFirst({
          where: {
            projectId: project.id,
            environment,
            scopeType: parsed.data.scopeType,
            scopeValue: parsed.data.scopeValue ?? null,
            periodType: parsed.data.periodType,
            limitType: parsed.data.limitType,
          },
        });
    const budget = await upsertTokenBudget({
      projectId: project.id,
      budgetId: raw.budgetId || null,
      ...parsed.data,
      actorId: "local-user",
    });
    const before = existing
      ? `limit ${existing.limitValue}, action ${existing.action}, enabled ${String(existing.enabled)}`
      : "новая запись";
    const after = `limit ${budget.limitValue}, action ${budget.action}, enabled ${String(budget.enabled)}`;
    revalidateToken();
    return actionOk(`Budget сохранён: id=${budget.id}; ${budget.scopeType}/${budget.periodType}/${budget.limitType}, version ${budget.version}. Было: ${before}. Стало: ${after}.`);
  });
}

export async function toggleTokenBudgetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("token.budget.toggle", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    if (!raw.budgetId) return { ok: false, message: "Не указан Budget." };
    const budget = await prisma.tokenBudget.findFirst({ where: { id: raw.budgetId, projectId: project.id } });
    if (!budget) return { ok: false, message: "Budget не найден." };
    const saved = await setTokenBudgetEnabled({
      projectId: project.id,
      budgetId: budget.id,
      enabled: raw.enabled !== "false",
      actorId: "local-user",
    });
    revalidateToken();
    return actionOk(`Budget ${saved.enabled ? "включён" : "отключён"}: ${saved.scopeType}/${saved.periodType}/${saved.limitType}.`);
  });
}

export async function createContextPackageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("token.context_package.create", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    let requiredItems: unknown;
    let optionalItems: unknown;
    try {
      requiredItems = JSON.parse(raw.requiredItemsJson ?? "[]");
      optionalItems = JSON.parse(raw.optionalItemsJson ?? "[]");
    } catch {
      return { ok: false, message: "requiredItemsJson/optionalItemsJson должны быть валидным JSON." };
    }
    const parsed = parseWith(contextPackageCreateSchema, {
      ...raw,
      requiredItems,
      optionalItems,
    });
    if (!parsed.success) return parsed.state;
    const pkg = await createContextPackage({
      projectId: project.id,
      ...parsed.data,
      actorId: "local-user",
    });
    revalidateToken();
    return actionOk(`ContextPackage v${pkg.version} создан: ${pkg.status}.`);
  });
}

export async function approveContextPackageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("token.context_package.approve", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    if (!raw.packageId) return { ok: false, message: "Не указан ContextPackage." };
    const parsed = parseWith(contextPackageApproveSchema, raw);
    if (!parsed.success) return parsed.state;
    const pkg = await approveContextPackage({
      projectId: project.id,
      packageId: raw.packageId,
      actorId: "local-user",
      ...parsed.data,
    });
    revalidateToken();
    return actionOk(`ContextPackage v${pkg.version} утверждён: ${pkg.status}.`);
  });
}

export async function rollbackContextPackageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("token.context_package.rollback", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    if (!raw.packageId) return { ok: false, message: "Не указан ContextPackage." };
    const parsed = parseWith(contextPackageRollbackSchema, raw);
    if (!parsed.success) return parsed.state;
    const pkg = await rollbackContextPackage({
      projectId: project.id,
      packageId: raw.packageId,
      actorId: "local-user",
      ...parsed.data,
    });
    revalidateToken();
    return actionOk(`Rollback создал новую ContextPackage версию v${pkg.version}.`);
  });
}
