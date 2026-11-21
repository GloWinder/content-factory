"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { recordAudit } from "@/lib/audit";
import {
  actionFail,
  actionOk,
  formToObject,
  parseWith,
  runAction,
  type ActionState,
} from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import {
  analyzeBenchmark,
  approveGoldArticle,
  cancelBenchmarkRun,
  completeBenchmarkRun,
  createBenchmarkRun,
  exportBenchmarkReport,
  generateBenchmarkMutations,
  generateWriterArena,
  refreshBenchmarkModelSnapshots,
  runBenchmarkCriticArena,
  saveBenchmarkHumanValidation,
  setBenchmarkWriterSelection,
  saveWriterEvaluation,
  updateBenchmarkTopic,
} from "@/lib/benchmark-service";
import {
  benchmarkHumanValidationSchema,
  benchmarkRunCreateSchema,
  benchmarkTopicActionSchema,
  goldApproveSchema,
  modelConfigurationSchema,
  writerEvaluationSchema,
} from "@/lib/validation";

function revalidateBenchmark(runId?: string) {
  revalidatePath("/critic/benchmark");
  if (runId) {
    revalidatePath(`/critic/benchmark/${runId}`);
    revalidatePath(`/critic/benchmark/${runId}/report`);
  }
  revalidatePath("/inbox");
}

export async function createBenchmarkAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let runId: string | null = null;
  const result = await runAction("critic_benchmark.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(benchmarkRunCreateSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const { run } = await createBenchmarkRun({
      projectId: project.id,
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      topicsRequested: parsed.data.topicsRequested,
      topicsSelected: parsed.data.topicsSelected,
      createdBy: "local-user",
    });
    runId = run.id;
    return actionOk(`Benchmark создан: ${run.id}. Выберите темы.`);
  });
  if (result?.ok && runId) redirect(`/critic/benchmark/${runId}`);
  return result;
}

export async function updateBenchmarkTopicAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_benchmark.topic", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(benchmarkTopicActionSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    await updateBenchmarkTopic({
      runId: parsed.data.runId,
      projectId: project.id,
      topicId: parsed.data.topicId,
      selectionStatus: parsed.data.selectionStatus,
      title: parsed.data.title,
      reason: parsed.data.reason ?? null,
      expectedStatus: parsed.data.expectedStatus,
    });
    revalidateBenchmark(parsed.data.runId);
    return actionOk("Тема benchmark обновлена.");
  });
}

export async function generateWriterArenaAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_benchmark.writer_arena", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const result = await generateWriterArena({
      runId,
      projectId: project.id,
      expectedStatus: String(formData.get("expectedStatus") ?? "") || undefined,
    });
    revalidateBenchmark(runId);
    return actionOk(
      `Writer Arena: создано ${result.created} вариантов.${result.errors.length ? ` Ошибки: ${result.errors.join("; ")}` : ""}`,
    );
  });
}

export async function setBenchmarkWriterSelectionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_benchmark.writer_selection", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const modelIds = formData.getAll("writerModelIds").map(String).filter(Boolean);
    const result = await setBenchmarkWriterSelection({
      runId,
      projectId: project.id,
      modelIds,
      expectedStatus: String(formData.get("expectedStatus") ?? "") || undefined,
    });
    revalidateBenchmark(runId);
    return actionOk(`Writer Arena: выбрано моделей ${result.models.length}.`);
  });
}

export async function saveWriterEvaluationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_benchmark.writer_evaluation", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(writerEvaluationSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    await saveWriterEvaluation({
      runId: parsed.data.runId,
      projectId: project.id,
      writerVariantId: parsed.data.writerVariantId,
      overallQuality: parsed.data.overallQuality,
      usefulness: parsed.data.usefulness,
      naturalness: parsed.data.naturalness,
      specificity: parsed.data.specificity,
      practicality: parsed.data.practicality,
      water: parsed.data.water,
      wouldRead: parsed.data.wouldRead,
      wouldPublishAfterEditing: parsed.data.wouldPublishAfterEditing,
      rank: parsed.data.rank ?? null,
      comments: parsed.data.comments ?? null,
    });
    revalidateBenchmark(parsed.data.runId);
    return actionOk("Оценка Writer Arena сохранена. Модель раскрыта.");
  });
}

