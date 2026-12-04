/**
 * Производственный контур планирования: кампании, план, слоты, варианты
 * и публикационные комплекты.
 *
 * Это ЕДИНСТВЕННЫЙ путь изменения данных планирования. Функции вызывают:
 * - server actions (src/actions/planning.ts) — пользовательский UI;
 * - E2E-сценарии (scripts/e2e-campaign-calendar.ts) — production path.
 * Прямая запись в таблицы планирования через prisma минуя этот слой запрещена.
 *
 * Гарантии:
 * - транзакции: план+слоты, стратегия+пометки, комплект — атомарны;
 * - идемпотентность: generatorKey/operationId и unique-констрейнты на уровне БД;
 * - изоляция проектов: каждая сущность проверяется на принадлежность projectId;
 * - честность: без исследования — честная пометка, без текста — «ручная адаптация»;
 * - bounded limits: число слотов/каналов ограничено, бесконтрольной генерации нет;
 * - version checks: optimistic concurrency для стратегии;
 * - кампании: детерминированное разрешение (priority → специфичность → createdAt),
 *   timezone кампании, а не процесса; MANUAL_PLACEMENT — только вручную.
 */

import { prisma } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import {
  executionContextForAudit,
  type ExecutionContext,
} from "@/lib/execution-context";
import {
  closeOpenDecisionsForEntity,
  createDecisionRequestService,
  markDecisionResolved,
  readDecisionRequest,
  readEvent,
  validateDecisionRequest,
  NOTIFICATION_JOB_TYPE,
  type Db,
  type DecisionAction,
  type DecisionRequest,
  type NotificationEvent,
} from "@/lib/notification-inbox";
import {
  parseCampaignBoundary,
  loadCampaignDomains,
  resolveCampaignForSlot,
  standaloneSlotsPerWeek,
  toCampaignDomain,
  isCampaignActive,
  campaignConfigWarnings,
  zonedDateTime,
  type CampaignDomain,
  type CampaignSlot,
} from "@/lib/campaign";
import {
  horizonWeeks,
  noResearchBasis,
  researchBasisFromRun,
  channelProfileRules,
  adaptBodyForChannel,
  type PlanHorizon,
  type SlotResearchBasis,
  type SlotStatus,
} from "@/lib/content-plan";
import { resolveCurrentResearch } from "@/lib/research-decision-context";

/** Явные лимиты одной операции генерации (защита от 52 недель × много каналов). */
export const PLAN_LIMITS = {
  /** Максимум обычных слотов на один план. */
  maxSlots: 400,
  /** Максимум каналов, участвующих в генерации. */
  maxChannels: 20,
  /** Максимум standalone-акционных слотов на один план. */
  maxStandaloneSlots: 50,
} as const;

export const DEFAULT_PLANNING_TIMEZONE = "Europe/Moscow";

/**
 * Контекст выполнения обязателен для всех мутаций планирования.
 * Доменный слой не читает process.env и не знает о транспорте (HTTP/cookies):
 * Server Action передаёт контекст пользователя, worker — контекст операции.
 */
export type WithExecutionContext = {
  ctx: ExecutionContext;
};

/** Явная таймзона операции: из контекста, а не из окружения процесса. */
function ctxTimezone(input: { ctx: ExecutionContext; timezone?: string }): string {
  return input.timezone ?? input.ctx.timezone ?? DEFAULT_PLANNING_TIMEZONE;
}

export type ServiceResult<T = undefined> =
  | { ok: true; message: string; data?: T }
  | {
      ok: false;
      message: string;
      fieldErrors?: Record<string, string[]>;
      /** Машинный код для UI/E2E: risk_required / limit_exceeded / stale / not_found … */
      code?: string;
    };

function ok<T>(message: string, data?: T): ServiceResult<T> {
  return { ok: true, message, data };
}

function fail<T>(
  message: string,
  extra?: { fieldErrors?: Record<string, string[]>; code?: string },
): ServiceResult<T> {
  return { ok: false, message, ...extra };
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: string }).code === "P2002",
  );
}

// ---------------------------------------------------------------------------
// Research basis на каждый слот (не один общий JSON на все слоты).
// ---------------------------------------------------------------------------

type SlotBasisInput = {
  researchRunId: string | null;
  approved: boolean;
  completedAt: Date | null;
  maxAgeDays: number;
};

/** Материалы исследования для распределения по слотам. */
type ResearchPool = {
  pains: { id: string; title: string; evidenceLevel: string }[];
  needs: { id: string; title: string }[];
  gaps: { id: string; title: string; opportunity: string | null }[];
};

async function loadResearchPool(projectId: string, researchRunId: string | null) {
  const where = researchRunId ? { projectId, researchRunId } : { projectId };
  const [pains, needs, gaps] = await Promise.all([
    prisma.painPoint.findMany({
      where: { ...where, excluded: false },
      orderBy: { priority: "asc" },
      take: 12,
      select: { id: true, title: true, evidenceLevel: true },
    }),
    prisma.audienceNeed.findMany({
      where,
      orderBy: { priority: "asc" },
      take: 12,
      select: { id: true, title: true },
    }),
    prisma.contentGap.findMany({
      where: { ...where, status: "open" },
      orderBy: { priority: "asc" },
      take: 12,
      select: { id: true, title: true, opportunity: true },
    }),
  ]);
  return { pains, needs, gaps } satisfies ResearchPool;
}

/**
 * Per-slot research basis: каждый слот получает собственное основание —
 * свою боль/потребность/пробел, confidence и причину, а не копию общего JSON.
 */
function slotBasis(
  index: number,
  pool: ResearchPool,
  run: SlotBasisInput,
): SlotResearchBasis {
  const base: SlotResearchBasis = researchBasisFromRun({
    id: run.researchRunId ?? "none",
    researchType: "researchRun",
    approved: run.approved,
    completedAt: run.completedAt,
    maxAgeDays: run.maxAgeDays,
    reason: "",
  });

  if (!run.researchRunId) {
    return {
      ...noResearchBasis(),
      reason:
        "Основание: настройки проекта и стратегии. Актуального исследования нет — утверждение плана потребует явной причины риска.",
    };
  }

  const pain = pool.pains.length > 0 ? pool.pains[index % pool.pains.length] : null;
  const need = pool.needs.length > 0 ? pool.needs[index % pool.needs.length] : null;
  const gap = pool.gaps.length > 0 ? pool.gaps[index % pool.gaps.length] : null;

  const evidenceLevel = pain?.evidenceLevel ?? "UNKNOWN";
  const confidence: "high" | "medium" | "low" =
    base.unconfirmed ? "low" : evidenceLevel === "EXPERT" || evidenceLevel === "DATA" ? "high" : "medium";

  const parts: string[] = [];
  if (need) parts.push(`потребность «${need.title}»`);
  if (pain) parts.push(`боль «${pain.title}»`);
  if (gap) parts.push(`пробел «${gap.title}»`);
  const reason =
    parts.length > 0
      ? `Тема слота привязана к исследованию: ${parts.join("; ")}.`
      : "Тема слота из исследования (без конкретной боли/пробела).";

  return {
    ...base,
    reason: base.unconfirmed ? `${reason} ${base.reason}` : reason,
    audienceId: need?.id ?? null,
    painPointId: pain?.id ?? null,
    gapId: gap?.id ?? null,
    evidenceLevel,
    confidence,
  } as SlotResearchBasis;
}

// ---------------------------------------------------------------------------
// Генерация контент-плана с применением кампаний.
// ---------------------------------------------------------------------------

export type GeneratePlanInput = {
  projectId: string;
  horizon: PlanHorizon;
  customWeeks?: number;
  /** Дата начала периода, «YYYY-MM-DD». */
  periodStart: string;
  /** Ключ операции: осмысленная идентичность, не auto-<date>. */
  operationKey: string;
  timezone?: string;
} & WithExecutionContext;

export type GeneratePlanData = {
  planId: string;
  slotCount: number;
  campaignAppliedCount: number;
  standaloneSlotCount: number;
  warnings: string[];
  /** true — план не подтверждён исследованием и требует причины риска при утверждении. */
  needsRiskAcceptance: boolean;
};

