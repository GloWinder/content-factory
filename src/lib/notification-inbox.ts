/**
 * Notification & Decision Inbox — архитектурная граница (ADR-007).
 *
 * ЕДИНАЯ точка формирования событий и согласований для всех контуров завода
 * (planning / campaigns / approval / publication packages / worker).
 * Домены НЕ дублируют notification-логику: они только формируют NotificationEvent
 * или DecisionRequest через этот модуль.
 *
 * Что реализовано СЕЙЧАС (граница, без расширения scope):
 * - типы NotificationEvent (§5 ТЗ) и DecisionRequest (§6 ТЗ);
 * - приоритеты INFO / ACTION_REQUIRED / DUE_SOON / BLOCKED / CRITICAL;
 * - порт NotificationConnector (§12) + InApp-коннектор (доставка = Job в inbox);
 * - сохранение события в СУЩЕСТВУЮЩУЮ модель Job (type "notification-event",
 *   dedupeKey, relatedType/relatedId, waitingFor) — БЕЗ новой миграции;
 * - validateDecisionRequest: защита от устаревшего ответа (§7);
 * - resolveDecision-интеграция в planning-service (resolvePlanningDecisionService)
 *   — единый DecisionService, коннекторы решений НЕ применяют сами (§13);
 * - dispatchDueNotifications() — будущая worker-точка (§16.4);
 * - список действий, допустимых из внешних каналов (§8).
 *
 * Telegram / MAX / email / webhook / входящие ответы — СЛЕДУЮЩИЙ этап
 * (см. docs/adr/ADR-007-notification-decision-inbox.md).
 *
 * Доменный модуль: без process.env, без абсолютных путей, без HTTP-логики;
 * контекст выполнения приходит параметром (ExecutionContext).
 */

import type { Prisma, PrismaClient } from "@prisma/client";
import { recordAudit } from "@/lib/audit";
import type { ExecutionContext } from "@/lib/execution-context";

// ---------------------------------------------------------------------------
// Приоритеты (§3).
// ---------------------------------------------------------------------------

export const NOTIFICATION_PRIORITIES = [
  "INFO",
  "ACTION_REQUIRED",
  "DUE_SOON",
  "BLOCKED",
  "CRITICAL",
] as const;

export type NotificationPriority = (typeof NOTIFICATION_PRIORITIES)[number];

/**
 * CRITICAL зарезервирован за рисками ошибочной публикации, просроченной акции,
 * потери данных, дубля публикации или превышения бюджета — НЕ для обычных
 * редакционных рекомендаций.
 */
export function isCriticalAllowedFor(eventType: string): boolean {
  return eventType.startsWith("risk.") || eventType.startsWith("deadline.");
}

// ---------------------------------------------------------------------------
// Решения (§6).
// ---------------------------------------------------------------------------

export const DECISION_ACTIONS = [
  "APPROVE",
  "APPROVE_WITH_NOTES",
  "REQUEST_CHANGES",
  "REJECT",
  "POSTPONE",
  "OPEN_IN_APP",
  "CANCEL",
] as const;

export type DecisionAction = (typeof DECISION_ACTIONS)[number];

/**
 * Явный результат закрытия запроса согласования — неструктурированный summary
 * НЕ является источником результата. Пишется в audit типизированно.
 */
export const DECISION_RESULTS = [
  "APPLIED",
  "CANCELED",
  "POSTPONED",
  "CHANGES_REQUESTED",
  "REJECTED",
] as const;

export type DecisionResult = (typeof DECISION_RESULTS)[number];

/** Сопоставление решения → явный результат закрытия запроса. */
export function decisionResult(decision: DecisionAction): DecisionResult {
  if (decision === "APPROVE" || decision === "APPROVE_WITH_NOTES") return "APPLIED";
  if (decision === "REQUEST_CHANGES") return "CHANGES_REQUESTED";
  if (decision === "REJECT") return "REJECTED";
  if (decision === "CANCEL") return "CANCELED";
  return "POSTPONED"; // POSTPONE / OPEN_IN_APP (не применяет решение к сущности).
}

/**
 * Действия, допустимые из внешних каналов (TG/MAX/email) — §8.
 * Публикация из сообщения разрешена ТОЛЬКО как подтверждение готового
 * неизменившегося Publication Package с expectedVersion (проверяет resolver).
 * CANCEL отменяет ЗАПРОС согласования, но НЕ выполняет действие над сущностью
 * (не утверждает, не отклоняет, не публикует, не меняет бюджет/credentials).
 */
