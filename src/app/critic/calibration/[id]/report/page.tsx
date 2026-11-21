import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime } from "@/lib/format";
import { exportCalibrationMarkdownAction, exportCalibrationJsonAction, exportCalibrationCsvAction } from "@/actions/calibration";
import { ActionButton } from "@/components/action-form";
import { PageHeader, Section, StatCard } from "@/components/ui";
import {
  CALIBRATION_DECISION_LABELS,
  CALIBRATION_STATUS_LABELS,
  CALIBRATION_VARIANT_LABELS,
} from "@/lib/calibration-types";

export const dynamic = "force-dynamic";

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default async function CalibrationReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const project = await getDefaultProject();
  const run = await prisma.calibrationRun.findFirst({
    where: { id, projectId: project.id },
    include: {
      topics: {
        include: {
          articles: {
            include: {
              evaluations: true,
              article: { select: { title: true, status: true, markdown: true } },
              topic: true,
            },
          },
        },
      },
      recommendations: true,
      findingEvaluations: true,
    },
  });
  if (!run) notFound();
  const articleIds = run.topics.flatMap((topic) => topic.articles.map((article) => article.articleId));
  const reports = await prisma.contentCriticReport.findMany({
    where: { projectId: project.id, articleId: { in: articleIds } },
    include: { findings: true, sections: true },
    orderBy: { createdAt: "desc" },
  });
  const reportById = new Map(reports.map((report) => [report.id, report]));
  const summary = parseJson<Record<string, unknown>>(run.summary, {});
  const configuration = parseJson<Record<string, unknown>>(run.configuration, {});
  const allArticles = run.topics.flatMap((topic) => topic.articles);
  const allFindings = reports.flatMap((report) => report.findings);
  const findingEvalById = new Map(run.findingEvaluations.map((item) => [item.criticFindingId, item]));
  const humanEvals = allArticles.flatMap((article) => article.evaluations);
  const preferred = run.topics.filter((topic) => topic.preferredVariantId || topic.rejectedAll).length;
  const summaryFindings = (summary.findings as Record<string, number> | undefined) ?? {};
  const variantStats = new Map<
    string,
    { total: number; evaluated: number; quality: number; criticVerdicts: Set<string> }
  >();
  const typeStats = new Map<
    string,
    { total: number; evaluated: number; quality: number; criticVerdicts: Set<string> }
  >();
  for (const article of allArticles) {
    const evaluation = article.evaluations[0] ?? null;
    const report = article.criticReportId ? reportById.get(article.criticReportId) : null;
    for (const [key, map] of [
      [article.variantType, variantStats],
      [article.topic.articleType, typeStats],
    ] as const) {
      const stat = map.get(key) ?? {
        total: 0,
        evaluated: 0,
        quality: 0,
        criticVerdicts: new Set<string>(),
      };
      stat.total += 1;
      if (evaluation) {
        stat.evaluated += 1;
        stat.quality += evaluation.overallQuality;
      }
      if (report?.overallVerdict) stat.criticVerdicts.add(report.overallVerdict);
      map.set(key, stat);
    }
  }

  return (
    <div className="animate-fade-up">
      <div className="mb-3 flex flex-wrap gap-2">
        <Link href={`/critic/calibration/${run.id}`} className="text-[11px] text-fog hover:text-lime">← К прогону</Link>
        <Link href="/critic/calibration" className="text-[11px] text-cyan hover:underline">Все калибровки</Link>
      </div>
      <PageHeader
        eyebrow="Calibration Report"
        title={`Отчёт: ${run.name}`}
        description={`testRunId: ${run.testRunId} · ${CALIBRATION_STATUS_LABELS[run.status as keyof typeof CALIBRATION_STATUS_LABELS] ?? run.status}`}
        actions={
          <>
            <ActionButton action={exportCalibrationMarkdownAction} fields={{ runId: run.id }} label="Markdown" variant="primary" />
            <ActionButton action={exportCalibrationJsonAction} fields={{ runId: run.id }} label="JSON" />
            <ActionButton action={exportCalibrationCsvAction} fields={{ runId: run.id }} label="CSV" />
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Тем выбрано" value={`${preferred} / ${run.topics.length}`} />
        <StatCard label="Статей" value={allArticles.length} accent="cyan" />
        <StatCard label="Оценок статей" value={humanEvals.length} accent="violet" />
        <StatCard label="Оценок findings" value={run.findingEvaluations.length} accent="amber" />
      </div>

      <div className="mb-5 rounded-xl border border-amber/20 bg-amber/[0.05] p-4 text-[10px] leading-relaxed text-amber">
        Выборка мала и предназначена только для внутренней настройки. Результаты не являются
        доказательством авторства, юридической проверкой плагиата или гарантией поисковых позиций.
        Рекомендации требуют подтверждения человека и не применяются к PRODUCTION автоматически.
      </div>

      <Section title="Параметры прогона" description="Конфигурация и ограничения" className="mb-5">
        <div className="grid gap-2 text-[10px] text-fog-2 sm:grid-cols-2 lg:grid-cols-4">
          <div>Тем запрошено: {run.topicsRequested}</div>
          <div>Тем выбрать: {run.topicsSelected}</div>
          <div>Вариантов на тему: {run.variantsPerTopic}</div>
          <div>Seed: {run.randomSeed ?? "auto"}</div>
          <div>Synthetic конкуренты: {run.includeSyntheticCompetitors ? "да" : "нет"}</div>
          <div>Full-review: {run.runFullReview ? "да" : "нет"}</div>
          <div>Все findings: {run.requireAllFindings ? "да" : "нет"}</div>
          <div>Длина статей: {String(configuration.articleLength ?? "medium")}</div>
          <div>Сложность: {String(configuration.difficulty ?? "mixed")}</div>
          <div>Генерация, потоков: {String(configuration.generationConcurrency ?? 1)}</div>
          <div>Critic, потоков: {String(configuration.criticConcurrency ?? 1)}</div>
          <div>Создано: {formatDateTime(run.createdAt)}</div>
        </div>
      </Section>

      <Section title="Выбранные темы и варианты" description="Human evaluation vs Critic" className="mb-5">
        {run.topics.map((topic) => (
          <div key={topic.id} className="mb-4 rounded-xl border border-line bg-panel/40 p-3">
            <div className="text-[12px] font-medium text-paper">{topic.title}</div>
            <div className="mt-0.5 font-mono text-[9px] text-fog/60">
              {topic.articleType} · {topic.selectionStatus} · preferred {topic.preferredVariantId ?? "—"} · second {topic.secondBestVariantId ?? "—"} · rejectedAll {String(topic.rejectedAll)}
            </div>
            <div className="mt-2 space-y-2">
              {topic.articles.map((article) => {
                const evaluation = article.evaluations[0];
                const report = article.criticReportId ? reportById.get(article.criticReportId) : null;
                const expected = parseJson<Record<string, unknown>>(article.expectedProfile, {});
                return (
                  <div key={article.id} className="rounded-lg border border-line-soft bg-ink/20 p-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="chip !text-[8px]">{article.anonymousLabel}</span>
                      <span className="chip !text-[8px]">{article.variantType}</span>
                      <span className="chip !text-[8px]">{CALIBRATION_VARIANT_LABELS[article.variantType as keyof typeof CALIBRATION_VARIANT_LABELS] ?? article.variantType}</span>
                      {report && <span className="chip !text-[8px]">Critic: {report.overallVerdict ?? report.status}</span>}
                    </div>
                    <div className="mt-1 grid gap-1 text-[9px] text-fog-2 sm:grid-cols-3">
                      <div>Expected: {JSON.stringify(expected)}</div>
                      <div>Human verdict: {evaluation ? CALIBRATION_DECISION_LABELS[evaluation.publishDecision] ?? evaluation.publishDecision : "—"}</div>
                      <div>Human quality: {evaluation?.overallQuality ?? "—"}</div>
                    </div>
                    <details className="mt-1">
                      <summary className="cursor-pointer text-[9px] text-cyan hover:underline">Полный текст</summary>
                      <pre className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap rounded border border-line-soft bg-black/20 p-2 font-sans text-[11px] text-fog-2">{article.article.markdown}</pre>
                    </details>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </Section>

      <Section title="Разбивка по variantType и articleType" description="Средняя человеческая оценка и verdict Critic" className="mb-5">
        <div className="grid gap-4 lg:grid-cols-2">
          {[
            ["variantType", variantStats],
            ["articleType", typeStats],
          ].map(([label, map]) => (
            <div key={String(label)}>
              <div className="mb-1 text-[10px] font-medium text-fog-2">{String(label)}</div>
              <div className="space-y-1">
                {[...(map as typeof variantStats).entries()].map(([key, stat]) => (
                  <div key={key} className="rounded border border-line-soft bg-ink/20 p-2 text-[9px] text-fog-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="chip !text-[8px]">{key}</span>
                      <span>статей {stat.total}</span>
                      <span>оценено {stat.evaluated}</span>
                      <span>
                        средняя {stat.evaluated ? Math.round(stat.quality / stat.evaluated) : "—"}
                      </span>
                    </div>
                    <div className="mt-1 text-fog/60">
                      Critic verdicts: {[...stat.criticVerdicts].join(", ") || "—"}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Section>

      <div className="grid gap-5 xl:grid-cols-2">
        <Section title="Метрики Critic vs человек" description="Внутренние эвристики">
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg border border-line-soft bg-ink/40 p-3 text-[9px] text-fog-2">
            {JSON.stringify(summary.articleMetrics ?? [], null, 2)}
          </pre>
          <div className="mt-2 text-[10px] text-fog">
            Verdict agreement: {String(summary.verdictAgreement ?? "—")}% · usefulness rate: {String(summary.usefulnessRate ?? "—")}% · false positive rate: {String(summary.falsePositiveRate ?? "—")}%
          </div>
        </Section>

        <Section title="Findings" description="Полезность, false positives, severity">
          <div className="mb-2 grid grid-cols-2 gap-1 text-[10px] text-fog-2 sm:grid-cols-3">
            <div>Всего: {String(summaryFindings.total ?? allFindings.length)}</div>
            <div>Оценено: {String(summaryFindings.evaluated ?? run.findingEvaluations.length)}</div>
            <div>True: {String(summaryFindings.truePositives ?? 0)}</div>
            <div>False: {String(summaryFindings.falsePositives ?? 0)}</div>
            <div>Noisy: {String(summaryFindings.noisy ?? 0)}</div>
            <div>Severity high: {String(summaryFindings.severityTooHigh ?? 0)}</div>
          </div>
          <div className="max-h-96 space-y-1 overflow-auto">
            {allFindings.slice(0, 100).map((finding) => {
              const evaluation = findingEvalById.get(finding.id);
              return (
                <div key={finding.id} className="rounded border border-line-soft bg-ink/20 p-2 text-[9px]">
                  <div className="flex flex-wrap gap-1">
                    <span className="chip !text-[8px]">{finding.severity}</span>
                    <span className="chip !text-[8px]">{finding.category}</span>
                    <span className="chip !text-[8px]">{evaluation?.evaluation ?? "не оценено"}</span>
                  </div>
                  <div className="mt-1 text-fog-2">{finding.title}</div>
                  {evaluation && <div className="text-fog/60">{evaluation.usefulness} · {evaluation.severityAssessment} · {evaluation.reason ?? ""}</div>}
                </div>
              );
            })}
          </div>
        </Section>
      </div>

      <Section title="Правила" description="Rule Performance" className="mt-5">
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg border border-line-soft bg-ink/40 p-3 text-[9px] text-fog-2">
          {JSON.stringify(summary.rules ?? [], null, 2)}
        </pre>
      </Section>

      <Section title="Рекомендации" description="Только PROPOSED, без автоматического применения" className="mt-5">
        {run.recommendations.length === 0 ? (
          <p className="text-[11px] text-fog">Рекомендации ещё не рассчитаны.</p>
        ) : (
          <div className="space-y-2">
            {run.recommendations.map((recommendation) => (
              <div key={recommendation.id} className="rounded-lg border border-line-soft bg-ink/20 p-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="chip !text-[8px]">{recommendation.recommendationType}</span>
                  <span className="chip !text-[8px]">{recommendation.status}</span>
                  <span className="font-mono text-[9px] text-fog/60">{recommendation.targetRule}</span>
                </div>
                <div className="mt-1 font-mono text-[9px] text-fog-2">{recommendation.currentValue} → {recommendation.suggestedValue}</div>
                <p className="mt-1 text-[10px] text-fog-2">{recommendation.rationale}</p>
                <div className="mt-1 text-[9px] text-fog/60">evidence {recommendation.evidenceCount} · confidence {recommendation.confidence} · {recommendation.risk}</div>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title="Ограничения и следующие действия" description="Ручное решение" className="mt-5">
        <ul className="list-inside list-disc space-y-1 text-[10px] leading-relaxed text-fog-2">
          <li>Выборка мала; это внутренняя настройка, не научная валидация.</li>
          <li>Рекомендации не применены к PRODUCTION; кнопки применения к production отсутствуют.</li>
          <li>Проверьте рекомендации вручную, затем решите, принимать или отклонить.</li>
          <li>Для повторного прогона используйте отдельный TestRun; старый можно очистить в /settings.</li>
        </ul>
      </Section>
    </div>
  );
}