export async function generateContentPlanService(
  input: GeneratePlanInput,
): Promise<ServiceResult<GeneratePlanData>> {
  // projectId в ctx должен совпадать с projectId операции (изоляция).
  if (input.ctx.projectId !== input.projectId) {
    return fail("Контекст операции принадлежит другому проекту.", { code: "cross_project" });
  }
  const timezone = ctxTimezone(input);

  if (!input.operationKey || input.operationKey.trim().length < 3) {
    return fail("Укажите ключ операции (минимум 3 символа).", {
      fieldErrors: { operationKey: ["Ключ операции обязателен."] },
    });
  }
  if (/^auto-\d{4}-\d{2}-\d{2}$/.test(input.operationKey.trim())) {
    return fail(
      "Ключ вида auto-<дата> не является идентичностью операции. Задайте осмысленный ключ (например, «декабрь-промо-блог»).",
      { fieldErrors: { operationKey: ["Недопустимый шаблонный ключ."] } },
    );
  }

  const project = await prisma.project.findUnique({ where: { id: input.projectId } });
  if (!project) return fail("Проект не найден.");

  const generatorKey = `plan:${project.id}:${input.operationKey.trim()}`;
  const existing = await prisma.contentPlan.findUnique({ where: { generatorKey } });
  if (existing) {
    return ok(`План «${existing.name}» уже существует (ключ «${input.operationKey.trim()}») — дубликат не создан.`, {
      planId: existing.id,
      slotCount: 0,
      campaignAppliedCount: 0,
      standaloneSlotCount: 0,
      warnings: [],
      needsRiskAcceptance: false,
    });
  }

  // Период: дата-только → день в таймзоне, не зона процесса.
  const start = zonedDateTime(input.periodStart, timezone);
  if (!start) {
    return fail("Некорректная дата начала периода.", {
      fieldErrors: { periodStart: ["Некорректная дата."] },
    });
  }

  const weeks = horizonWeeks(input.horizon, input.customWeeks ?? 4);
  const channels = await prisma.channel.findMany({
    where: { projectId: project.id },
    orderBy: { priority: "asc" },
  });
  if (channels.length > PLAN_LIMITS.maxChannels) {
    return fail(
      `Слишком много каналов (${channels.length}, максимум ${PLAN_LIMITS.maxChannels}). Уменьшите число активных каналов.`,
      { code: "limit_exceeded" },
    );
  }

  const strategy = await prisma.contentStrategy.findUnique({ where: { projectId: project.id } });
  const frequency: Record<string, number> = strategy
    ? safeJsonParse(strategy.channelFrequencyJson, {})
    : {};
  const rubrics: string[] = strategy ? safeJsonParse(strategy.rubricsJson, []) : [];

  // Bounded limit: считаем слоты ДО создания.
  let expectedSlots = 0;
  for (const channel of channels) {
    expectedSlots += weeks * Math.max(0, frequency[channel.id] ?? 1);
  }
  if (expectedSlots > PLAN_LIMITS.maxSlots) {
    return fail(
      `Операция создала бы ${expectedSlots} мест (максимум ${PLAN_LIMITS.maxSlots}). ` +
        "Уменьшите период (горизонт) или частоту публикаций в стратегии.",
      { code: "limit_exceeded", fieldErrors: { horizon: ["Превышен лимит мест на план."] } },
    );
  }

  // Research: единый резолвер + per-slot распределение.
  const resolved = await resolveCurrentResearch({ projectId: project.id });
  const researchRunId = resolved.found ? resolved.researchRunId : null;
  const run = researchRunId
    ? await prisma.researchRun.findUnique({ where: { id: researchRunId } })
    : null;
  const pool = await loadResearchPool(project.id, researchRunId);
  const runBasis: SlotBasisInput = {
    researchRunId: run?.id ?? null,
    approved: Boolean(resolved.found && resolved.approved),
    completedAt: run?.completedAt ?? null,
    maxAgeDays: strategy?.researchMaxAgeDays ?? 90,
  };

  // Кампании: детерминированное применение при генерации.
  const campaignDomains = await loadCampaignDomains(prisma, project.id);
  const warnings: string[] = [];
  for (const c of campaignDomains) {
    warnings.push(...campaignConfigWarnings(c));
  }
  const isPersonalBlog = project.projectType === "PERSONAL_BLOG";
  if (isPersonalBlog && campaignDomains.length > 0) {
    warnings.push(
      "Личный блог: автоматические коммерческие вставки отключены. Кампании можно применять только вручную.",
    );
  }

  const periodEnd = new Date(start.getTime() + weeks * 7 * 86_400_000);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const plan = await tx.contentPlan.create({
        data: {
          projectId: project.id,
          strategyId: strategy?.id ?? null,
          name: `План: ${fmtDate(start)} — ${fmtDate(periodEnd)}`,
          periodStart: start,
          periodEnd,
          horizon: input.horizon,
          status: "DRAFT",
          generatorKey,
          provenanceJson: JSON.stringify({
            operationKey: input.operationKey.trim(),
            researchRunId,
            researchApproved: runBasis.approved,
            researchFreshAt: runBasis.completedAt?.toISOString() ?? null,
            campaignsConsidered: campaignDomains.map((c) => c.id),
            personalBlogAutoPromo: !isPersonalBlog,
            execution: executionContextForAudit(input.ctx),
          }),
        },
      });

      // Обычные слоты: частота по стратегии, время — настенное в таймзоне.
      const slotRows: {
        scheduledAt: Date;
        channelId: string;
        rubric: string | null;
        researchBasisJson: string;
        provenanceJson: string;
        campaignId: string | null;
        campaignApplied: boolean;
        campaignReason: string;
      }[] = [];

      // materialIndex считается в рамках канала (для «каждый N-й»).
      const channelMaterialIndex = new Map<string, number>();
      let slotIndex = 0;

      for (const channel of channels) {
        const perWeek = Math.max(0, frequency[channel.id] ?? 1);
        for (let week = 0; week < weeks; week++) {
          for (let i = 0; i < perWeek; i++) {
            const dayOffset = week * 7 + ((i * 2) % 7);
            const day = addDays(start, dayOffset);
            const scheduledAt = new Date(day.getTime() + (10 + i) * 3_600_000);
            const rubric = rubrics.length > 0 ? rubrics[(week + i) % rubrics.length] : null;

            const basis = slotBasis(slotIndex, pool, runBasis);
            const slotForCampaign: CampaignSlot = {
              scheduledAt,
              channelId: channel.id,
              rubric,
              topicId: null,
              campaignExcluded: false,
            };

            let campaignId: string | null = null;
            let campaignApplied = false;
            let campaignReason = "Кампания не применена.";

            if (!isPersonalBlog) {
              const materialIndex = channelMaterialIndex.get(channel.id) ?? 0;
              channelMaterialIndex.set(channel.id, materialIndex + 1);
              const mentionsSoFar = 0; // при генерации нового плана упоминаний ещё нет
              const decision = resolveCampaignForSlot(campaignDomains, slotForCampaign, {
                materialIndex,
                mentionsSoFar,
              });
              if (decision.campaign) {
                campaignId = decision.campaign.id;
                campaignApplied = true;
                campaignReason = decision.reason;
                if (decision.conflicts.length > 0) {
                  warnings.push(...decision.conflicts);
                }
              } else if (decision.reason) {
                campaignReason = decision.reason;
              }
            }

            slotRows.push({
              scheduledAt,
              channelId: channel.id,
              rubric,
              researchBasisJson: JSON.stringify(basis),
              provenanceJson: JSON.stringify({
                generatedBy: "generateContentPlanService",
                operationKey: input.operationKey.trim(),
                campaignId,
                campaignRule: campaignApplied ? "resolved" : null,
                campaignReason,
              }),
              campaignId,
              campaignApplied,
              campaignReason,
            });
            slotIndex++;
          }
        }
      }

      // Standalone-акционные слоты: отдельные материалы кампании.
      const standaloneRows: {
        scheduledAt: Date;
        channelId: string | null;
        campaignId: string;
        researchBasisJson: string;
        provenanceJson: string;
      }[] = [];
      if (!isPersonalBlog) {
        for (const campaign of campaignDomains) {
          const perWeek = standaloneSlotsPerWeek(campaign, start);
          if (perWeek <= 0) continue;
          for (let week = 0; week < weeks; week++) {
            for (let i = 0; i < perWeek; i++) {
              if (standaloneRows.length >= PLAN_LIMITS.maxStandaloneSlots) break;
              // среда 12:00 (сдвиг при коллизии) в таймзоне проекта
              const base = addDays(start, week * 7 + 2);
              let at = new Date(base.getTime() + (12 + i) * 3_600_000);
              // избегаем конфликта с уже запланированными местами канала
              while (
                slotRows.some((s) => s.scheduledAt.getTime() === at.getTime()) ||
                standaloneRows.some((s) => s.scheduledAt.getTime() === at.getTime())
              ) {
                at = new Date(at.getTime() + 3_600_000);
              }
              const basis = slotBasis(slotIndex, pool, runBasis);
              standaloneRows.push({
                scheduledAt: at,
                channelId: campaign.channelIds.length === 1 ? campaign.channelIds[0] : null,
                campaignId: campaign.id,
                researchBasisJson: JSON.stringify({
                  ...basis,
                  reason: `Отдельный акционный материал кампании «${campaign.name}». ${basis.reason}`,
                }),
                provenanceJson: JSON.stringify({
                  generatedBy: "generateContentPlanService",
                  operationKey: input.operationKey.trim(),
                  campaignId: campaign.id,
                  campaignVersion: campaignDomainVersion(campaign),
                  rule: "standalone",
                  reason: `standalonePerWeek=${perWeek}`,
                }),
              });
              slotIndex++;
            }
          }
        }
      }

      if (slotRows.length > 0) {
        await tx.contentPlanSlot.createMany({
          data: slotRows.map((slot) => ({
            projectId: project.id,
            planId: plan.id,
            scheduledAt: slot.scheduledAt,
            channelId: slot.channelId,
            rubric: slot.rubric,
            status: "PROPOSED",
            source: "system",
            campaignId: slot.campaignId,
            researchBasisJson: slot.researchBasisJson,
            provenanceJson: slot.provenanceJson,
          })),
        });
      }
      if (standaloneRows.length > 0) {
        await tx.contentPlanSlot.createMany({
          data: standaloneRows.map((slot) => ({
            projectId: project.id,
            planId: plan.id,
            scheduledAt: slot.scheduledAt,
            channelId: slot.channelId,
            campaignId: slot.campaignId,
            status: "PROPOSED",
            source: "campaign",
            goal: "Акционный материал",
            researchBasisJson: slot.researchBasisJson,
            provenanceJson: slot.provenanceJson,
          })),
        });
      }

      const unconfirmed = !runBasis.researchRunId || !runBasis.approved;
      if (unconfirmed) {
        warnings.push(
          "План не подтверждён утверждённым исследованием: утверждение потребует явной причины риска.",
        );
      }

      await recordAudit(tx, {
        projectId: project.id,
        actor: input.ctx.actorId,
        action: "contentPlan.generate",
        entityType: "contentPlan",
        entityId: plan.id,
        summary: `Создан план «${plan.name}»: ${slotRows.length} обычных + ${standaloneRows.length} акционных мест`,
        details: {
          operationKey: input.operationKey.trim(),
          horizon: input.horizon,
          weeks,
          researchRunId,
          campaignAppliedCount: slotRows.filter((s) => s.campaignApplied).length,
          standaloneSlotCount: standaloneRows.length,
          execution: executionContextForAudit(input.ctx),
        },
      });

      // Notification & Decision Inbox (ADR-007): блокер утверждения плана
      // формирует ЕДИНЫЙ DecisionRequest (actionRequired) — уведомления не
      // дублируются здесь. Идемпотентно по dedupeKey (plan-risk:<project>:<plan>).
      if (unconfirmed) {
        const emitted = await createDecisionRequestService(tx, {
          projectId: project.id,
          ctx: input.ctx,
          eventType: "decision-required.content-plan.risk",
          priority: "BLOCKED",
          title: `Требуется решение: утверждение плана «${plan.name}»`,
          summary:
            "План опирается на неподтверждённое исследование: утверждение требует явной причины риска.",
          entityType: "contentPlan",
          entityId: plan.id,
          entityVersion: plan.version,
          question: `Утвердить план «${plan.name}» с принятием риска неподтверждённого исследования?`,
          preview: null,
          expectedVersion: plan.version,
          allowedDecisions: [
            "APPROVE_WITH_NOTES",
            "REQUEST_CHANGES",
            "REJECT",
            "POSTPONE",
            "OPEN_IN_APP",
            "CANCEL",
          ],
          requiresReason: ["APPROVE_WITH_NOTES", "REQUEST_CHANGES"],
          assignedApprover: null,
          dedupeKey: `plan-risk:${project.id}:${plan.id}`,
          operationId: generatorKey,
          provenance: { needsRiskAcceptance: true, researchRunId },
        });
        if (!emitted.ok) {
          // Атомарность: при невозможности сформировать решение (например,
          // исчерпание корреляционного кода) генерация плана отменяется целиком.
          throw new Error(`notification decision request failed: ${emitted.code ?? emitted.message}`);
        }
      }

      return {
        planId: plan.id,
        slotCount: slotRows.length,
        campaignAppliedCount: slotRows.filter((s) => s.campaignApplied).length,
        standaloneSlotCount: standaloneRows.length,
        warnings,
        needsRiskAcceptance: unconfirmed,
      };
    });

    const warn = result.warnings.length > 0 ? ` Предупреждения: ${result.warnings.slice(0, 3).join(" ")}` : "";
    return ok(
      `План создан: ${result.slotCount} мест + ${result.standaloneSlotCount} акционных на ${weeks} нед.${warn}`,
      result,
    );
  } catch (error) {
    if (isUniqueViolation(error)) {
      // Генерация с тем же ключом уже прошла (гонка) — дубликата нет.
      const raced = await prisma.contentPlan.findUnique({ where: { generatorKey } });
      if (raced) {
        return ok(`План «${raced.name}» уже существует — дубликат не создан.`, {
          planId: raced.id,
          slotCount: 0,
          campaignAppliedCount: 0,
          standaloneSlotCount: 0,
          warnings: [],
          needsRiskAcceptance: false,
        });
      }
    }
    return fail("Не удалось создать план: операция отменена целиком (транзакция).");
  }
}