export const SAFE_EXTERNAL_DECISIONS: readonly DecisionAction[] = [
  "APPROVE",
  "APPROVE_WITH_NOTES",
  "REQUEST_CHANGES",
  "REJECT",
  "POSTPONE",
  "OPEN_IN_APP",
  "CANCEL",
];

/**
 * Никогда не выполняются по внешнему сообщению напрямую (§8):
 * credentials, бюджет, удаление проекта, массовая публикация,
 * отключение Kill Switch, правила безопасности, destructive actions.
 * Константа фиксирует контракт для будущих коннекторов и ревью.
 */
export const NEVER_EXTERNAL_OPERATIONS: readonly string[] = [
  "credentials.update",
  "budget.update",
  "project.delete",
  "publication.mass",
  "kill-switch.disable",
  "security-rules.update",
  "destructive.any",
];

// ---------------------------------------------------------------------------
// Каталог типов событий (§2, агрегированный).
// ---------------------------------------------------------------------------

export const NOTIFICATION_EVENT_TYPES = [
  // Требуют решения пользователя.
  "decision-required.content-plan.risk",
  "decision-required.slot",
  "decision-required.article",
  "decision-required.channel-variant",
  "decision-required.campaign",
  "decision-required.publication-package",
  "decision-required.model-call",
  "decision-required.deviation",
  "decision-required.cost",
  // Требуют действия (manual operation).
  "action-required.manual-publication",
  "action-required.image",
  "action-required.image-rights",
  "action-required.erid-marking",
  "action-required.channel-connect",
  "action-required.token-refresh",
  "action-required.data-missing",
  "action-required.research-refresh",
  // Запас контента (дайджест, не спам).
  "content-buffer.low-topics",
  "content-buffer.low-materials",
  "content-buffer.empty-slots",
  "content-buffer.plan-ending",
  "content-buffer.single-rubric",
  "content-buffer.promo-share",
  "content-buffer.campaign-uncovered",
  "content-buffer.research-stale",
  // Сроки и риски.
  "deadline.due-today",
  "deadline.package-not-ready",
  "deadline.campaign-starting",
  "deadline.campaign-ending",
  "deadline.stale-promo",
  "risk.slot-conflict",
  "risk.publication-unconfirmed",
  "risk.model-budget-blocked",
  "risk.worker-failed",
  "risk.publication-failed",
  "risk.channel-unavailable",
  "risk.kill-switch",
  // Результаты (дайджест).
  "result.article-created",
  "result.plan-approved",
  "result.package-ready",
  "result.publication-scheduled",
  "result.publication-done",
  "result.publication-failed",
  "result.campaign-finished",
  "result.metrics-attention",
] as const;

export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number] | (string & {});

/** Каталог настроек подавления спама (§4) — дефолты per-event-type. */
export type NotificationTypePolicy = {
  enabled: boolean;
  defaultPriority: NotificationPriority;
  digestMode: boolean;
  /** Минимальный интервал повторов одного dedupeKey, мс. */
  debounceMs: number;
  maxReminders: number;
};

const DEFAULT_POLICY: NotificationTypePolicy = {
  enabled: true,
  defaultPriority: "INFO",
  digestMode: true,
  debounceMs: 0,
  maxReminders: 3,
};

/** Дефолты по категориям; точные значения настраиваются (не хардкод-политика). */
export function notificationTypePolicy(eventType: string): NotificationTypePolicy {
  if (eventType.startsWith("decision-required.")) {
    return { ...DEFAULT_POLICY, defaultPriority: "ACTION_REQUIRED", digestMode: false };
  }
  if (eventType.startsWith("action-required.")) {
    return { ...DEFAULT_POLICY, defaultPriority: "ACTION_REQUIRED", digestMode: false };
  }
  if (eventType.startsWith("deadline.")) {
    return { ...DEFAULT_POLICY, defaultPriority: "DUE_SOON", digestMode: false };
  }
  if (eventType.startsWith("risk.")) {
    return { ...DEFAULT_POLICY, defaultPriority: "CRITICAL", digestMode: false, maxReminders: 1 };
  }
  if (eventType.startsWith("content-buffer.")) {
    return { ...DEFAULT_POLICY, defaultPriority: "INFO", digestMode: true };
  }
  return DEFAULT_POLICY;
}

// ---------------------------------------------------------------------------
// NotificationEvent (§5) — доменный тип. Секретного payload НЕ хранить.
// ---------------------------------------------------------------------------

