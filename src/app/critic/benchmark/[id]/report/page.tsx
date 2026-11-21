import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime } from "@/lib/format";
import { ActionButton } from "@/components/action-form";
import { PageHeader, Section, StatCard } from "@/components/ui";
import { exportBenchmarkReportAction } from "@/actions/benchmark";
import {
  BENCHMARK_STATUS_LABELS,
  type BenchmarkStatus,
} from "@/lib/benchmark-types";

export const dynamic = "force-dynamic";

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function score(value: unknown) {
  return typeof value === "number" ? value.toFixed(2) : "N/A";
}

export default async function BenchmarkReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const project = await getDefaultProject();
  const run = await prisma.benchmarkRun.findFirst({
    where: { id, projectId: project.id },
    include: {
      topics: true,
      writerVariants: { include: { evaluations: true, model: true } },
      goldArticles: { where: { status: "APPROVED" }, include: { variant: true, topic: true } },
      mutations: { include: { defects: true, topic: true, gold: { include: { variant: true } } } },
      criticResults: {
        include: {
          model: true,
          findings: true,
          matches: { include: { machineDefect: true } },
        },
      },
      recommendations: true,
      humanValidations: true,
    },
  });
  if (!run) notFound();
  const summary = parseJson<{
    sample?: Record<string, number>;
    writerLeaderboard?: Array<Record<string, unknown>>;
    criticLeaderboard?: Array<Record<string, unknown>>;
    writerCriticMatrix?: Array<Record<string, unknown>>;
    sameCross?: Array<Record<string, unknown>>;
    ruleDiagnostics?: Array<Record<string, unknown>>;
  }>(run.summary, {});
  const config = parseJson<Record<string, unknown>>(run.configuration, {});
  const writerModels = (config.writerModelSlots as Array<Record<string, unknown>>) ?? [];
  const criticModels = (config.criticModelSlots as Array<Record<string, unknown>>) ?? [];
  const defects = run.mutations.flatMap((mutation) => mutation.defects);
  const falsePositiveCategories = [...new Set(
    run.criticResults.flatMap((result) =>
      result.matches
        .filter((match) => match.matchType === "FALSE_POSITIVE")
        .map((match) => result.findings.find((finding) => finding.id === match.criticFindingId)?.category)
        .filter((category): category is string => Boolean(category)),
    ),
  )];
  const missedDefectIds = new Set(
    run.criticResults.flatMap((result) =>
      result.matches
        .filter((match) => match.matchType === "FALSE_NEGATIVE")
        .map((match) => match.machineDefectId)
        .filter(Boolean),
    ),
  );
  const missedCategories = [
    ...new Set(
      defects
        .filter((defect) => missedDefectIds.has(defect.id))
        .map((defect) => defect.expectedCategory),
    ),
  ];

  return (
    <div className="animate-fade-up">
      <div className="mb-3 flex flex-wrap gap-2">
        <Link href={`/critic/benchmark/${run.id}`} className="text-[11px] text-fog hover:text-lime">← К benchmark</Link>
        <Link href="/critic/benchmark" className="text-[11px] text-cyan hover:underline">Все benchmark</Link>
      </div>
      <PageHeader
        eyebrow="Critic Ground Truth Benchmark · Final Report"
        title={`Отчёт: ${run.name}`}
        description={`${run.testRunId} · ${BENCHMARK_STATUS_LABELS[run.status as BenchmarkStatus] ?? run.status}`}
        actions={
          <>
            <ActionButton action={exportBenchmarkReportAction} fields={{ runId: run.id }} label="Markdown" variant="primary" />
            <ActionButton action={exportBenchmarkReportAction} fields={{ runId: run.id, final: "true" }} label="Финальный Markdown" />
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Тем выбрано" value={`${run.topics.filter((topic) => topic.selectionStatus === "selected").length} / ${run.topics.length}`} />
        <StatCard label="Gold approved" value={run.goldArticles.length} accent="violet" />
        <StatCard label="Мутации" value={run.mutations.length} accent="cyan" />
        <StatCard label="Defects" value={defects.length} accent="amber" />
      </div>

      <div className="mb-5 rounded-xl border border-amber/20 bg-amber/[0.05] p-4 text-[10px] leading-relaxed text-amber">
        Score freeze: 0–100 scores не используются как основание решения. Основной результат — PASS/WARN/FAIL/UNKNOWN.
        Результаты относятся к темам и материалам данного проекта и не являются универсальным рейтингом моделей.
      </div>

      <Section title="Параметры и модели" description="Только CONFIGURED модели участвуют в real model calls" className="mb-5">
        <div className="grid gap-2 text-[10px] text-fog-2 sm:grid-cols-2 lg:grid-cols-4">
          <div>Тем запрошено: {run.topicsRequested}</div>
          <div>Тем выбрано: {run.topicsSelected}</div>
          <div>Создано: {formatDateTime(run.createdAt)}</div>
          <div>Завершено: {run.completedAt ? formatDateTime(run.completedAt) : "—"}</div>
        </div>
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div>
            <div className="mb-1 text-[10px] font-medium text-fog-2">Writer models</div>
            {writerModels.map((model) => (
              <div key={String(model.slot)} className="text-[9px] text-fog-2">
                {String(model.name)} · {String(model.status)}
              </div>
            ))}
          </div>
          <div>
            <div className="mb-1 text-[10px] font-medium text-fog-2">Critic models</div>
            {criticModels.map((model) => (
              <div key={String(model.slot)} className="text-[9px] text-fog-2">
                {String(model.name)} · {String(model.status)}
              </div>
            ))}
          </div>
        </div>
      </Section>

      <Section title="Темы" description="Выбранные темы и source type" className="mb-5">
        {run.topics.map((topic) => (
          <div key={topic.id} className="mb-2 rounded border border-line-soft bg-ink/20 p-2 text-[10px]">
            <div className="flex flex-wrap gap-1.5">
              <span className="chip !text-[8px]">{topic.selectionStatus}</span>
              <span className="chip !text-[8px]">{topic.articleType ?? "ARTICLE"}</span>
              <span className="chip !text-[8px]">{topic.sourceType}</span>
              <span className="chip !text-[8px]">{topic.researchCompleteness}</span>
            </div>
            <div className="mt-1 text-paper">{topic.title}</div>
            <div className="mt-1 text-fog/60">{topic.reason}</div>
          </div>
        ))}
      </Section>

      <Section title="Human writer ranking" description="WRITER QUALITY — отдельный leaderboard" className="mb-5">
        {summary.writerLeaderboard?.length ? (
          <div className="space-y-1">
            {summary.writerLeaderboard.map((row) => (
              <div key={String(row.model)} className="rounded border border-line-soft bg-ink/20 p-2 text-[9px] text-fog-2">
                <span className="chip !text-[8px]">{String(row.model)}</span>{" "}
                quality {score(row.overallQuality)} · useful {score(row.usefulness)} · natural {score(row.naturalness)} ·
                specific {score(row.specificity)} · practical {score(row.practicality)} · water {score(row.water)} ·
                avg rank {score(row.averageRank)} · first {score(row.firstPlaceRate)}
              </div>
            ))}
          </div>
        ) : <p className="text-[10px] text-fog">Нет human writer evaluations.</p>}
      </Section>

      <Section title="Critic metrics" description="TP/FP/FN, precision/recall/F1, severity/evidence accuracy" className="mb-5">
        {summary.criticLeaderboard?.length ? (
          <div className="overflow-auto">
            <table className="w-full text-[9px] text-fog-2">
              <thead className="text-left text-fog/60">
                <tr>
                  <th>Critic</th><th>TP</th><th>Part</th><th>FP</th><th>FN</th>
                  <th>Precision</th><th>Recall</th><th>F1</th>
                  <th>Severity</th><th>Evidence</th><th>Human useful</th><th>Verdict</th>
                </tr>
              </thead>
              <tbody>
                {summary.criticLeaderboard.map((row) => (
                  <tr key={String(row.criticName)} className="border-t border-line-soft">
                    <td className="p-1">{String(row.criticName)}</td>
                    <td>{String(row.tp)}</td><td>{String(row.partial)}</td>
                    <td>{String(row.fp)}</td><td>{String(row.fn)}</td>
                    <td>{score(row.precision)}</td><td>{score(row.recall)}</td><td>{score(row.f1)}</td>
                    <td>{score(row.severityAccuracy)}</td><td>{score(row.evidenceAccuracy)}</td>
                    <td>{score(row.humanUsefulness)}</td>
                    <td><span className="chip !text-[8px]">{String(row.verdict)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-[10px] text-fog">Critic Arena ещё не рассчитана.</p>}
      </Section>

      <div className="mb-5 grid gap-5 xl:grid-cols-2">
        <Section title="False-positive categories" description="Категории несработавших findings">
          <div className="flex flex-wrap gap-1">
            {falsePositiveCategories.length ? falsePositiveCategories.map((category) => (
              <span key={category} className="chip !text-[8px]">{category}</span>
            )) : <span className="text-[10px] text-fog">Нет данных.</span>}
          </div>
        </Section>
        <Section title="Missed categories" description="Ground Truth categories">
          <div className="flex flex-wrap gap-1">
            {missedCategories.length ? missedCategories.map((category) => (
              <span key={category} className="chip !text-[8px]">{category}</span>
            )) : <span className="text-[10px] text-fog">Нет данных.</span>}
          </div>
        </Section>
      </div>

      <Section title="Mutations и Ground Truth" description="V0–V11" className="mb-5">
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-line-soft bg-ink/40 p-2 text-[8px] text-fog-2">
          {JSON.stringify(
            run.mutations.map((mutation) => ({
              label: mutation.label,
              topic: mutation.topic.title,
              goldWriter: mutation.gold.variant?.modelNameSnapshot ?? null,
              defects: mutation.defects.map((defect) => ({
                category: defect.expectedCategory,
                severity: `${defect.expectedSeverityMin}-${defect.expectedSeverityMax}`,
                blockId: defect.blockId,
                offsets: [defect.startOffset, defect.endOffset],
              })),
            })),
            null,
            2,
          )}
        </pre>
      </Section>

      <Section title="Writer × Critic matrix и same/cross" description="Отдельные сравнения" className="mb-5">
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-line-soft bg-ink/40 p-2 text-[8px] text-fog-2">
          {JSON.stringify(
            { matrix: summary.writerCriticMatrix ?? [], sameCross: summary.sameCross ?? [] },
            null,
            2,
          )}
        </pre>
      </Section>

      <Section title="Rule Diagnostics" description="KEEP / LOWER / RAISE / MORE EVIDENCE / DISABLE" className="mb-5">
        <div className="space-y-1">
          {run.recommendations.map((recommendation) => (
            <div key={recommendation.id} className="rounded border border-line-soft bg-ink/20 p-2 text-[9px] text-fog-2">
              <span className="chip !text-[8px]">{recommendation.rule}</span>{" "}
              <span className="chip !text-[8px]">{recommendation.recommendation}</span>
              <div className="mt-1 text-fog/60">{recommendation.rationale}</div>
            </div>
          ))}
          {!run.recommendations.length && <p className="text-[10px] text-fog">Рекомендации ещё не рассчитаны.</p>}
        </div>
      </Section>

      <Section title="Ограничения" description="Sample size limitations">
        <ul className="list-inside list-disc space-y-1 text-[10px] leading-relaxed text-fog-2">
          <li>Выборка ограничена темами и материалами данного проекта.</li>
          <li>Результаты не являются универсальным рейтингом моделей.</li>
          <li>Mock E2E проверяет инфраструктуру, но не является Model Benchmark.</li>
          <li>Реальный benchmark требует CONFIGURED моделей и реальных model calls.</li>
          <li>PRODUCTION-настройки не изменялись; рекомендации не применены.</li>
        </ul>
      </Section>
    </div>
  );
}
