"use server";

import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import {
  actionFail,
  actionOk,
  formToObject,
  parseWith,
  runAction,
  type ActionState,
} from "@/lib/action-result";
import { getCriticSettings } from "@/lib/critic-settings";
import { CRITIC_SEVERITIES, type CriticMode } from "@/lib/content-critic";
import { applySafeFindingFix, applySafeFindingFixes } from "@/lib/content-critic-fixes";
import { startCriticReview } from "@/lib/content-critic-service";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { refreshArticleReadiness } from "@/lib/readiness-service";
import {
  criticFindingActionSchema,
  criticResearchRequestSchema,
  criticRunSchema,
  criticSettingsSchema,
} from "@/lib/validation";

function revalidateCritic(articleId?: string) {
  revalidatePath("/critic");
  revalidatePath("/inbox");
  revalidatePath("/jobs");
  if (articleId) revalidatePath(`/articles/${articleId}`);
}

export async function runCriticAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("content_critic.run", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(criticRunSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const result = await startCriticReview({
      articleId: parsed.data.articleId,
      projectId: project.id,
      mode: parsed.data.mode as CriticMode,
      force: parsed.data.force,
    });
    revalidateCritic(parsed.data.articleId);
    return actionOk(
      result.existing
        ? `Актуальный отчёт уже существует: ${result.reportId}. Повторная проверка без изменений не создавалась.`
        : `Content Critic завершён. Отчёт: ${result.reportId}. Откройте /critic?report=${result.reportId}.`,
    );
  });
}

export async function fixCriticFindingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("content_critic.fix_finding", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(criticFindingActionSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const settings = await getCriticSettings(project.id);
    if (!settings.autoFixEnabled) {
      return actionFail("Автоисправление отключено в настройках Content Critic.");
    }

    const finding = await prisma.criticFinding.findFirst({
      where: { id: parsed.data.findingId, report: { projectId: project.id } },
      include: {
        report: { include: { article: true } },
      },
    });
    if (!finding) return actionFail("Finding не найден.");
    if (finding.report.status === "superseded") {
      return actionFail("Отчёт устарел. Запустите повторную проверку и исправляйте актуальный отчёт.");
    }
    if (finding.status !== "OPEN") {
      return actionFail("Исправлять можно только OPEN finding.");
    }

    const result = applySafeFindingFix(finding.report.article.markdown, finding);
    if (!result.ok) return actionFail(result.reason);

    const article = finding.report.article;
    const latestVersion = await prisma.articleVersion.findFirst({
      where: { articleId: article.id },
      orderBy: { version: "desc" },
      select: { version: true },
    });

    await prisma.$transaction(async (tx) => {
      await tx.articleVersion.create({
        data: {
          articleId: article.id,
          version: (latestVersion?.version ?? 0) + 1,
          title: article.title,
          markdown: result.markdown,
          status: article.status,
          changeNote: `Content Critic auto-fix: ${finding.category}`,
        },
      });
      await tx.article.update({
        where: { id: article.id },
        data: { markdown: result.markdown, autosavedAt: new Date() },
      });
      await tx.contentCriticReport.update({
        where: { id: finding.reportId },
        data: { status: "superseded" },
      });
      await tx.criticFinding.update({
        where: { id: finding.id },
        data: {
          resolutionNote: `Исправление создано в новой версии. ${parsed.data.note ?? ""} Требуется повторная проверка.`.trim(),
          resolvedAt: null,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "content_critic.autofix",
        entityType: "criticFinding",
        entityId: finding.id,
        summary: `Автоисправление finding «${finding.title}»`,
        details: {
          reportId: finding.reportId,
          articleId: article.id,
          category: finding.category,
          changeNote: result.note,
        },
      });
    });

    await refreshArticleReadiness(article.id, project.id);
    revalidateCritic(article.id);
    return actionOk(
      "Создана новая версия статьи. Старый отчёт помечен superseded; finding не закрыт автоматически. Запустите перепроверку.",
    );
  });
}

export async function fixAllLowCriticFindingsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("content_critic.fix_all_low", async () => {
    const project = await getDefaultProject();
    const reportId = String(formData.get("reportId") ?? "");
    const articleId = String(formData.get("articleId") ?? "");
    const settings = await getCriticSettings(project.id);
    if (!settings.autoFixEnabled) {
      return actionFail("Автоисправление отключено в настройках Content Critic.");
    }
    const report = await prisma.contentCriticReport.findFirst({
      where: { id: reportId, articleId, projectId: project.id, status: { not: "superseded" } },
      include: {
        article: true,
        findings: { where: { severity: "LOW", status: "OPEN" } },
      },
    });
    if (!report) return actionFail("Актуальный отчёт не найден.");
    if (report.findings.length === 0) return actionFail("Нет OPEN LOW findings для исправления.");

    const result = applySafeFindingFixes(report.article.markdown, report.findings);
    if (result.applied === 0) {
      return actionFail("Ни одно LOW finding не удалось исправить безопасно. Нужна ручная правка.");
    }
    const latestVersion = await prisma.articleVersion.findFirst({
      where: { articleId: report.articleId },
      orderBy: { version: "desc" },
      select: { version: true },
    });

    await prisma.$transaction(async (tx) => {
      await tx.articleVersion.create({
        data: {
          articleId: report.articleId,
          version: (latestVersion?.version ?? 0) + 1,
          title: report.article.title,
          markdown: result.markdown,
          status: report.article.status,
          changeNote: `Content Critic: исправлено LOW findings — ${result.applied}`,
        },
      });
      await tx.article.update({
        where: { id: report.articleId },
        data: { markdown: result.markdown, autosavedAt: new Date() },
      });
      await tx.contentCriticReport.update({
        where: { id: report.id },
        data: { status: "superseded" },
      });
      await tx.criticFinding.updateMany({
        where: { reportId: report.id, severity: "LOW", status: "OPEN" },
        data: {
          resolutionNote: "Создана новая версия с безопасными LOW-правками. Требуется перепроверка.",
          resolvedAt: null,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "content_critic.autofix_all_low",
        entityType: "contentCriticReport",
        entityId: report.id,
        summary: `Исправлено LOW findings: ${result.applied}, пропущено: ${result.skipped}`,
        details: { articleId: report.articleId, applied: result.applied, skipped: result.skipped },
      });
    });

    await refreshArticleReadiness(report.articleId, project.id);
    revalidateCritic(report.articleId);
    return actionOk(
      `Создана новая версия статьи. Исправлено LOW: ${result.applied}, пропущено: ${result.skipped}. Запустите перепроверку.`,
    );
  });
}

export async function acceptCriticRiskAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("content_critic.accept_risk", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(criticFindingActionSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const settings = await getCriticSettings(project.id);
    if (!settings.riskAcceptanceEnabled) {
      return actionFail("Принятие риска отключено в настройках Content Critic.");
    }
    if (settings.riskAcceptanceNoteRequired && !parsed.data.note?.trim()) {
      return actionFail("Для принятия риска нужна причина (resolutionNote).");
    }
    const finding = await prisma.criticFinding.findFirst({
      where: { id: parsed.data.findingId, report: { projectId: project.id } },
      include: { report: true },
    });
    if (!finding) return actionFail("Finding не найден.");
    if (finding.report.status === "superseded") {
      return actionFail("Отчёт устарел. Принятие риска по старому отчёту не применяется.");
    }

    await prisma.$transaction(async (tx) => {
      await tx.criticFinding.update({
        where: { id: finding.id },
        data: {
          status: "ACCEPTED",
          resolutionNote: parsed.data.note ?? "",
          resolvedAt: new Date(),
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "content_critic.accept_risk",
        entityType: "criticFinding",
        entityId: finding.id,
        summary: `Принят риск по finding «${finding.title}»`,
        details: {
          reportId: finding.reportId,
          severity: finding.severity,
          role: settings.riskAcceptanceRole,
          note: parsed.data.note ?? "",
        },
      });
    });

    await refreshArticleReadiness(finding.report.articleId, project.id);
    revalidateCritic(finding.report.articleId);
    return actionOk("Риск принят и объяснён. Article readiness пересчитан.");
  });
}

