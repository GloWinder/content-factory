import { describe, expect, it } from "vitest";
import {
  CORRELATION_COLLISION_MAX_ATTEMPTS,
  DECISION_ACTIONS,
  DECISION_RESULTS,
  NEVER_EXTERNAL_OPERATIONS,
  NOTIFICATION_PRIORITIES,
  SAFE_EXTERNAL_DECISIONS,
  buildDecisionResolvedAuditDetails,
  correlationCode,
  decisionResult,
  isCriticalAllowedFor,
  nextUniqueCorrelationCode,
  notificationTypePolicy,
  validateDecisionRequest,
  readDecisionRequest,
  readEvent,
  type Db,
  type DecisionRequest,
  type NotificationEvent,
} from "../src/lib/notification-inbox";

function mkEvent(overrides: Partial<NotificationEvent> = {}): NotificationEvent {
  return {
    id: "evt-1",
    projectId: "p1",
    eventType: "decision-required.publication-package",
    priority: "ACTION_REQUIRED",
    title: "Согласование комплекта",
    summary: "Черновик готов",
    entityType: "publicationPackage",
    entityId: "pkg-1",
    entityVersion: 1,
    workflowId: null,
    actionRequired: true,
    availableActions: ["APPROVE", "REQUEST_CHANGES"],
    dueAt: null,
    expiresAt: null,
    dedupeKey: "package-decision:p1:pkg-1",
    correlationId: "CF-7K2P",
    createdAt: new Date("2027-01-01T00:00:00Z"),
    resolvedAt: null,
    resolvedBy: null,
    resolution: null,
    provenance: {},
    deliveryStatus: { "in-app": "delivered" },
    ...overrides,
  };
}

function mkRequest(overrides: Partial<DecisionRequest> = {}): DecisionRequest {
  return {
    id: "dr-CF-7K2P",
    eventId: "evt-1",
    projectId: "p1",
    entityType: "publicationPackage",
    entityId: "pkg-1",
    expectedVersion: 3,
    question: "Утвердить комплект?",
    preview: null,
    allowedDecisions: ["APPROVE", "APPROVE_WITH_NOTES", "REQUEST_CHANGES", "REJECT", "POSTPONE", "OPEN_IN_APP"],
    requiresReason: ["REQUEST_CHANGES"],
    assignedApprover: null,
    dueAt: null,
    expiresAt: null,
    status: "PENDING",
    correlationId: "CF-7K2P",
    operationId: "op-1",
    createdBy: "local-user",
    resolvedBy: null,
    resolvedAt: null,
    resolutionReason: null,
    ...overrides,
  };
}

const ctx = { projectId: "p1", actorId: "local-user" };

describe("notification-inbox: приоритеты и политика", () => {
  it("CRITICAL допустим только для risk.*/deadline.*", () => {
    expect(isCriticalAllowedFor("risk.publication-failed")).toBe(true);
    expect(isCriticalAllowedFor("deadline.due-today")).toBe(true);
    expect(isCriticalAllowedFor("result.plan-approved")).toBe(false);
    expect(isCriticalAllowedFor("decision-required.campaign")).toBe(false);
  });

  it("decision-required/action-required не дайджестятся, content-buffer дайджестится", () => {
    expect(notificationTypePolicy("decision-required.publication-package").digestMode).toBe(false);
    expect(notificationTypePolicy("content-buffer.low-topics").digestMode).toBe(true);
    expect(notificationTypePolicy("decision-required.slot").defaultPriority).toBe("ACTION_REQUIRED");
    expect(notificationTypePolicy("deadline.due-today").defaultPriority).toBe("DUE_SOON");
    expect(notificationTypePolicy("content-buffer.low-materials").defaultPriority).toBe("INFO");
  });

  it("полный набор приоритетов и решений зафиксирован", () => {
    expect(NOTIFICATION_PRIORITIES).toEqual([
      "INFO",
      "ACTION_REQUIRED",
      "DUE_SOON",
      "BLOCKED",
      "CRITICAL",
    ]);
    expect(DECISION_ACTIONS).toContain("APPROVE_WITH_NOTES");
    expect(DECISION_ACTIONS).toContain("OPEN_IN_APP");
    expect(DECISION_ACTIONS).toContain("CANCEL");
    expect(DECISION_RESULTS).toEqual(["APPLIED", "CANCELED", "POSTPONED", "CHANGES_REQUESTED", "REJECTED"]);
  });
});

describe("notification-inbox: безопасность внешних действий", () => {
  it("безопасные решения не включают деструктивные операции", () => {
    for (const decision of SAFE_EXTERNAL_DECISIONS) {
      expect(["APPROVE", "APPROVE_WITH_NOTES", "REQUEST_CHANGES", "REJECT", "POSTPONE", "OPEN_IN_APP", "CANCEL"]).toContain(decision);
    }
    expect(NEVER_EXTERNAL_OPERATIONS).toContain("credentials.update");
    expect(NEVER_EXTERNAL_OPERATIONS).toContain("kill-switch.disable");
    expect(NEVER_EXTERNAL_OPERATIONS).toContain("publication.mass");
  });

  it("CANCEL включён в SAFE_EXTERNAL_DECISIONS (D3)", () => {
    expect(SAFE_EXTERNAL_DECISIONS).toContain("CANCEL");
  });
});

