"use server";

import { getDefaultProject } from "@/lib/project";
import { actionOk, actionFail, parseWith, runAction, type ActionState } from "@/lib/action-result";
import {
  CAMPAIGN_STATUSES,
  CAMPAIGN_TYPES,
  AFTER_END_ACTIONS,
  RECURRENCE_MODES,
  parseCampaignBoundary,
} from "@/lib/campaign";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import {
  applyCampaignToArticleService,
  excludeSlotFromCampaignService,
  previewCampaignApplicationService,
} from "@/lib/planning-service";

const CAMPAIGN_TIMEZONES = [
  "Europe/Moscow",
  "Europe/Kaliningrad",
  "Europe/Samara",
  "Asia/Yekaterinburg",
  "Asia/Novosibirsk",
  "Asia/Krasnoyarsk",
  "Asia/Irkutsk",
  "Asia/Vladivostok",
] as const;

const campaignSchema = z.object({
  name: z.string().trim().min(2, "Укажите название кампании (минимум 2 символа).").max(120, "Слишком длинное название."),
  description: z.string().trim().max(2000, "Слишком длинное описание.").optional().or(z.literal("")),
  campaignType: z.enum(CAMPAIGN_TYPES),
  startAt: z.string().min(1, "Укажите дату начала."),
  endAt: z.string().min(1, "Укажите дату окончания."),
  offerText: z.string().trim().max(500).optional().or(z.literal("")),
  callToAction: z.string().trim().max(200).optional().or(z.literal("")),
  promoCode: z.string().trim().max(60).optional().or(z.literal("")),
  recurrenceMode: z.enum(RECURRENCE_MODES),
  everyNMaterials: z.coerce.number().int().min(2, "Каждый N-й: минимум 2.").max(50).optional(),
  standalonePerWeek: z.coerce.number().int().min(0).max(20).optional(),
  maxMentions: z.coerce.number().int().min(1).max(1000).optional(),
  afterEndAction: z.enum(AFTER_END_ACTIONS),
  forbiddenClaims: z.string().trim().max(1000).optional().or(z.literal("")),
  priority: z.coerce.number().int().min(1, "Приоритет: 1 — наивысший.").max(9).optional(),
  timezone: z.enum(CAMPAIGN_TIMEZONES).optional(),
});

/**
 * Создание кампании. Даты-только трактуются в таймзоне кампании:
 * startAt — начало дня, endAt — конец дня (включительно), а не зона процесса.
 */
export async function createCampaignAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("campaign.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(campaignSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const timezone = parsed.data.timezone ?? "Europe/Moscow";
    const startAt = parseCampaignBoundary(parsed.data.startAt, timezone, "start");
    const endAt = parseCampaignBoundary(parsed.data.endAt, timezone, "end");
    if (!startAt) return actionFail("Некорректная дата начала.", { startAt: ["Некорректная дата."] });
    if (!endAt) return actionFail("Некорректная дата окончания.", { endAt: ["Некорректная дата."] });
    if (endAt <= startAt) {
      return actionFail("Дата окончания должна быть позже даты начала.", {
        endAt: ["Окончание должно быть позже начала."],
      });
    }

    const channelIds = formData.getAll("channelIds").map(String).filter(Boolean);
    const rubricIds = formData.getAll("rubricIds").map(String).filter(Boolean);
    const topicIds = formData.getAll("topicIds").map(String).filter(Boolean);

    // Изоляция: каналы и темы должны принадлежать проекту.
    if (channelIds.length > 0) {
      const own = await prisma.channel.count({ where: { id: { in: channelIds }, projectId: project.id } });
      if (own !== channelIds.length) return actionFail("Часть каналов не найдена в этом проекте.");
    }
    if (topicIds.length > 0) {
      const own = await prisma.topic.count({ where: { id: { in: topicIds }, projectId: project.id } });
      if (own !== topicIds.length) return actionFail("Часть тем не найдена в этом проекте.");
    }

    const campaign = await prisma.campaign.create({
      data: {
        projectId: project.id,
        name: parsed.data.name,
        description: parsed.data.description || null,
        campaignType: parsed.data.campaignType,
        status: "DRAFT",
        startAt,
        endAt,
        timezone,
        priority: parsed.data.priority ?? 3,
        offerText: parsed.data.offerText || null,
        callToAction: parsed.data.callToAction || null,
        promoCode: parsed.data.promoCode || null,
        recurrenceMode: parsed.data.recurrenceMode,
        everyNMaterials: parsed.data.everyNMaterials ?? null,
        standalonePerWeek: parsed.data.standalonePerWeek ?? null,
        maxMentions: parsed.data.maxMentions ?? null,
        afterEndAction: parsed.data.afterEndAction,
        channelIdsJson: JSON.stringify(channelIds),
        rubricIdsJson: JSON.stringify(rubricIds),
        topicIdsJson: JSON.stringify(topicIds),
        forbiddenClaimsJson: JSON.stringify(
          parsed.data.forbiddenClaims
            ? parsed.data.forbiddenClaims.split("\n").map((s) => s.trim()).filter(Boolean)
            : ["гарантия результата", "гарантируем результат"],
        ),
        provenanceJson: JSON.stringify({
          createdBy: "local-user",
          source: "manual",
          boundarySemantics: "date-only — локальный день таймзоны кампании; startAt/endAt включительно",
        }),
      },
    });

    await recordAudit(prisma, {
      projectId: project.id,
      action: "campaign.create",
      entityType: "campaign",
      entityId: campaign.id,
      summary: `Создана кампания «${campaign.name}» (${parsed.data.campaignType})`,
      details: {
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        timezone,
        priority: campaign.priority,
        recurrenceMode: parsed.data.recurrenceMode,
      },
    });

    return actionOk(`Кампания «${campaign.name}» создана (статус: черновик).`);
  });
}

