#!/usr/bin/env node
/**
 * Аддитивный seed: утверждение direction для существующего проекта «Умный дом»
 * в изолированной тестовой БД браузерной верификации UX Phase B.
 * Реальных model calls: 0. Запуск: npx tsx scripts/seed-ux-phase-b-direction.ts
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function main() {
  const project = await db.project.findFirst({
    where: { slug: "smart-home-e2e" },
  });
  if (!project) throw new Error("Проект smart-home-e2e не найден — сначала seed-ux-phase-b-test.ts");

  const existing = await db.direction.findFirst({
    where: { projectId: project.id, slug: "smart-home-compatibility" },
  });
  if (existing) {
    console.log(`  direction уже есть: ${existing.id} (${existing.status})`);
    return;
  }

  const direction = await db.direction.create({
    data: {
      projectId: project.id,
      name: "Совместимость устройств умного дома",
      slug: "smart-home-compatibility",
      description: "Как собрать совместимую систему без переплаты",
      targetAudience: "Начинающие пользователи умного дома",
      status: "approved",
      approvedAt: new Date(),
      approvedBy: "seed",
    },
  });
  console.log(`  direction: ${direction.id} (approved)`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
