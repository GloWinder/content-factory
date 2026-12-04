/**
 * Кампании: доменная логика без обращения к БД.
 *
 * Принципы:
 * - кампания никогда не мутирует исходные Topic/Brief/ArticleVersion;
 * - период [startAt; endAt] включителен с обеих сторон; при вводе только даты
 *   startAt — начало локального дня, endAt — конец локального дня в таймзоне
 *   кампании (Campaign.timezone), а не таймзона процесса;
 * - MANUAL_PLACEMENT никогда не применяется автоматически;
 * - STANDALONE_ONLY не вставляет модификатор в обычные материалы — только
 *   отдельные акционные слоты;
 * - SELECTED_RUBRICS/SELECTED_TOPICS — списки включения, не исключения;
 * - при нескольких подходящих кампаниях победитель определяется детерминированно
 *   (priority → специфичность → createdAt → id), а не порядком массива;
 * - everyNMaterials < 2 — неконфигурация: кампания не применяется, warning.
 */

import type { Prisma } from "@prisma/client";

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
  priority: number;
  timezone: string;
  createdAt: Date;
};

export type EffectiveCampaign = {
  campaign: CampaignDomain;
  applied: boolean;
  reason: string;
};

/** Слот, к которому примеряется кампания. */
export type CampaignSlot = {
  scheduledAt: Date;
  channelId: string | null;
  rubric: string | null;
  topicId: string | null;
  campaignExcluded: boolean;
};

export type CampaignSlotOptions = {
  /** Порядковый индекс материала в канале (для «каждый N-й»). */
  materialIndex?: number;
  /** Сколько упоминаний уже создано (для maxMentions). */
  mentionsSoFar?: number;
  /** true, когда кампанию применяет явное действие пользователя. */
  manual?: boolean;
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
  priority?: number | null;
  timezone?: string | null;
  createdAt?: Date | null;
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
    priority: raw.priority ?? 3,
    timezone: raw.timezone ?? "Europe/Moscow",
    createdAt: raw.createdAt ?? new Date(0),
  };
}

// ---------------------------------------------------------------------------
// Таймзоны: Campaign.timezone — источник истины, не локальная зона процесса.
// ---------------------------------------------------------------------------

function tzOffsetMs(instant: Date, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = dtf.formatToParts(instant);
  const map: Record<string, string> = {};
  for (const part of parts) map[part.type] = part.value;
  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour) % 24,
    Number(map.minute),
    Number(map.second),
  );
  return asUtc - instant.getTime();
}

/**
 * Границы календарного дня в указанной таймзоне.
 * dateStr — «YYYY-MM-DD». start — 00:00:00.000, end — 23:59:59.999 локального
 * времени, оба возвращаются как UTC-инстанты.
 */
export function zonedDayBounds(dateStr: string, timeZone: string): {
  start: Date;
  end: Date;
} {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new Error(`Некорректная дата: ${dateStr}`);
  }
  const wall = Date.parse(`${dateStr}T00:00:00Z`);
  // Двух итераций достаточно: смещение зоны меняется максимум раз в день.
  let offset = tzOffsetMs(new Date(wall), timeZone);
  let startMs = wall - offset;
  offset = tzOffsetMs(new Date(startMs), timeZone);
  startMs = wall - offset;
  return { start: new Date(startMs), end: new Date(startMs + 86_399_999) };
}

/**
 * Настенное время в указанной таймзоне: date-only — 00:00,
 * «YYYY-MM-DDTHH:mm[:ss]» — указанное время. Возвращает UTC-инстант.
 * Используется для планирования слотов независимо от зоны процесса.
 */
export function zonedDateTime(value: string, timeZone: string): Date | null {
  return parseCampaignBoundary(value, timeZone, "start");
}

/**
 * Разбор границы периода кампании.
 * Только дата («2026-12-01») — локальный день в таймзоне кампании:
 * start → начало дня, end → конец дня (включительно).
 * Дата со временем («2026-12-01T10:00») — точный инстант.
 */