export type NotificationEvent = {
  id: string;
  projectId: string;
  eventType: string;
  priority: NotificationPriority;
  title: string;
  summary: string;
  entityType: string;
  entityId: string;
  /** Версия сущности на момент события (защита от устаревшего ответа). */
  entityVersion: number;
  workflowId: string | null;
  actionRequired: boolean;
  availableActions: DecisionAction[];
  dueAt: Date | null;
  expiresAt: Date | null;
  dedupeKey: string;
  correlationId: string;
  createdAt: Date;
  resolvedAt: Date | null;
  resolvedBy: string | null;
  resolution: DecisionAction | null;
  provenance: Record<string, unknown>;
  deliveryStatus: Record<string, string>;
};

// ---------------------------------------------------------------------------
// DecisionRequest (§6) — логическая сущность согласования.
// Живёт в payload NotificationEvent (actionRequired=true) до отдельного этапа
// с миграцией; идентичность события = id Job.
// ---------------------------------------------------------------------------

export type DecisionRequest = {
  id: string;
  eventId: string;
  projectId: string;
  entityType: string;
  entityId: string;
  expectedVersion: number;
  question: string;
  /** Короткий preview БЕЗ полного текста материала. */
  preview: string | null;
  allowedDecisions: DecisionAction[];
  requiresReason: DecisionAction[];
  assignedApprover: string | null;
  dueAt: Date | null;
  expiresAt: Date | null;
  status: "PENDING" | "RESOLVED" | "EXPIRED" | "CANCELLED";
  correlationId: string;
  operationId: string | null;
  createdBy: string;
  resolvedBy: string | null;
  resolvedAt: Date | null;
  resolutionReason: string | null;
};

// ---------------------------------------------------------------------------
// Корреляционный код (для subject письма «APPROVE CF-7K2P» и callback-токенов).
// ---------------------------------------------------------------------------

const CORRELATION_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Короткий человекочитаемый код вида CF-7K2P (без похожих символов). */
export function correlationCode(): string {
  let code = "";
  for (let i = 0; i < 4; i += 1) {
    code += CORRELATION_ALPHABET[Math.floor(Math.random() * CORRELATION_ALPHABET.length)];
  }
  return `CF-${code}`;
}

/** Число попыток генерации уникального корреляционного кода при коллизии. */
export const CORRELATION_COLLISION_MAX_ATTEMPTS = 8;

export type CorrelationCodeResult =
  | { ok: true; code: string }
  | { ok: false; code: "correlation_collision"; message: string };

/**
 * Сгенерировать УНИКАЛЬНЫЙ в пределах проекта correlation code (D6).
 * При коллизии — повторная генерация ограниченное число раз; при исчерпании
 * попыток возвращает типизированную ошибку (не переиспользует чужой код молча).
 * Уникальность проверяется по payload существующих notification-event Job
 * (отдельного DB-unique нет — проверка безопасна и не требует миграции).
 */
export async function nextUniqueCorrelationCode(db: Db, projectId: string): Promise<CorrelationCodeResult> {
  for (let attempt = 0; attempt < CORRELATION_COLLISION_MAX_ATTEMPTS; attempt += 1) {
    const candidate = correlationCode();
    const existing = await db.job.findFirst({
      where: { projectId, type: NOTIFICATION_JOB_TYPE, payload: { contains: candidate } },
      select: { id: true },
    });
    if (!existing) return { ok: true, code: candidate };
  }
  return {
    ok: false,
    code: "correlation_collision",
    message: "Не удалось сгенерировать уникальный корреляционный код за допустимое число попыток.",
  };
}

// ---------------------------------------------------------------------------
// Порт NotificationConnector (§12). Коннектор НЕ применяет решение —
// только доставляет, аутентифицирует источник и нормализует ответ.
// ---------------------------------------------------------------------------

export type NotificationConnector = {
  readonly name: string;
  sendNotification(input: {
    event: NotificationEvent;
    requestId: string;
  }): Promise<{ delivered: boolean; channelRef?: string; reason?: string }>;
  updateNotification(input: {
    event: NotificationEvent;
    requestId: string;
  }): Promise<{ updated: boolean; reason?: string }>;
  cancelNotification(input: {
    event: NotificationEvent;
    requestId: string;
  }): Promise<{ cancelled: boolean; reason?: string }>;
  verifySender(input: {
    channel: string;
    senderIdentity: string;
    expectedApprover: string | null;
  }): Promise<{ verified: boolean; actorId?: string; reason?: string }>;
  parseDecision(input: {
    /** Строгая команда первой строки (не LLM-интерпретация). */
    rawCommand: string;
  }): Promise<{ action: DecisionAction | null; note: string | null }>;
  acknowledgeDecision(input: {
    event: NotificationEvent;
    requestId: string;
  }): Promise<{ acknowledged: boolean; reason?: string }>;
};