describe("notification-inbox: validateDecisionRequest (§7)", () => {
  it("валидное решение проходит", () => {
    const result = validateDecisionRequest({
      ctx,
      event: mkEvent(),
      request: mkRequest(),
      decision: "APPROVE",
    });
    expect(result.ok).toBe(true);
  });

  it("событие без decisionRequest отклонено", () => {
    const result = validateDecisionRequest({
      ctx,
      event: mkEvent(),
      request: null,
      decision: "APPROVE",
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe("not_decision");
  });

  it("чужой проект отклонён", () => {
    const result = validateDecisionRequest({
      ctx: { ...ctx, projectId: "p2" },
      event: mkEvent(),
      request: mkRequest(),
      decision: "APPROVE",
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe("cross_project");
  });

  it("уже закрытый request отклонён", () => {
    const result = validateDecisionRequest({
      ctx,
      event: mkEvent(),
      request: mkRequest({ status: "RESOLVED" }),
      decision: "APPROVE",
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe("already_resolved");
  });

  it("истёкший срок отклонён", () => {
    const result = validateDecisionRequest({
      ctx,
      event: mkEvent({ expiresAt: new Date(Date.now() - 60_000) }),
      request: mkRequest(),
      decision: "APPROVE",
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe("expired");
  });

  it("недопустимое для запроса решение отклонено", () => {
    const result = validateDecisionRequest({
      ctx,
      event: mkEvent(),
      request: mkRequest({ allowedDecisions: ["APPROVE"] }),
      decision: "REJECT",
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe("not_allowed");
  });

  it("REQUEST_CHANGES без причины отклонён", () => {
    const result = validateDecisionRequest({
      ctx,
      event: mkEvent(),
      request: mkRequest(),
      decision: "REQUEST_CHANGES",
      reason: null,
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe("reason_required");
  });

  it("REQUEST_CHANGES с причиной проходит", () => {
    const result = validateDecisionRequest({
      ctx,
      event: mkEvent(),
      request: mkRequest(),
      decision: "REQUEST_CHANGES",
      reason: "Добавить сроки акции",
    });
    expect(result.ok).toBe(true);
  });
});

describe("notification-inbox: сериализация", () => {
  it("correlationCode — формат CF-XXXX без похожих символов", () => {
    for (let i = 0; i < 50; i += 1) {
      expect(correlationCode()).toMatch(/^CF-[A-HJ-NP-Z2-9]{4}$/);
    }
  });

  it("readEvent восстанавливает событие и подменяет id на id Job", () => {
    const event = mkEvent();
    const job = { id: "job-42", payload: JSON.stringify(event) };
    const restored = readEvent(job);
    expect(restored?.id).toBe("job-42");
    expect(restored?.correlationId).toBe("CF-7K2P");
    expect(readEvent({ id: "x", payload: null })).toBeNull();
    expect(readEvent({ id: "x", payload: "not-json" })).toBeNull();
  });

  it("readDecisionRequest достаёт request из provenance", () => {
    const request = mkRequest();
    const event = mkEvent({
      provenance: { decisionRequest: request },
    });
    expect(readDecisionRequest(event)?.expectedVersion).toBe(3);
    expect(readDecisionRequest(mkEvent())).toBeNull();
  });
});

describe("notification-inbox: decisionResult (явный результат, D1)", () => {
  it("сопоставляет решение с явным результатом", () => {
    expect(decisionResult("APPROVE")).toBe("APPLIED");
    expect(decisionResult("APPROVE_WITH_NOTES")).toBe("APPLIED");
    expect(decisionResult("REQUEST_CHANGES")).toBe("CHANGES_REQUESTED");
    expect(decisionResult("REJECT")).toBe("REJECTED");
    expect(decisionResult("CANCEL")).toBe("CANCELED");
    expect(decisionResult("POSTPONE")).toBe("POSTPONED");
    expect(decisionResult("OPEN_IN_APP")).toBe("POSTPONED");
  });
});

describe("notification-inbox: buildDecisionResolvedAuditDetails (полный audit D1)", () => {
  it("содержит весь набор: actorId/actorType из ctx, expectedVersion/operationId из request", () => {
    const resolvedAt = new Date("2027-03-01T12:00:00.000Z");
    const details = buildDecisionResolvedAuditDetails({
      ctx: { projectId: "p1", actorId: "user-1", actorType: "user", environment: "TEST", requestId: "req-x", timezone: "Europe/Moscow" },
      event: mkEvent({ entityType: "publicationPackage", entityId: "pkg-9", correlationId: "CF-ABCD" }),
      request: mkRequest({ id: "dr-CF-ABCD", expectedVersion: 7, operationId: "op-99" }),
      decision: "APPROVE",
      reason: "ok",
      result: "APPLIED",
      resolvedAt,
    });
    expect(details).toEqual({
      actorId: "user-1",
      actorType: "user",
      projectId: "p1",
      requestId: "dr-CF-ABCD",
      entityType: "publicationPackage",
      entityId: "pkg-9",
      expectedVersion: 7,
      operationId: "op-99",
      decision: "APPROVE",
      reason: "ok",
      result: "APPLIED",
      correlationId: "CF-ABCD",
      resolvedAt: "2027-03-01T12:00:00.000Z",
      timestamp: "2027-03-01T12:00:00.000Z",
    });
  });

  it("expectedVersion/operationId берутся из DecisionRequest, а не из клиентского ввода", () => {
    const details = buildDecisionResolvedAuditDetails({
      ctx: { projectId: "p1", actorId: "user-1", actorType: "user", environment: "TEST", requestId: "req-IGNORED", timezone: "UTC" },
      event: mkEvent(),
      request: mkRequest({ expectedVersion: 3, operationId: "op-7" }),
      decision: "REJECT",
      reason: "нет",
      result: "REJECTED",
      resolvedAt: new Date("2027-03-01T00:00:00.000Z"),
    });
    expect(details.expectedVersion).toBe(3);
    expect(details.operationId).toBe("op-7");
    expect(details.actorType).toBe("user");
  });
});

describe("notification-inbox: CANCEL (D3)", () => {
  it("CANCEL допустим только если присутствует в request.allowedDecisions", () => {
    const allowed = validateDecisionRequest({
      ctx,
      event: mkEvent(),
      request: mkRequest({ allowedDecisions: ["CANCEL"] }),
      decision: "CANCEL",
    });
    expect(allowed.ok).toBe(true);

    const notAllowed = validateDecisionRequest({
      ctx,
      event: mkEvent(),
      request: mkRequest({ allowedDecisions: ["APPROVE"] }),
      decision: "CANCEL",
    });
    expect(notAllowed.ok).toBe(false);
    expect(notAllowed.code).toBe("not_allowed");
  });

  it("CANCEL не считается unsafe_action из внешнего канала", () => {
    const result = validateDecisionRequest({
      ctx,
      event: mkEvent(),
      request: mkRequest({ allowedDecisions: ["CANCEL"] }),
      decision: "CANCEL",
    });
    expect(result.ok).toBe(true);
  });

  it("contentPlan: APPROVE_WITH_NOTES требует причину", () => {
    const noReason = validateDecisionRequest({
      ctx,
      event: mkEvent({ entityType: "contentPlan", entityId: "plan-1" }),
      request: mkRequest({
        entityType: "contentPlan",
        entityId: "plan-1",
        allowedDecisions: ["APPROVE_WITH_NOTES", "REQUEST_CHANGES", "REJECT", "POSTPONE", "OPEN_IN_APP", "CANCEL"],
        requiresReason: ["APPROVE_WITH_NOTES", "REQUEST_CHANGES"],
      }),
      decision: "APPROVE_WITH_NOTES",
      reason: null,
    });
    expect(noReason.ok).toBe(false);
    expect(noReason.code).toBe("reason_required");

    const withReason = validateDecisionRequest({
      ctx,
      event: mkEvent({ entityType: "contentPlan", entityId: "plan-1" }),
      request: mkRequest({
        entityType: "contentPlan",
        entityId: "plan-1",
        allowedDecisions: ["APPROVE_WITH_NOTES", "REQUEST_CHANGES", "REJECT", "POSTPONE", "OPEN_IN_APP", "CANCEL"],
        requiresReason: ["APPROVE_WITH_NOTES", "REQUEST_CHANGES"],
      }),
      decision: "APPROVE_WITH_NOTES",
      reason: "Принимаем риск неподтверждённого исследования",
    });
    expect(withReason.ok).toBe(true);
  });
});

describe("notification-inbox: корреляционный код и коллизии (D6)", () => {
  it("максимум попыток генерации при коллизии задан", () => {
    expect(CORRELATION_COLLISION_MAX_ATTEMPTS).toBeGreaterThan(0);
  });

  it("без коллизии возвращает уникальный код формата CF-XXXX", async () => {
    const db = { job: { findFirst: async () => null } } as unknown as Db;
    const res = await nextUniqueCorrelationCode(db, "p1");
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.code).toMatch(/^CF-[A-HJ-NP-Z2-9]{4}$/);
  });

  it("при постоянной коллизии возвращает типизированную ошибку, не переиспользуя код", async () => {
    const db = { job: { findFirst: async () => ({ id: "exists" }) } } as unknown as Db;
    const res = await nextUniqueCorrelationCode(db, "p1");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("correlation_collision");
  });
});