function campaignDomainVersion(campaign: CampaignDomain): number {
  return (campaign as unknown as { version?: number }).version ?? 1;
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

function fmtDate(date: Date): string {
  return date.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function safeJsonParse<T>(value: string, fallback: T): T {
  try {
    const parsed = JSON.parse(value) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

// ---------------------------------------------------------------------------
// Утверждение плана: принятие риска при неподтверждённом исследовании.
// ---------------------------------------------------------------------------

type PlanApprovalShape = {
  id: string;
  name: string;
  provenanceJson: string;
};

/** Tx-aware ядро утверждения плана (без отдельной транзакции). */
async function applyApproveContentPlanTx(
  tx: Db,
  plan: PlanApprovalShape,
  riskReason: string | null,
  unconfirmed: boolean,
  ctx: ExecutionContext,
): Promise<void> {
  await tx.contentPlan.update({
    where: { id: plan.id },
    data: {
      status: "ACTIVE",
      provenanceJson: JSON.stringify({ ...safeJsonParse(plan.provenanceJson, {}), riskReason: riskReason || null }),
    },
  });
  await recordAudit(tx, {
    projectId: ctx.projectId,
    actor: ctx.actorId,
    action: "contentPlan.approve",
    entityType: "contentPlan",
    entityId: plan.id,
    summary: `План «${plan.name}» утверждён${unconfirmed ? " с принятым риском" : ""}`,
    details: { riskReason: riskReason || null, unconfirmed },
  });
}

/** Tx-aware фиксация «изменения запрошены» / «отклонено» без утверждения плана. */
async function recordContentPlanDecisionTx(
  tx: Db,
  plan: PlanApprovalShape,
  action: "contentPlan.requestChanges" | "contentPlan.reject",
  reason: string,
  ctx: ExecutionContext,
): Promise<void> {
  const isReject = action === "contentPlan.reject";
  const field = isReject ? "rejectionReason" : "changesRequested";
  await tx.contentPlan.update({
    where: { id: plan.id },
    data: {
      provenanceJson: JSON.stringify({ ...safeJsonParse(plan.provenanceJson, {}), [field]: reason }),
    },
  });
  await recordAudit(tx, {
    projectId: ctx.projectId,
    actor: ctx.actorId,
    action,
    entityType: "contentPlan",
    entityId: plan.id,
    summary: isReject
      ? `План «${plan.name}» отклонён: ${reason}`
      : `По плану «${plan.name}» запрошены изменения: ${reason}`,
    details: { reason },
  });
}

export async function approveContentPlanService(input: {
  projectId: string;
  planId: string;
  riskReason?: string;
} & WithExecutionContext): Promise<ServiceResult> {
  const plan = await prisma.contentPlan.findFirst({
    where: { id: input.planId, projectId: input.projectId },
    include: { slots: { select: { researchBasisJson: true } } },
  });
  if (!plan) return fail("План не найден.");

  const unconfirmed = plan.slots.some((slot) => {
    const basis = safeJsonParse<SlotResearchBasis>(slot.researchBasisJson, noResearchBasis());
    return basis.unconfirmed;
  });

  const riskReason = input.riskReason?.trim() ?? "";
  if (unconfirmed && riskReason.length < 10) {
    return fail(
      "План опирается на неподтверждённое исследование. Укажите причину принятия риска (минимум 10 символов) — она попадёт в аудит.",
      { code: "risk_required", fieldErrors: { riskReason: ["Укажите причину принятия риска."] } },
    );
  }

  await prisma.$transaction(async (tx) => {
    await applyApproveContentPlanTx(tx, plan, riskReason || null, unconfirmed, input.ctx);
    // D2: прямое утверждение из приложения идемпотентно закрывает связанные
    // DecisionRequest / BLOCKED NotificationEvent (повтор — без нового audit).
    await closeOpenDecisionsForEntity(tx, {
      ctx: input.ctx,
      projectId: input.projectId,
      entityType: "contentPlan",
      entityId: plan.id,
      resolution: "APPROVE_WITH_NOTES",
      appliedMessage: "план утверждён напрямую из приложения",
      result: "APPLIED",
    });
  });

  return ok(
    unconfirmed
      ? "План утверждён с зафиксированной причиной риска (см. аудит)."
      : "План утверждён.",
  );
}

// ---------------------------------------------------------------------------
// Стратегия: транзакция, версия, идемпотентность, NEEDS_UPDATE.
// ---------------------------------------------------------------------------

export type StrategyInput = {
  goal?: string | null;
  planningHorizon: string;
  planningHorizonWeeks: number;
  rubrics: string[];
  channelFrequency: Record<string, number>;
  evergreenRatio: number;
  promotionalMaxShare: number;
  preferredDays: string[];
  automationLevel: string;
};

export async function strategyImpactPreviewService(
  projectId: string,
  input: StrategyInput,
): Promise<{
  slotsTotal: number;
  slotsFuture: number;
  slotsToMark: number;
  plans: number;
  unchanged: boolean;
}> {
  const existing = await prisma.contentStrategy.findUnique({ where: { projectId } });
  const next = strategyData(input);
  const unchanged = Boolean(existing && strategyEquals(existing, next));
  const now = new Date();
  const futureSlots = await prisma.contentPlanSlot.count({
    where: {
      projectId,
      scheduledAt: { gte: now },
      status: { in: ["IDEA", "PROPOSED", "APPROVED", "IN_PRODUCTION", "READY_FOR_REVIEW", "READY_TO_SCHEDULE"] },
    },
  });
  const slotsTotal = await prisma.contentPlanSlot.count({ where: { projectId } });
  const plans = await prisma.contentPlan.count({ where: { projectId } });
  return {
    slotsTotal,
    slotsFuture: futureSlots,
    slotsToMark: unchanged ? 0 : futureSlots,
    plans,
    unchanged,
  };
}

function strategyData(input: StrategyInput) {
  return {
    goal: input.goal?.trim() || null,
    planningHorizon: input.planningHorizon,
    planningHorizonWeeks: input.planningHorizonWeeks,
    rubricsJson: JSON.stringify(input.rubrics),
    channelFrequencyJson: JSON.stringify(input.channelFrequency),
    evergreenRatio: input.evergreenRatio,
    promotionalMaxShare: input.promotionalMaxShare,
    preferredDaysJson: JSON.stringify(input.preferredDays),
    automationLevel: input.automationLevel,
  };
}

function strategyEquals(
  existing: { [key: string]: unknown },
  next: { [key: string]: unknown },
): boolean {
  const keys = Object.keys(next);
  return keys.every((key) => existing[key] === next[key]);
}

export async function saveContentStrategyService(input: {
  projectId: string;
  data: StrategyInput;
  /** Optimistic concurrency: версия, которую видел пользователь. */
  expectedVersion?: number;
} & WithExecutionContext): Promise<ServiceResult<{ version: number; markedNeedsUpdate: number; unchanged: boolean }>> {
  const project = await prisma.project.findUnique({ where: { id: input.projectId } });
  if (!project) return fail("Проект не найден.");

  const existing = await prisma.contentStrategy.findUnique({ where: { projectId: project.id } });
  if (existing && input.expectedVersion !== undefined && input.expectedVersion !== existing.version) {
    return fail(
      `Стратегия изменилась (текущая версия ${existing.version}, вы видели ${input.expectedVersion}). Обновите страницу и повторите.`,
      { code: "stale" },
    );
  }

  const next = strategyData(input.data);
  const unchanged = Boolean(existing && strategyEquals(existing, next));

  const result = await prisma.$transaction(async (tx) => {
    const saved = await tx.contentStrategy.upsert({
      where: { projectId: project.id },
      create: { projectId: project.id, ...next, version: 1 },
      update: unchanged
        ? {}
        : { ...next, version: { increment: 1 } },
    });

    let marked = 0;
    if (!unchanged) {
      // Будущие слоты, не начавшие производство, помечаем NEEDS_UPDATE.
      const updateResult = await tx.contentPlanSlot.updateMany({
        where: {
          projectId: project.id,
          scheduledAt: { gte: new Date() },
          status: { in: ["IDEA", "PROPOSED"] },
        },
        data: { status: "NEEDS_UPDATE" },
      });
      marked = updateResult.count;
    }

    await recordAudit(tx, {
      projectId: project.id,
      actor: input.ctx.actorId,
      action: "contentStrategy.save",
      entityType: "contentStrategy",
      entityId: saved.id,
      summary: unchanged
        ? "Повторное сохранение стратегии без изменений (идемпотентно)"
        : `Стратегия обновлена до версии ${saved.version}; будущие слоты: ${marked} → NEEDS_UPDATE`,
      details: {
        version: saved.version,
        unchanged,
        markedNeedsUpdate: marked,
        before: existing
          ? { version: existing.version, rubrics: existing.rubricsJson }
          : null,
      },
    });

    return { version: saved.version, markedNeedsUpdate: marked, unchanged };
  });

  return ok(
    result.unchanged
      ? "Стратегия не изменилась — повторное сохранение идемпотентно."
      : `Стратегия сохранена (версия ${result.version}). Будущие слоты помечены NEEDS_UPDATE: ${result.markedNeedsUpdate}.`,
    result,
  );
}

// ---------------------------------------------------------------------------
// Слоты: перенос, статусы, удаление, изменение.
// ---------------------------------------------------------------------------

const ACTIVE_SLOT_STATUSES = ["IDEA", "PROPOSED", "APPROVED", "NEEDS_UPDATE"] as const;

export async function moveSlotService(input: {
  projectId: string;
  slotId: string;
  /** «YYYY-MM-DDTHH:mm» — настенное время в таймзоне. */
  scheduledAt: string;
  timezone?: string;
} & WithExecutionContext): Promise<ServiceResult> {
  const timezone = ctxTimezone(input);
  const slot = await prisma.contentPlanSlot.findFirst({
    where: { id: input.slotId, projectId: input.projectId },
  });
  if (!slot) return fail("Место плана не найдено.");

  const newDate = zonedDateTime(input.scheduledAt, timezone);
  if (!newDate) {
    return fail("Некорректная дата.", { fieldErrors: { scheduledAt: ["Некорректная дата."] } });
  }

  // Конфликт: тот же канал в то же время (кроме самого слота).
  if (slot.channelId) {
    const conflict = await prisma.contentPlanSlot.findFirst({
      where: {
        projectId: input.projectId,
        channelId: slot.channelId,
        scheduledAt: newDate,
        id: { not: slot.id },
      },
    });
    if (conflict) {
      return fail("Конфликт времени: в этом канале уже есть материал на выбранное время. Выберите другое время.", {
        fieldErrors: { scheduledAt: ["Конфликт времени в канале."] },
      });
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.contentPlanSlot.update({
      where: { id: slot.id },
      data: { scheduledAt: newDate, manualOverride: true },
    });
    // Версия плана растёт при изменении состава — защита от устаревшего решения (§7).
    await tx.contentPlan.update({
      where: { id: slot.planId },
      data: { version: { increment: 1 } },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      actor: input.ctx.actorId,
      action: "contentPlanSlot.move",
      entityType: "contentPlanSlot",
      entityId: slot.id,
      summary: `Место плана перенесено на ${newDate.toISOString()}`,
      details: { from: slot.scheduledAt.toISOString(), to: newDate.toISOString(), timezone },
    });
  });

  return ok("Место плана перенесено. Текст и тема не затронуты.");
}

export async function transitionSlotService(input: {
  projectId: string;
  slotId: string;
  status: SlotStatus;
} & WithExecutionContext): Promise<ServiceResult> {
  const slot = await prisma.contentPlanSlot.findFirst({
    where: { id: input.slotId, projectId: input.projectId },
  });
  if (!slot) return fail("Место плана не найдено.");

  await prisma.$transaction(async (tx) => {
    await tx.contentPlanSlot.update({
      where: { id: slot.id },
      data: { status: input.status, manualOverride: true },
    });
    // Изменение статуса слота меняет состав плана — защита от устаревшего решения (§7).
    await tx.contentPlan.update({
      where: { id: slot.planId },
      data: { version: { increment: 1 } },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      actor: input.ctx.actorId,
      action: "contentPlanSlot.transition",
      entityType: "contentPlanSlot",
      entityId: slot.id,
      summary: `Статус места плана: ${slot.status} → ${input.status}`,
      details: { from: slot.status, to: input.status },
    });
  });

  return ok("Статус места плана обновлён.");
}

export async function deleteSlotService(input: {
  projectId: string;
  slotId: string;
} & WithExecutionContext): Promise<ServiceResult> {
  const slot = await prisma.contentPlanSlot.findFirst({
    where: { id: input.slotId, projectId: input.projectId },
    include: { article: true },
  });
  if (!slot) return fail("Место плана не найдено.");
  if (slot.status === "PUBLISHED") {
    return fail("Опубликованное место плана удалить нельзя — пометьте его SKIPPED.");
  }
  const articleTitle = slot.article?.title ?? null;

  await prisma.$transaction(async (tx) => {
    await tx.contentPlanSlot.delete({ where: { id: slot.id } });
    await tx.contentPlan.update({
      where: { id: slot.planId },
      data: { version: { increment: 1 } },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      actor: input.ctx.actorId,
      action: "contentPlanSlot.delete",
      entityType: "contentPlanSlot",
      entityId: slot.id,
      summary: `Удалено место плана (${fmtDate(slot.scheduledAt)})${articleTitle ? `, материал «${articleTitle}» не затронут` : ""}`,
    });
  });

  return ok("Место плана удалено. Материал (если был) не изменён.");
}

export async function updateSlotService(input: {
  projectId: string;
  slotId: string;
  channelId?: string | null;
  topicId?: string | null;
  rubric?: string | null;
} & WithExecutionContext): Promise<ServiceResult> {
  const slot = await prisma.contentPlanSlot.findFirst({
    where: { id: input.slotId, projectId: input.projectId },
  });
  if (!slot) return fail("Место плана не найдено.");

  // Изоляция: канал и тема должны принадлежать тому же проекту.
  if (input.channelId) {
    const channel = await prisma.channel.findFirst({
      where: { id: input.channelId, projectId: input.projectId },
    });
    if (!channel) return fail("Канал не найден в этом проекте.");
  }
  if (input.topicId) {
    const topic = await prisma.topic.findFirst({
      where: { id: input.topicId, projectId: input.projectId },
    });
    if (!topic) return fail("Тема не найдена в этом проекте.");
  }

  const data: Record<string, unknown> = { manualOverride: true };
  if (input.channelId !== undefined) data.channelId = input.channelId;
  if (input.topicId !== undefined) data.topicId = input.topicId;
  if (input.rubric !== undefined) data.rubric = input.rubric;

  await prisma.$transaction(async (tx) => {
    await tx.contentPlanSlot.update({ where: { id: slot.id }, data });
    await tx.contentPlan.update({
      where: { id: slot.planId },
      data: { version: { increment: 1 } },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      actor: input.ctx.actorId,
      action: "contentPlanSlot.update",
      entityType: "contentPlanSlot",
      entityId: slot.id,
      summary: "Место плана изменено вручную (канал/тема/рубрика)",
      details: { channelId: input.channelId, topicId: input.topicId, rubric: input.rubric },
    });
  });

  return ok("Место плана обновлено.");
}

// ---------------------------------------------------------------------------
// Кампании: применение к материалу, исключение, preview.
// ---------------------------------------------------------------------------

export async function applyCampaignToArticleService(input: {
  projectId: string;
  campaignId: string;
  articleId: string;
  slotId?: string | null;
  operationId: string;
  /** true — явное ручное действие (единственный путь для MANUAL_PLACEMENT). */
  manual: boolean;
} & WithExecutionContext): Promise<ServiceResult<{ variantId: string }>> {
  if (!input.operationId || input.operationId.trim().length < 3) {
    return fail("Укажите идентификатор операции (минимум 3 символа).", {
      fieldErrors: { operationId: ["Идентификатор операции обязателен."] },
    });
  }

  const [campaign, article] = await Promise.all([
    prisma.campaign.findFirst({ where: { id: input.campaignId, projectId: input.projectId } }),
    prisma.article.findFirst({ where: { id: input.articleId, projectId: input.projectId } }),
  ]);
  if (!campaign) return fail("Кампания не найдена.");
  if (!article) return fail("Материал не найден.");

  let slot = null;
  if (input.slotId) {
    slot = await prisma.contentPlanSlot.findFirst({
      where: { id: input.slotId, projectId: input.projectId },
    });
    if (!slot) return fail("Место плана не найдено.");
  }

  const domain = toCampaignDomain(campaign);
  const now = new Date();
  if (!isCampaignActive(domain, now)) {
    const inFuture = now < campaign.startAt;
    return fail(
      inFuture
        ? `Кампания «${campaign.name}» ещё не началась. Вставки не создаются.`
        : `Кампания «${campaign.name}» завершилась. Новые вставки не создаются.`,
    );
  }
  if (campaign.recurrenceMode === "MANUAL_PLACEMENT" && !input.manual) {
    return fail("Кампания с режимом «Только вручную» применяется только явным действием пользователя.");
  }
  if (slot?.campaignExcluded) {
    return fail("Это место плана вручную исключено из кампаний.");
  }

  const latestVersion = await prisma.articleVersion.findFirst({
    where: { articleId: article.id },
    orderBy: { version: "desc" },
  });

  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.campaignVariant.findUnique({
      where: { campaignId_articleId: { campaignId: campaign.id, articleId: article.id } },
    });
    if (existing) {
      return { variantId: existing.id, created: false };
    }
    const variant = await tx.campaignVariant.create({
      data: {
        projectId: input.projectId,
        campaignId: campaign.id,
        slotId: slot?.id ?? null,
        sourceArticleId: article.id,
        sourceVersionId: latestVersion?.id ?? null,
        articleId: article.id,
        appliedRulesJson: JSON.stringify({
          recurrenceMode: campaign.recurrenceMode,
          everyNMaterials: campaign.everyNMaterials,
          offerText: campaign.offerText,
          callToAction: campaign.callToAction,
          forbiddenClaims: safeJsonParse(campaign.forbiddenClaimsJson, []),
        }),
        modifierDiffJson: JSON.stringify({
          note: "Мягкое упоминание кампании добавлено в вариант; исходный материал не изменён.",
          sourceUnchanged: true,
        }),
        validUntil: campaign.endAt,
        status: "DRAFT",
        provenanceJson: JSON.stringify({
          createdBy: "applyCampaignToArticleService",
          operationId: input.operationId.trim(),
          manual: input.manual,
          campaignId: campaign.id,
          campaignVersion: campaign.version,
          sourceArticleId: article.id,
          sourceVersionId: latestVersion?.id ?? null,
        }),
      },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      actor: input.ctx.actorId,
      action: "campaign.applyToArticle",
      entityType: "campaignVariant",
      entityId: variant.id,
      summary: `Кампания «${campaign.name}» применена к материалу «${article.title}» (исходник не изменён)`,
      details: {
        operationId: input.operationId.trim(),
        manual: input.manual,
        sourceArticleId: article.id,
        sourceVersionId: latestVersion?.id ?? null,
      },
    });
    return { variantId: variant.id, created: true };
  });

  return ok(
    result.created
      ? "Создан вариант материала под кампанию. Исходный материал не изменён."
      : "Вариант кампании уже существует — повторная операция вернула его без дубля.",
    { variantId: result.variantId },
  );
}

export async function excludeSlotFromCampaignService(input: {
  projectId: string;
  slotId: string;
  reason?: string;
} & WithExecutionContext): Promise<ServiceResult> {
  const slot = await prisma.contentPlanSlot.findFirst({
    where: { id: input.slotId, projectId: input.projectId },
  });
  if (!slot) return fail("Место плана не найдено.");

  await prisma.$transaction(async (tx) => {
    await tx.contentPlanSlot.update({
      where: { id: slot.id },
      data: { campaignExcluded: true, campaignId: null, manualOverride: true },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      actor: input.ctx.actorId,
      action: "campaign.excludeSlot",
      entityType: "contentPlanSlot",
      entityId: slot.id,
      summary: "Материал вручную исключён из кампании",
      details: { campaignId: slot.campaignId, reason: input.reason?.trim() || null },
    });
  });

  return ok("Материал исключён из кампании. Обычный план действует без вставок.");
}

export type CampaignPreview = {
  campaignId: string;
  name: string;
  active: boolean;
  status: string;
  period: string;
  perWeek: number;
  everyN: number | null;
  mode: string;
  affectedSlots: { slotId: string; scheduledAt: Date; applied: boolean; reason: string }[];
  conflicts: string[];
  warnings: string[];
};

export async function previewCampaignApplicationService(input: {
  projectId: string;
  campaignId: string;
  slotLimit?: number;
} & WithExecutionContext): Promise<ServiceResult<CampaignPreview>> {
  const campaign = await prisma.campaign.findFirst({
    where: { id: input.campaignId, projectId: input.projectId },
  });
  if (!campaign) return fail("Кампания не найдена.");

  const domain = toCampaignDomain(campaign);
  const now = new Date();
  const slots = await prisma.contentPlanSlot.findMany({
    where: {
      projectId: input.projectId,
      scheduledAt: { gte: domain.startAt, lte: domain.endAt },
      status: { in: [...ACTIVE_SLOT_STATUSES] },
    },
    orderBy: { scheduledAt: "asc" },
    take: input.slotLimit ?? 50,
  });

  const channelIndex = new Map<string, number>();
  const affected: CampaignPreview["affectedSlots"] = [];
  const conflicts: string[] = [];
  for (const slot of slots) {
    const idx = slot.channelId
      ? (channelIndex.get(slot.channelId) ?? 0) + 1
      : 1;
    if (slot.channelId) channelIndex.set(slot.channelId, idx);
    const decision = resolveCampaignForSlot([domain], {
      scheduledAt: slot.scheduledAt,
      channelId: slot.channelId,
      rubric: slot.rubric,
      topicId: slot.topicId,
      campaignExcluded: slot.campaignExcluded,
    }, { materialIndex: idx - 1 });
    affected.push({
      slotId: slot.id,
      scheduledAt: slot.scheduledAt,
      applied: Boolean(decision.campaign),
      reason: decision.reason,
    });
    if (decision.conflicts.length > 0) conflicts.push(...decision.conflicts);
  }

  return ok("Preview готов.", {
    campaignId: campaign.id,
    name: campaign.name,
    active: isCampaignActive(domain, now),
    status: campaign.status,
    period: `${fmtDate(campaign.startAt)} — ${fmtDate(campaign.endAt)}`,
    perWeek: standaloneSlotsPerWeek(domain, now),
    everyN: domain.everyNMaterials,
    mode: campaign.recurrenceMode,
    affectedSlots: affected,
    conflicts,
    warnings: campaignConfigWarnings(domain),
  });
}

// ---------------------------------------------------------------------------
// Создание и переходы кампании (доменная операция, не transport).
// ---------------------------------------------------------------------------

export type CreateCampaignData = {
  name: string;
  description: string | null;
  campaignType: string;
  startAt: string;
  endAt: string;
  timezone: string;
  priority: number;
  offerText: string | null;
  callToAction: string | null;
  promoCode: string | null;
  recurrenceMode: string;
  everyNMaterials: number | null;
  standalonePerWeek: number | null;
  maxMentions: number | null;
  afterEndAction: string;
  forbiddenClaims: string[];
  channelIds: string[];
  rubricIds: string[];
  topicIds: string[];
};

/**
 * Создание кампании: границы периода считаются в таймзоне САМОЙ кампании
 * (date-only — локальный день), изоляция каналов/тем по projectId,
 * запись + аудит в одной транзакции. Доступно и из Server Action, и из worker.
 */
export async function createCampaignService(input: {
  projectId: string;
  data: CreateCampaignData;
} & WithExecutionContext): Promise<ServiceResult<{ campaignId: string }>> {
  const data = input.data;
  const startAt = parseCampaignBoundary(data.startAt, data.timezone, "start");
  const endAt = parseCampaignBoundary(data.endAt, data.timezone, "end");
  if (!startAt) {
    return fail("Некорректная дата начала.", { fieldErrors: { startAt: ["Некорректная дата."] } });
  }
  if (!endAt) {
    return fail("Некорректная дата окончания.", { fieldErrors: { endAt: ["Некорректная дата."] } });
  }
  if (endAt <= startAt) {
    return fail("Дата окончания должна быть позже даты начала.", {
      fieldErrors: { endAt: ["Окончание должно быть позже начала."] },
    });
  }

  // Изоляция: каналы и темы должны принадлежать проекту.
  if (data.channelIds.length > 0) {
    const own = await prisma.channel.count({
      where: { id: { in: data.channelIds }, projectId: input.projectId },
    });
    if (own !== data.channelIds.length) return fail("Часть каналов не найдена в этом проекте.");
  }
  if (data.topicIds.length > 0) {
    const own = await prisma.topic.count({
      where: { id: { in: data.topicIds }, projectId: input.projectId },
    });
    if (own !== data.topicIds.length) return fail("Часть тем не найдены в этом проекте.");
  }

  const campaign = await prisma.$transaction(async (tx) => {
    const created = await tx.campaign.create({
      data: {
        projectId: input.projectId,
        name: data.name,
        description: data.description,
        campaignType: data.campaignType,
        status: "DRAFT",
        startAt,
        endAt,
        timezone: data.timezone,
        priority: data.priority,
        offerText: data.offerText,
        callToAction: data.callToAction,
        promoCode: data.promoCode,
        recurrenceMode: data.recurrenceMode,
        everyNMaterials: data.everyNMaterials,
        standalonePerWeek: data.standalonePerWeek,
        maxMentions: data.maxMentions,
        afterEndAction: data.afterEndAction,
        channelIdsJson: JSON.stringify(data.channelIds),
        rubricIdsJson: JSON.stringify(data.rubricIds),
        topicIdsJson: JSON.stringify(data.topicIds),
        forbiddenClaimsJson: JSON.stringify(
          data.forbiddenClaims.length > 0
            ? data.forbiddenClaims
            : ["гарантия результата", "гарантируем результат"],
        ),
        provenanceJson: JSON.stringify({
          createdBy: input.ctx.actorId,
          source: input.ctx.actorType === "worker" ? "worker" : "manual",
          boundarySemantics: "date-only — локальный день таймзоны кампании; startAt/endAt включительно",
          execution: executionContextForAudit(input.ctx),
        }),
      },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      actor: input.ctx.actorId,
      action: "campaign.create",
      entityType: "campaign",
      entityId: created.id,
      summary: `Создана кампания «${created.name}» (${data.campaignType})`,
      details: {
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        timezone: data.timezone,
        priority: created.priority,
        recurrenceMode: data.recurrenceMode,
        execution: executionContextForAudit(input.ctx),
      },
    });
    return created;
  });

  return ok(`Кампания «${campaign.name}» создана (статус: черновик).`, {
    campaignId: campaign.id,
  });
}

/** Смена статуса кампании: версия инкрементируется (optimistic concurrency). */
export async function transitionCampaignService(input: {
  projectId: string;
  campaignId: string;
  status: string;
} & WithExecutionContext): Promise<ServiceResult> {
  const campaign = await prisma.campaign.findFirst({
    where: { id: input.campaignId, projectId: input.projectId },
  });
  if (!campaign) return fail("Кампания не найдена.");

  if (input.status === "ACTIVE" && campaign.status === "FINISHED") {
    return fail("Завершённая кампания не может быть активирована снова. Создайте новую.");
  }

  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.campaign.update({
      where: { id: campaign.id },
      data: { status: input.status, version: { increment: 1 } },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      actor: input.ctx.actorId,
      action: "campaign.transition",
      entityType: "campaign",
      entityId: campaign.id,
      summary: `Статус кампании «${campaign.name}»: ${campaign.status} → ${input.status}`,
      details: {
        from: campaign.status,
        to: input.status,
        version: u.version,
        execution: executionContextForAudit(input.ctx),
      },
    });
    return u;
  });

  return ok(`Статус кампании «${updated.name}» обновлён (${updated.version}-я версия).`);
}

