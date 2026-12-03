import Link from "next/link";
import type { Prisma } from "@prisma/client";
import {
  acceptCriticRiskAction,
  fixAllLowCriticFindingsAction,
  fixCriticFindingAction,
  markCriticFindingAction,
  sendCriticToExpertAction,
} from "@/actions/critic";
import { ActionButton, ActionForm } from "@/components/action-form";
import {
  CRITIC_CATEGORY_LABELS,
  CRITIC_COMPLETENESS_LABELS,
  CRITIC_METRICS,
  CRITIC_MODE_LABELS,
  CRITIC_REPORT_STATUS_LABELS,
  CRITIC_SEVERITY_LABELS,
  CRITIC_SECTION_LABELS,
  CRITIC_VERDICT_LABELS,
  type CriticCompleteness,
  type CriticRiskLevel,
  type CriticSeverity,
  type CriticSectionType,
  type CriticVerdict,
} from "@/lib/content-critic";

type Report = Prisma.ContentCriticReportGetPayload<{
  include: {
    sections: true;
    findings: true;
  };
}> & {
  versionNumber?: number;
};

function json<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function tone(level: string): string {
  if (level === "GREEN") return "border-lime/25 bg-lime/10 text-lime";
  if (level === "YELLOW") return "border-amber/25 bg-amber/10 text-amber";
  if (level === "RED") return "border-rose/25 bg-rose/10 text-rose";
  return "border-line bg-white/5 text-fog";
}

function severityTone(severity: string): string {
  if (severity === "CRITICAL") return "border-rose/40 bg-rose/10 text-rose";
  if (severity === "HIGH") return "border-rose/25 bg-rose/10 text-rose";
  if (severity === "MEDIUM") return "border-amber/25 bg-amber/10 text-amber";
  if (severity === "LOW") return "border-cyan/25 bg-cyan/10 text-cyan";
  return "border-line bg-white/5 text-fog";
}

function FindingCard({
  finding,
  articleId,
  autoFixEnabled,
  reportId,
}: {
  finding: Report["findings"][number];
  articleId: string;
  autoFixEnabled: boolean;
  reportId: string;
}) {
  const evidence = json<Record<string, unknown>>(finding.evidence, {});
  const highlightHref =
    finding.articleStart != null && finding.articleEnd != null
      ? `/articles/${articleId}?highlightStart=${finding.articleStart}&highlightEnd=${finding.articleEnd}#critic`
      : `/articles/${articleId}#critic`;
  const canFix =
    autoFixEnabled &&
    finding.status === "OPEN" &&
    ["TEMPLATE_TRANSITION", "TEMPLATE_INTRO", "TEMPLATE_CONCLUSION", "UNIFORM_RHYTHM"].includes(
      finding.category,
    );

  return (
    <div id={`critic-finding-${finding.id}`} className="rounded-lg border border-line-soft bg-ink/30 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`chip !text-[8px] ${severityTone(finding.severity)}`}>
              {finding.severity} · {CRITIC_SEVERITY_LABELS[finding.severity as CriticSeverity]}
            </span>
            <span className="chip !text-[8px]">
              {CRITIC_CATEGORY_LABELS[finding.category] ?? finding.category}
            </span>
            <span className="chip !text-[8px]">{finding.status}</span>
          </div>
          <div className="mt-1.5 text-[12px] font-medium text-paper">{finding.title}</div>
        </div>
        <Link href={highlightHref} className="text-[10px] text-cyan hover:underline">
          К фрагменту
        </Link>
      </div>

      <p className="mt-1 text-[11px] leading-relaxed text-fog-2">{finding.description}</p>

      {finding.articleExcerpt && (
        <div className="mt-2 rounded-lg border border-line-soft bg-black/20 p-2">
          <div className="font-mono text-[8px] uppercase tracking-wider text-fog/50">
            Фрагмент статьи
          </div>
          <p className="mt-1 whitespace-pre-wrap text-[10px] leading-relaxed text-fog-2">
            {finding.articleExcerpt.slice(0, 1000)}
          </p>
        </div>
      )}
      {finding.comparisonExcerpt && (
        <div className="mt-2 rounded-lg border border-line-soft bg-black/20 p-2">
          <div className="font-mono text-[8px] uppercase tracking-wider text-fog/50">
            Сравнение / evidence
          </div>
          <p className="mt-1 whitespace-pre-wrap text-[10px] leading-relaxed text-fog-2">
            {finding.comparisonExcerpt.slice(0, 800)}
          </p>
        </div>
      )}
      {finding.sourceUrl && (
        <a
          href={finding.sourceUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-1 inline-block truncate font-mono text-[9px] text-cyan/70 hover:underline"
        >
          Источник: {finding.sourceUrl}
        </a>
      )}

      {Object.keys(evidence).length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-[9px] text-fog/60 hover:text-fog-2">
            Evidence JSON
          </summary>
          <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg border border-line-soft bg-ink/50 p-2 text-[9px] text-fog-2">
            {JSON.stringify(evidence, null, 2).slice(0, 4000)}
          </pre>
        </details>
      )}

      {finding.recommendation && (
        <p className="mt-2 rounded-lg border border-cyan/15 bg-cyan/[0.04] p-2 text-[10px] leading-relaxed text-fog-2">
          <span className="font-mono text-[8px] uppercase text-cyan">Рекомендация: </span>
          {finding.recommendation}
        </p>
      )}
      {finding.resolutionNote && (
        <p className="mt-1 text-[10px] leading-relaxed text-amber">
          Решение: {finding.resolutionNote}
        </p>
      )}

      <div className="mt-2 flex flex-wrap items-start gap-2 border-t border-line-soft pt-2">
        {canFix && (
          <ActionButton
            action={fixCriticFindingAction}
            fields={{ findingId: finding.id }}
            label="Исправить выбранное"
            variant="primary"
          />
        )}
        <ActionButton
          action={sendCriticToExpertAction}
          fields={{ findingId: finding.id, note: finding.recommendation ?? "" }}
          label="Отправить эксперту"
        />
        {finding.status === "OPEN" && (
          <>
            <ActionForm
              action={acceptCriticRiskAction}
              submitLabel="Принять риск"
              className="rounded-lg border border-amber/20 bg-amber/[0.04] p-2"
            >
              <input type="hidden" name="findingId" value={finding.id} />
              <input
                name="note"
                className="field !text-[10px]"
                placeholder="Причина принятия риска"
                required
              />
            </ActionForm>
            <ActionForm
              action={markCriticFindingAction}
              submitLabel="False positive"
              className="rounded-lg border border-line bg-ink/20 p-2"
            >
              <input type="hidden" name="findingId" value={finding.id} />
              <input type="hidden" name="status" value="FALSE_POSITIVE" />
              <input name="note" className="field !text-[10px]" placeholder="Почему это ложное срабатывание" required />
            </ActionForm>
            <ActionForm
              action={markCriticFindingAction}
              submitLabel="Не исправлять"
              className="rounded-lg border border-line bg-ink/20 p-2"
            >
              <input type="hidden" name="findingId" value={finding.id} />
              <input type="hidden" name="status" value="WONT_FIX" />
              <input name="note" className="field !text-[10px]" placeholder="Причина решения" required />
            </ActionForm>
          </>
        )}
      </div>
      <div className="mt-1 font-mono text-[8px] text-fog/40">
        report {reportId} · finding {finding.id}
      </div>
    </div>
  );
}

