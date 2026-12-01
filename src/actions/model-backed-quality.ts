"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import {
  actionFail,
  actionOk,
  formToObject,
  parseWith,
  runAction,
  type ActionState,
} from "@/lib/action-result";
import { HUMAN_EDITING_MODES, type HumanEditingMode } from "@/lib/content-pipeline";
import { resumeFactoryFromStage } from "@/lib/model-backed/recovery";
import {
  applyEditorialRevision,
  buildEditorialRevisionPreview,
} from "@/lib/model-backed/editorial-revision-service";

const resumeSchema = z.object({
  factoryRunId: z.string().min(1),
  confirm: z.string().optional(),
  boundedMaxCalls: z.string().optional(),
});

const editorialPreviewSchema = z.object({
  articleId: z.string().min(1),
});

const editorialApplySchema = z.object({
  articleId: z.string().min(1),
  confirm: z.string().min(1),
  mode: z.enum(HUMAN_EDITING_MODES).optional(),
  rationale: z.string().max(500).optional(),
});

/**
 * Продолжение model-backed Factory с последней успешно сохранённой стадии.
 * Требует явного подтверждения; завершённые платные стадии не запускаются повторно.
 */
export async function resumeFactoryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("modelBacked.recovery.resume", async () => {
    const parsed = parseWith(resumeSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const run = await prisma.factoryRun.findUnique({ where: { id: parsed.data.factoryRunId } });
    if (!run) return actionFail("Запуск не найден.");
    const activeProject = await getDefaultProject();
    if (run.projectId !== activeProject.id) return actionFail("Запуск относится к другому активному проекту.");
    if (parsed.data.confirm !== "1") {
      return actionFail("Нужно явное подтверждение продолжения: отметьте подтверждение и повторите.");
    }
    const bounded = parsed.data.boundedMaxCalls ? Number.parseInt(parsed.data.boundedMaxCalls, 10) : undefined;
    if (bounded != null && (!Number.isFinite(bounded) || bounded < 0)) {
      return actionFail("Некорректный лимит стадий.");
    }

    const result = await resumeFactoryFromStage({
      factoryRunId: parsed.data.factoryRunId,
      confirm: true,
      boundedMaxCalls: bounded,
    });
    if (!result) return actionFail("Запуск не найден.");
    revalidatePath(`/model-review/${run.testRunId ?? ""}`);

    if (result.blocked) {
      return actionFail(`Продолжение не выполнено: ${result.reason ?? "заблокировано"}.`);
    }
    if (result.noop) {
      return actionOk("Все платные стадии уже завершены. Продолжать нечего, вызовов не сделано.");
    }
    const failed = result.failedStages.map((item) => `${item.stage}: ${item.error}`).join("; ");
    return actionOk(
      [
        `Продолжено стадий: ${result.executedStages.length} (${result.executedStages.join(", ") || "нет"}).`,
        `Пропущено завершённых стадий: ${result.skippedCompletedStages.length}.`,
        `Provider-вызовов: ${result.providerCalls} из лимита ${result.boundedMaxCalls}.`,
        failed ? `Не удалось: ${failed}` : "Повторных платных стадий не запускалось.",
      ].join(" "),
    );
  });
}

/** Read-only предпросмотр редакторской правки: ничего не записывает. */
export async function previewEditorialRevisionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("modelBacked.editorial.preview", async () => {
    const parsed = parseWith(editorialPreviewSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const preview = await buildEditorialRevisionPreview(parsed.data.articleId);
    if (!preview) return actionFail("Статья не найдена.");
    return actionOk(
      [
        `Review: ${preview.reviewBefore.verdict} → ${preview.reviewAfter.verdict}.`,
        `Правил: ${preview.appliedRules.length}; diff: +${preview.diffSummary.added}/-${preview.diffSummary.removed}.`,
        preview.applied
          ? `Готово к применению: будет создана версия v${preview.targetVersion}.`
          : `Применение недоступно. Блокеры: ${preview.blockers.join(" ") || "нет изменений"}.`,
        preview.humanRequiredIssues.length > 0
          ? `Требует человека: ${preview.humanRequiredIssues.join(" ")}`
          : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
  });
}

/**
 * Применение редакторской правки: создаёт новую версию (v+1) и обновляет текст
 * статьи. Исходная версия не изменяется. Model call не выполняется.
 */
export async function applyEditorialRevisionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("modelBacked.editorial.apply", async () => {
    const parsed = parseWith(editorialApplySchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const article = await prisma.article.findUnique({ where: { id: parsed.data.articleId } });
    if (!article) return actionFail("Статья не найдена.");
    const activeProject = await getDefaultProject();
    if (article.projectId !== activeProject.id) return actionFail("Статья относится к другому активному проекту.");

    const mode = (parsed.data.mode ?? "BALANCED") as HumanEditingMode;
    const result = await applyEditorialRevision(parsed.data.articleId, {
      mode,
      rationale: parsed.data.rationale,
      confirm: true,
    });
    if (!result.ok || !result.preview) {
      if (result.reason === "REVISION_NOT_APPLICABLE" && result.preview) {
        return actionFail(
          `Правка не применена. Блокеры: ${result.preview.blockers.join(" ") || "нет изменений"}.`,
        );
      }
      if (result.reason === "CONFIRMATION_REQUIRED") {
        return actionFail("Нужно явное подтверждение применения правки.");
      }
      return actionFail("Не удалось применить редакторскую правку.");
    }

    revalidatePath(`/articles/${parsed.data.articleId}`);
    revalidatePath(`/articles/${parsed.data.articleId}/editorial-revision`);
    revalidatePath("/articles");
    revalidatePath("/");
    return actionOk(
      [
        `Создана версия v${result.newVersion} (правка поверх v${result.preview.sourceVersion}).`,
        `Review: ${result.preview.reviewBefore.verdict} → ${result.preview.reviewAfter.verdict}.`,
        `Правил: ${result.preview.appliedRules.length}; model calls: 0.`,
        `Diff: +${result.preview.diffSummary.added}/-${result.preview.diffSummary.removed}.`,
        result.preview.humanRequiredIssues.length > 0
          ? `Осталось для человека: ${result.preview.humanRequiredIssues.join(" ")}`
          : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
  });
}
