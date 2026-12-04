"use server";

import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { recordAudit } from "@/lib/audit";
import { actionOk, actionFail, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { z } from "zod";
import {
  CAMPAIGN_STATUSES,
  CAMPAIGN_TYPES,
  AFTER_END_ACTIONS,
  RECURRENCE_MODES,
  isCampaignActive,
  toCampaignDomain,
  standaloneSlotsPerWeek,
} from "@/lib/campaign";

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
});

function parseDate(value: string): Date | null {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function createCampaignAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("campaign.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(campaignSchema, Object.fromEntries(formData));
    if (!parsed.success) return parsed.state;

    const startAt = parseDate(parsed.data.startAt);
    const endAt = parseDate(parsed.data.endAt);
    if (!startAt) return actionFail("Некорректная дата начала.", { startAt: ["Некорректная дата."] });
    if (!endAt) return actionFail("Некорректная дата окончания.", { endAt: ["Некорректная дата."] });
    if (endAt <= startAt) {
      return actionFail("Дата окончания должна быть позже даты начала.", {
        endAt: ["Окончание должно быть позже начала."],
      });
    }

    const channelIds = formData.getAll("channelIds").map(String).filter(Boolean);
    const rubricIds = formData.getAll("rubricIds").map(String).filter(Boolean);

    const campaign = await prisma.campaign.create({
      data: {
        projectId: project.id,
        name: parsed.data.name,
        description: parsed.data.description || null,
        campaignType: parsed.data.campaignType,
        status: "DRAFT",
        startAt,
        endAt,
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
        // «запрещены гарантии результата» — стандартное ограничение akционной кампании.
        forbiddenClaimsJson: JSON.stringify(
          parsed.data.forbiddenClaims
            ? parsed.data.forbiddenClaims.split("\n").map((s) => s.trim()).filter(Boolean)
            : ["гарантия результата", "гарантируем результат"],
        ),
        provenanceJson: JSON.stringify({ createdBy: "local-user", source: "manual" }),
      },
    });

    await recordAudit(prisma, {
      projectId: project.id,
      action: "campaign.create",
      entityType: "campaign",
      entityId: campaign.id,
      summary: `Создана кампания «${campaign.name}» (${parsed.data.campaignType})`,
      details: { startAt: startAt.toISOString(), endAt: endAt.toISOString(), recurrenceMode: parsed.data.recurrenceMode },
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

    const updated = await prisma.campaign.update({
      where: { id: campaign.id },
      data: { status: parsed.data.status },
    });
    void updated;

    await recordAudit(prisma, {
      projectId: project.id,
      action: "campaign.transition",
      entityType: "campaign",
      entityId: campaign.id,
      summary: `Статус кампании «${campaign.name}»: ${campaign.status} → ${parsed.data.status}`,
    });

    return actionOk(`Статус кампании «${updated.name}» обновлён.`);
  });
}

/**
 * Идемпотентное применение кампании к материалу: создаёт CampaignVariant,
 * не мутируя исходный Article/ArticleVersion. @@unique([campaignId, articleId])
 * защищает от дублей при повторном submit.
 */
export async function applyCampaignToArticleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("campaign.applyToArticle", async () => {
    const project = await getDefaultProject();
    const campaignId = String(formData.get("campaignId") ?? "");
    const articleId = String(formData.get("articleId") ?? "");
    const slotId = String(formData.get("slotId") ?? "") || null;
    if (!campaignId || !articleId) return actionFail("Укажите кампанию и материал.");

    const [campaign, article] = await Promise.all([
      prisma.campaign.findFirst({ where: { id: campaignId, projectId: project.id } }),
      prisma.article.findFirst({ where: { id: articleId, projectId: project.id } }),
    ]);
    if (!campaign) return actionFail("Кампания не найдена.");
    if (!article) return actionFail("Материал не найден.");

    const domain = toCampaignDomain(campaign);
    const now = new Date();
    if (!isCampaignActive(domain, now)) {
      const inFuture = now < campaign.startAt;
      return actionFail(
        inFuture
          ? `Кампания «${campaign.name}» ещё не началась (${campaign.startAt.toLocaleDateString("ru-RU")}). Вставки не создаются.`
          : `Кампания «${campaign.name}» завершилась ${campaign.endAt.toLocaleDateString("ru-RU")}. Новые вставки не создаются.`,
      );
    }

    const latestVersion = await prisma.articleVersion.findFirst({
      where: { articleId: article.id },
      orderBy: { version: "desc" },
    });

    // Идемпотентность: upsert по @@unique([campaignId, articleId]).
    const existing = await prisma.campaignVariant.findUnique({
      where: { campaignId_articleId: { campaignId: campaign.id, articleId: article.id } },
    });
    if (existing) {
      return actionOk("Вариант кампании уже существует — дубликат не создан.");
    }

    const variant = await prisma.campaignVariant.create({
      data: {
        projectId: project.id,
        campaignId: campaign.id,
        slotId,
        sourceArticleId: article.id,
        sourceVersionId: latestVersion?.id ?? null,
        articleId: article.id,
        appliedRulesJson: JSON.stringify({
          recurrenceMode: campaign.recurrenceMode,
          everyNMaterials: campaign.everyNMaterials,
          offerText: campaign.offerText,
          callToAction: campaign.callToAction,
          forbiddenClaims: JSON.parse(campaign.forbiddenClaimsJson),
        }),
        modifierDiffJson: JSON.stringify({
          note: "Мягкое упоминание кампании добавлено в вариант; исходный материал не изменён.",
          sourceUnchanged: true,
        }),
        validUntil: campaign.endAt,
        status: "DRAFT",
        provenanceJson: JSON.stringify({
          createdBy: "local-user",
          campaign: campaign.name,
          campaignVersion: campaign.version,
          sourceArticleId: article.id,
          sourceVersionId: latestVersion?.id ?? null,
        }),
      },
    });

    await recordAudit(prisma, {
      projectId: project.id,
      action: "campaign.applyToArticle",
      entityType: "campaignVariant",
      entityId: variant.id,
      summary: `Кампания «${campaign.name}» применена к материалу «${article.title}» (вариант, исходник не изменён)`,
      details: { sourceArticleId: article.id, sourceVersionId: latestVersion?.id ?? null },
    });

    return actionOk("Создан вариант материала под кампанию. Исходный материал не изменён.");
  });
}