// ---------------------------------------------------------------------------
// Версия для площадки: фактический body, детерминированная адаптация.
// ---------------------------------------------------------------------------

export async function createChannelVariantService(input: {
  projectId: string;
  articleId: string;
  channelId: string;
  targetLength?: string;
} & WithExecutionContext): Promise<ServiceResult<{ variantId: string; needsManualAdaptation: boolean }>> {
  const [article, channel] = await Promise.all([
    prisma.article.findFirst({ where: { id: input.articleId, projectId: input.projectId } }),
    prisma.channel.findFirst({ where: { id: input.channelId, projectId: input.projectId } }),
  ]);
  if (!article) return fail("Материал не найден.");
  if (!channel) return fail("Канал не найден.");

  const targetLength = input.targetLength ?? "medium";
  const existing = await prisma.channelVariant.findUnique({
    where: { sourceArticleId_channelId: { sourceArticleId: article.id, channelId: channel.id } },
  });
  if (existing) {
    return ok(
      "Версия для площадки уже существует — дубликат не создан.",
      {
        variantId: existing.id,
        needsManualAdaptation: existing.status === "NEEDS_MANUAL_ADAPTATION",
      },
    );
  }

  const latestVersion = await prisma.articleVersion.findFirst({
    where: { articleId: article.id },
    orderBy: { version: "desc" },
  });
  const sourceMarkdown = latestVersion?.markdown || article.markdown;

  const rules = channelProfileRules(channel.name, targetLength);
  const adapted = adaptBodyForChannel({
    channelName: channel.name,
    title: article.title,
    markdown: sourceMarkdown,
    ctaText: rules.cta,
  });

  const result = await prisma.$transaction(async (tx) => {
    const variant = await tx.channelVariant.create({
      data: {
        projectId: input.projectId,
        sourceArticleId: article.id,
        sourceVersionId: latestVersion?.id ?? null,
        channelId: channel.id,
        targetLength,
        ctaText: rules.cta,
        appliedRulesJson: JSON.stringify({ ...rules, applied: adapted.applied }),
        contentJson: JSON.stringify({
          title: article.title,
          body: adapted.body,
          excerpt: article.excerpt ?? null,
          cta: rules.cta,
          transformation: adapted.reason,
          sourceUnchanged: true,
          sourceChars: adapted.sourceChars,
          bodyChars: adapted.bodyChars,
        }),
        status: adapted.body === null ? "NEEDS_MANUAL_ADAPTATION" : "READY",
        provenanceJson: JSON.stringify({
          sourceArticleId: article.id,
          sourceVersionId: latestVersion?.id ?? null,
          transformationOrigin: "deterministic-channel-rules",
          deterministic: true,
          modelCalls: 0,
        }),
      },
    });
    await recordAudit(tx, {
      projectId: input.projectId,
      actor: input.ctx.actorId,
      action: "channelVariant.create",
      entityType: "channelVariant",
      entityId: variant.id,
      summary:
        adapted.body === null
          ? `Версия для «${channel.name}» требует ручной адаптации: ${adapted.reason}`
          : `Создана версия для «${channel.name}»: ${adapted.bodyChars} симв. из ${adapted.sourceChars} (исходник не изменён)`,
      details: {
        applied: adapted.applied,
        needsManualAdaptation: adapted.body === null,
      },
    });
    return { variantId: variant.id, needsManualAdaptation: adapted.body === null };
  });

  return ok(
    result.needsManualAdaptation
      ? `Версия для «${channel.name}» создана со статусом «Требуется ручная адаптация»: ${adapted.reason}`
      : `Версия для «${channel.name}» создана: фактический текст ${adapted.bodyChars} симв. Исходный материал не изменён.`,
    result,
  );
}

