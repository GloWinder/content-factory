/**
 * Кампании: доменная логика без обращения к БД.
 *
 * Принципы этапа:
 * - кампания никогда не мутирует исходные Topic/Brief/ArticleVersion;
 * - вне периода [startAt; endAt] кампания не применяется;
 * - после окончания новые вставки не создаются (afterEndAction);
 * - каждое решение объяснимо: effectiveCampaign возвращает причину.
 */

export const CAMPAIGN_TYPES = [
  "PROMOTION",
  "SEASONAL",
  "EVENT",
  "ANNOUNCEMENT",
  "REPUTATION",
  "EDUCATIONAL_SERIES",
  "PRODUCT_LAUNCH",
  "CUSTOM",
] as const;
export type CampaignType = (typeof CAMPAIGN_TYPES)[number];

export const CAMPAIGN_STATUSES = [
  "DRAFT",
  "READY",
  "ACTIVE",
  "PAUSED",
  "FINISHED",
  "CANCELED",
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const RECURRENCE_MODES = [
  "STANDALONE_ONLY",
  "EVERY_N_MATERIALS",
  "SELECTED_RUBRICS",
  "SELECTED_TOPICS",
  "MANUAL_PLACEMENT",
  "MIXED",
] as const;
export type RecurrenceMode = (typeof RECURRENCE_MODES)[number];

export const AFTER_END_ACTIONS = [
  "STOP_INSERTIONS",
  "CANCEL_UNPUBLISHED_VARIANTS",
  "RETURN_TO_BASE_PLAN",
  "REQUIRE_REVIEW",
] as const;
export type AfterEndAction = (typeof AFTER_END_ACTIONS)[number];

export const CAMPAIGN_TYPE_LABELS: Record<CampaignType, string> = {
  PROMOTION: "Акционная",
  SEASONAL: "Сезонная",
  EVENT: "Событийная",
  ANNOUNCEMENT: "Анонс",
  REPUTATION: "Репутационная",
  EDUCATIONAL_SERIES: "Обучающая серия",
  PRODUCT_LAUNCH: "Запуск продукта",
  CUSTOM: "Другая",
};

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  DRAFT: "Черновик",
  READY: "Готова",
  ACTIVE: "Активна",
  PAUSED: "Приостановлена",
  FINISHED: "Завершена",
  CANCELED: "Отменена",
};

export const RECURRENCE_MODE_LABELS: Record<RecurrenceMode, string> = {
  STANDALONE_ONLY: "Только отдельные материалы",
  EVERY_N_MATERIALS: "Каждый N-й обычный материал",
  SELECTED_RUBRICS: "В выбранных рубриках",
  SELECTED_TOPICS: "В выбранных темах",
  MANUAL_PLACEMENT: "Только вручную",
  MIXED: "Комбинированная",
};

export const AFTER_END_ACTION_LABELS: Record<AfterEndAction, string> = {
  STOP_INSERTIONS: "Прекратить вставки",
  CANCEL_UNPUBLISHED_VARIANTS: "Отменить неопубликованные версии",
  RETURN_TO_BASE_PLAN: "Вернуть обычный план",
  REQUIRE_REVIEW: "Требовать проверку",
};

/** Доменное представление кампании (поля из БД + распарсенные JSON). */
export type CampaignDomain = {
  id: string;
  name: string;
  campaignType: string;
  status: string;
  startAt: Date;
  endAt: Date;
  enabled: boolean;
  recurrenceMode: string;
  everyNMaterials: number | null;
  standalonePerWeek: number | null;
  maxMentions: number | null;
  channelIds: string[];
  rubricIds: string[];
  topicIds: string[];
  forbiddenClaims: string[];
  requiredClaims: string[];
  offerText: string | null;
  callToAction: string | null;
  afterEndAction: string;
};

export type EffectiveCampaign = {
  campaign: CampaignDomain;
  applied: boolean;
  reason: string;
};