const campaignTransitionSchema = z.object({
  campaignId: z.string().min(1),
  status: z.enum(CAMPAIGN_STATUSES),
});

export async function transitionCampaignAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("campaign.transition", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(campaignTransitionSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const campaign = await prisma.campaign.findFirst({
      where: { id: parsed.data.campaignId, projectId: project.id },
    });
    if (!campaign) return actionFail("Кампания не найдена.");

    if (parsed.data.status === "ACTIVE" && campaign.status === "FINISHED") {
      return actionFail("Завершённая кампания не может быть активирована снова. Создайте новую.");
    }

    // Версия инкрементируется при каждом изменении статуса (optimistic concurrency).
    const updated = await prisma.campaign.update({
      where: { id: campaign.id },
      data: { status: parsed.data.status, version: { increment: 1 } },
    });

    await recordAudit(prisma, {
      projectId: project.id,
      action: "campaign.transition",
      entityType: "campaign",
      entityId: campaign.id,
      summary: `Статус кампании «${campaign.name}»: ${campaign.status} → ${parsed.data.status}`,
      details: { from: campaign.status, to: parsed.data.status, version: updated.version },
    });

    return actionOk(`Статус кампании «${updated.name}» обновлён (${updated.version}-я версия).`);
  });
}

const applyCampaignSchema = z.object({
  campaignId: z.string().min(1),
  articleId: z.string().min(1),
  slotId: z.string().optional(),
  operationId: z.string().trim().min(3, "Идентификатор операции обязателен."),
});

/**
 * Применение кампании к материалу через производственный сервис:
 * вариант (не мутация ArticleVersion), идемпотентность, MANUAL_PLACEMENT —
 * только через это явное действие пользователя.
 */
export async function applyCampaignToArticleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("campaign.applyToArticle", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(applyCampaignSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const result = await applyCampaignToArticleService({
      projectId: project.id,
      campaignId: parsed.data.campaignId,
      articleId: parsed.data.articleId,
      slotId: parsed.data.slotId || null,
      operationId: parsed.data.operationId,
      manual: true,
    });
    if (!result.ok) return actionFail(result.message, result.fieldErrors);
    return actionOk(result.message);
  });
}

const excludeSchema = z.object({
  slotId: z.string().min(1),
  reason: z.string().trim().max(500).optional(),
});

/** Исключить материал из кампании (manual override, фиксируется в audit). */
export async function excludeFromCampaignAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("campaign.excludeSlot", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(excludeSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const result = await excludeSlotFromCampaignService({
      projectId: project.id,
      slotId: parsed.data.slotId,
      reason: parsed.data.reason,
    });
    if (!result.ok) return actionFail(result.message);
    return actionOk(result.message);
  });
}

const previewSchema = z.object({
  campaignId: z.string().min(1),
});

/**
 * Preview применения кампании к местам плана (read-only): затронутые слоты,
 * причины, конфликты, предупреждения о конфигурации.
 */
export async function previewCampaignApplicationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("campaign.preview", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(previewSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const result = await previewCampaignApplicationService({
      projectId: project.id,
      campaignId: parsed.data.campaignId,
    });
    if (!result.ok) return actionFail(result.message);
    const preview = result.data;
    if (!preview) return actionFail("Не удалось построить preview.");
    const appliedCount = preview.affectedSlots.filter((s) => s.applied).length;
    const lines = [
      `Кампания «${preview.name}»: ${preview.active ? "активна" : `статус ${preview.status}`} период ${preview.period}.`,
      `Затронутых мест: ${preview.affectedSlots.length}, применяется к ${appliedCount}.`,
      `Отдельных акционных материалов: ${preview.perWeek} в нед.; режим: ${preview.mode}.`,
    ];
    if (preview.everyN) lines.push(`Мягкое упоминание: каждый ${preview.everyN}-й материал.`);
    if (preview.warnings.length > 0) lines.push(`Предупреждения: ${preview.warnings.join(" ")}`);
    if (preview.conflicts.length > 0) lines.push(`Конфликты: ${preview.conflicts.slice(0, 3).join(" ")}`);
    return actionOk(lines.join(" "));
  });
}