export async function approveGoldAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_benchmark.gold", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(goldApproveSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    await approveGoldArticle({
      runId: parsed.data.runId,
      projectId: project.id,
      benchmarkTopicId: parsed.data.benchmarkTopicId,
      writerVariantId: parsed.data.writerVariantId,
      editedMarkdown: parsed.data.editedMarkdown ?? null,
      note: parsed.data.note ?? null,
      expectedStatus: parsed.data.expectedStatus,
    });
    revalidateBenchmark(parsed.data.runId);
    return actionOk("APPROVE AS GOLD выполнен.");
  });
}

export async function generateBenchmarkMutationsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_benchmark.mutations", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const result = await generateBenchmarkMutations({
      runId,
      projectId: project.id,
      expectedStatus: String(formData.get("expectedStatus") ?? "") || undefined,
    });
    revalidateBenchmark(runId);
    return actionOk(
      `Создано мутаций: ${result.createdMutations}; Ground Truth defects: ${result.createdDefects}.`,
    );
  });
}

export async function runCriticArenaAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_benchmark.critic_arena", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const result = await runBenchmarkCriticArena({
      runId,
      projectId: project.id,
      expectedStatus: String(formData.get("expectedStatus") ?? "") || undefined,
    });
    revalidateBenchmark(runId);
    return actionOk(
      `Critic Arena: результатов ${result.results}.${result.errors.length ? ` Ошибки: ${result.errors.join("; ")}` : ""}`,
    );
  });
}

export async function saveBenchmarkHumanValidationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_benchmark.human_validation", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(benchmarkHumanValidationSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    await saveBenchmarkHumanValidation({
      runId: parsed.data.runId,
      projectId: project.id,
      criticResultId: parsed.data.criticResultId ?? null,
      criticFindingId: parsed.data.criticFindingId ?? null,
      machineDefectId: parsed.data.machineDefectId ?? null,
      mutationId: parsed.data.mutationId ?? null,
      validation: parsed.data.validation,
      usefulness: parsed.data.usefulness ?? null,
      severity: parsed.data.severity ?? null,
      reason: parsed.data.reason ?? null,
    });
    revalidateBenchmark(parsed.data.runId);
    return actionOk("Human validation сохранена.");
  });
}

export async function analyzeBenchmarkAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_benchmark.analyze", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const result = await analyzeBenchmark(runId, project.id);
    revalidateBenchmark(runId);
    return actionOk(
      `Анализ готов. Critic models: ${result.summary.criticLeaderboard.length}; правил: ${result.summary.ruleDiagnostics.length}.`,
    );
  });
}

export async function completeBenchmarkAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_benchmark.complete", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    await completeBenchmarkRun(runId, project.id);
    const report = await exportBenchmarkReport(runId, project.id);
    revalidateBenchmark(runId);
    return actionOk(`Benchmark завершён. Отчёт: ${report.file}`);
  });
}

export async function cancelBenchmarkAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_benchmark.cancel", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    await cancelBenchmarkRun(runId, project.id);
    revalidateBenchmark(runId);
    return actionOk("Benchmark отменён.");
  });
}

export async function exportBenchmarkReportAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_benchmark.export", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const final = String(formData.get("final") ?? "") === "true";
    const report = await exportBenchmarkReport(runId, project.id, { final });
    revalidateBenchmark(runId);
    return actionOk(
      final && report.finalFile
        ? `Финальный отчёт: ${report.finalFile}`
        : `Отчёт: ${report.file}`,
    );
  });
}

export async function updateModelConfigurationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_benchmark.model_configuration", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(modelConfigurationSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const existing = await prisma.modelConfiguration.findFirst({
      where: { id: parsed.data.id, projectId: project.id },
    });
    if (!existing) return actionFail("ModelConfiguration не найдена.");
    await prisma.modelConfiguration.update({
      where: { id: existing.id },
      data: {
        name: parsed.data.name,
        provider: parsed.data.provider,
        modelId: parsed.data.modelId ?? null,
        baseUrl: parsed.data.baseUrl ?? null,
        apiKeyEnv: parsed.data.apiKeyEnv ?? null,
        temperature: parsed.data.temperature,
        enabled: parsed.data.enabled,
      },
    });
    await recordAudit(prisma as unknown as import("@prisma/client").Prisma.TransactionClient, {
      projectId: project.id,
      action: "critic_benchmark.model_configuration.update",
      entityType: "modelConfiguration",
      entityId: existing.id,
      summary: `Обновлена model configuration ${parsed.data.name}`,
      details: { provider: parsed.data.provider, enabled: parsed.data.enabled },
    }).catch(() => null);
    await refreshBenchmarkModelSnapshots(project.id).catch(() => null);
    revalidateBenchmark();
    return actionOk("ModelConfiguration обновлена.");
  });
}