/**
 * InApp-коннектор: доставка = событие уже лежит в Job и отображается
 * в Operator Inbox (/inbox). Внешних вызовов нет.
 */
export const inAppNotificationConnector: NotificationConnector = {
  name: "in-app",
  async sendNotification() {
    return { delivered: true, channelRef: "inbox" };
  },
  async updateNotification() {
    return { updated: true };
  },
  async cancelNotification() {
    return { cancelled: true };
  },
  async verifySender() {
    // In-app решения приходят из приложения: аутентификация на уровне сессии.
    return { verified: true, actorId: "local-user" };
  },
  async parseDecision() {
    return { action: null, note: null };
  },
  async acknowledgeDecision() {
    return { acknowledged: true };
  },
};

const connectors = new Map<string, NotificationConnector>();

export function registerNotificationConnector(connector: NotificationConnector): void {
  connectors.set(connector.name, connector);
}

registerNotificationConnector(inAppNotificationConnector);

/**
 * Приоритетный порядок каналов (§4): приложение → мессенджер → email →
 * резервный. Реальные мессенджер/email-коннекторы подключаются на следующем
 * этапе; сейчас доставляет только in-app. Одно событие во все каналы сразу
 * НЕ отправляется.
 */
export const PREFERRED_CHANNEL_ORDER: readonly string[] = ["in-app", "telegram", "max", "email"];

// ---------------------------------------------------------------------------
// Результат операции (локальная форма, без импорта planning-service).
// ---------------------------------------------------------------------------

export type InboxServiceResult<T = undefined> =
  | { ok: true; message: string; data?: T }
  | { ok: false; message: string; code?: string };

// ---------------------------------------------------------------------------
// Хранение: существующая модель Job (type "notification-event"), БЕЗ миграции.
// ---------------------------------------------------------------------------

export const NOTIFICATION_JOB_TYPE = "notification-event";

/** Клиент БД: PrismaClient или транзакционный клиент (для атомарного разрешения). */
export type Db = Prisma.TransactionClient | PrismaClient;

type EmitEventInput = {
  projectId: string;
  eventType: string;
  title: string;
  summary: string;
  entityType: string;
  entityId: string;
  entityVersion?: number;
  workflowId?: string | null;
  priority?: NotificationPriority;
  actionRequired?: boolean;
  availableActions?: DecisionAction[];
  dueAt?: Date | null;
  expiresAt?: Date | null;
  dedupeKey: string;
  operationId?: string;
  provenance?: Record<string, unknown>;
};

/**
 * Создать NotificationEvent (единственная точка формирования, без дублирования
 * в доменах). Идемпотентно по dedupeKey: повторная эмиссия возвращает
 * существующее событие (duplicate=true), нового Job не создаёт.
 * Полный секретный payload не хранится: только title/summary/preview.
 */
