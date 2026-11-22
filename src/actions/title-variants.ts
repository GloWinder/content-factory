"use server";

import { revalidatePath } from "next/cache";
import { recordAudit, recordStatusChange } from "@/lib/audit";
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
import { uniqueTopicSlug } from "@/lib/slugs";
import {
  titleVariantGenerateSchema,
  titleVariantRejectSchema,
  titleVariantSelectSchema,
} from "@/lib/validation";

function revalidateTopic(topicId: string) {
  revalidatePath("/topics");
  revalidatePath(`/topics/${topicId}`);
  revalidatePath("/content/workspace");
  revalidatePath("/");
}

type VariantInput = {
  title: string;
  angle: string | null;
  rationale: string | null;
  source: string;
};

/**
 * Собирает варианты заголовков детерминированно из данных темы (без внешней модели).
 * Источник — MODEL_HYPOTHESIS, если угол не подтверждён выдачей; спрос отдельно не оценивается.
 */
function buildTitleVariants(input: {
  title: string;
  angle: string | null;
  targetQuery: string | null;
  intent: string | null;
  format: string;
  segment: string | null;
  painTitle: string | null;
  count: number;
}): VariantInput[] {
  const base = input.targetQuery?.trim() || input.title;
  const title = input.title;
  const variants: VariantInput[] = [];

  const push = (variant: VariantInput) => {
    if (variants.length < input.count) variants.push(variant);
  };

  push({
    title,
    angle: input.angle,
    rationale: "Рабочее название темы — прямой вариант без переупаковки.",
    source: "USER_CREATED",
  });

  if (input.segment) {
    push({
      title: `${title} — для ${input.segment}`,
      angle: input.angle,
      rationale: `Сегментированный вариант с указанием аудитории «${input.segment}».`,
      source: "MODEL_HYPOTHESIS",
    });
  }

  if (input.painTitle) {
    push({
      title: `${input.painTitle}: ${base}`,
      angle: input.angle,
      rationale: `Вариант, отталкивающийся от подтверждённой боли «${input.painTitle}».`,
      source: "MODEL_HYPOTHESIS",
    });
  }

  push({
    title: `${base}: как это устроено`,
    angle: input.angle,
    rationale: "Разъясняющий вариант с переходом к устройству/механике.",
    source: "MODEL_HYPOTHESIS",
  });

  if (input.targetQuery?.trim()) {
    push({
      title: `${input.targetQuery.trim()}: инструкция`,
      angle: input.angle,
      rationale: "Форматный вариант под интент «как сделать», опирается на основной запрос.",
      source: "MODEL_HYPOTHESIS",
    });
  }

  if (input.format === "comparison" || input.format === "review") {
    push({
      title: `${base}: сравнение вариантов`,
      angle: input.angle,
      rationale: "Сравнительный вариант, соответствующий формату темы.",
      source: "MODEL_HYPOTHESIS",
    });
  }

  push({
    title: `${base}: частые вопросы`,
    angle: input.angle,
    rationale: "Вариант под формат FAQ.",
    source: "MODEL_HYPOTHESIS",
  });

  push({
    title: `${base}: разбор на примерах`,
    angle: input.angle,
    rationale: "Практический вариант с упором на примеры.",
    source: "MODEL_HYPOTHESIS",
  });

  return variants;
}

