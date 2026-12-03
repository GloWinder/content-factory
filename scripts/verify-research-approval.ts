#!/usr/bin/env node
/** Read-only проверка: audit утверждения исследования с замечаниями. model calls: 0. */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function main() {
  const audit = await db.auditLog.findFirst({
    where: { action: { contains: "approve" } },
    orderBy: { createdAt: "desc" },
  });
  console.log("audit:", audit?.id ?? "NOT FOUND", audit?.action ?? "");
  if (audit) {
    console.log("summary:", audit.summary?.slice(0, 150) ?? "");
    const d = JSON.parse(String(audit.details ?? "{}"));
    console.log("details keys:", Object.keys(d).join(", "));
    if (d.reason) console.log("reason:", String(d.reason).slice(0, 120));
    if (d.readinessSnapshot) {
      console.log("readiness items:", d.readinessSnapshot.length ?? "n/a");
    }
    if (d.unverified) {
      console.log("unverified:", JSON.stringify(d.unverified).slice(0, 200));
    }
  }
  const run = await db.researchRun.findFirst({
    where: { name: "Исследование умного дома" },
  });
  console.log("run.approvedAt:", run?.approvedAt ?? "MISSING");
  console.log("run.approvedBy:", run?.approvedBy ?? "MISSING");
  console.log("run.status:", run?.status ?? "?");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
