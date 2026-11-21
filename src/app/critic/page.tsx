import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime, truncate } from "@/lib/format";
import { getCriticSettings } from "@/lib/critic-settings";
import {
  CRITIC_COMPLETENESS,
  CRITIC_MODES,
  CRITIC_MODE_LABELS,
  CRITIC_REPORT_STATUSES,
  CRITIC_REPORT_STATUS_LABELS,
  CRITIC_SEVERITIES,
  CRITIC_VERDICTS,
  CRITIC_VERDICT_LABELS,
} from "@/lib/content-critic";
import { buildCriticInput } from "@/lib/content-critic-service";
import { runCriticAction } from "@/actions/critic";
import { ActionButton } from "@/components/action-form";
import { CriticReportView } from "@/components/critic-report-view";
import { EmptyState, PageHeader, Section, StatCard } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Content Critic" };

type Search = {
  report?: string;
  article?: string;
  status?: string;
  verdict?: string;
  severity?: string;
  completeness?: string;
  testRunId?: string;
  direction?: string;
  topic?: string;
  mode?: string;
};

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function CriticPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const search: Search = {
    report: one(raw.report),
    article: one(raw.article),
    status: one(raw.status),
    verdict: one(raw.verdict),
    severity: one(raw.severity),
    completeness: one(raw.completeness),
    testRunId: one(raw.testRunId),
    direction: one(raw.direction),
    topic: one(raw.topic),
    mode: one(raw.mode),
  };
  const project = await getDefaultProject();
  const settings = await getCriticSettings(project.id);

  const where: Prisma.ContentCriticReportWhereInput = {
    projectId: project.id,
    ...(search.status ? { status: search.status } : {}),
    ...(search.verdict ? { overallVerdict: search.verdict } : {}),
    ...(search.completeness ? { completeness: search.completeness } : {}),
    ...(search.mode ? { mode: search.mode } : {}),
    ...(search.testRunId ? { testRunId: search.testRunId } : {}),
    ...(search.article ? { articleId: search.article } : {}),
    ...(search.severity
      ? { findings: { some: { severity: search.severity, status: "OPEN" } } }
      : {}),
    ...(search.direction || search.topic
      ? {
          article: {
            ...(search.topic ? { topicId: search.topic } : {}),
            ...(search.direction ? { topic: { directionId: search.direction } } : {}),
          },
        }
      : {}),
  };

  const [reports, uncheckedArticles, directions, topics, selected] = await Promise.all([
    prisma.contentCriticReport.findMany({
      where,
      include: {
        article: {
          select: {
            id: true,
            title: true,
            slug: true,
            status: true,
            topicId: true,
            topic: {
              select: {
                id: true,
                title: true,
                directionId: true,
                direction: { select: { id: true, name: true } },
              },
            },
          },
        },
        sections: { select: { id: true, sectionType: true, riskLevel: true, score: true } },
        findings: { select: { id: true, severity: true, status: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.article.findMany({
      where: {
        projectId: project.id,
        status: { notIn: ["archived"] },
        criticReports: { none: {} },
      },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: { id: true, title: true, status: true, updatedAt: true },
    }),
    prisma.direction.findMany({
      where: { projectId: project.id },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.topic.findMany({
      where: { projectId: project.id },
      orderBy: { title: "asc" },
      take: 200,
      select: { id: true, title: true },
    }),
    search.report
      ? prisma.contentCriticReport.findFirst({
          where: { id: search.report, projectId: project.id },
          include: {
            sections: { orderBy: { sectionType: "asc" } },
            findings: { orderBy: [{ severity: "desc" }, { createdAt: "asc" }] },
            article: { select: { id: true, title: true, slug: true } },
          },
        })
      : null,
  ]);

  const selectedBundle = selected
    ? await buildCriticInput(selected.articleId, project.id, "full-review")
    : null;
  const selectedVersion = selected
    ? await prisma.articleVersion.findUnique({
        where: { id: selected.articleVersionId },
        select: { version: true },
      })
    : null;

  const counts = reports.reduce(
    (acc, report) => {
      acc.total += 1;
      if (report.status === "waiting-user") acc.waiting += 1;
      if (report.status === "completed") acc.completed += 1;
      if (report.status === "failed") acc.failed += 1;
      if (report.status === "superseded") acc.superseded += 1;
      acc.critical += report.findings.filter(
        (finding) => finding.severity === "CRITICAL" && finding.status === "OPEN",
      ).length;
      acc.high += report.findings.filter(
        (finding) => finding.severity === "HIGH" && finding.status === "OPEN",
      ).length;
      return acc;
    },
    { total: 0, waiting: 0, completed: 0, failed: 0, superseded: 0, critical: 0, high: 0 },
  );

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Content Critic"
        title="Оригинальность, ценность и преимущество над конкурентами"
        description="Внутренние эвристики для редактора. Не AI-detector, не юридическая проверка плагиата и не прогноз поисковых позиций."
        actions={
          <>
            <span className="chip !text-[9px]">env: {project.environment}</span>
            <span className="chip !text-[9px]">{settings.enabled ? "critic: on" : "critic: off"}</span>
            {settings.requiredFullReview && (
              <span className="chip !text-[9px] !border-amber/30 !bg-amber/10 !text-amber">
                full-review обязателен
              </span>
            )}
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Отчётов" value={counts.total} />
        <StatCard label="Waiting-user" value={counts.waiting} accent="amber" />
        <StatCard label="CRITICAL" value={counts.critical} accent="rose" />
        <StatCard label="HIGH" value={counts.high} accent="rose" />
      </div>

      <Section title="Фильтры" description="Отчёты Content Critic" className="mb-5">
        <form method="get" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <label className="block text-[10px] text-fog">
            Статус
            <select name="status" className="field mt-1" defaultValue={search.status ?? ""}>
              <option value="">Все</option>
              {CRITIC_REPORT_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {CRITIC_REPORT_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[10px] text-fog">
            Verdict
            <select name="verdict" className="field mt-1" defaultValue={search.verdict ?? ""}>
              <option value="">Все</option>
              {CRITIC_VERDICTS.map((verdict) => (
                <option key={verdict} value={verdict}>
                  {CRITIC_VERDICT_LABELS[verdict]}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[10px] text-fog">
            Severity
            <select name="severity" className="field mt-1" defaultValue={search.severity ?? ""}>
              <option value="">Все</option>
              {CRITIC_SEVERITIES.map((severity) => (
                <option key={severity} value={severity}>
                  {severity}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[10px] text-fog">
            Completeness
            <select name="completeness" className="field mt-1" defaultValue={search.completeness ?? ""}>
              <option value="">Все</option>
              {CRITIC_COMPLETENESS.map((completeness) => (
                <option key={completeness} value={completeness}>
                  {completeness}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[10px] text-fog">
            Режим
            <select name="mode" className="field mt-1" defaultValue={search.mode ?? ""}>
              <option value="">Все</option>
              {CRITIC_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {CRITIC_MODE_LABELS[mode]}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[10px] text-fog">
            Направление
            <select name="direction" className="field mt-1" defaultValue={search.direction ?? ""}>
              <option value="">Все</option>
              {directions.map((direction) => (
                <option key={direction.id} value={direction.id}>
                  {direction.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[10px] text-fog">
            Тема
            <select name="topic" className="field mt-1" defaultValue={search.topic ?? ""}>
              <option value="">Все</option>
              {topics.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {truncate(topic.title, 80)}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[10px] text-fog">
            testRunId
            <input name="testRunId" className="field mt-1" defaultValue={search.testRunId ?? ""} />
          </label>
          <div className="flex items-end gap-2">
            <button type="submit" className="btn btn-primary !text-[11px]">
              Применить
            </button>
            <Link href="/critic" className="btn !text-[11px]">
              Сбросить
            </Link>
          </div>
        </form>
        <p className="mt-2 text-[9px] text-fog/60">
          Environment берётся из активного проекта: {project.environment}. Project filter = активный
          проект. Показатели — внутренние эвристики, не гарантия позиций и не доказательство авторства.
        </p>
      </Section>

      {selected && (
        <Section title="Отчёт" description={`/critic?report=${selected.id}`} className="mb-5">
          <div className="mb-2">
            <Link href={`/articles/${selected.articleId}#critic`} className="text-[11px] text-cyan hover:underline">
              Открыть статью «{selected.article.title}» →
            </Link>
          </div>
          <CriticReportView
            report={selected}
            currentVersionId={selectedBundle?.articleVersionId}
            currentFingerprint={selectedBundle?.fingerprint}
            autoFixEnabled={settings.autoFixEnabled}
          />
        </Section>
      )}

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-3 xl:col-span-2">
          <Section title="История проверок" description="Новые отчёты не удаляют старые">
            {reports.length === 0 ? (
              <EmptyState
                title="Отчётов пока нет"
                description="Запустите full-review для статьи. Старые статьи без отчёта показываются как NOT_CHECKED."
              />
            ) : (
              reports.map((report) => {
                const critical = report.findings.filter(
                  (finding) => finding.severity === "CRITICAL" && finding.status === "OPEN",
                ).length;
                const high = report.findings.filter(
                  (finding) => finding.severity === "HIGH" && finding.status === "OPEN",
                ).length;
                return (
                  <div key={report.id} className="rounded-xl border border-line bg-panel/60 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link
                          href={`/critic?report=${report.id}`}
                          className="text-[12px] font-medium text-paper hover:text-lime"
                        >
                          {report.article.title}
                        </Link>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[9px] text-fog/60">
                          <span className="chip !text-[8px]">{report.mode}</span>
                          <span className="chip !text-[8px]">{report.status}</span>
                          <span className="chip !text-[8px]">{report.completeness}</span>
                          {report.overallVerdict && (
                            <span className="chip !text-[8px]">{report.overallVerdict}</span>
                          )}
                          {critical > 0 && <span className="chip !text-[8px] !text-rose">CRITICAL {critical}</span>}
                          {high > 0 && <span className="chip !text-[8px] !text-rose">HIGH {high}</span>}
                          <span>v{report.reportVersion}</span>
                          <span>{formatDateTime(report.createdAt)}</span>
                          {report.testRunId && <span className="text-amber">testRunId: {report.testRunId}</span>}
                        </div>
                        <p className="mt-1 text-[10px] leading-relaxed text-fog-2">
                          {truncate(report.summary ?? "Без summary.", 300)}
                        </p>
                      </div>
                      <Link
                        href={`/articles/${report.article.id}#critic`}
                        className="btn !px-2 !py-1 !text-[10px]"
                      >
                        В статью
                      </Link>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {report.sections.map((section) => (
                        <span key={section.id} className="chip !text-[8px]">
                          {section.sectionType}: {section.score ?? "—"} / {section.riskLevel}
                        </span>
                      ))}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5 border-t border-line-soft pt-2">
                      <ActionButton
                        action={runCriticAction}
                        fields={{ articleId: report.articleId, mode: "full-review", force: "true" }}
                        label="Перепроверить"
                        variant="primary"
                      />
                      <ActionButton
                        action={runCriticAction}
                        fields={{ articleId: report.articleId, mode: "competitor-challenge", force: "true" }}
                        label="Почему лучше конкурентов?"
                      />
                    </div>
                  </div>
                );
              })
            )}
          </Section>
        </div>

        <div className="space-y-3">
          <Section title="Статьи без проверки" description="NOT_CHECKED">
            {uncheckedArticles.length === 0 ? (
              <p className="text-[11px] text-fog">Все активные статьи имеют хотя бы один отчёт.</p>
            ) : (
              uncheckedArticles.map((article) => (
                <div key={article.id} className="rounded-lg border border-line-soft bg-ink/20 p-2.5">
                  <Link href={`/articles/${article.id}#critic`} className="text-[11px] text-paper hover:text-lime">
                    {truncate(article.title, 100)}
                  </Link>
                  <div className="mt-1 font-mono text-[9px] text-fog/60">
                    {article.status} · {formatDateTime(article.updatedAt)}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <ActionButton
                      action={runCriticAction}
                      fields={{ articleId: article.id, mode: "full-review" }}
                      label="Полная проверка"
                      variant="primary"
                    />
                    <ActionButton
                      action={runCriticAction}
                      fields={{ articleId: article.id, mode: "competitor-challenge" }}
                      label="Почему лучше конкурентов?"
                    />
                  </div>
                </div>
              ))
            )}
          </Section>

          <Section title="Запуск" description="Все режимы одного отчёта">
            <div className="space-y-1.5 text-[10px] leading-relaxed text-fog">
              <p>Полная проверка создаёт четыре раздела: оригинальность, шаблонность, ценность и сравнение с конкурентами.</p>
              <p>Повторный запуск без изменения входных данных возвращает существующий отчёт.</p>
              <p>Старые отчёты не удаляются: при новой проверке они получают статус superseded.</p>
            </div>
          </Section>
        </div>
      </div>

      {selectedVersion && selected && (
        <p className="mt-3 font-mono text-[9px] text-fog/40">
          selected report version {selectedVersion.version} · fingerprint {selected.inputFingerprint.slice(0, 16)}…
        </p>
      )}
    </div>
  );
}