export function CriticReportView({
  report,
  currentVersionId,
  currentFingerprint,
  autoFixEnabled,
}: {
  report: Report;
  currentVersionId?: string | null;
  currentFingerprint?: string | null;
  autoFixEnabled: boolean;
}) {
  const sections = new Map(report.sections.map((section) => [section.sectionType, section]));
  const outdated = Boolean(
    (currentFingerprint && currentFingerprint !== report.inputFingerprint) ||
      (currentVersionId && report.articleVersionId !== currentVersionId),
  );
  const findingsBySection = report.findings.reduce<Record<string, typeof report.findings>>(
    (acc, finding) => {
      const section = report.sections.find((item) => item.id === finding.sectionId);
      const key = section?.sectionType ?? "other";
      acc[key] = [...(acc[key] ?? []), finding];
      return acc;
    },
    {},
  );
  const critical = report.findings.filter(
    (finding) => finding.severity === "CRITICAL" && finding.status === "OPEN",
  ).length;
  const high = report.findings.filter(
    (finding) => finding.severity === "HIGH" && finding.status === "OPEN",
  ).length;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-panel/60 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="chip !text-[9px]">{report.mode}</span>
              <span className="chip !text-[9px]">
                {CRITIC_REPORT_STATUS_LABELS[report.status as keyof typeof CRITIC_REPORT_STATUS_LABELS] ??
                  report.status}
              </span>
              <span className="chip !text-[9px]">
                {CRITIC_COMPLETENESS_LABELS[report.completeness as CriticCompleteness] ??
                  report.completeness}
              </span>
              {report.overallVerdict && (
                <span
                  className={`chip !text-[9px] ${
                    report.overallVerdict === "PUBLISH"
                      ? "!border-lime/30 !bg-lime/10 !text-lime"
                      : report.overallVerdict === "DO_NOT_PUBLISH"
                        ? "!border-rose/30 !bg-rose/10 !text-rose"
                        : "!border-amber/30 !bg-amber/10 !text-amber"
                  }`}
                >
                  {CRITIC_VERDICT_LABELS[report.overallVerdict as CriticVerdict] ??
                    report.overallVerdict}
                </span>
              )}
              {outdated && <span className="chip !text-[9px] !border-amber/30 !bg-amber/10 !text-amber">OUTDATED</span>}
              {critical > 0 && <span className="chip !text-[9px] !border-rose/30 !bg-rose/10 !text-rose">CRITICAL {critical}</span>}
              {high > 0 && <span className="chip !text-[9px] !border-rose/20 !bg-rose/10 !text-rose">HIGH {high}</span>}
            </div>
            <h3 className="mt-2 text-sm font-semibold text-paper">
              Отчёт Content Critic · {CRITIC_MODE_LABELS[report.mode as keyof typeof CRITIC_MODE_LABELS] ?? report.mode}
            </h3>
            <p className="mt-1 max-w-3xl text-[11px] leading-relaxed text-fog-2">{report.summary}</p>
          </div>
          <div className="text-right font-mono text-[9px] text-fog/60">
            <div>report v{report.reportVersion}</div>
            <div>version {report.versionNumber ?? "—"}</div>
            <div>{report.createdAt.toISOString().slice(0, 16).replace("T", " ")}</div>
            {report.testRunId && <div className="text-amber">testRunId: {report.testRunId}</div>}
          </div>
        </div>
        <div className="mt-2 text-[9px] leading-relaxed text-fog/60">
          Показатели — внутренние эвристики. Они не гарантируют поисковые позиции, не доказывают авторство
          текста и не заменяют юридическую проверку плагиата.
        </div>
        {report.missingInputs && (
          <details className="mt-2">
            <summary className="cursor-pointer text-[10px] text-amber">
              Missing inputs / NOT_CHECKED
            </summary>
            <pre className="mt-1 whitespace-pre-wrap rounded-lg border border-amber/20 bg-amber/[0.04] p-2 text-[9px] text-amber">
              {report.missingInputs}
            </pre>
          </details>
        )}
      </div>

      {(["originality", "ai-style", "added-value", "competitor-challenge", "research-fit"] as CriticSectionType[]).map(
        (sectionType) => {
          const section = sections.get(sectionType);
          if (!section) return null;
          const metrics = json<Array<Record<string, unknown>>>(section.metrics, []);
          const recommendations = json<string[]>(section.recommendations, []);
          const sectionFindings = findingsBySection[sectionType] ?? [];
          return (
            <section key={section.id} className="panel p-4">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line-soft pb-3">
                <div>
                  <div className="font-mono text-[8px] uppercase tracking-[0.18em] text-fog/50">
                    Critic section
                  </div>
                  <h4 className="mt-1 text-sm font-semibold text-paper">
                    {CRITIC_SECTION_LABELS[sectionType]}
                  </h4>
                  <p className="mt-1 text-[10px] leading-relaxed text-fog">{section.summary}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`chip !text-[9px] ${tone(section.riskLevel)}`}>
                    {section.riskLevel} · score {section.score ?? "—"}
                  </span>
                  <span className="chip !text-[9px]">{section.completeness}</span>
                </div>
              </div>

              {metrics.length > 0 && (
                <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {metrics.map((metric) => {
                    const key = String(metric.key ?? "");
                    const definition = CRITIC_METRICS.find((item) => item.key === key);
                    const level = String(metric.level ?? "GRAY") as CriticRiskLevel;
                    return (
                      <div key={key} className={`rounded-lg border p-2.5 ${tone(level)}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-medium">
                            {String(metric.label ?? definition?.label ?? key)}
                          </span>
                          <span className="font-mono text-[13px] font-semibold">
                            {String(metric.value ?? "—")}
                          </span>
                        </div>
                        <div className="mt-1 font-mono text-[8px] uppercase tracking-wider opacity-70">
                          {metric.direction === "HIGHER_WORSE" ? "больше хуже" : "больше лучше"} ·{" "}
                          {level}
                        </div>
                        <div className="mt-1 text-[9px] leading-relaxed opacity-90">
                          {String(metric.explanation ?? "")}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {sectionFindings.length > 0 ? (
                <div className="mt-3 space-y-2">
                  {sectionFindings.map((finding) => (
                    <FindingCard
                      key={finding.id}
                      finding={finding}
                      articleId={report.articleId}
                      autoFixEnabled={autoFixEnabled}
                      reportId={report.id}
                    />
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-[11px] text-fog">В этом разделе отдельных findings нет.</p>
              )}

              {recommendations.length > 0 && (
                <div className="mt-3 rounded-lg border border-line-soft bg-ink/20 p-2.5">
                  <div className="font-mono text-[8px] uppercase tracking-wider text-fog/50">
                    Рекомендации раздела
                  </div>
                  <ul className="mt-1 list-inside list-disc space-y-0.5 text-[10px] leading-relaxed text-fog-2">
                    {recommendations.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          );
        },
      )}

      {report.findings.some((finding) => finding.severity === "LOW" && finding.status === "OPEN") &&
        autoFixEnabled && (
          <div className="rounded-xl border border-line bg-panel/60 p-3">
            <div className="text-[11px] font-medium text-fog-2">Исправить все LOW</div>
            <p className="mt-1 text-[10px] leading-relaxed text-fog">
              Создаётся одна новая версия статьи. Finding не закрывается автоматически: после правки
              нужна повторная проверка.
            </p>
            <div className="mt-2">
              <ActionButton
                action={fixAllLowCriticFindingsAction}
                fields={{ reportId: report.id, articleId: report.articleId }}
                label="Исправить все LOW"
                variant="primary"
              />
            </div>
          </div>
        )}
    </div>
  );
}