export async function emitNotificationEventService(
  db: Db,
  input: EmitEventInput & { ctx: ExecutionContext },
): Promise<InboxServiceResult<{ eventId: string; duplicate: boolean; correlationId: string }>> {
  if (input.ctx.projectId !== input.projectId) {
    return { ok: false, message: "Контекст операции принадлежит другому проекту.", code: "cross_project" };
  }
  if (!input.dedupeKey.trim()) {
    return { ok: false, message: "dedupeKey обязателен для события уведомления." };
  }
  const policy = notificationTypePolicy(input.eventType);
  if (!policy.enabled) {
    return { ok: false, message: "Тип события уведомлений отключён политикой." };
  }
  if (input.priority === "CRITICAL" && !isCriticalAllowedFor(input.eventType)) {
    // CRITICAL — только для рисков/сроков, не для редакционных рекомендаций.
    return {
      ok: false,
      message: "CRITICAL недопустим для этого типа события (редакционные рекомендации — не критический риск).",
    };
  }

  const dedupeKey = input.dedupeKey.trim();
  const existing = await db.job.findFirst({
    where: { projectId: input.projectId, type: NOTIFICATION_JOB_TYPE, dedupeKey },
    orderBy: { createdAt: "desc" },
  });
  if (existing) {
    return {
      ok: true,
      message: "Событие уведомления уже существует — дубликат не создан.",
      data: { eventId: existing.id, duplicate: true, correlationId: readEvent(existing)?.correlationId ?? "" },
    };
  }

  const actionRequired = input.actionRequired ?? false;
  const priority = input.priority ?? policy.defaultPriority;
  const correlation = await nextUniqueCorrelationCode(db, input.projectId);
  if (!correlation.ok) {
    return { ok: false, message: correlation.message, code: correlation.code };
  }
  const correlationId = correlation.code;
  const event: NotificationEvent = {
    id: "pending",
    projectId: input.projectId,
    eventType: input.eventType,
    priority,
    title: input.title,
    summary: input.summary,
    entityType: input.entityType,
    entityId: input.entityId,
    entityVersion: input.entityVersion ?? 0,
    workflowId: input.workflowId ?? null,
    actionRequired,
    availableActions: input.availableActions ?? [],
    dueAt: input.dueAt ?? null,
    expiresAt: input.expiresAt ?? null,
    dedupeKey,
    correlationId,
    createdAt: new Date(),
    resolvedAt: null,
    resolvedBy: null,
    resolution: null,
    provenance: {
      ...(input.provenance ?? {}),
      operationId: input.operationId ?? null,
      actor: input.ctx.actorId,
      environment: input.ctx.environment,
      requestId: input.ctx.requestId,
    },
    deliveryStatus: { "in-app": "delivered" },
  };

  const job = await db.job.create({
    data: {
      projectId: input.projectId,
      type: NOTIFICATION_JOB_TYPE,
      status: actionRequired ? "waiting-user" : "queued",
      title: input.title,
      payload: JSON.stringify(event),
      dedupeKey,
      relatedType: input.entityType,
      relatedId: input.entityId,
      waitingFor: actionRequired ? `NOTIFICATION:${input.eventType}` : null,
      currentStage: actionRequired ? "Нужно решение пользователя" : "Уведомление доставлено в inbox",
    },
  });

  await recordAudit(db, {
    projectId: input.projectId,
    actor: input.ctx.actorId,
    action: "notification.emit",
    entityType: "notificationEvent",
    entityId: job.id,
    summary: `Событие «${input.title}» (${priority}${actionRequired ? ", требует решения" : ""})`,
    details: {
      eventType: input.eventType,
      dedupeKey,
      correlationId,
      entityId: input.entityId,
      entityVersion: event.entityVersion,
      operationId: input.operationId ?? null,
      digestMode: policy.digestMode,
    },
  });

  return {
    ok: true,
    message: actionRequired
      ? "Создано событие, требующее решения (доставлено в inbox)."
      : "Создано уведомление (доставлено в inbox).",
    data: { eventId: job.id, duplicate: false, correlationId },
  };
}

/** Прочитать NotificationEvent из Job-строки (восстанавливает даты из JSON). */
export function readEvent(job: { id: string; payload: string | null }): NotificationEvent | null {
  if (!job.payload) return null;
  try {
    const parsed = JSON.parse(job.payload) as Partial<NotificationEvent>;
    const asDate = (v: unknown): Date | null => {
      if (v instanceof Date) return v;
      if (typeof v === "string" && v) return new Date(v);
      return null;
    };
    return {
      ...(parsed as NotificationEvent),
      id: job.id,
      createdAt: asDate(parsed.createdAt) ?? new Date(),
      dueAt: asDate(parsed.dueAt),
      expiresAt: asDate(parsed.expiresAt),
      resolvedAt: asDate(parsed.resolvedAt),
    };
  } catch {
    return null;
  }
}

/** Прочитать DecisionRequest из payload события (если это decision-событие). */
export function readDecisionRequest(event: NotificationEvent): DecisionRequest | null {
  const request = (event.provenance as { decisionRequest?: unknown }).decisionRequest;
  if (!request || typeof request !== "object") return null;
  const parsed = request as Partial<DecisionRequest>;
  const asDate = (v: unknown): Date | null => {
    if (v instanceof Date) return v;
    if (typeof v === "string" && v) return new Date(v);
    return null;
  };
  return {
    ...(parsed as DecisionRequest),
    dueAt: asDate(parsed.dueAt),
    expiresAt: asDate(parsed.expiresAt),
    resolvedAt: asDate(parsed.resolvedAt),
  };
}

// ---------------------------------------------------------------------------
// DecisionRequest: формирование (§6) + валидация ответа (§7).
// ---------------------------------------------------------------------------