export async function generateTitleVariantsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("titleVariant.generate", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(titleVariantGenerateSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const topic = await prisma.topic.findFirst({
      where: { id: parsed.data.topicId, projectId: project.id },
      include: { pain: { select: { title: true } } },
    });
    if (!topic) return actionFail("Тема не найдена.");
    if (topic.status === "archived") return actionFail("Для архивной темы варианты не создаются.");

    const variants = buildTitleVariants({
      title: topic.title,
      angle: topic.angle,
      targetQuery: topic.targetQuery,
      intent: topic.intent,
      format: topic.format,
      segment: topic.segment,
      painTitle: topic.pain?.title ?? null,
      count: parsed.data.count,
    });

    // Убираем уже существующие варианты с теми же заголовками.
    const existing = await prisma.titleVariant.findMany({
      where: { topicId: topic.id, status: { not: "ARCHIVED" } },
      select: { title: true },
    });
    const existingTitles = new Set(existing.map((variant) => variant.title.toLowerCase()));
    const fresh = variants.filter((variant) => !existingTitles.has(variant.title.toLowerCase()));

    let created = 0;
    await prisma.$transaction(async (tx) => {
      for (const variant of fresh) {
        await tx.titleVariant.create({
          data: {
            projectId: project.id,
            topicId: topic.id,
            title: variant.title,
            slug: await uniqueTopicSlug(project.id, variant.title),
            angle: variant.angle,
            rationale: variant.rationale,
            source: variant.source,
            status: "PROPOSED",
            generationReason: "GENERATED",
            testRunId: project.activeTestRunId ?? null,
          },
        });
        created += 1;
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "titleVariant.generate",
        entityType: "topic",
        entityId: topic.id,
        summary: `Собрано вариантов заголовков для «${topic.title}»: ${created}`,
      });
    });

    revalidateTopic(topic.id);
    if (created === 0) {
      return actionOk("Новые варианты не появились: все предложенные уже существуют.");
    }
    return actionOk(`Собрано вариантов заголовков: ${created}.`);
  });
}

export async function selectTitleVariantAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("titleVariant.select", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(titleVariantSelectSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const variant = await prisma.titleVariant.findFirst({
      where: { id: parsed.data.variantId, projectId: project.id },
      include: { topic: true },
    });
    if (!variant) return actionFail("Вариант не найден.");

    await prisma.$transaction(async (tx) => {
      await tx.titleVariant.updateMany({
        where: { topicId: variant.topicId, status: "SELECTED" },
        data: { status: "PROPOSED", selectedAt: null },
      });
      await tx.titleVariant.update({
        where: { id: variant.id },
        data: { status: "SELECTED", selectedAt: new Date() },
      });
      await tx.titleVariant.updateMany({
        where: { topicId: variant.topicId, id: { not: variant.id }, status: "PROPOSED" },
        data: { status: "REJECTED", rejectedAt: new Date() },
      });
      await tx.topic.update({
        where: { id: variant.topicId },
        data: { title: variant.title, angle: variant.angle ?? variant.topic.angle },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "titleVariant",
        entityId: variant.id,
        fromStatus: "PROPOSED",
        toStatus: "SELECTED",
        note: parsed.data.note ?? "Вариант выбран",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "titleVariant.select",
        entityType: "topic",
        entityId: variant.topicId,
        summary: `Выбран заголовок «${variant.title}» для темы «${variant.topic.title}»`,
        details: { note: parsed.data.note ?? null, variantId: variant.id },
      });
    });

    revalidateTopic(variant.topicId);
    return actionOk(`Выбран заголовок «${variant.title}». Остальные варианты отклонены.`);
  });
}

export async function rejectTitleVariantAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("titleVariant.reject", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(titleVariantRejectSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const variant = await prisma.titleVariant.findFirst({
      where: { id: parsed.data.variantId, projectId: project.id },
      select: { id: true, topicId: true, title: true, status: true },
    });
    if (!variant) return actionFail("Вариант не найден.");
    if (variant.status === "SELECTED") return actionFail("Выбранный вариант нельзя отклонить.");

    await prisma.$transaction(async (tx) => {
      await tx.titleVariant.update({
        where: { id: variant.id },
        data: { status: "REJECTED", rejectedAt: new Date() },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "titleVariant.reject",
        entityType: "titleVariant",
        entityId: variant.id,
        summary: `Отклонён вариант заголовка «${variant.title}»`,
        details: { reason: parsed.data.reason ?? null },
      });
    });

    revalidateTopic(variant.topicId);
    return actionOk(`Вариант «${variant.title}» отклонён.`);
  });
}