export function parseCampaignBoundary(
  value: string,
  timeZone: string,
  kind: "start" | "end",
): Date | null {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    try {
      const bounds = zonedDayBounds(trimmed, timeZone);
      return kind === "start" ? bounds.start : bounds.end;
    } catch {
      return null;
    }
  }
  // Дата со временем. Если зона не указана явно (нет Z / ±hh:mm),
  // время трактуется как настенное в таймзоне кампании, а не процесса.
  const naive = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (naive) {
    try {
      const seconds = naive[6] ?? "00";
      const dateStr = `${naive[1]}-${naive[2]}-${naive[3]}`;
      const wall = Date.parse(`${dateStr}T${naive[4]}:${naive[5]}:${seconds}Z`);
      let offset = tzOffsetMs(new Date(wall), timeZone);
      let instant = wall - offset;
      offset = tzOffsetMs(new Date(instant), timeZone);
      instant = wall - offset;
      return new Date(instant);
    } catch {
      return null;
    }
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

// ---------------------------------------------------------------------------
// Период активности и правила применения.
// ---------------------------------------------------------------------------

/** Активна ли кампания в момент времени (период + статус + enabled). */
export function isCampaignActive(campaign: CampaignDomain, at: Date): boolean {
  if (!campaign.enabled) return false;
  if (campaign.status !== "ACTIVE") return false;
  return at >= campaign.startAt && at <= campaign.endAt;
}

/** Специфичность правил: чем больше ограничений, тем уже правило. */
function specificity(campaign: CampaignDomain): number {
  let score = 0;
  if (campaign.channelIds.length > 0) score += 1;
  if (campaign.rubricIds.length > 0) score += 1;
  if (campaign.topicIds.length > 0) score += 1;
  if (campaign.recurrenceMode === "SELECTED_RUBRICS" || campaign.recurrenceMode === "SELECTED_TOPICS") {
    score += 1;
  }
  return score;
}

function compareCampaigns(a: CampaignDomain, b: CampaignDomain): number {
  // Меньший priority = выше приоритет (как у каналов проекта).
  if (a.priority !== b.priority) return a.priority - b.priority;
  const spec = specificity(b) - specificity(a);
  if (spec !== 0) return spec;
  const created = a.createdAt.getTime() - b.createdAt.getTime();
  if (created !== 0) return created;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export type CampaignSlotDecision = {
  /** Победитель: кампания, применяемая к слоту. */
  campaign: CampaignDomain | null;
  /** Все подходящие кампании до сортировки (для объяснения конфликта). */
  candidates: CampaignDomain[];
  /** Конфликты: кампании, претендовавшие на тот же слот. */
  conflicts: string[];
  /** Человекочитаемое объяснение решения. */
  reason: string;
};

/**
 * Детерминированное разрешение кампаний для одного слота.
 * Порядок: priority (меньше — выше) → специфичность правила → createdAt → id.
 * Не зависит от порядка входного массива.
 */
export function resolveCampaignForSlot(
  campaigns: CampaignDomain[],
  slot: CampaignSlot,
  options: CampaignSlotOptions = {},
): CampaignSlotDecision {
  const active = campaigns.filter((c) => isCampaignActive(c, slot.scheduledAt));
  if (active.length === 0) {
    return { campaign: null, candidates: [], conflicts: [], reason: "Нет активных кампаний." };
  }

  if (slot.campaignExcluded) {
    return {
      campaign: null,
      candidates: [],
      conflicts: [],
      reason: "Материал вручную исключён из кампаний.",
    };
  }

  const eligible: CampaignDomain[] = [];
  const skipReasons: string[] = [];
  for (const campaign of active) {
    const verdict = campaignEligibility(campaign, slot, options);
    if (verdict.eligible) eligible.push(campaign);
    else if (verdict.reason) skipReasons.push(verdict.reason);
  }

  if (eligible.length === 0) {
    return {
      campaign: null,
      candidates: [],
      conflicts: [],
      reason: skipReasons.length > 0 ? skipReasons.join(" ") : "Ни одна кампания не подходит к слоту.",
    };
  }

  const sorted = [...eligible].sort(compareCampaigns);
  const winner = sorted[0];
  const conflicts: string[] = [];
  if (sorted.length > 1) {
    for (const loser of sorted.slice(1)) {
      conflicts.push(
        `Кампания «${loser.name}» также претендовала на слот, применена «${winner.name}» ` +
          "(приоритет/специфичность правил).",
      );
    }
  }

  const everyN =
    winner.recurrenceMode === "EVERY_N_MATERIALS" || winner.recurrenceMode === "MIXED"
      ? `, правило: каждый ${winner.everyNMaterials}-й материал`
      : "";
  const reason =
    `Кампания «${winner.name}» действует с ${formatDate(winner.startAt)} по ${formatDate(winner.endAt)}${everyN}` +
    (options.manual ? ", применена вручную." : ".");

  return { campaign: winner, candidates: sorted, conflicts, reason };
}

function campaignEligibility(
  campaign: CampaignDomain,
  slot: CampaignSlot,
  options: CampaignSlotOptions,
): { eligible: boolean; reason: string } {
  const mode = campaign.recurrenceMode;

  // MANUAL_PLACEMENT: только явное действие пользователя.
  if (mode === "MANUAL_PLACEMENT" && !options.manual) {
    return { eligible: false, reason: `«${campaign.name}»: размещение только вручную.` };
  }

  // STANDALONE_ONLY: отдельные акционные слоты, без мягких вставок.
  if (mode === "STANDALONE_ONLY" && !options.manual) {
    return { eligible: false, reason: `«${campaign.name}»: только отдельные материалы.` };
  }

  // Каналы: пустой список = все каналы; слот без канала при таргетинге не подходит.
  if (campaign.channelIds.length > 0 && (!slot.channelId || !campaign.channelIds.includes(slot.channelId))) {
    return { eligible: false, reason: `«${campaign.name}»: слот вне каналов кампании.` };
  }

  // Рубрики: список включения. Слот без рубрики при таргетинге не подходит.
  if (campaign.rubricIds.length > 0 && (!slot.rubric || !campaign.rubricIds.includes(slot.rubric))) {
    return { eligible: false, reason: `«${campaign.name}»: рубрика слота не выбрана кампанией.` };
  }

  if (mode === "SELECTED_RUBRICS" && campaign.rubricIds.length === 0) {
    return { eligible: false, reason: `«${campaign.name}»: не выбраны рубрики для режима «В выбранных рубриках».` };
  }

  // Темы: список включения; слот без темы не подходит автоматически.
  if (campaign.topicIds.length > 0 && (!slot.topicId || !campaign.topicIds.includes(slot.topicId))) {
    return { eligible: false, reason: `«${campaign.name}»: тема слота не выбрана кампанией.` };
  }
  if (mode === "SELECTED_TOPICS") {
    if (campaign.topicIds.length === 0) {
      return { eligible: false, reason: `«${campaign.name}»: не выбраны темы для режима «В выбранных темах».` };
    }
    if (!slot.topicId || !campaign.topicIds.includes(slot.topicId)) {
      return { eligible: false, reason: `«${campaign.name}»: тема слота не входит в выбранные.` };
    }
  }

  // «Каждый N-й»: валидация N перед modulo.
  if (mode === "EVERY_N_MATERIALS" || mode === "MIXED") {
    const n = campaign.everyNMaterials;
    if (n === null || !Number.isInteger(n) || n < 2) {
      return {
        eligible: false,
        reason: `«${campaign.name}»: некорректный N (${n ?? "не задан"}), минимум 2. Кампания не применяется.`,
      };
    }
    const index = options.materialIndex ?? 0;
    if ((index + 1) % n !== 0) {
      return { eligible: false, reason: `«${campaign.name}»: не каждый ${n}-й материал.` };
    }
  }

  // Лимит упоминаний.
  if (campaign.maxMentions !== null && (options.mentionsSoFar ?? 0) >= campaign.maxMentions) {
    return { eligible: false, reason: `«${campaign.name}»: достигнут лимит упоминаний (${campaign.maxMentions}).` };
  }

  return { eligible: true, reason: "" };
}

/**
 * Совместимая обёртка над resolveCampaignForSlot: возвращает решение
 * с applied или null, когда кампания не применяется.
 */
export function effectiveCampaign(
  campaigns: CampaignDomain[],
  slot: CampaignSlot,
  options: CampaignSlotOptions = {},
): EffectiveCampaign | null {
  const decision = resolveCampaignForSlot(campaigns, slot, options);
  if (!decision.campaign) return null;
  return { campaign: decision.campaign, applied: true, reason: decision.reason };
}

/** Сколько отдельных акционных материалов в неделю требует кампания. */
export function standaloneSlotsPerWeek(campaign: CampaignDomain, scheduledAt: Date): number {
  if (!isCampaignActive(campaign, scheduledAt)) return 0;
  const mode = campaign.recurrenceMode;
  if (mode !== "STANDALONE_ONLY" && mode !== "MIXED") return 0;
  const perWeek = campaign.standalonePerWeek ?? 0;
  if (!Number.isInteger(perWeek) || perWeek < 0) return 0;
  return perWeek;
}

/** Предупреждения о некорректной конфигурации кампании (для preview/генерации). */
export function campaignConfigWarnings(campaign: CampaignDomain): string[] {
  const warnings: string[] = [];
  const mode = campaign.recurrenceMode;
  if ((mode === "EVERY_N_MATERIALS" || mode === "MIXED") && campaign.everyNMaterials !== null) {
    if (!Number.isInteger(campaign.everyNMaterials) || campaign.everyNMaterials < 2) {
      warnings.push(
        `«${campaign.name}»: everyNMaterials=${campaign.everyNMaterials} (минимум 2) — кампания не применяется автоматически.`,
      );
    }
  }
  if (mode === "STANDALONE_ONLY" || mode === "MIXED") {
    if (campaign.standalonePerWeek !== null && (!Number.isInteger(campaign.standalonePerWeek) || campaign.standalonePerWeek < 0)) {
      warnings.push(`«${campaign.name}»: некорректный standalonePerWeek.`);
    }
  }
  if (campaign.endAt <= campaign.startAt) {
    warnings.push(`«${campaign.name}»: окончание раньше начала.`);
  }
  return warnings;
}

/** Что происходит после окончания кампании. */
export function afterEndBehavior(
  campaign: CampaignDomain,
  at: Date,
): { ended: boolean; action: string; description: string } {
  const ended = at > campaign.endAt;
  return {
    ended,
    action: campaign.afterEndAction,
    description: ended
      ? `Кампания «${campaign.name}» завершилась ${formatDate(campaign.endAt)}. ${
          AFTER_END_ACTION_LABELS[campaign.afterEndAction as AfterEndAction] ?? campaign.afterEndAction
        }.`
      : `Кампания «${campaign.name}» действует до ${formatDate(campaign.endAt)}.`,
  };
}

function formatDate(date: Date): string {
  return date.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });
}

/** Выборка доменных кампаний из БД (для сервисов и страниц). */
export async function loadCampaignDomains(
  tx: Pick<Prisma.TransactionClient, "campaign">,
  projectId: string,
): Promise<CampaignDomain[]> {
  const rows = await tx.campaign.findMany({
    where: { projectId },
    orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
  });
  return rows.map((row) => toCampaignDomain(row));
}