// ---------------------------------------------------------------------------
// Публикационный комплект: полноценный черновик БЕЗ отправки.
// ---------------------------------------------------------------------------

export async function preparePublicationPackageService(input: {
  projectId: string;
  articleId: string;
  channelId: string;
  slotId?: string | null;
  operationId: string;
} & WithExecutionContext): Promise<ServiceResult<{ packageId: string; duplicate: boolean }>> {
  if (!input.operationId || input.operationId.trim().length < 3) {
    return fail("Укажите идентификатор операции (минимум 3 символа).", {
      fieldErrors: { operationId: ["Идентификатор операции обязателен."] },
    });
  }
  const operationId = input.operationId.trim();

  const [article, channel] = await Promise.all([
    prisma.article.findFirst({ where: { id: input.articleId, projectId: input.projectId } }),
    // Изоляция проекта: канал ищется по id + projectId, а не по name.
    prisma.channel.findFirst({ where: { id: input.channelId, projectId: input.projectId } }),
  ]);
  if (!article) return fail("Материал не найден.");
  if (!channel) return fail("Канал не найден в этом проекте.");

  let slot = null;
  if (input.slotId) {
    slot = await prisma.contentPlanSlot.findFirst({
      where: { id: input.slotId, projectId: input.projectId },
    });
    if (!slot) return fail("Место плана не найдено.");
  }

  const latestVersion = await prisma.articleVersion.findFirst({
    where: { articleId: article.id },
    orderBy: { version: "desc" },
  });

  const channelVariant = await prisma.channelVariant.findUnique({
    where: { sourceArticleId_channelId: { sourceArticleId: article.id, channelId: channel.id } },
  });

  // Метаданные кампании: из варианта кампании слота/материала.
  const campaignVariant = await prisma.campaignVariant.findFirst({
    where: {
      articleId: article.id,
      projectId: input.projectId,
      ...(slot?.campaignId ? { campaignId: slot.campaignId } : {}),
    },
    include: { campaign: true },
  });

  const images = await prisma.imageAsset.findMany({
    where: { articleId: article.id, projectId: input.projectId },
    select: { id: true, title: true, alt: true, status: true, placement: true, imageType: true },
    take: 20,
  });

  const variantContent = channelVariant
    ? safeJsonParse<{ body?: string | null; excerpt?: string | null; cta?: string | null }>(
        channelVariant.contentJson,
        {},
      )
    : {};
  const body =
    variantContent.body ??
    (channelVariant?.status === "NEEDS_MANUAL_ADAPTATION" ? null : latestVersion?.markdown || article.markdown) ??
    null;

  const campaignMetadata = campaignVariant
    ? {
        campaignId: campaignVariant.campaignId,
        campaignName: campaignVariant.campaign.name,
        campaignVersion: campaignVariant.campaign.version,
        offerText: campaignVariant.campaign.offerText,
        callToAction: campaignVariant.campaign.callToAction,
        promoCode: campaignVariant.campaign.promoCode,
        validUntil: campaignVariant.campaign.endAt.toISOString(),
        forbiddenClaims: safeJsonParse(campaignVariant.campaign.forbiddenClaimsJson, []),
      }
    : {};

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Идемпотентность по operationId: повтор возвращает существующий комплект.
      const existing = await tx.publicationPackage.findUnique({ where: { operationId } });
      if (existing) return { packageId: existing.id, duplicate: true };

      const pkg = await tx.publicationPackage.create({
        data: {
          projectId: input.projectId,
          slotId: slot?.id ?? null,
          articleId: article.id,
          articleVersionId: latestVersion?.id ?? null,
          channelVariantId: channelVariant?.id ?? null,
          channelId: channel.id,
          channel: channel.name,
          title: article.title,
          body: body ?? "",
          excerpt: article.excerpt ?? variantContent.excerpt ?? null,
          ctaText: channelVariant?.ctaText ?? variantContent.cta ?? null,
          imagesJson: JSON.stringify(images),
          altTextsJson: JSON.stringify(
            images.map((img) => ({ id: img.id, alt: img.alt ?? "" })).filter((i) => i.alt),
          ),
          campaignMetadataJson: JSON.stringify(campaignMetadata),
          scheduledAt: slot?.scheduledAt ?? null,
          status: "PENDING",
          approvalStatus: "PENDING",
          operationId,
          version: 1,
          provenanceJson: JSON.stringify({
            operationId,
            sourceArticleId: article.id,
            sourceVersionId: latestVersion?.id ?? null,
            channelVariantId: channelVariant?.id ?? null,
            channelVariantStatus: channelVariant?.status ?? null,
            bodyOrigin: body === null ? "missing" : variantContent.body ? "channelVariant" : "article",
            preparedBy: "preparePublicationPackageService",
            note: "Черновик комплекта. Отправка на площадку будет подключена на отдельном этапе.",
          }),
        },
      });
      await recordAudit(tx, {
        projectId: input.projectId,
        actor: input.ctx.actorId,
        action: "publicationPackage.prepare",
        entityType: "publicationPackage",
        entityId: pkg.id,
        summary: `Подготовлен публикационный комплект (черновик) для «${article.title}» → ${channel.name}`,
        details: {
          operationId,
          slotId: slot?.id ?? null,
          articleId: article.id,
          channelId: channel.id,
          bodyChars: (body ?? "").length,
          images: images.length,
        },
      });
      // Notification & Decision Inbox (ADR-007): утверждение комплекта —
      // структурированный DecisionRequest с expectedVersion. Публикация из
      // внешнего канала допустима ТОЛЬКО как подтверждение этого запроса
      // (проверку версии выполняет resolvePlanningDecisionService).
      await createDecisionRequestService(tx, {
        projectId: input.projectId,
        ctx: input.ctx,
        eventType: "decision-required.publication-package",
        title: `Согласование комплекта «${pkg.title}» (${channel.name})`,
        summary: `Черновик готов (версия ${pkg.version}). Утверждение ≠ отправка на площадку.`,
        entityType: "publicationPackage",
        entityId: pkg.id,
        entityVersion: pkg.version,
        question: `Утвердить публикационный комплект «${pkg.title}» для ${channel.name}?`,
        preview: article.excerpt ?? null,
        expectedVersion: pkg.version,
        allowedDecisions: ["APPROVE", "APPROVE_WITH_NOTES", "REQUEST_CHANGES", "REJECT", "POSTPONE", "OPEN_IN_APP"],
        requiresReason: ["REQUEST_CHANGES"],
        assignedApprover: null,
        dedupeKey: `package-decision:${input.projectId}:${pkg.id}`,
        operationId,
        provenance: {
          delivery: "in-app",
          note: "Решение из TG/MAX/email будет принято тем же resolver'ом с проверкой версии.",
        },
      });
      return { packageId: pkg.id, duplicate: false };
    });
    return ok(
      result.duplicate
        ? "Комплект с таким идентификатором операции уже существует — возвращён существующий."
        : "Публикационный комплект подготовлен (черновик, PENDING). Отправка на площадку не выполняется.",
      result,
    );
  } catch (error) {
    if (isUniqueViolation(error)) {
      // Гонка двух одинаковых запросов: ровно один пакет создан.
      const existing = await prisma.publicationPackage.findUnique({ where: { operationId } });
      if (existing) {
        return ok("Комплект уже создан параллельной операцией — дубликат отклонён.", {
          packageId: existing.id,
          duplicate: true,
        });
      }
    }
    return fail("Не удалось подготовить комплект (транзакция отменена).");
  }
}