export async function markCriticFindingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("content_critic.finding_status", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(criticFindingActionSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const status = String(formData.get("status") ?? "");
    if (!["FALSE_POSITIVE", "WONT_FIX"].includes(status)) {
      return actionFail("Недопустимый статус finding.");
    }
    if (!parsed.data.note?.trim()) {
      return actionFail("Нужно объяснить решение в resolutionNote.");
    }
    const finding = await prisma.criticFinding.findFirst({
      where: { id: parsed.data.findingId, report: { projectId: project.id } },
      include: { report: true },
    });
    if (!finding) return actionFail("Finding не найден.");
    if (finding.report.status === "superseded") {
      return actionFail("Отчёт устарел. Решение по старому отчёту не применяется.");
    }

    await prisma.$transaction(async (tx) => {
      await tx.criticFinding.update({
        where: { id: finding.id },
        data: {
          status,
          resolutionNote: parsed.data.note ?? "",
          resolvedAt: new Date(),
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action:
          status === "FALSE_POSITIVE"
            ? "content_critic.false_positive"
            : "content_critic.wont_fix",
        entityType: "criticFinding",
        entityId: finding.id,
        summary: `Finding «${finding.title}» помечен ${status}`,
        details: { reportId: finding.reportId, note: parsed.data.note ?? "" },
      });
    });

    await refreshArticleReadiness(finding.report.articleId, project.id);
    revalidateCritic(finding.report.articleId);
    return actionOk(
      status === "FALSE_POSITIVE"
        ? "Finding помечен как ложное срабатывание."
        : "Решение «не исправлять» сохранено с объяснением.",
    );
  });
}

export async function sendCriticToExpertAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("content_critic.expert", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(criticFindingActionSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const finding = await prisma.criticFinding.findFirst({
      where: { id: parsed.data.findingId, report: { projectId: project.id } },
      include: { report: { include: { article: { select: { title: true } } } } },
    });
    if (!finding) return actionFail("Finding не найден.");

    const job = await prisma.$transaction(async (tx) => {
      const created = await tx.job.create({
        data: {
          projectId: project.id,
          type: "human-review",
          status: "waiting-user",
          title: `Critic: нужен эксперт — ${finding.report.article.title}`,
          payload: JSON.stringify({
            articleId: finding.report.articleId,
            reportId: finding.reportId,
            findingId: finding.id,
            note: parsed.data.note ?? null,
          }),
          relatedType: "article",
          relatedId: finding.report.articleId,
          mode: "expert",
          reportId: finding.reportId,
          currentStage: "Нужен экспертный ввод",
          waitingFor: "CRITIC_EXPERT_INPUT",
          testRunId: project.activeTestRunId ?? null,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "content_critic.expert_requested",
        entityType: "job",
        entityId: created.id,
        summary: `Content Critic: запрошен эксперт по finding «${finding.title}»`,
        details: { articleId: finding.report.articleId, reportId: finding.reportId, findingId: finding.id },
      });
      return created;
    });

    revalidateCritic(finding.report.articleId);
    return actionOk(`Запрос эксперту создан: ${job.id}. Он появился в Operator Inbox.`);
  });
}

