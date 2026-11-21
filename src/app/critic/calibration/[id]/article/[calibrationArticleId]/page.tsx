import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { PageHeader, Section } from "@/components/ui";
import {
  CALIBRATION_ARTICLE_TYPE_LABELS,
  CALIBRATION_DECISION_LABELS,
  CALIBRATION_VARIANT_LABELS,
  type CalibrationArticleType,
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

export default async function CalibrationArticleReaderPage({
  params,
}: {
  params: Promise<{ id: string; calibrationArticleId: string }>;
}) {
  const { id, calibrationArticleId } = await params;
  const project = await getDefaultProject();
  const run = await prisma.calibrationRun.findFirst({
    where: { id, projectId: project.id },
    include: {
      topics: {
        include: {
          articles: {
            where: { id: calibrationArticleId },
            include: {
              evaluations: true,
              article: true,
              topic: true,
            },
          },
        },
      },
    },
  });
  if (!run) notFound();
  const calibrationArticle = run.topics.flatMap((topic) => topic.articles)[0];
  if (!calibrationArticle) notFound();
  const evaluation = calibrationArticle.evaluations[0] ?? null;
  const report = calibrationArticle.criticReportId
    ? await prisma.contentCriticReport.findFirst({
        where: { id: calibrationArticle.criticReportId, projectId: project.id },
        include: { findings: true },
      })
    : null;
  const expected = parseJson<Record<string, unknown>>(
    calibrationArticle.expectedProfile,
    {},
  );
  const article = calibrationArticle.article;
  const topic = calibrationArticle.topic;

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Content Critic Calibration · Reader"
        title={`${calibrationArticle.anonymousLabel}: ${topic.title}`}
        description={`${CALIBRATION_ARTICLE_TYPE_LABELS[topic.articleType as CalibrationArticleType] ?? topic.articleType} · ${article.markdown.length} символов · testRunId ${run.testRunId}`}
        actions={
          <Link
            href={`/critic/calibration/${run.id}#article-${calibrationArticle.id}`}
            className="btn !px-2 !py-1 !text-[11px]"
          >
            ← К оценке
          </Link>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2 text-[10px]">
        <span className="chip !text-[8px]">Тема: {topic.articleType}</span>
        <span className="chip !text-[8px]">{evaluation ? "оценка сохранена" : "blind review"}</span>
        {evaluation ? (
          <>
            <span className="chip !text-[8px]">{calibrationArticle.variantType}</span>
            <span className="chip !text-[8px]">
              {evaluation.publishDecision} · quality {evaluation.overallQuality}
            </span>
          </>
        ) : (
          <span className="chip !text-[8px] !text-amber">
            variantType, expectedProfile и Critic report скрыты до оценки
          </span>
        )}
      </div>

      {!evaluation && (
        <div className="mb-4 rounded-xl border border-amber/25 bg-amber/[0.05] p-3 text-[10px] leading-relaxed text-amber">
          Сначала прочитайте текст целиком и сохраните оценку на рабочем экране. После этого
          раскроются тип варианта, контрольный профиль и результаты Content Critic.
        </div>
      )}

      <Section title="Полный текст" description="Синтетический TEST-материал, productionReady=false">
        <article className="markdown max-w-4xl">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{article.markdown}</ReactMarkdown>
        </article>
      </Section>

      {evaluation && (
        <div className="mt-5 grid gap-5 xl:grid-cols-2">
          <Section title="Человеческая оценка" description="Сохранённая blind-оценка">
            <div className="grid grid-cols-2 gap-2 text-[10px] text-fog-2">
              <div>Overall: {evaluation.overallQuality}</div>
              <div>Originality: {evaluation.originality}</div>
              <div>Template risk: {evaluation.templateStyleRisk}</div>
              <div>Expert: {evaluation.expertContribution}</div>
              <div>Practical: {evaluation.practicalValue}</div>
              <div>Competitor: {evaluation.competitorAdvantage}</div>
              <div>Verdict: {CALIBRATION_DECISION_LABELS[evaluation.publishDecision] ?? evaluation.publishDecision}</div>
              <div>Confidence: {evaluation.confidence}</div>
            </div>
            {evaluation.comments && (
              <p className="mt-2 whitespace-pre-wrap text-[10px] leading-relaxed text-fog">
                {evaluation.comments}
              </p>
            )}
          </Section>

          <Section title="Контрольный профиль и Critic" description="Раскрыто после оценки">
            <div className="text-[10px] text-fog-2">
              <div>Variant: {CALIBRATION_VARIANT_LABELS[calibrationArticle.variantType as keyof typeof CALIBRATION_VARIANT_LABELS] ?? calibrationArticle.variantType}</div>
              <div className="mt-1">Expected: {JSON.stringify(expected)}</div>
              <div className="mt-1">Critic verdict: {report?.overallVerdict ?? "—"}</div>
              <div>Completeness: {report?.completeness ?? "—"}</div>
              <div>Findings: {report?.findings.length ?? 0}</div>
            </div>
            {report && (
              <Link href={`/critic?report=${report.id}`} className="mt-2 inline-block text-[10px] text-cyan hover:underline">
                Открыть Critic report
              </Link>
            )}
          </Section>
        </div>
      )}

      <div className="mt-5">
        <Link
          href={`/critic/calibration/${run.id}#article-${calibrationArticle.id}`}
          className="btn btn-primary !px-3 !py-1.5 !text-[11px]"
        >
          Вернуться к оценке
        </Link>
      </div>
    </div>
  );
}
