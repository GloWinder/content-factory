/**
 * Контент-план: генерация слотов, конфликты, readiness.
 *
 * План строится из исследовательского профиля и стратегии; если исследование
 * отсутствует или устарело — слот получает честную пометку (не выдумываем
 * основание). Генерация идемпотентна: повторный запуск с тем же operationKey
 * не создаёт дубликат плана.
 */

export const PLAN_HORIZONS = ["week", "month", "quarter", "year", "custom"] as const;
export type PlanHorizon = (typeof PLAN_HORIZONS)[number];

export const PLAN_HORIZON_LABELS: Record<PlanHorizon, string> = {
  week: "Неделя",
  month: "Месяц",
  quarter: "Квартал",
  year: "Год",
  custom: "Произвольный период",
};

export const SLOT_STATUSES = [
  "IDEA",
  "PROPOSED",
  "APPROVED",
  "IN_PRODUCTION",
  "READY_FOR_REVIEW",
  "READY_TO_SCHEDULE",
  "SCHEDULED",
  "PUBLISHED",
  "SKIPPED",
  "NEEDS_UPDATE",
  "BLOCKED",
] as const;
export type SlotStatus = (typeof SLOT_STATUSES)[number];

export const SLOT_STATUS_LABELS: Record<SlotStatus, string> = {
  IDEA: "Идея",
  PROPOSED: "Предложено",
  APPROVED: "Утверждено",
  IN_PRODUCTION: "В производстве",
  READY_FOR_REVIEW: "Готово к проверке",
  READY_TO_SCHEDULE: "Готово к планированию",
  SCHEDULED: "Запланировано",
  PUBLISHED: "Опубликовано",
  SKIPPED: "Пропущено",
  NEEDS_UPDATE: "Требует обновления",
  BLOCKED: "Заблокировано",
};

export const SLOT_STATUS_TONES: Record<SlotStatus, string> = {
  IDEA: "border-line bg-white/5 text-fog-2",
  PROPOSED: "border-cyan/30 bg-cyan/10 text-cyan",
  APPROVED: "border-lime/30 bg-lime/10 text-lime",
  IN_PRODUCTION: "border-violet/30 bg-violet/10 text-violet",
  READY_FOR_REVIEW: "border-amber/30 bg-amber/10 text-amber",
  READY_TO_SCHEDULE: "border-lime/30 bg-lime/10 text-lime",
  SCHEDULED: "border-cyan/30 bg-cyan/10 text-cyan",
  PUBLISHED: "border-lime/40 bg-lime/15 text-lime",
  SKIPPED: "border-line bg-white/5 text-fog-2",
  NEEDS_UPDATE: "border-amber/30 bg-amber/10 text-amber",
  BLOCKED: "border-rose/30 bg-rose/10 text-rose",
};

/** Research basis слота: честное происхождение предложения. */
export type SlotResearchBasis = {
  researchRunId: string | null;
  researchType: string | null;
  approved: boolean;
  freshAt: string | null;
  /** Человеческое объяснение, почему тема предложена. */
  reason: string;
  /** true — предложение не подтверждено актуальным исследованием. */
  unconfirmed: boolean;
};

/** Дефолтный research basis, когда исследования нет: без выдумывания. */
export function noResearchBasis(): SlotResearchBasis {
  return {
    researchRunId: null,
    researchType: null,
    approved: false,
    freshAt: null,
    reason: "Предложение основано на настройках проекта, но не подтверждено актуальным исследованием.",
    unconfirmed: true,
  };
}

export function researchBasisFromRun(run: {
  id: string;
  researchType: string;
  approved: boolean;
  completedAt: Date | null;
  maxAgeDays: number;
  reason: string;
}): SlotResearchBasis {
  const ageDays = run.completedAt
    ? Math.floor((Date.now() - run.completedAt.getTime()) / 86_400_000)
    : null;
  const stale = ageDays === null || ageDays > run.maxAgeDays;
  return {
    researchRunId: run.id,
    researchType: run.researchType,
    approved: run.approved,
    freshAt: run.completedAt?.toISOString() ?? null,
    reason: stale
      ? `${run.reason} Исследование устарело (прошло ${ageDays ?? "?"} дн.), нужно повторное утверждение.`
      : run.reason,
    unconfirmed: stale || !run.approved,
  };
}

/** Конфликт публикаций: два слота в одном канале в одно время. */
export function findSlotConflict(
  slots: { id: string; channelId: string | null; scheduledAt: Date }[],
): { aId: string; bId: string; channelId: string | null; at: Date } | null {
  const seen = new Map<string, { id: string }>();
  const sorted = [...slots].sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
  for (const slot of sorted) {
    if (!slot.channelId) continue;
    const key = `${slot.channelId}|${slot.scheduledAt.toISOString()}`;
    const prev = seen.get(key);
    if (prev) {
      return { aId: prev.id, bId: slot.id, channelId: slot.channelId, at: slot.scheduledAt };
    }
    seen.set(key, { id: slot.id });
  }
  return null;
}