/**
 * DeliveryAdapter — шов (seam) для будущего этапа отправки на площадки.
 * Контур публикации ВЫЗЫВАЕТ адаптер, но реальная доставка сейчас не
 * реализована: единственная реализация — заглушка, которая честно
 * возвращает delivered=false. Когда появится этап Delivery, сюда
 * подключатся коннекторы площадок (MAX/Telegram/VK) без правки домена.
 */
export type DeliveryAdapter = {
  readonly name: string;
  deliver(input: {
    projectId: string;
    packageId: string;
    channelId: string | null;
    scheduledAt: Date | null;
    requestId: string;
  }): Promise<{ delivered: boolean; reason: string }>;
};

const NOOP_DELIVERY_ADAPTER: DeliveryAdapter = {
  name: "noop-delivery",
  async deliver() {
    return {
      delivered: false,
      reason: "Отправка на площадку будет подключена на отдельном этапе.",
    };
  },
};

let deliveryAdapter: DeliveryAdapter = NOOP_DELIVERY_ADAPTER;

/** Подключение реального адаптера доставки (будущий этап Delivery). */
export function setDeliveryAdapter(adapter: DeliveryAdapter): void {
  deliveryAdapter = adapter;
}

type PackageApprovalShape = {
  id: string;
  title: string;
  channel: string;
  channelId: string | null;
  scheduledAt: Date | null;
  operationId: string | null;
  provenanceJson: string;
};

