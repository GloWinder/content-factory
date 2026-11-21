import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { PageHeader, Section } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function CalibrationComparePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ left?: string; right?: string }>;
}) {
  const { id } = await params;
  const query = (await searchParams) ?? {};
  const project = await getDefaultProject();
  const run = await prisma.calibrationRun.findFirst({
    where: { id, projectId: project.id },
    include: {
      topics: {
        include: {
          articles: {
            include: { evaluations: true, article: true, topic: true },
            orderBy: { anonymousLabel: "asc" },
          },
        },
      },
    },
  });
  if (!run) notFound();
  const articles = run.topics.flatMap((topic) => topic.articles);
  const left = articles.find((article) => article.id === query.left) ?? articles[0] ?? null;
  const right =
    articles.find((article) => article.id === query.right && article.id !== left?.id) ??
    articles.find((article) => article.id !== left?.id) ??
    null;

  const renderArticle = (article: (typeof articles)[number] | null) => {
    if (!article) return <p className="text-[11px] text-fog">Нет статьи для сравнения.</p>;
    const evaluation = article.evaluations[0] ?? null;
    return (
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[10px]">
          <span className="chip !text-[8px]">{article.anonymousLabel}</span>
          <span className="chip !text-[8px]">{article.topic.articleType}</span>
          <span className="chip !text-[8px]">{article.article.markdown.length} символов</span>
          {evaluation ? (
            <span className="chip !text-[8px]">{article.variantType} · quality {evaluation.overallQuality}</span>
          ) : (
            <span className="chip !text-[8px] !text-amber">blind</span>
          )}
        </div>
        <article className="markdown max-h-[70vh] overflow-auto rounded-lg border border-line-soft bg-ink/20 p-3">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{article.article.markdown}</ReactMarkdown>
        </article>
      </div>
    );
  };

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Content Critic Calibration · Compare"
        title="Сравнение двух вариантов"
        description="Тексты показаны рядом. До сохранения оценки тип варианта и Critic report скрыты."
        actions={
          <Link href={`/critic/calibration/${run.id}`} className="btn !px-2 !py-1 !text-[11px]">
            ← К калибровке
          </Link>
        }
      />

      <form method="get" className="mb-5 flex flex-wrap items-end gap-2 panel p-3">
        <label className="block min-w-56 flex-1 text-[10px] text-fog">
          Левый вариант
          <select name="left" defaultValue={left?.id ?? ""} className="field mt-1">
            {articles.map((article) => (
              <option key={article.id} value={article.id}>
                {article.topic.title} · {article.anonymousLabel}
              </option>
            ))}
          </select>
        </label>
        <label className="block min-w-56 flex-1 text-[10px] text-fog">
          Правый вариант
          <select name="right" defaultValue={right?.id ?? ""} className="field mt-1">
            {articles.map((article) => (
              <option key={article.id} value={article.id}>
                {article.topic.title} · {article.anonymousLabel}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn btn-primary">Сравнить</button>
      </form>

      <div className="grid gap-4 xl:grid-cols-2">
        <Section title={left?.topic.title ?? "Слева"} description={left?.anonymousLabel ?? "—"}>
          {renderArticle(left)}
        </Section>
        <Section title={right?.topic.title ?? "Справа"} description={right?.anonymousLabel ?? "—"}>
          {renderArticle(right)}
        </Section>
      </div>
    </div>
  );
}