/** Исключить материал из кампании (manual override, сохраняется в audit). */
export async function excludeFromCampaignAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("campaign.excludeSlot", async () => {
    const project = await getDefaultProject();
    const slotId = String(formData.get("slotId") ?? "");
    const campaignId = String(formData.get("campaignId") ?? "");
    if (!slotId) return actionFail("Укажите место плана.");

    const slot = await prisma.contentPlanSlot.findFirst({
      where: { id: slotId, projectId: project.id },
    });
    if (!slot) return actionFail("Место плана не найдено.");

    const updated = await prisma.contentPlanSlot.update({
      where: { id: slot.id },
      data: { campaignExcluded: true, campaignId: null, manualOverride: true },
    });
    void updated;

    await recordAudit(prisma, {
      projectId: project.id,
      action: "campaign.excludeSlot",
      entityType: "contentPlanSlot",
      entityId: slot.id,
      summary: "Материал вручную исключён из кампании",
      details: { campaignId: campaignId || slot.campaignId },
    });

    return actionOk("Материал исключён из кампании. Обычный план действует без вставок.");
  });
}

/** Предложить применение кампании к местам плана (read-only, для UI). */
export async function previewCampaignApplicationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("campaign.preview", async () => {
    const project = await getDefaultProject();
    const campaignId = String(formData.get("campaignId") ?? "");
    const campaign = await prisma.campaign.findFirst({
      where: { id: campaignId, projectId: project.id },
    });
    if (!campaign) return actionFail("Кампания не найдена.");

    const domain = toCampaignDomain(campaign);
    const now = new Date();
    const lines: string[] = [];
    lines.push(
      isCampaignActive(domain, now)
        ? `Кампания активна до ${campaign.endAt.toLocaleDateString("ru-RU")}.`
        : now < campaign.startAt
          ? `Кампания начнётся ${campaign.startAt.toLocaleDateString("ru-RU")} — до начала не применяется.`
          : `Кампания завершилась ${campaign.endAt.toLocaleDateString("ru-RU")} — новые вставки не создаются.`,
    );
    const perWeek = standaloneSlotsPerWeek(domain, now);
    if (perWeek > 0) lines.push(`Отдельных акционных материалов: ${perWeek} в неделю.`);
    if (domain.everyNMaterials) lines.push(`Мягкое упоминание: каждый ${domain.everyNMaterials}-й обычный материал.`);
    if (domain.forbiddenClaims.length > 0) lines.push(`Запрещены формулировки: ${domain.forbiddenClaims.join("; ")}.`);

    return actionOk(lines.join(" "));
  });
}
