#!/usr/bin/env node
/**
 * Seed изолированной тестовой БД для браузерной верификации UX Phase B.
 *
 * Создаёт два проекта с завершёнными исследованиями (fixture, source=fixture):
 *  1. «Умный дом» (PERSONAL_BLOG): pain/need/gap для предупреждений темы
 *     «лампа накаливания» (оба кода: ABSOLUTE_CLAIM + WEAK_MATCH).
 *  2. «Салон красоты» (CLIENT_MULTICHANNEL): три канала MAX/TG/VK.
 *
 * Прямая запись через Prisma в тестовую БД, реальных model calls: 0.
 * Запуск: npx tsx scripts/seed-ux-phase-b-test.ts
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function main() {
  console.log("Seeding UX Phase B test DB…");

  const smartHome = await db.project.create({
    data: {
      name: "Умный дом",
      slug: "smart-home-e2e",
      description: "Канал про умный дом",
      projectType: "PERSONAL_BLOG",
      environment: "TEST",
    },
  });
  console.log(`  project: ${smartHome.id} (${smartHome.name})`);

  const run = await db.researchRun.create({
    data: {
      projectId: smartHome.id,
      name: "Исследование умного дома",
      status: "completed",
      source: "fixture",
      region: "Россия",
      completedAt: new Date(),
    },
  });
  console.log(`  researchRun: ${run.id} (${run.status})`);

  await db.direction.create({
    data: {
      projectId: smartHome.id,
      name: "Совместимость устройств умного дома",
      slug: "smart-home-compatibility",
      description: "Как собрать совместимую систему без переплаты",
      targetAudience: "Начинающие пользователи умного дома",
      status: "approved",
      approvedAt: new Date(),
      approvedBy: "seed",
    },
  });
  console.log("  direction: Совместимость устройств умного дома (approved)");

  await db.keyword.create({
    data: {
      projectId: smartHome.id,
      researchRunId: run.id,
      phrase: "умный дом с нуля",
      normalized: "умный дом с нуля",
      region: "Россия",
      frequency: 5411,
      intent: "informational",
    },
  });

  await db.painPoint.create({
    data: {
      projectId: smartHome.id,
      researchRunId: run.id,
      title: "устройства несовместимы между собой",
      evidenceLevel: "EXPERT",
      status: "confirmed",
    },
  });

  await db.audienceNeed.create({
    data: {
      projectId: smartHome.id,
      researchRunId: run.id,
      title: "простая совместимая система",
      status: "open",
    },
  });

  await db.contentGap.create({
    data: {
      projectId: smartHome.id,
      researchRunId: run.id,
      title: "мало сравнений по совместимости",
      status: "open",
    },
  });
  console.log("  keyword + painPoint + audienceNeed + contentGap созданы");

  const salon = await db.project.create({
    data: {
      name: "Салон красоты «Восторг»",
      slug: "salon-vostorg-e2e",
      description: "Салон красоты",
      projectType: "CLIENT_MULTICHANNEL",
      environment: "TEST",
    },
  });
  console.log(`  project: ${salon.id} (${salon.name})`);

  for (const [name, type, priority] of [
    ["Максимум (MAX)", "OWN_SITE", 1],
    ["Telegram", "TELEGRAM", 2],
    ["ВКонтакте", "VK", 3],
  ] as const) {
    await db.channel.create({
      data: {
        projectId: salon.id,
        name,
        type,
        status: "active",
        priority,
        audience: "клиенты салона",
        url: null,
      },
    });
  }
  console.log("  channels: MAX, Telegram, VK созданы");

  console.log("SEED OK");
}

main()
  .catch((error) => {
    console.error(`SEED FAILED: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
