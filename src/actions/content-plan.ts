"use server";

import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { recordAudit } from "@/lib/audit";
import { actionOk, actionFail, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { resolveCurrentResearch } from "@/lib/research-decision-context";
import {
  PLAN_HORIZONS,
  SLOT_STATUSES,
  horizonWeeks,
  noResearchBasis,
  researchBasisFromRun,
  channelProfileRules,
} from "@/lib/content-plan";
import { z } from "zod";

const generatePlanSchema = z.object({
  horizon: z.enum(PLAN_HORIZONS),
  customWeeks: z.coerce.number().int().min(1).max(52).optional(),
  periodStart: z.string().min(1, "Укажите дату начала периода."),
  operationKey: z.string().trim().min(3, "Ключ операции обязателен."),
});

/**
 * Идемпотентная генерация контент-плана.
 *
 * Повторный запуск с тем же operationKey не создаёт дубликат: план ищется
 * по generatorKey. Слоты строятся из стратегии + исследования; при отсутствии
 * исследования слоты получают честную пометку unconfirmed.
 */
export async function generateContentPlanAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("contentPlan.generate", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(generatePlanSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const start = new Date(parsed.data.periodStart);
    if (Number.isNaN(start.getTime())) {
      return actionFail("Некорректная дата начала периода.", { periodStart: ["Некорректная дата."] });
    }
    start.setHours(0, 0, 0, 0);

    const generatorKey = `plan:${project.id}:${parsed.data.operationKey}`;
    const existing = await prisma.contentPlan.findFirst({
      where: { projectId: project.id, generatorKey },
    });
    if (existing) {
      return actionOk(`План «${existing.name}» уже существует — дубликат не создан.`);
    }

    const strategy = await prisma.contentStrategy.findUnique({
      where: { projectId: project.id },
    });
    const resolved = await resolveCurrentResearch({ projectId: project.id });

    let researchBasis = noResearchBasis();
    if (resolved.found && resolved.researchRunId) {
      const run = await prisma.researchRun.findUnique({
        where: { id: resolved.researchRunId },
      });
      if (run) {
        researchBasis = researchBasisFromRun({
          id: run.id,
          researchType: "researchRun",
          approved: resolved.approved,
          completedAt: run.completedAt,
          maxAgeDays: strategy?.researchMaxAgeDays ?? 90,
          reason: `Тема предложена на основе исследования «${run.name}».`,
        });
      }
    }

    const weeks = horizonWeeks(parsed.data.horizon, parsed.data.customWeeks ?? 4);
    const end = new Date(start);
    end.setDate(end.getDate() + weeks * 7);

    const channels = await prisma.channel.findMany({
      where: { projectId: project.id },
      orderBy: { priority: "asc" },
    });

    // Частота: канал → материалов в неделю (по стратегии или дефолт 1).
    const frequency: Record<string, number> = strategy
      ? (JSON.parse(strategy.channelFrequencyJson) as Record<string, number>)
      : {};
    const rubrics: string[] = strategy ? (JSON.parse(strategy.rubricsJson) as string[]) : [];

    const plan = await prisma.contentPlan.create({
      data: {
        projectId: project.id,
        strategyId: strategy?.id ?? null,
        name: `План: ${start.toLocaleDateString("ru-RU")} — ${end.toLocaleDateString("ru-RU")}`,
        periodStart: start,
        periodEnd: end,
        horizon: parsed.data.horizon,
        status: "DRAFT",
        generatorKey,
        provenanceJson: JSON.stringify({
          researchRunId: researchBasis.researchRunId,
          researchApproved: researchBasis.approved,
          researchFreshAt: researchBasis.freshAt,
          researchUnconfirmed: researchBasis.unconfirmed,
        }),
      },
    });

    // Слоты: по каждому каналу по частоте; рубрики чередуем против однотипности.
    const slotsToCreate: {
      scheduledAt: Date;
      channelId: string;
      rubric: string | null;
      status: string;
    }[] = [];
    for (const channel of channels) {
      const perWeek = Math.max(0, frequency[channel.id] ?? 1);
      for (let week = 0; week < weeks; week++) {
        for (let i = 0; i < perWeek; i++) {
          // Дни распределяем по неделе, чтобы не копить всё в один день.
          const day = new Date(start);
          day.setDate(day.getDate() + week * 7 + ((i * 2) % 7));
          day.setHours(10 + i, 0, 0, 0);
          const rubric = rubrics.length > 0 ? rubrics[(week + i) % rubrics.length] : null;
          slotsToCreate.push({
            scheduledAt: day,
            channelId: channel.id,
            rubric,
            status: "PROPOSED",
          });
        }
      }
    }

    if (slotsToCreate.length > 0) {
      await prisma.contentPlanSlot.createMany({
        data: slotsToCreate.map((slot) => ({
          projectId: project.id,
          planId: plan.id,
          scheduledAt: slot.scheduledAt,
          channelId: slot.channelId,
          rubric: slot.rubric,
          status: slot.status,
          source: "system",
          researchBasisJson: JSON.stringify(researchBasis),
          provenanceJson: JSON.stringify({ generatedBy: "contentPlan.generate" }),
        })),
      });
    }

    await recordAudit(prisma, {
      projectId: project.id,
      action: "contentPlan.generate",
      entityType: "contentPlan",
      entityId: plan.id,
      summary: `Создан контент-план «${plan.name}»: ${slotsToCreate.length} мест`,
      details: {
        horizon: parsed.data.horizon,
        weeks,
        researchRunId: researchBasis.researchRunId,
        researchUnconfirmed: researchBasis.unconfirmed,
      },
    });

    return actionOk(
      `План создан: ${slotsToCreate.length} мест на ${weeks} нед.${
        researchBasis.unconfirmed
          ? " Предупреждение: план не подтверждён актуальным исследованием."
          : ""
      }`,
    );
  });
}

