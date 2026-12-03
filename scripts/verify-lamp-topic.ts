#!/usr/bin/env node
/** Read-only проверка: тема + riskAcceptance + audit по сценарию лампы. model calls: 0. */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function main() {
  const topic = await db.topic.findFirst({
    where: { title: { contains: "лампа" } },
    orderBy: { createdAt: "desc" },
  });
  console.log("topic:", topic?.id ?? "NOT FOUND", topic?.status ?? "");
  const audit = await db.auditLog.findFirst({
    where: { action: "topic.create" },
    orderBy: { createdAt: "desc" },
  });
  console.log("audit:", audit?.id ?? "NOT FOUND", audit?.action ?? "");
  if (audit) {
    const d = JSON.parse(String(audit.details ?? "{}"));
    console.log("audit.researchFit:", JSON.stringify(d.researchFit));
    console.log("audit.riskAcceptance:", d.riskAcceptance ? "present" : "MISSING");
    if (d.riskAcceptance) {
      const ra = d.riskAcceptance;
      console.log("audit.risk.reason:", String(ra.reason ?? "").slice(0, 100));
      console.log("audit.risk.warningCodes:", JSON.stringify(ra.warningCodes));
      console.log("audit.risk.researchId:", ra.provenance?.researchId ?? "MISSING");
      console.log("audit.risk.provenance:", JSON.stringify(ra.provenance));
      console.log("audit.risk.acceptedBy:", ra.acceptedBy ?? "MISSING");
      console.log("audit.risk.acceptedAt:", ra.acceptedAt ?? "MISSING");
    }
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