export async function createDecisionRequestService(
  db: Db,
  input: EmitEventInput & {
    question: string;
    preview?: string | null;
    allowedDecisions: DecisionAction[];
    requiresReason?: DecisionAction[];
    assignedApprover?: string | null;
    expectedVersion: number;
  } & { ctx: ExecutionContext },
): Promise<InboxServiceResult<{ eventId: string; duplicate: boolean; correlationId: string; requestId: string }>> {
  if (input.allowedDecisions.length === 0) {
    return { ok: false, message: "DecisionRequest требует минимум одно допустимое решение." };
  }
  const emit = await emitNotificationEventService(db, {
    ...input,
    actionRequired: true,
    priority: input.priority ?? "ACTION_REQUIRED",
    availableActions: input.allowedDecisions,
    provenance: {
      ...(input.provenance ?? {}),
      decisionRequest: {
        id: `dr-${input.dedupeKey.trim()}`,
        projectId: input.projectId,
        entityType: input.entityType,
        entityId: input.entityId,
        expectedVersion: input.expectedVersion,
        question: input.question,
        preview: input.preview ?? null,
        allowedDecisions: input.allowedDecisions,
        requiresReason: input.requiresReason ?? ["REQUEST_CHANGES"],
        assignedApprover: input.assignedApprover ?? null,
        dueAt: input.dueAt ?? null,
        expiresAt: input.expiresAt ?? null,
        status: "PENDING",
        // correlationId проставляет emit ниже (заполняется после создания).
        operationId: input.operationId ?? null,
        createdBy: input.ctx.actorId,
        resolvedBy: null,
        resolvedAt: null,
        resolutionReason: null,
      } satisfies Omit<DecisionRequest, "eventId" | "correlationId">,
    },
  });
  if (!emit.ok) return { ok: false, message: emit.message, code: emit.code };
  // correlationId проставляется emit'ом — дополняем его в decisionRequest.
  const data = emit.data;
  if (data && !data.duplicate) {
    const job = await db.job.findUnique({ where: { id: data.eventId } });
    const event = job ? readEvent(job) : null;
    if (event) {
      const request = readDecisionRequest(event);
      if (request) {
        request.correlationId = data.correlationId;
        request.id = `dr-${data.correlationId}`;
        await db.job.update({
          where: { id: data.eventId },
          data: { payload: JSON.stringify({ ...event, provenance: { ...event.provenance, decisionRequest: request } }) },
        });
      }
    }
  }
  return {
    ...emit,
    data: data
      ? { eventId: data.eventId, duplicate: data.duplicate, correlationId: data.correlationId, requestId: `dr-${data.correlationId}` }
      : undefined,
  };
}

export type DecisionValidation = {
  ok: boolean;
  code?: string;
  message?: string;
};

/**
 * Защита от устаревшего/недопустимого ответа (§7). Проверяет:
 * projectId, статус request, expiresAt, допустимость решения,
 * принадлежность решения к SAFE_EXTERNAL_DECISIONS, обязательность причины.
 * Проверку expectedVersion выполняет вызывающий доменный resolver
 * (у него есть доступ к актуальной сущности).
 */
export function validateDecisionRequest(input: {
  ctx: { projectId: string; actorId: string };
  event: NotificationEvent;
  request: DecisionRequest | null;
  decision: DecisionAction;
  reason?: string | null;
}): DecisionValidation {
  if (!input.request) {
    return { ok: false, code: "not_decision", message: "Событие не является запросом на согласование." };
  }
  if (input.ctx.projectId !== input.event.projectId) {
    return { ok: false, code: "cross_project", message: "Событие принадлежит другому проекту." };
  }
  if (input.request.status !== "PENDING") {
    return {
      ok: false,
      code: "already_resolved",
      message: `Запрос уже закрыт (${input.request.status}). Повторное решение не применяется.`,
    };
  }
  if (input.event.expiresAt && input.event.expiresAt.getTime() < Date.now()) {
    return {
      ok: false,
      code: "expired",
      message: "Срок ответа истёк. Откройте актуальную версию в приложении.",
    };
  }
  if (!input.request.allowedDecisions.includes(input.decision)) {
    return {
      ok: false,
      code: "not_allowed",
      message: `Решение «${input.decision}» не предусмотрено для этого запроса.`,
    };
  }
  if (!SAFE_EXTERNAL_DECISIONS.includes(input.decision)) {
    return {
      ok: false,
      code: "unsafe_action",
      message: "Действие запрещено из внешнего канала. Откройте приложение.",
    };
  }
  if (input.request.requiresReason.includes(input.decision) && !(input.reason ?? "").trim()) {
    return {
      ok: false,
      code: "reason_required",
      message: "Для этого решения обязательна причина.",
    };
  }
  return { ok: true };
}

/**
 * Полный типизированный набор audit-полей для закрытия решения (D1).
 * actorId/actorType — из ExecutionContext; expectedVersion/operationId — из
 * DecisionRequest (НЕ из клиентского ввода); result — явный (не summary).
 */