const slotTransitionSchema = z.object({
  slotId: z.string().min(1),
  status: z.enum(SLOT_STATUSES),
});

export async function transitionSlotAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("contentPlanSlot.transition", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(slotTransitionSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const slot = await prisma.contentPlanSlot.findFirst({
      where: { id: parsed.data.slotId, projectId: project.id },
    });
    if (!slot) return actionFail("Место плана не найдено.");

    await prisma.contentPlanSlot.update({
      where: { id: slot.id },
      data: { status: parsed.data.status, manualOverride: true },
    });

    await recordAudit(prisma, {
      projectId: project.id,
      action: "contentPlanSlot.transition",
      entityType: "contentPlanSlot",
      entityId: slot.id,
      summary: `Статус места плана: ${slot.status} → ${parsed.data.status}`,
    });

    return actionOk("Статус места плана обновлён.");
  });
}

const moveSlotSchema = z.object({
  slotId: z.string().min(1),
  scheduledAt: z.string().min(1, "Укажите новую дату и время."),
});

/** Перенос слота с проверкой конфликта времени в канале. */
export async function moveSlotAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("contentPlanSlot.move", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(moveSlotSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const slot = await prisma.contentPlanSlot.findFirst({
      where: { id: parsed.data.slotId, projectId: project.id },
    });
    if (!slot) return actionFail("Место плана не найдено.");

    const newDate = new Date(parsed.data.scheduledAt);
    if (Number.isNaN(newDate.getTime())) {
      return actionFail("Некорректная дата.", { scheduledAt: ["Некорректная дата."] });
    }

    // Конфликт: тот же канал в то же время (кроме самого слота).
    if (slot.channelId) {
      const conflict = await prisma.contentPlanSlot.findFirst({
        where: {
          projectId: project.id,
          channelId: slot.channelId,
          scheduledAt: newDate,
          id: { not: slot.id },
        },
      });
      if (conflict) {
        return actionFail(
          "Конфликт времени: в этом канале уже есть материал на выбранное время. Выберите другое время.",
          { scheduledAt: ["Конфликт времени в канале."] },
        );
      }
    }

    await prisma.contentPlanSlot.update({
      where: { id: slot.id },
      data: { scheduledAt: newDate, manualOverride: true },
    });

    await recordAudit(prisma, {
      projectId: project.id,
      action: "contentPlanSlot.move",
      entityType: "contentPlanSlot",
      entityId: slot.id,
      summary: `Место плана перенесено на ${newDate.toLocaleString("ru-RU")}`,
      details: { from: slot.scheduledAt.toISOString(), to: newDate.toISOString() },
    });

    return actionOk("Место плана перенесено.");
  });
}