/** Tx-aware ядро утверждения комплекта (без вызова delivery-шва). */
async function applyApprovePublicationPackageTx(
  tx: Db,
  pkg: PackageApprovalShape,
  ctx: ExecutionContext,
): Promise<void> {
  await tx.publicationPackage.update({
    where: { id: pkg.id },
    data: {
      approvalStatus: "APPROVED",
      approvedBy: ctx.actorId,
      approvedAt: new Date(),
    },
  });
  await recordAudit(tx, {
    projectId: ctx.projectId,
    actor: ctx.actorId,
    action: "publicationPackage.approve",
    entityType: "publicationPackage",
    entityId: pkg.id,
    summary: `Комплект «${pkg.title}» (${pkg.channel}) утверждён пользователем`,
    details: {
      operationId: pkg.operationId,
      published: false,
      delivery: { adapter: deliveryAdapter.name, delivered: false },
      execution: executionContextForAudit(ctx),
    },
  });
}

/** Tx-aware ядро возврата комплекта на доработку. */
async function applyRejectPublicationPackageTx(
  tx: Db,
  pkg: PackageApprovalShape,
  reason: string,
  ctx: ExecutionContext,
): Promise<void> {
  await tx.publicationPackage.update({
    where: { id: pkg.id },
    data: {
      approvalStatus: "PENDING",
      approvedBy: null,
      approvedAt: null,
      version: { increment: 1 },
      provenanceJson: JSON.stringify({
        ...safeJsonParse(pkg.provenanceJson, {}),
        rejectionReason: reason,
      }),
    },
  });
  await recordAudit(tx, {
    projectId: ctx.projectId,
    actor: ctx.actorId,
    action: "publicationPackage.reject",
    entityType: "publicationPackage",
    entityId: pkg.id,
    summary: `Комплект «${pkg.title}» возвращён на доработку: ${reason}`,
  });
}

export async function approvePublicationPackageService(input: {
  projectId: string;
  packageId: string;
} & WithExecutionContext): Promise<ServiceResult> {
  const pkg = await prisma.publicationPackage.findFirst({
    where: { id: input.packageId, projectId: input.projectId },
  });
  if (!pkg) return fail("Комплект не найден.");
  if (pkg.approvalStatus === "APPROVED") {
    return ok("Комплект уже утверждён. Публикация не выполняется на этом этапе.");
  }

  await prisma.$transaction(async (tx) => applyApprovePublicationPackageTx(tx, pkg, input.ctx));

  // DeliveryAdapter: вызов шва доставки. Сейчас — заглушка без публикации.
  const delivery = await deliveryAdapter.deliver({
    projectId: input.projectId,
    packageId: pkg.id,
    channelId: pkg.channelId,
    scheduledAt: pkg.scheduledAt,
    requestId: input.ctx.requestId,
  });

  return ok(
    delivery.delivered
      ? `Комплект утверждён и передан в доставку (${deliveryAdapter.name}).`
      : `Комплект утверждён. ${delivery.reason}`,
  );
}

export async function updatePublicationPackageService(input: {
  projectId: string;
  packageId: string;
  title?: string;
  body?: string;
  ctaText?: string | null;
  /** «YYYY-MM-DDTHH:mm» — настенное время в таймзоне проекта. */
  scheduledAt?: string;
  timezone?: string;
} & WithExecutionContext): Promise<ServiceResult> {
  const pkg = await prisma.publicationPackage.findFirst({
    where: { id: input.packageId, projectId: input.projectId },
  });
  if (!pkg) return fail("Комплект не найден.");
  if (pkg.approvalStatus === "APPROVED") {
    return fail("Утверждённый комплект нельзя менять напрямую. Сначала верните его на доработку.", {
      code: "stale",
    });
  }

  const data: Record<string, unknown> = { version: { increment: 1 } };
  if (input.title !== undefined && input.title.trim().length > 0) data.title = input.title.trim();
  if (input.body !== undefined && input.body.trim().length > 0) data.body = input.body;
  if (input.ctaText !== undefined) data.ctaText = input.ctaText;
  if (input.scheduledAt) {
    const timezone = ctxTimezone(input);
    const at = zonedDateTime(input.scheduledAt, timezone);
    if (!at) {
      return fail("Некорректная дата.", { fieldErrors: { scheduledAt: ["Некорректная дата."] } });
    }
    data.scheduledAt = at;
  }

  const before = {
    title: pkg.title,
    ctaText: pkg.ctaText,
    scheduledAt: pkg.scheduledAt?.toISOString() ?? null,
    bodyChars: pkg.body?.length ?? 0,
  };

  await prisma.$transaction(async (tx) => {
    await tx.publicationPackage.update({ where: { id: pkg.id }, data });
    await recordAudit(tx, {
      projectId: input.projectId,
      actor: input.ctx.actorId,
      action: "publicationPackage.update",
      entityType: "publicationPackage",
      entityId: pkg.id,
      summary: `Комплект «${pkg.title}» изменён вручную (до: «${before.title}»)`,
      details: { before, operationId: pkg.operationId },
    });
  });

  return ok("Комплект изменён. Новая версия зафиксирована в provenance/audit.");
}
// ---------------------------------------------------------------------------
// DecisionService: применение решения по NotificationEvent (ADR-007 §13).
// ЕДИНАЯ точка применения решений для planning-контура. Будущие коннекторы
// (Telegram/MAX/email) парсят команду и вызывают ЭТОТ сервис — отдельной
// бизнес-логики на канал не создаётся. Проверки §7: projectId, entityId,
// expectedVersion, статус request, expiresAt, actor, допустимость действия.
// Применение решения + закрытие запроса + закрытие события + audit — ОДНА
// транзакция (D4): не бывает «сущность применена, а запрос PENDING».
// ---------------------------------------------------------------------------