export async function requestCriticResearchAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("content_critic.research_request", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(criticResearchRequestSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const job = await prisma.$transaction(async (tx) => {
      const created = await tx.job.create({
        data: {
          projectId: project.id,
          type: "research.topic",
          status: "queued",
          title: `Critic: дополнительное исследование (${parsed.data.mode})`,
          payload: JSON.stringify({
            articleId: parsed.data.articleId,
            mode: parsed.data.mode,
            note: parsed.data.note ?? null,
            reason: "CRITIC_RESEARCH_REQUIRED",
          }),
          relatedType: "article",
          relatedId: parsed.data.articleId,
          mode: parsed.data.mode,
          testRunId: project.activeTestRunId ?? null,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "content_critic.research_requested",
        entityType: "job",
        entityId: created.id,
        summary: "Content Critic: запрошено дополнительное исследование",
        details: { articleId: parsed.data.articleId, mode: parsed.data.mode },
      });
      return created;
    });

    revalidateCritic(parsed.data.articleId);
    return actionOk(`Задание на исследование создано: ${job.id}.`);
  });
}

export async function updateCriticSettingsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("content_critic.settings", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(criticSettingsSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const parseSeverities = (raw: string | undefined) =>
      (raw ?? "")
        .split(/[,\s]+/)
        .map((item) => item.trim().toUpperCase())
        .filter(Boolean)
        .filter((item) => (CRITIC_SEVERITIES as readonly string[]).includes(item));

    const thresholds = {
      higherBetter: {
        green: parsed.data.higherBetterGreen,
        yellow: parsed.data.higherBetterYellow,
      },
      higherWorse: {
        green: parsed.data.higherWorseGreen,
        yellow: parsed.data.higherWorseYellow,
      },
    };
    const blockingSeverity = {
      TEST: parseSeverities(parsed.data.blockingSeverityTest),
      STAGING: parseSeverities(parsed.data.blockingSeverityStaging),
      PRODUCTION: parseSeverities(parsed.data.blockingSeverityProduction),
    };
    const completenessRules = {
      TEST: {
        allowPartial: parsed.data.allowPartialTest,
        allowInsufficient: parsed.data.allowInsufficientTest,
      },
      STAGING: {
        allowPartial: parsed.data.allowPartialStaging,
        allowInsufficient: parsed.data.allowInsufficientStaging,
      },
      PRODUCTION: {
        allowPartial: parsed.data.allowPartialProduction,
        allowInsufficient: parsed.data.allowInsufficientProduction,
      },
    };
    const entries: Array<[string, string]> = [
      ["critic.enabled", String(parsed.data.enabled)],
      ["critic.required_full_review", String(parsed.data.requiredFullReview)],
      ["critic.thresholds_json", JSON.stringify(thresholds)],
      ["critic.max_competitors", String(parsed.data.maxCompetitors)],
      ["critic.max_internal_articles", String(parsed.data.maxInternalArticles)],
      ["critic.min_evidence", String(parsed.data.minEvidence)],
      ["critic.blocking_severity_json", JSON.stringify(blockingSeverity)],
      ["critic.completeness_rules_json", JSON.stringify(completenessRules)],
      ["critic.competitor_freshness_days", String(parsed.data.competitorFreshnessDays)],
      ["critic.auto_fix_enabled", String(parsed.data.autoFixEnabled)],
      ["critic.risk_acceptance_enabled", String(parsed.data.riskAcceptanceEnabled)],
      ["critic.risk_acceptance_role", parsed.data.riskAcceptanceRole],
      ["critic.risk_acceptance_note_required", String(parsed.data.riskAcceptanceNoteRequired)],
    ];

    await prisma.$transaction(async (tx) => {
      const before = await tx.setting.findMany({
        where: { projectId: project.id, key: { in: entries.map(([key]) => key) } },
        select: { key: true, value: true },
      });
      for (const [key, value] of entries) {
        await tx.setting.upsert({
          where: { projectId_key: { projectId: project.id, key } },
          create: { projectId: project.id, key, value, isSecret: false },
          update: { value, isSecret: false },
        });
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "content_critic.settings_updated",
        entityType: "setting",
        entityId: "content_critic",
        summary: "Обновлены настройки Content Critic",
        details: { before, after: Object.fromEntries(entries) },
      });
    });

    revalidatePath("/settings");
    revalidatePath("/critic");
    return actionOk("Настройки Content Critic сохранены.");
  });
}