export type DecisionResolvedAuditDetails = {
  actorId: string;
  actorType: string;
  projectId: string;
  requestId: string | null;
  entityType: string;
  entityId: string;
  expectedVersion: number | null;
  operationId: string | null;
  decision: DecisionAction;
  reason: string | null;
  result: DecisionResult;
  correlationId: string;
  resolvedAt: string;
  timestamp: string;
};

/** Единый builder audit-деталей закрытия решения — разные решения не формируют несовместимый audit. */
export function buildDecisionResolvedAuditDetails(input: {
  ctx: ExecutionContext;
  event: NotificationEvent;
  request: DecisionRequest | null;
  decision: DecisionAction;
  reason?: string | null;
  result: DecisionResult;
  resolvedAt: Date;
}): DecisionResolvedAuditDetails {
  const ts = input.resolvedAt.toISOString();
  return {
    actorId: input.ctx.actorId,
    actorType: input.ctx.actorType,
    projectId: input.ctx.projectId,
    requestId: input.request?.id ?? null,
    entityType: input.event.entityType,
    entityId: input.event.entityId,
    expectedVersion: input.request?.expectedVersion ?? input.event.entityVersion ?? null,
    operationId: input.request?.operationId ?? null,
    decision: input.decision,
    reason: input.reason ?? null,
    result: input.result,
    correlationId: input.event.correlationId,
    resolvedAt: ts,
    timestamp: ts,
  };
}

/**
 * Закрыть решение: событие получает resolvedAt/resolution, request — статус,
 * Job завершается, audit пишется с полным набором полей (D1). Вызывается
 * ТОЛЬКО после успешного применения решения доменным сервисом. Атомарность
 * обеспечивает вызывающий контур: передавая tx, он выполняет apply+close в
 * одной транзакции.
 */
export async function markDecisionResolved(
  db: Db,
  input: {
    ctx: ExecutionContext;
    eventId: string;
    decision: DecisionAction;
    reason?: string | null;
    appliedMessage: string;
    result?: DecisionResult;
    /** Терминальный статус request: CANCEL → CANCELLED, иначе RESOLVED. */
    requestStatus?: "RESOLVED" | "CANCELLED";
  },
): Promise<InboxServiceResult> {
  const job = await db.job.findFirst({
    where: { id: input.eventId, projectId: input.ctx.projectId, type: NOTIFICATION_JOB_TYPE },
  });
  if (!job) return { ok: false, message: "Событие уведомления не найдено." };
  const event = readEvent(job);
  if (!event) return { ok: false, message: "Payload события повреждён." };

  const now = new Date();
  const request = readDecisionRequest(event);
  const result = input.result ?? decisionResult(input.decision);
  const requestStatus =
    input.requestStatus ?? (input.decision === "CANCEL" ? "CANCELLED" : "RESOLVED");
  const updatedEvent: NotificationEvent = {
    ...event,
    resolvedAt: now,
    resolvedBy: input.ctx.actorId,
    resolution: input.decision,
    deliveryStatus: { ...event.deliveryStatus, "decision-applied": "acknowledged" },
  };
  const updatedRequest: DecisionRequest | null = request
    ? {
        ...request,
        status: requestStatus,
        resolvedBy: input.ctx.actorId,
        resolvedAt: now,
        resolutionReason: input.reason ?? null,
      }
    : null;

  await db.job.update({
    where: { id: job.id },
    data: {
      status: "completed",
      waitingFor: null,
      currentStage: "Решение применено",
      finishedAt: now,
      payload: JSON.stringify({
        ...updatedEvent,
        provenance: updatedRequest
          ? { ...updatedEvent.provenance, decisionRequest: updatedRequest }
          : updatedEvent.provenance,
      }),
    },
  });

  await recordAudit(db, {
    projectId: input.ctx.projectId,
    actor: input.ctx.actorId,
    action: "notification.decisionResolved",
    entityType: "notificationEvent",
    entityId: job.id,
    summary: `Решение «${input.decision}» применено: ${input.appliedMessage}`,
    details: buildDecisionResolvedAuditDetails({
      ctx: input.ctx,
      event,
      request,
      decision: input.decision,
      reason: input.reason,
      result,
      resolvedAt: now,
    }),
  });

  return { ok: true, message: "Решение зафиксировано, событие закрыто." };
}

/**
 * Идемпотентно закрыть ВСЕ открытые (waiting-user) события согласования для
 * сущности — используется при прямом утверждении из приложения (например,
 * approveContentPlanService) для подчистки связанных DecisionRequest/BLOCKED
 * событий. Уже закрытые события не трогаются (новый audit не создаётся).
 */
