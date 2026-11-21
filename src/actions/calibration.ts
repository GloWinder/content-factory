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
  addCalibrationTopics,
  analyzeCalibration,
  bulkEvaluateCalibrationFindings,
  bulkMarkLowCalibrationFindingsNoise,
  cancelCalibration,
  completeCalibration,
  createCalibrationRun,
  exportCalibrationFile,
  exportCalibrationMarkdown,
  generateCalibrationRun,
  reopenCalibrationAfterFailure,
  replaceCalibrationTopic,
  saveHumanArticleEvaluation,
  saveHumanFindingEvaluation,
  selectRecommendedCalibrationTopics,
  setPreferredCalibrationVariant,
  updateCalibrationTopic,
} from "@/lib/calibration-service";
import {
  calibrationArticleEvaluationSchema,
  calibrationBulkFindingActionSchema,
  calibrationFindingEvaluationSchema,
  calibrationPreferredVariantSchema,
  calibrationRecommendationActionSchema,
  calibrationRunCreateSchema,
  calibrationTopicActionSchema,
} from "@/lib/validation";

function revalidateCalibration(runId?: string) {
  revalidatePath("/critic/calibration");
  if (runId) {
    revalidatePath(`/critic/calibration/${runId}`);
    revalidatePath(`/critic/calibration/${runId}/report`);
  }
  revalidatePath("/inbox");
}

export async function createCalibrationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let runId: string | null = null;
  const result = await runAction("critic_calibration.create", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const articleTypes = formData.getAll("articleTypes").map(String).filter(Boolean);
    const parsed = parseWith(calibrationRunCreateSchema, {
      ...raw,
      articleTypes: articleTypes.length ? articleTypes : undefined,
    });
    if (!parsed.success) return parsed.state;
    const { run } = await createCalibrationRun({
      projectId: project.id,
      name: parsed.data.name,
      description: parsed.data.description ?? parsed.data.comment ?? null,
      topicsRequested: parsed.data.topicsRequested,
      topicsSelected: parsed.data.topicsSelected,
      variantsPerTopic: parsed.data.variantsPerTopic,
      articleTypes: parsed.data.articleTypes,
      includeSyntheticCompetitors: parsed.data.includeSyntheticCompetitors,
      includeExpertVariants: parsed.data.includeExpertVariants,
      includeWeakVariants: parsed.data.includeWeakVariants,
      includeBorderlineVariants: parsed.data.includeBorderlineVariants,
      runFullReview: parsed.data.runFullReview,
      requireAllFindings: parsed.data.requireAllFindings,
      maxFindingsPerArticle: parsed.data.maxFindingsPerArticle,
      randomSeed: parsed.data.randomSeed ?? null,
      configuration: {
        articleLength: parsed.data.articleLength,
        difficulty: parsed.data.difficulty,
        generationConcurrency: parsed.data.generationConcurrency,
        criticConcurrency: parsed.data.criticConcurrency,
        cmsDraft: false,
        images: false,
        publish: false,
      },
    });
    runId = run.id;
    return actionOk(`Калибровочный прогон создан: ${run.id}. Выберите темы.`);
  });
  if (result?.ok && runId) redirect(`/critic/calibration/${runId}`);
  return result;
}

export async function updateCalibrationTopicAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.topic", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(calibrationTopicActionSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    await updateCalibrationTopic({
      runId: parsed.data.runId,
      topicId: parsed.data.topicId,
      projectId: project.id,
      title: parsed.data.title,
      articleType: parsed.data.articleType,
      selectionStatus: parsed.data.selectionStatus,
      selectionReason: parsed.data.selectionReason ?? null,
      expectedStatus: parsed.data.expectedStatus,
    });
    revalidateCalibration(parsed.data.runId);
    return actionOk("Тема обновлена.");
  });
}

export async function generateCalibrationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.generate", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const expectedStatus = String(formData.get("expectedStatus") ?? "");
    const result = await generateCalibrationRun({ runId, projectId: project.id, expectedStatus });
    revalidateCalibration(runId);
    return actionOk(
      `Сгенерировано статей: ${result.createdArticles}. Content Critic запущен; проверьте отчёт и оцените варианты.${result.errors.length ? ` Ошибки: ${result.errors.join("; ")}` : ""}`,
    );
  });
}

