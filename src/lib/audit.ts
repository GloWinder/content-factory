import type { Prisma } from "@prisma/client";

type AuditInput = {
  projectId: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  details?: unknown;
  actor?: string;
};

export async function recordAudit(tx: Prisma.TransactionClient, input: AuditInput) {
  return tx.auditLog.create({
    data: {
      projectId: input.projectId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      summary: input.summary,
      details: input.details ? JSON.stringify(input.details) : null,
      actor: input.actor ?? "local-user",
    },
  });
}

type StatusChangeInput = {
  projectId: string;
  entityType: string;
  entityId: string;
  fromStatus?: string | null;
  toStatus: string;
  note?: string | null;
  actor?: string;
};

export async function recordStatusChange(tx: Prisma.TransactionClient, input: StatusChangeInput) {
  return tx.statusHistory.create({
    data: {
      projectId: input.projectId,
      entityType: input.entityType,
      entityId: input.entityId,
      fromStatus: input.fromStatus ?? null,
      toStatus: input.toStatus,
      note: input.note ?? null,
      actor: input.actor ?? "local-user",
    },
  });
}