export async function closeOpenDecisionsForEntity(
  db: Db,
  input: {
    ctx: ExecutionContext;
    projectId: string;
    entityType: string;
    entityId: string;
    resolution: DecisionAction;
    appliedMessage: string;
    result?: DecisionResult;
  },
): Promise<InboxServiceResult<{ closed: number }>> {
  const jobs = await db.job.findMany({
    where: {
      projectId: input.projectId,
      type: NOTIFICATION_JOB_TYPE,
      relatedType: input.entityType,
      relatedId: input.entityId,
      status: "waiting-user",
    },
  });

  let closed = 0;
  for (const job of jobs) {
    const event = readEvent(job);
    if (!event || event.resolvedAt) continue; // идемпотентно: уже закрытое — не трогаем.
    const res = await markDecisionResolved(db, {
      ctx: input.ctx,
      eventId: job.id,
      decision: input.resolution,
      reason: null,
      appliedMessage: input.appliedMessage,
      result: input.result,
    });
    if (res.ok) closed += 1;
  }

  return { ok: true, message: `Закрыто открытых решений по сущности: ${closed}.`, data: { closed } };
}

// ---------------------------------------------------------------------------
// Worker-точка (§16.4): будущий планировщик напоминаний/эскалаций.
// ---------------------------------------------------------------------------

/**
 * Маркер в deliveryStatus события: «напоминание к сроку уже доставлено».
 * Обеспечивает идемпотентность dispatchDueNotifications: повторный прогон
 * не доставляет дубль (не создаёт новых Job/доставок).
 */
const DUE_DISPATCH_MARKER = "due-dispatch";

/**
 * dispatchDueNotifications — worker-операция: находит события с наступившим
 * dueAt, ещё не решённые и не истёкшие, и доставляет их через
 * зарегистрированные коннекторы в порядке PREFERRED_CHANNEL_ORDER.
 * Сейчас зарегистрирован только in-app (реальная доставка уже выполнена
 * записью в Job); напоминания/эскалация — следующий этап. Идемпотентно по
 * deliveryStatus-маркеру. model calls: 0, публикации: 0.
 */
export async function dispatchDueNotifications(
  db: Db,
  input: { ctx: ExecutionContext; projectId: string; now?: Date; limit?: number },
): Promise<
  InboxServiceResult<{
    dueCount: number;
    dispatched: number;
    skippedResolved: number;
    skippedAlreadyDispatched: number;
    channels: string[];
  }>
> {
  if (input.ctx.projectId !== input.projectId) {
    return { ok: false, message: "Контекст операции принадлежит другому проекту.", code: "cross_project" };
  }
  const now = input.now ?? new Date();
  const limit = input.limit ?? 100;

  const jobs = await db.job.findMany({
    where: {
      projectId: input.projectId,
      type: NOTIFICATION_JOB_TYPE,
      status: "waiting-user",
    },
    orderBy: { createdAt: "asc" },
    take: limit,
  });

  let dispatched = 0;
  let skippedResolved = 0;
  let skippedAlreadyDispatched = 0;
  const channels = new Set<string>();

  for (const job of jobs) {
    const event = readEvent(job);
    if (!event) continue;
    if (event.resolvedAt) {
      skippedResolved += 1;
      continue;
    }
    if (event.deliveryStatus[DUE_DISPATCH_MARKER]) {
      skippedAlreadyDispatched += 1;
      continue;
    }
    if (event.expiresAt && event.expiresAt.getTime() < now.getTime()) continue;
    if (event.dueAt && event.dueAt.getTime() > now.getTime()) continue;

    // Доставка в порядке приоритета каналов; без мультикаст-спама.
    for (const channelName of PREFERRED_CHANNEL_ORDER) {
      const connector = connectors.get(channelName);
      if (!connector) continue; // telegram/max/email — следующий этап.
      const result = await connector.sendNotification({
        event,
        requestId: input.ctx.requestId,
      });
      if (result.delivered) {
        channels.add(channelName);
        dispatched += 1;
        // Идемпотентность: помечаем доставку в payload события.
        await db.job.update({
          where: { id: job.id },
          data: {
            payload: JSON.stringify({
              ...event,
              deliveryStatus: {
                ...event.deliveryStatus,
                [DUE_DISPATCH_MARKER]: new Date(now.getTime()).toISOString(),
              },
            }),
          },
        });
        break; // один канал на событие, резервный — только при отсутствии реакции.
      }
    }
  }

  return {
    ok: true,
    message: `Обработано событий к сроку: ${dispatched} (каналы: ${[...channels].join(", ") || "—"}).`,
    data: {
      dueCount: jobs.length,
      dispatched,
      skippedResolved,
      skippedAlreadyDispatched,
      channels: [...channels],
    },
  };
}