/** Создать версию для площадки (исходный материал не мутируется). */
export async function createChannelVariantAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("channelVariant.create", async () => {
    const project = await getDefaultProject();
    const articleId = String(formData.get("articleId") ?? "");
    const channelId = String(formData.get("channelId") ?? "");
    const targetLength = String(formData.get("targetLength") ?? "medium");
    if (!articleId || !channelId) return actionFail("Укажите материал и канал.");

    const [article, channel] = await Promise.all([
      prisma.article.findFirst({ where: { id: articleId, projectId: project.id } }),
      prisma.channel.findFirst({ where: { id: channelId, projectId: project.id } }),
    ]);
    if (!article) return actionFail("Материал не найден.");
    if (!channel) return actionFail("Канал не найден.");

    // Идемпотентность: @@unique([sourceArticleId, channelId]).
    const existing = await prisma.channelVariant.findUnique({
      where: {
        sourceArticleId_channelId: { sourceArticleId: article.id, channelId: channel.id },
      },
    });
    if (existing) {
      return actionOk("Версия для площадки уже существует — дубликат не создан.");
    }

    const latestVersion = await prisma.articleVersion.findFirst({
      where: { articleId: article.id },
      orderBy: { version: "desc" },
    });

    const rules = channelProfileRules(channel.name, targetLength);
    const variant = await prisma.channelVariant.create({
      data: {
        projectId: project.id,
        sourceArticleId: article.id,
        sourceVersionId: latestVersion?.id ?? null,
        channelId: channel.id,
        targetLength,
        ctaText: rules.cta,
        appliedRulesJson: JSON.stringify(rules),
        contentJson: JSON.stringify({
          title: article.title,
          excerpt: article.excerpt ?? null,
          transformation: rules.description,
          sourceUnchanged: true,
        }),
        provenanceJson: JSON.stringify({
          sourceArticleId: article.id,
          sourceVersionId: latestVersion?.id ?? null,
          transformationOrigin: "deterministic-channel-rules",
        }),
      },
    });

    await recordAudit(prisma, {
      projectId: project.id,
      action: "channelVariant.create",
      entityType: "channelVariant",
      entityId: variant.id,
      summary: `Создана версия для площадки «${channel.name}» (материал «${article.title}», исходник не изменён)`,
    });

    return actionOk(`Версия для площадки «${channel.name}» создана. Исходный материал не изменён.`);
  });
}

const saveStrategySchema = z.object({
  goal: z.string().trim().max(300).optional().or(z.literal("")),
  planningHorizon: z.enum(PLAN_HORIZONS),
  planningHorizonWeeks: z.coerce.number().int().min(1).max(52).optional(),
  evergreenRatio: z.coerce.number().int().min(0).max(100).optional(),
  promotionalMaxShare: z.coerce.number().int().min(0).max(100).optional(),
  automationLevel: z.enum(["RECOMMENDATIONS_ONLY", "DRAFT_PREPARATION", "AUTO_PRODUCTION"]),
});

/** Сохранить/создать стратегию (upsert по projectId). */
export async function saveStrategyAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("contentStrategy.save", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(saveStrategySchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const rubrics = formData
      .getAll("rubrics")
      .map(String)
      .map((s) => s.trim())
      .filter(Boolean);
    const preferredDays = formData.getAll("preferredDays").map(String).filter(Boolean);
    const channelFrequency: Record<string, number> = {};
    for (const [key, value] of formData.entries()) {
      if (key.startsWith("freq_")) {
        const channelId = key.slice("freq_".length);
        const num = Number(value);
        if (channelId && Number.isFinite(num) && num >= 0 && num <= 14) {
          channelFrequency[channelId] = Math.floor(num);
        }
      }
    }

    const data = {
      goal: parsed.data.goal || null,
      planningHorizon: parsed.data.planningHorizon,
      planningHorizonWeeks: parsed.data.planningHorizonWeeks ?? 4,
      rubricsJson: JSON.stringify(rubrics),
      channelFrequencyJson: JSON.stringify(channelFrequency),
      evergreenRatio: parsed.data.evergreenRatio ?? 50,
      promotionalMaxShare: parsed.data.promotionalMaxShare ?? 20,
      preferredDaysJson: JSON.stringify(preferredDays),
      automationLevel: parsed.data.automationLevel,
    };

    await prisma.contentStrategy.upsert({
      where: { projectId: project.id },
      create: { projectId: project.id, ...data },
      update: data,
    });

    await recordAudit(prisma, {
      projectId: project.id,
      action: "contentStrategy.save",
      entityType: "contentStrategy",
      entityId: project.id,
      summary: "Сохранена контент-стратегия",
      details: { rubrics, automationLevel: parsed.data.automationLevel },
    });

    return actionOk("Стратегия сохранена.");
  });
}