type ResolveDecisionInput = {
  projectId: string;
  decision: DecisionAction;
  reason?: string | null;
} & WithExecutionContext;

async function resolvePublicationPackageDecision(
  eventId: string,
  event: NotificationEvent,
  request: DecisionRequest | null,
  input: ResolveDecisionInput,
): Promise<ServiceResult> {
  return prisma.$transaction(async (tx) => {
    const pkg = await tx.publicationPackage.findFirst({
      where: { id: event.entityId, projectId: input.projectId },
    });
    if (!pkg) return fail("Комплект не найден.", { code: "not_found" });

    // §7: версия изменилась после отправки на согласование — старое решение НЕ применяется.
    if (request && pkg.version !== request.expectedVersion) {
      return fail(
        "Комплект изменился после отправки на согласование. Откройте актуальную версию.",
        { code: "stale" },
      );
    }

    if (input.decision === "APPROVE" || input.decision === "APPROVE_WITH_NOTES") {
      await applyApprovePublicationPackageTx(tx, pkg, input.ctx);
      const closed = await markDecisionResolved(tx, {
        ctx: input.ctx,
        eventId,
        decision: input.decision,
        reason: input.reason,
        appliedMessage: "комплект утверждён",
      });
      if (!closed.ok) return fail(closed.message, { code: closed.code });
      return ok("Решение применено: комплект утверждён. Отправка на площадку — отдельный этап.");
    }

    if (input.decision === "REQUEST_CHANGES" || input.decision === "REJECT") {
      const reason = (input.reason ?? "").trim() || "Изменения запрошены решением по уведомлению.";
      await applyRejectPublicationPackageTx(tx, pkg, reason, input.ctx);
      const closed = await markDecisionResolved(tx, {
        ctx: input.ctx,
        eventId,
        decision: input.decision,
        reason,
        appliedMessage: "комплект возвращён на доработку",
      });
      if (!closed.ok) return fail(closed.message, { code: closed.code });
      return ok("Решение применено: комплект возвращён на доработку.");
    }

    if (input.decision === "POSTPONE") {
      const closed = await markDecisionResolved(tx, {
        ctx: input.ctx,
        eventId,
        decision: input.decision,
        reason: input.reason,
        appliedMessage: "решение отложено",
      });
      if (!closed.ok) return fail(closed.message, { code: closed.code });
      return ok("Решение зафиксировано: вопрос отложен.");
    }

    return fail(`Решение «${input.decision}» не поддерживается этим запросом.`, {
      code: "not_allowed",
    });
  });
}

async function resolveContentPlanDecision(
  eventId: string,
  event: NotificationEvent,
  request: DecisionRequest | null,
  input: ResolveDecisionInput,
): Promise<ServiceResult> {
  return prisma.$transaction(async (tx) => {
    const plan = await tx.contentPlan.findFirst({
      where: { id: event.entityId, projectId: input.projectId },
      include: { slots: { select: { researchBasisJson: true } } },
    });
    if (!plan) return fail("План не найден.", { code: "not_found" });

    // §7: план изменился после отправки на согласование — старое решение НЕ применяется.
    if (request && plan.version !== request.expectedVersion) {
      return fail(
        "План изменился после отправки на согласование. Откройте актуальную версию.",
        { code: "stale" },
      );
    }

    const unconfirmed = plan.slots.some((slot) => {
      const basis = safeJsonParse<SlotResearchBasis>(slot.researchBasisJson, noResearchBasis());
      return basis.unconfirmed;
    });

    if (input.decision === "APPROVE_WITH_NOTES") {
      const riskReason = (input.reason ?? "").trim();
      if (riskReason.length < 10) {
        return fail("APPROVE_WITH_NOTES требует причину принятия риска (минимум 10 символов).", {
          code: "reason_required",
          fieldErrors: { riskReason: ["Укажите причину принятия риска."] },
        });
      }
      await applyApproveContentPlanTx(tx, plan, riskReason, unconfirmed, input.ctx);
      const closed = await markDecisionResolved(tx, {
        ctx: input.ctx,
        eventId,
        decision: input.decision,
        reason: riskReason,
        appliedMessage: "план утверждён с принятым риском",
      });
      if (!closed.ok) return fail(closed.message, { code: closed.code });
      return ok("Решение применено: план утверждён с зафиксированной причиной риска.");
    }

    if (input.decision === "REQUEST_CHANGES") {
      const reason = (input.reason ?? "").trim();
      if (reason.length < 5) {
        return fail("REQUEST_CHANGES требует причину (минимум 5 символов).", {
          code: "reason_required",
        });
      }
      await recordContentPlanDecisionTx(tx, plan, "contentPlan.requestChanges", reason, input.ctx);
      const closed = await markDecisionResolved(tx, {
        ctx: input.ctx,
        eventId,
        decision: input.decision,
        reason,
        appliedMessage: "план возвращён на доработку (изменения запрошены)",
      });
      if (!closed.ok) return fail(closed.message, { code: closed.code });
      return ok("Решение применено: изменения запрошены, план доступен для новой версии.");
    }

    if (input.decision === "REJECT") {
      const reason = (input.reason ?? "").trim() || "План отклонён решением по уведомлению.";
      await recordContentPlanDecisionTx(tx, plan, "contentPlan.reject", reason, input.ctx);
      const closed = await markDecisionResolved(tx, {
        ctx: input.ctx,
        eventId,
        decision: input.decision,
        reason,
        appliedMessage: "план отклонён",
      });
      if (!closed.ok) return fail(closed.message, { code: closed.code });
      return ok("Решение применено: план отклонён.");
    }

    if (input.decision === "POSTPONE") {
      const closed = await markDecisionResolved(tx, {
        ctx: input.ctx,
        eventId,
        decision: input.decision,
        reason: input.reason,
        appliedMessage: "решение по плану отложено",
      });
      if (!closed.ok) return fail(closed.message, { code: closed.code });
      return ok("Решение зафиксировано: вопрос по плану отложен.");
    }

    return fail(`Решение «${input.decision}» не поддерживается этим запросом.`, {
      code: "not_allowed",
    });
  });
}

export async function resolvePlanningDecisionService(input: {
  projectId: string;
  eventId: string;
  decision: DecisionAction;
  reason?: string | null;
} & WithExecutionContext): Promise<ServiceResult> {
  if (input.ctx.projectId !== input.projectId) {
    return fail("Контекст операции принадлежит другому проекту.", { code: "cross_project" });
  }
  const job = await prisma.job.findFirst({
    where: { id: input.eventId, projectId: input.projectId, type: NOTIFICATION_JOB_TYPE },
  });
  if (!job) return fail("Событие уведомления не найдено.", { code: "not_found" });
  const event = readEvent(job);
  if (!event) return fail("Payload события уведомления повреждён.", { code: "not_found" });
  const request = readDecisionRequest(event);

  const validation = validateDecisionRequest({
    ctx: input.ctx,
    event,
    request,
    decision: input.decision,
    reason: input.reason,
  });
  if (!validation.ok) {
    return fail(validation.message ?? "Решение отклонено.", { code: validation.code });
  }

  // OPEN_IN_APP: решение остаётся открытым — пользователь уходит в приложение.
  if (input.decision === "OPEN_IN_APP") {
    return ok("Откройте актуальную версию в приложении и примите решение там.");
  }

  // CANCEL (D3): отменяет запрос согласования, НЕ выполняет действие над
  // целевой сущностью, закрывает связанное уведомление, result=CANCELED.
  if (input.decision === "CANCEL") {
    const closed = await prisma.$transaction((tx) =>
      markDecisionResolved(tx, {
        ctx: input.ctx,
        eventId: job.id,
        decision: input.decision,
        reason: input.reason,
        appliedMessage: "запрос согласования отменён (сущность не изменена)",
        result: "CANCELED",
        requestStatus: "CANCELLED",
      }),
    );
    if (!closed.ok) return fail(closed.message, { code: closed.code });
    return ok("Решение зафиксировано: запрос отменён, сущность не изменена.");
  }

  if (event.entityType === "publicationPackage") {
    return resolvePublicationPackageDecision(job.id, event, request, input);
  }
  if (event.entityType === "contentPlan") {
    return resolveContentPlanDecision(job.id, event, request, input);
  }
  return fail(
    "Resolver планирования не обрабатывает сущность «" + event.entityType + "». Нужен доменный resolver этой сущности.",
    { code: "unsupported_entity" },
  );
}

export async function rejectPublicationPackageService(input: {
  projectId: string;
  packageId: string;
  reason: string;
} & WithExecutionContext): Promise<ServiceResult> {
  const pkg = await prisma.publicationPackage.findFirst({
    where: { id: input.packageId, projectId: input.projectId },
  });
  if (!pkg) return fail("Комплект не найден.");
  if (input.reason.trim().length < 5) {
    return fail("Укажите причину возврата на доработку.", {
      fieldErrors: { reason: ["Причина обязательна."] },
    });
  }

  await prisma.$transaction(async (tx) =>
    applyRejectPublicationPackageTx(tx, pkg, input.reason.trim(), input.ctx),
  );

  return ok("Комплект возвращён на доработку.");
}