export async function reopenCalibrationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.reopen", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    await reopenCalibrationAfterFailure(runId, project.id);
    revalidateCalibration(runId);
    return actionOk("Прогон возвращён к выбору тем. Проверьте выбор и повторите генерацию.");
  });
}

export async function selectRecommendedTopicsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.select_recommended", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const result = await selectRecommendedCalibrationTopics({
      runId,
      projectId: project.id,
      expectedStatus: String(formData.get("expectedStatus") ?? "") || undefined,
    });
    revalidateCalibration(runId);
    return actionOk(
      result.selected > 0
        ? `Выбрано рекомендуемых тем: ${result.selected}. Всего выбрано: ${result.totalSelected}.`
        : "Свободных слотов для рекомендаций нет.",
    );
  });
}

export async function replaceCalibrationTopicAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.topic.replace", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const topicId = String(formData.get("topicId") ?? "");
    await replaceCalibrationTopic({
      runId,
      projectId: project.id,
      topicId,
      expectedStatus: String(formData.get("expectedStatus") ?? "") || undefined,
    });
    revalidateCalibration(runId);
    return actionOk("Тема заменена альтернативной. Проверьте и выберите её.");
  });
}

export async function addCalibrationTopicsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.topic.add", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const result = await addCalibrationTopics({
      runId,
      projectId: project.id,
      count: Number(formData.get("count") ?? 3),
      expectedStatus: String(formData.get("expectedStatus") ?? "") || undefined,
    });
    revalidateCalibration(runId);
    return actionOk(`Добавлено тем: ${result.added}.`);
  });
}

export async function cancelCalibrationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.cancel", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    await cancelCalibration({
      runId,
      projectId: project.id,
      expectedStatus: String(formData.get("expectedStatus") ?? "") || undefined,
    });
    revalidateCalibration(runId);
    return actionOk("Калибровочный прогон отменён. Данные сохранены до очистки TestRun.");
  });
}

export async function bulkCategoryCalibrationFindingsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.bulk_category", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(calibrationBulkFindingActionSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const result = await bulkEvaluateCalibrationFindings({
      runId: parsed.data.runId,
      projectId: project.id,
      reviewer: "local-user",
      category: parsed.data.category,
      evaluation: parsed.data.evaluation,
      severityAssessment: parsed.data.severityAssessment,
      usefulness: parsed.data.usefulness,
      reason: parsed.data.reason ?? null,
    });
    revalidateCalibration(parsed.data.runId);
    return actionOk(`Пакетно оценено findings категории ${parsed.data.category}: ${result.updated}.`);
  });
}

export async function saveCalibrationArticleEvaluationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.article_evaluation", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(calibrationArticleEvaluationSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const result = await saveHumanArticleEvaluation({
      runId: parsed.data.runId,
      projectId: project.id,
      calibrationArticleId: parsed.data.calibrationArticleId,
      reviewer: parsed.data.reviewer ?? "local-user",
      overallQuality: parsed.data.overallQuality,
      originality: parsed.data.originality,
      templateStyleRisk: parsed.data.templateStyleRisk,
      expertContribution: parsed.data.expertContribution,
      practicalValue: parsed.data.practicalValue,
      competitorAdvantage: parsed.data.competitorAdvantage,
      publishDecision: parsed.data.publishDecision,
      confidence: parsed.data.confidence,
      simplifiedVerdict: parsed.data.simplifiedVerdict ?? null,
      usefulSections: parsed.data.usefulSections ?? null,
      weakSections: parsed.data.weakSections ?? null,
      comments: parsed.data.comments ?? null,
    });
    revalidateCalibration(parsed.data.runId);
    return actionOk(
      `${result.calibrationArticle.anonymousLabel} оценён. Variant type и Critic report раскрыты.`,
    );
  });
}

export async function saveCalibrationFindingEvaluationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.finding_evaluation", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(calibrationFindingEvaluationSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    await saveHumanFindingEvaluation({
      runId: parsed.data.runId,
      projectId: project.id,
      criticFindingId: parsed.data.criticFindingId,
      reviewer: parsed.data.reviewer ?? "local-user",
      evaluation: parsed.data.evaluation,
      severityAssessment: parsed.data.severityAssessment,
      usefulness: parsed.data.usefulness,
      reason: parsed.data.reason ?? null,
      suggestedSeverity: parsed.data.suggestedSeverity ?? null,
      keepRule: parsed.data.keepRule,
      changeRule: parsed.data.changeRule,
      disableRule: parsed.data.disableRule,
      articleTypeDependent: parsed.data.articleTypeDependent,
    });
    revalidateCalibration(parsed.data.runId);
    return actionOk("Оценка finding сохранена.");
  });
}

export async function setPreferredCalibrationVariantAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.preferred_variant", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(calibrationPreferredVariantSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    await setPreferredCalibrationVariant({
      runId: parsed.data.runId,
      projectId: project.id,
      calibrationTopicId: parsed.data.calibrationTopicId,
      preferredVariantId: parsed.data.preferredVariantId ?? null,
      secondBestVariantId: parsed.data.secondBestVariantId ?? null,
      rejectedAll: parsed.data.rejectedAll,
      selectionReason: parsed.data.selectionReason ?? null,
    });
    revalidateCalibration(parsed.data.runId);
    return actionOk("Предпочтительный вариант сохранён.");
  });
}

export async function bulkLowNoiseCalibrationFindingsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.bulk_low_noise", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const result = await bulkMarkLowCalibrationFindingsNoise({
      runId,
      projectId: project.id,
      reviewer: "local-user",
    });
    revalidateCalibration(runId);
    return actionOk(`LOW findings отмечены как шум: ${result.updated}.`);
  });
}

export async function analyzeCalibrationAction(  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.analyze", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const result = await analyzeCalibration(runId, project.id);
    revalidateCalibration(runId);
    return actionOk(
      `Анализ готов. Рекомендаций: ${result.recommendations.length}. PRODUCTION-настройки не изменялись.`,
    );
  });
}

export async function decideCalibrationRecommendationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.recommendation", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(calibrationRecommendationActionSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const recommendation = await prisma.calibrationRecommendation.findFirst({
      where: { id: parsed.data.recommendationId, calibrationRunId: parsed.data.runId },
    });
    if (!recommendation) return actionFail("Рекомендация не найдена.");
    if (!["PROPOSED", "ACCEPTED", "REJECTED"].includes(recommendation.status)) {
      return actionFail("Решение по этой рекомендации уже зафиксировано.");
    }
    const applied = ["APPLIED_TO_TEST", "APPLIED_TO_STAGING"].includes(
      parsed.data.decision,
    );
    await prisma.$transaction(async (tx) => {
      await tx.calibrationRecommendation.update({
        where: { id: recommendation.id },
        data: { status: parsed.data.decision },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "critic_calibration.recommendation_decision",
        entityType: "calibrationRecommendation",
        entityId: recommendation.id,
        summary: `Рекомендация ${recommendation.recommendationType} ${parsed.data.decision}`,
        details: { runId: parsed.data.runId, note: parsed.data.note ?? "" },
      });
    });
    revalidateCalibration(parsed.data.runId);
    return actionOk(
      applied
        ? "Решение зафиксировано. Действующие пороги и настройки не изменялись; перенос в среду требует отдельного ручного шага."
        : "Решение сохранено. PRODUCTION-настройки не изменялись.",
    );
  });
}

export async function completeCalibrationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.complete", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    await completeCalibration(runId, project.id);
    revalidateCalibration(runId);
    return actionOk("Калибровочный прогон завершён.");
  });
}

export async function exportCalibrationMarkdownAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.export", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    await exportCalibrationMarkdown(runId, project.id);
    revalidateCalibration(runId);
    return actionOk(`Markdown отчёт сохранён: docs/calibration/critic-calibration-${runId}.md`);
  });
}

export async function exportCalibrationJsonAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.export_json", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const result = await exportCalibrationFile(runId, project.id, "json");
    revalidateCalibration(runId);
    return actionOk(`JSON отчёт сохранён: ${result.file}`);
  });
}

export async function exportCalibrationCsvAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("critic_calibration.export_csv", async () => {
    const project = await getDefaultProject();
    const runId = String(formData.get("runId") ?? "");
    const result = await exportCalibrationFile(runId, project.id, "csv");
    revalidateCalibration(runId);
    return actionOk(`CSV отчёт сохранён: ${result.file}`);
  });
}

export async function startRealCalibrationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return createCalibrationAction(_prev, formData);
}