/** Readiness слота: что готово, что требует решения. */
export type SlotReadinessCheck = {
  key: string;
  label: string;
  status: "ready" | "improvable" | "needs_decision" | "blocks_launch";
  detail: string;
};

export function evaluateSlotReadiness(slot: {
  topicId: string | null;
  researchBasis: SlotResearchBasis | null;
  hasArticle: boolean;
  textReady: boolean;
  imagesStatus: string;
  reviewDone: boolean;
  campaignApplied: boolean;
  publicationAllowed: boolean;
}): SlotReadinessCheck[] {
  const checks: SlotReadinessCheck[] = [
    {
      key: "topic",
      label: "Тема выбрана",
      status: slot.topicId ? "ready" : "needs_decision",
      detail: slot.topicId ? "Тема привязана к слоту." : "Тема не выбрана.",
    },
  ];
  if (slot.researchBasis) {
    checks.push({
      key: "research",
      label: "Исследование актуально",
      status: slot.researchBasis.unconfirmed ? "improvable" : "ready",
      detail: slot.researchBasis.reason,
    });
  }
  checks.push(
    {
      key: "text",
      label: "Текст готов",
      status: slot.textReady ? "ready" : slot.hasArticle ? "improvable" : "needs_decision",
      detail: slot.textReady
        ? "Текст материала готов."
        : slot.hasArticle
          ? "Материал есть, текст требует доработки."
          : "Материал не создан.",
    },
    {
      key: "images",
      label: "Изображения",
      status:
        slot.imagesStatus === "ready" || slot.imagesStatus === "not_required"
          ? "ready"
          : slot.imagesStatus === "needs_review"
            ? "improvable"
            : "needs_decision",
      detail:
        slot.imagesStatus === "ready"
          ? "Изображения готовы."
          : slot.imagesStatus === "not_required"
            ? "Изображения не требуются."
            : slot.imagesStatus === "needs_review"
              ? "Изображения требуют проверки."
              : "Изображения не готовы.",
    },
    {
      key: "review",
      label: "Проверка завершена",
      status: slot.reviewDone ? "ready" : "improvable",
      detail: slot.reviewDone ? "Проверка завершена." : "Проверка ещё не завершена.",
    },
    {
      key: "campaign",
      label: "Кампания применена",
      status: slot.campaignApplied ? "ready" : "improvable",
      detail: slot.campaignApplied
        ? "Кампания применена к слоту."
        : "Кампания не применена (не активна или исключена).",
    },
    {
      key: "publication",
      label: "Публикационный пакет готов",
      status: slot.publicationAllowed ? "ready" : "needs_decision",
      detail: slot.publicationAllowed ? "Пакет готов к подготовке." : "Пакет не подготовлен.",
    },
  );
  return checks;
}

/** Варианты изображений для слота (без реальной генерации). */
export const SLOT_IMAGE_STATUSES = [
  "not_required",
  "cover_required",
  "illustrations_required",
  "ready",
  "needs_review",
  "missing",
] as const;
export type SlotImageStatus = (typeof SLOT_IMAGE_STATUSES)[number];
export const SLOT_IMAGE_STATUS_LABELS: Record<SlotImageStatus, string> = {
  not_required: "Не требуется",
  cover_required: "Требуется обложка",
  illustrations_required: "Нужны иллюстрации",
  ready: "Готово",
  needs_review: "Требует проверки",
  missing: "Отсутствует",
};

/** Горизонт в неделях. */
export function horizonWeeks(horizon: PlanHorizon, customWeeks = 4): number {
  switch (horizon) {
    case "week":
      return 1;
    case "month":
      return 4;
    case "quarter":
      return 13;
    case "year":
      return 52;
    case "custom":
      return Math.max(1, Math.min(52, customWeeks));
  }
}

/** Правила площадок: детерминированные трансформации (без model call). */
export function channelProfileRules(
  channelName: string,
  targetLength: string,
): { cta: string | null; description: string } {
  const name = channelName.toLowerCase();
  if (name.includes("telegram") || name.includes("тг")) {
    return {
      cta: "Один главный призыв к действию в конце.",
      description: "Короче и личнее: сокращённый текст, разговорный тон, один главный CTA.",
    };
  }
  if (name.includes("max") || name.includes("макс")) {
    return {
      cta: "Короткий призыв: узнать подробности.",
      description: "Короткий анонс или напоминание, локальная акция, минимум форматирования.",
    };
  }
  if (name.includes("vk") || name.includes("вконт")) {
    return {
      cta: "Поделитесь мнением в комментариях.",
      description:
        "Более полный текст с изображениями, обсуждение и ссылки, приглашение к дискуссии.",
    };
  }
  if (targetLength === "short") {
    return { cta: null, description: "Краткая версия материала." };
  }
  return {
    cta: null,
    description:
      targetLength === "long" ? "Полная версия материала." : "Средняя версия материала.",
  };
}