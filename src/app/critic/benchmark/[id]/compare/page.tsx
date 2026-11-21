import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { PageHeader, Section } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function BenchmarkComparePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ left?: string; right?: string }>;
}) {
  const { id } = await params;
  const query = (await searchParams) ?? {};
  const project = await getDefaultProject();
  const run = await prisma.benchmarkRun.findFirst({
    where: { id, projectId: project.id },
    include: {
      writerVariants: {
        include: { evaluations: true, topic: true },
        orderBy: [{ benchmarkTopicId: "asc" }, { randomizedOrder: "asc" }],
      },
    },
  });
  if (!run) notFound();
  const variants = run.writerVariants.filter((variant) => variant.articleId);
  const left = variants.find((variant) => variant.id === query.left) ?? variants[0] ?? null;
  const right =
    variants.find((variant) => variant.id === query.right && variant.id !== left?.id) ??
    variants.find((variant) => variant.id !== left?.id) ??
    null;
  const articles = await prisma.article.findMany({
    where: { id: { in: variants.map((variant) => variant.articleId!).filter(Boolean) } },
    select: { id: true, markdown: true },
  });
  const articleById = new Map(articles.map((article) => [article.id, article]));

  const render = (variant: (typeof variants)[number] | null) => {
    if (!variant) return <p className="text-[11px] text-fog">Нет варианта.</p>;
    const evaluation = variant.evaluations[0] ?? null;
    const markdown = articleById.get(variant.articleId!)?.markdown ?? "";
    return (
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[10px]">
          <span className="chip !text-[8px]">Variant {variant.blindLabel}</span>
          <span className="chip !text-[8px]">{variant.topic.articleType ?? "ARTICLE"}</span>
          <span className="chip !text-[8px]">{markdown.length} символов</span>
          {evaluation ? (
            <>
              <span className="chip !text-[8px]">{variant.modelNameSnapshot}</span>
              <span className="chip !text-[8px]">quality {evaluation.overallQuality}/5</span>
              <span className="chip !text-[8px]">rank {evaluation.rank ?? "—"}</span>
            </>
          ) : (
            <span className="chip !text-[8px] !text-amber">blind · model hidden</span>
          )}
        </div>
        <article className="markdown max-h-[70vh] overflow-auto rounded-lg border border-line-soft bg-ink/20 p-3">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
        </article>
      </div>
    );
  };

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Critic Ground Truth Benchmark · Writer Arena"
        title="Сравнение двух вариантов"
        description="Side-by-side. До сохранения оценки model name и scores скрыты."
        actions={
          <Link href={`/critic/benchmark/${run.id}`} className="btn !px-2 !py-1 !text-[11px]">
            ← К benchmark
          </Link>
        }
      />
      <form method="get" className="mb-5 flex flex-wrap items-end gap-2 panel p-3">
        <label className="block min-w-60 flex-1 text-[10px] text-fog">
          Левый вариант
          <select name="left" defaultValue={left?.id ?? ""} className="field mt-1">
            {variants.map((variant) => (
              <option key={variant.id} value={variant.id}>
                {variant.topic.title} · Variant {variant.blindLabel}
              </option>
            ))}
          </select>
        </label>
        <label className="block min-w-60 flex-1 text-[10px] text-fog">
          Правый вариант
          <select name="right" defaultValue={right?.id ?? ""} className="field mt-1">
            {variants.map((variant) => (
              <option key={variant.id} value={variant.id}>
                {variant.topic.title} · Variant {variant.blindLabel}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn btn-primary">Сравнить</button>
      </form>
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title={left?.topic.title ?? "Слева"} description={left ? `Variant ${left.blindLabel}` : "—"}>
          {render(left)}
        </Section>
        <Section title={right?.topic.title ?? "Справа"} description={right ? `Variant ${right.blindLabel}` : "—"}>
          {render(right)}
        </Section>
      </div>
    </div>
  );
}
