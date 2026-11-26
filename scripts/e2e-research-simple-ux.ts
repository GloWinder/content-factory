#!/usr/bin/env node
/**
 * Safe E2E для простого UX страницы результатов исследования.
 * Проверяет реальные marker'ы страницы, собранные из ComprehensiveResearch.
 */
import { PrismaClient } from "@prisma/client";

const BASE = process.env.CONTENT_FACTORY_BASE_URL?.trim() || "http://127.0.0.1:3187";
const local = new URL(BASE);
if (!["localhost", "127.0.0.1", "::1"].includes(local.hostname)) {
  throw new Error(`Только локальный сервер разрешён: ${local.hostname}`);
}

function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? "✓" : "✗"} ${name}: ${detail}`);
  if (!ok) throw new Error(`${name}: ${detail}`);
}

async function main() {
  const fromEnv = process.env.RESEARCH_SIMPLE_UX_ID?.trim();
  let research: { id: string; targetAudience: string; productService: string } | null = null;
  if (fromEnv) {
    research = { id: fromEnv, targetAudience: process.env.RESEARCH_SIMPLE_UX_AUDIENCE?.trim() || "женщины 25-60", productService: "Рецепты. Быстро и вкусно приготовить из того что есть в холодильнике" };
  } else {
    const prisma = new PrismaClient();
    research = await prisma.comprehensiveResearch.findFirst({
      where: { status: "completed", dataOrigin: "FIXTURE" },
      orderBy: { createdAt: "desc" },
      select: { id: true, targetAudience: true, productService: true },
    });
    await prisma.$disconnect();
  }
  if (!research) throw new Error("Нет завершённого fixture-исследования; задайте RESEARCH_SIMPLE_UX_ID.");

  const response = await fetch(new URL(`/research/comprehensive/${research.id}`, local));
  check("страница исследования", response.ok, `HTTP ${response.status}`);
  const html = await response.text();

  check("Главное за минуту", html.includes("Главное за минуту"), "summary marker");
  check("Что ищет аудитория", html.includes("Что ищет аудитория"), "queries section");
  check("Основные проблемы", html.includes("Основные проблемы"), "pains section");
  check("Что хочет получить аудитория", html.includes("Что хочет получить аудитория"), "needs section");
  check("Чего не хватает", html.includes("Чего не хватает"), "gaps section");
  check("Рекомендуемые темы", html.includes("Рекомендуемые темы"), "topics section");
  check("кнопка выбора темы", html.includes("Выбрать тему"), "topic selection");
  check("предложить свою тему", html.includes("Предложить свою тему"), "user-created topic");
  check("следующее действие", html.includes("Выбрать тему и подготовить заголовки") || html.includes("Подготовить варианты заголовков и статей"), "primary action");
  check("демо-banner", html.includes("Демонстрационные данные"), "demo banner");
  check("аудитория из исследования", html.includes(research.targetAudience), research.targetAudience);
  check("блоки свернуты", html.includes("Показать все находки блока"), "collapsed blocks");
  check("технические подробности", html.includes("Методика и технические подробности"), "expert details");
  check("CLI в технических подробностях", html.includes("node scripts/research-api.mjs state"), "CLI preserved in expert block");
  check("упрощённая навигация", html.includes("Экспертные инструменты"), "expert nav group");

  console.log("RESEARCH SIMPLE UX E2E OK (read-only local page smoke).");
}

main().catch((error) => {
  console.error(`RESEARCH SIMPLE UX E2E FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