function parseArray(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/** Нормализация записи БД в доменную модель. */
export function toCampaignDomain(raw: {
  id: string;
  name: string;
  campaignType: string;
  status: string;
  startAt: Date;
  endAt: Date;
  enabled: boolean;
  recurrenceMode: string;
  everyNMaterials: number | null;
  standalonePerWeek: number | null;
  maxMentions: number | null;
  channelIdsJson: string;
  rubricIdsJson: string;
  topicIdsJson: string;
  forbiddenClaimsJson: string;
  requiredClaimsJson: string;
  offerText: string | null;
  callToAction: string | null;
  afterEndAction: string;
}): CampaignDomain {
  return {
    id: raw.id,
    name: raw.name,
    campaignType: raw.campaignType,
    status: raw.status,
    startAt: raw.startAt,
    endAt: raw.endAt,
    enabled: raw.enabled,
    recurrenceMode: raw.recurrenceMode,
    everyNMaterials: raw.everyNMaterials,
    standalonePerWeek: raw.standalonePerWeek,
    maxMentions: raw.maxMentions,
    channelIds: parseArray(raw.channelIdsJson),
    rubricIds: parseArray(raw.rubricIdsJson),
    topicIds: parseArray(raw.topicIdsJson),
    forbiddenClaims: parseArray(raw.forbiddenClaimsJson),
    requiredClaims: parseArray(raw.requiredClaimsJson),
    offerText: raw.offerText,
    callToAction: raw.callToAction,
    afterEndAction: raw.afterEndAction,
  };
}

/** Активна ли кампания в момент времени (период + статус + enabled). */
export function isCampaignActive(campaign: CampaignDomain, at: Date): boolean {
  if (!campaign.enabled) return false;
  if (campaign.status !== "ACTIVE") return false;
  return at >= campaign.startAt && at <= campaign.endAt;
}

/**
 * Применяется ли кампания к конкретному месту плана.
 * Возвращает решение с объяснением (why), а не только boolean.
 */
export function effectiveCampaign(
  campaigns: CampaignDomain[],
  slot: { scheduledAt: Date; channelId: string | null; rubric: string | null; topicId: string | null; campaignExcluded: boolean },
  options: { materialIndex?: number; mentionsSoFar?: number } = {},
): EffectiveCampaign | null {
  const active = campaigns.filter((c) => isCampaignActive(c, slot.scheduledAt));
  if (active.length === 0) return null;

  for (const campaign of active) {
    if (slot.campaignExcluded) {
      return { campaign, applied: false, reason: "Материал вручную исключён из кампании." };
    }
    // Каналы: пустой список = все каналы проекта.
    if (campaign.channelIds.length > 0 && slot.channelId && !campaign.channelIds.includes(slot.channelId)) {
      continue;
    }
    // Рубрики могут быть исключены (rubricIds трактуется как «не применять в этих рубриках»).
    if (campaign.rubricIds.length > 0 && slot.rubric && campaign.rubricIds.includes(slot.rubric)) {
      continue;
    }
    // Режим «каждый N-й материал».
    if (campaign.recurrenceMode === "EVERY_N_MATERIALS" || campaign.recurrenceMode === "MIXED") {
      const n = campaign.everyNMaterials ?? 3;
      const index = options.materialIndex ?? 0;
      if ((index + 1) % n !== 0) continue;
    }
    // Режим «выбранные темы».
    if (campaign.recurrenceMode === "SELECTED_TOPICS" && slot.topicId && !campaign.topicIds.includes(slot.topicId)) {
      continue;
    }
    // Лимит упоминаний.
    if (campaign.maxMentions !== null && (options.mentionsSoFar ?? 0) >= campaign.maxMentions) {
      continue;
    }
    return {
      campaign,
      applied: true,
      reason: `Кампания «${campaign.name}» действует с ${formatDate(campaign.startAt)} по ${formatDate(campaign.endAt)}${
        campaign.recurrenceMode === "EVERY_N_MATERIALS" || campaign.recurrenceMode === "MIXED"
          ? `, правило: каждый ${campaign.everyNMaterials ?? 3}-й материал`
          : ""
      }.`,
    };
  }
  return null;
}

/** Сколько отдельных акционных материалов в неделю требует кампания. */
export function standaloneSlotsPerWeek(campaign: CampaignDomain, scheduledAt: Date): number {
  if (!isCampaignActive(campaign, scheduledAt)) return 0;
  const mode = campaign.recurrenceMode;
  if (mode !== "STANDALONE_ONLY" && mode !== "MIXED") return 0;
  return campaign.standalonePerWeek ?? 0;
}

/** Что происходит после окончания кампании. */
export function afterEndBehavior(campaign: CampaignDomain, at: Date): { ended: boolean; action: string; description: string } {
  const ended = at > campaign.endAt;
  return {
    ended,
    action: campaign.afterEndAction,
    description: ended
      ? `Кампания «${campaign.name}» завершилась ${formatDate(campaign.endAt)}. ${AFTER_END_ACTION_LABELS[campaign.afterEndAction as AfterEndAction] ?? campaign.afterEndAction}.`
      : `Кампания «${campaign.name}» действует до ${formatDate(campaign.endAt)}.`,
  };
}

function formatDate(date: Date): string {
  return date.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });
}
