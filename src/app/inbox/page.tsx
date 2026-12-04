import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatRelative, truncate } from "@/lib/format";
import { PageHeader, Section, StatCard, EmptyState } from "@/components/ui";
export const dynamic = "force-dynamic";
export const metadata = { title: "Operator Inbox" };

type InboxItem = {
  id: string;
  kind: "job" | "brief" | "article" | "image" | "publication" | "research" | "wordstat" | "critic" | "calibration" | "benchmark";
  title: string;
  detail: string;
  href: string;
  action: string;
  createdAt: Date;
  tone: "amber" | "rose" | "cyan" | "violet";
};

export default async function InboxPage() {
  const project = await getDefaultProject();

  const [jobs, briefs, articles, images, publications, researches, wordstatRuns, criticReports, calibrationRuns, benchmarkRuns] =
    await Promise.all([
      prisma.job.findMany({
        where: { projectId: project.id, status: "waiting-user" },
        orderBy: { updatedAt: "desc" },
        take: 50,
      }),
      prisma.brief.findMany({
        where: { projectId: project.id, status: "waiting-expert" },
        include: {
          topic: { select: { title: true } },
          expertAnswers: { where: { status: "pending", required: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: 50,
      }),
      prisma.article.findMany({
        where: { projectId: project.id, status: "human-review" },
        include: { comments: { where: { status: "open" }, select: { id: true } } },
        orderBy: { updatedAt: "desc" },
        take: 50,
      }),
      prisma.imageAsset.findMany({
        where: { projectId: project.id, status: { in: ["generated", "ready"] } },
        orderBy: { updatedAt: "desc" },
        take: 50,
      }),
      prisma.publication.findMany({
        where: {
          projectId: project.id,
          status: { in: ["pending_confirmation", "ready_to_publish"] },
        },
        include: { article: { select: { title: true, slug: true } } },
        orderBy: { updatedAt: "desc" },
        take: 50,
      }),
      prisma.comprehensiveResearch.findMany({
        where: { projectId: project.id, status: "waiting_manual" },
        orderBy: { updatedAt: "desc" },
        take: 50,
      }),
      prisma.wordstatRun.findMany({
        where: { projectId: project.id, status: "waiting_manual" },
        orderBy: { updatedAt: "desc" },
        take: 50,
      }),
      prisma.contentCriticReport.findMany({
        where: { projectId: project.id, status: { not: "superseded" } },
        include: {
          article: {
            select: {
              id: true,
              title: true,
              versions: { orderBy: { version: "desc" }, take: 1, select: { id: true } },
            },
          },
          findings: { where: { status: "OPEN" }, select: { severity: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: 30,
      }),
      prisma.calibrationRun.findMany({
        where: { projectId: project.id, status: { in: ["topic-selection", "waiting-user", "failed"] } },
        include: {
          topics: { select: { selectionStatus: true, preferredVariantId: true, rejectedAll: true } },
          _count: { select: { articles: true, recommendations: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: 20,
      }),
      prisma.benchmarkRun.findMany({
        where: {
          projectId: project.id,
          status: {
            in: [
              "topic-selection",
              "writer-arena",
              "gold-selection",
              "mutations",
              "critic-arena",
              "human-validation",
              "analysis",
            ],
          },
        },
        include: {
          _count: {
            select: {
              topics: true,
              writerVariants: true,
              mutations: true,
              criticResults: true,
              humanValidations: true,
            },
          },
        },
        orderBy: { updatedAt: "desc" },
        take: 20,
      }),
    ]);

  const calibrationProgress = await Promise.all(
    calibrationRuns.map(async (run) => ({
      run,
      articleEvaluations: await prisma.humanArticleEvaluation.count({ where: { calibrationRunId: run.id } }),
      findingEvaluations: await prisma.humanFindingEvaluation.count({ where: { calibrationRunId: run.id } }),
    })),
  );

  const items: InboxItem[] = [
    ...jobs.map((job) => ({
      id: `job-${job.id}`,
      kind: "job" as const,
      title: job.title,
      detail: job.waitingFor ?? "Задание ждёт действия оператора.",
      href:
        job.relatedType === "calibrationRun" && job.relatedId
          ? `/critic/calibration/${job.relatedId}`
          : job.relatedType === "benchmarkRun" && job.relatedId
            ? `/critic/benchmark/${job.relatedId}`
            : job.relatedType === "publicationPackage"
              ? "/planning/packages"
              : job.relatedType === "contentPlan"
                ? "/planning/plan"
                : job.relatedType === "contentPlanSlot"
                  ? "/planning/queue"
                  : job.relatedType === "campaign"
                    ? "/planning/campaigns"
                    : "/jobs?status=waiting-user",
      action:
        job.relatedType === "calibrationRun"
          ? "Открыть калибровку"
          : job.relatedType === "benchmarkRun"
            ? "Открыть benchmark"
            : "Открыть задание",
      createdAt: job.updatedAt,
      tone: "amber" as const,
    })),
    ...briefs.map((brief) => ({
      id: `brief-${brief.id}`,
      kind: "brief" as const,
      title: brief.topic.title,
      detail:
        brief.expertAnswers.length > 0
          ? `ТЗ ждёт эксперта: ${brief.expertAnswers.length} обязательных вопросов без ответа.`
          : "ТЗ в статусе waiting-expert, но открытых обязательных вопросов нет. Перепроверьте readiness.",
      href: `/briefs/${brief.id}`,
      action: "Ответить эксперту",
      createdAt: brief.updatedAt,
      tone: "violet" as const,
    })),
    ...articles.map((article) => ({
      id: `article-${article.id}`,
      kind: "article" as const,
      title: article.title,
      detail:
        article.comments.length > 0
          ? `Человеческая редактура: ${article.comments.length} открытых комментариев.`
          : "Человеческая редактура: проверьте текст и утвердите статью.",
      href: `/articles/${article.id}`,
      action: "Открыть статью",
      createdAt: article.updatedAt,
      tone: "cyan" as const,
    })),
    ...images.map((image) => ({
      id: `image-${image.id}`,
      kind: "image" as const,
      title: image.title,
      detail: `Изображение готово к проверке (${image.status}).`,
      href: "/images",
      action: "Проверить изображение",
      createdAt: image.updatedAt,
      tone: "amber" as const,
    })),
    ...publications.map((publication) => ({
      id: `publication-${publication.id}`,
      kind: "publication" as const,
      title: publication.article.title,
      detail:
        publication.status === "ready_to_publish"
          ? "Публикация готова к публикации, но подтверждение ещё не выдано."
          : "Публикация ждёт подтверждения оператора.",
      href: "/publications",
      action: "Открыть публикации",
      createdAt: publication.updatedAt,
      tone: "rose" as const,
    })),
    ...researches.map((research) => ({
      id: `research-${research.id}`,
      kind: "research" as const,
      title: research.productService,
      detail: research.manualInstruction ?? "Комплексное исследование ждёт человека.",
      href: `/research/comprehensive/${research.id}`,
      action: "Продолжить исследование",
      createdAt: research.updatedAt,
      tone: "rose" as const,
    })),
    ...wordstatRuns.map((run) => ({
      id: `wordstat-${run.id}`,
      kind: "wordstat" as const,
      title: run.name,
      detail: run.manualInstruction ?? "Wordstat ждёт человека.",
      href: `/wordstat?run=${run.id}`,
      action: "Открыть Wordstat",
      createdAt: run.updatedAt,
      tone: "rose" as const,
    })),
    ...criticReports.flatMap((report) => {
      const critical = report.findings.filter((finding) => finding.severity === "CRITICAL").length;
      const high = report.findings.filter((finding) => finding.severity === "HIGH").length;
      const latestVersionId = report.article.versions[0]?.id ?? null;
      const outdated = Boolean(latestVersionId && latestVersionId !== report.articleVersionId);
      const ready =
        report.status === "completed" &&
        report.overallVerdict === "PUBLISH" &&
        !outdated &&
        critical === 0 &&
        high === 0;
      const actionable =
        ready ||
        critical > 0 ||
        high > 0 ||
        outdated ||
        report.status === "waiting-user" ||
        report.overallVerdict === "REVISE" ||
        report.overallVerdict === "DO_NOT_PUBLISH" ||
        report.overallVerdict === "RESEARCH_MORE";
      if (!actionable) return [];
      const detail = [
        ready ? "статья готова после Critic" : null,
        critical > 0 ? `CRITICAL: ${critical}` : null,
        high > 0 ? `HIGH: ${high}` : null,
        outdated ? "отчёт устарел после изменения статьи" : null,
        report.status === "waiting-user" ? "отчёт ждёт данных или решения" : null,
        report.overallVerdict ? `verdict: ${report.overallVerdict}` : null,
        report.completeness ? `completeness: ${report.completeness}` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      return [
        {
          id: `critic-${report.id}`,
          kind: "critic" as const,
          title: report.article.title,
          detail,
          href: `/critic?report=${report.id}`,
          action: ready ? "Проверить готовность" : "Открыть Critic",
          createdAt: report.updatedAt,
          tone: (critical > 0 || report.overallVerdict === "DO_NOT_PUBLISH"
            ? "rose"
            : ready
              ? "cyan"
              : "amber") as InboxItem["tone"],
        },
      ];
    }),
    ...calibrationProgress.map(({ run, articleEvaluations, findingEvaluations }) => {
      const selected = run.topics.filter((topic) => topic.selectionStatus === "selected").length;
      const preferred = run.topics.filter((topic) => topic.preferredVariantId || topic.rejectedAll).length;
      const job = jobs.find(
        (item) => item.relatedType === "calibrationRun" && item.relatedId === run.id,
      );
      const detail = [
        run.status === "topic-selection"
          ? "нужно выбрать темы"
          : run.status === "failed"
            ? `генерация остановлена: ${(run.errorMessage ?? "причина не сохранена").slice(0, 200)}`
            : "нужна ручная оценка статей и findings",
        `тем выбрано ${selected}/${run.topics.length}`,
        `статей ${run._count.articles}`,
        `оценено статей ${articleEvaluations}`,
        `оценено findings ${findingEvaluations}`,
        run._count.recommendations > 0 ? `рекомендаций ${run._count.recommendations}` : null,
        preferred > 0 ? `лучший выбран в ${preferred} темах` : null,
        job?.waitingFor ? `шаг ${job.waitingFor}` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      return {
        id: `calibration-${run.id}`,
        kind: "calibration" as const,
        title: `Калибровка: ${run.name}`,
        detail,
        href: `/critic/calibration/${run.id}`,
        action:
          run.status === "failed"
            ? "Открыть ошибку"
            : job?.waitingFor === "CALIBRATION_TOPIC_SELECTION"
              ? "Выбрать темы"
              : job?.waitingFor === "CALIBRATION_FINDING_REVIEW"
                ? "Оценить findings"
                : job?.waitingFor === "CALIBRATION_READY_TO_COMPLETE"
                  ? "Рассчитать метрики"
                  : job?.waitingFor === "CALIBRATION_RECOMMENDATION_REVIEW"
                    ? "Решить по рекомендациям"
                    : articleEvaluations >= run._count.articles
                      ? "Выбрать лучший вариант"
                      : "Оценить статьи",
        createdAt: run.updatedAt,
        tone: run.status === "failed" ? ("rose" as const) : ("violet" as const),
      };
    }),
    ...benchmarkRuns.map((run) => {
      const job = jobs.find(
        (item) => item.relatedType === "benchmarkRun" && item.relatedId === run.id,
      );
      const detail = [
        `тем ${run._count.topics}`,
        `writer variants ${run._count.writerVariants}`,
        `мутаций ${run._count.mutations}`,
        `critic results ${run._count.criticResults}`,
        `human validations ${run._count.humanValidations}`,
        job?.waitingFor ? `шаг ${job.waitingFor}` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      return {
        id: `benchmark-${run.id}`,
        kind: "benchmark" as const,
        title: `Benchmark: ${run.name}`,
        detail,
        href: `/critic/benchmark/${run.id}`,
        action:
          job?.waitingFor === "BENCHMARK_TOPIC_SELECTION"
            ? "Выбрать темы"
            : job?.waitingFor === "BENCHMARK_WRITER_REVIEW"
              ? "Оценить Writer Arena"
              : job?.waitingFor === "BENCHMARK_CRITIC_ARENA"
                ? "Запустить Critic Arena"
                : job?.waitingFor === "BENCHMARK_HUMAN_VALIDATION"
                  ? "Провести Human Validation"
                  : job?.waitingFor === "BENCHMARK_REPORT_REVIEW"
                    ? "Открыть отчёт"
                    : "Открыть benchmark",
        createdAt: run.updatedAt,
        tone: "cyan" as const,
      };
    }),
  ].sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());

  const kindCount = (kind: InboxItem["kind"]) => items.filter((item) => item.kind === kind).length;

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Operator Inbox"
        title="Единая очередь действий человека"
        description="Здесь собраны все места, где автоматизация остановилась и ждёт оператора: задания, эксперт, редактура, изображения, публикации и ручные остановки исследований."
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <StatCard label="Всего действий" value={items.length} accent={items.length > 0 ? "amber" : "lime"} />
        <StatCard label="Задания" value={kindCount("job")} hint="waiting-user" accent="amber" />
        <StatCard label="Critic" value={kindCount("critic")} accent="rose" />
        <StatCard label="Калибровка" value={kindCount("calibration")} accent="violet" />
        <StatCard label="Benchmark" value={kindCount("benchmark")} accent="cyan" />
        <StatCard label="Эксперт и статьи" value={kindCount("brief") + kindCount("article")} accent="violet" />
        <StatCard label="Изображения и CMS" value={kindCount("image") + kindCount("publication")} accent="cyan" />
      </div>

      <Section
        title="Что ждёт человека"
        description="Очередь отсортирована по времени последнего изменения"
      >
        {items.length === 0 ? (
          <EmptyState
            title="Очередь пуста"
            description="Все автоматические и ручные проверки завершены. Можно запускать следующий материал."
          />
        ) : (
          <div className="space-y-2">
            {items.map((item) => (
              <div
                key={item.id}
                className={`flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between ${
                  item.tone === "rose"
                    ? "border-rose/25 bg-rose/[0.04]"
                    : item.tone === "amber"
                      ? "border-amber/25 bg-amber/[0.04]"
                      : item.tone === "violet"
                        ? "border-violet/25 bg-violet/[0.04]"
                        : "border-cyan/25 bg-cyan/[0.04]"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="chip !text-[8px] uppercase tracking-wider">{item.kind}</span>
                    <span className="text-[12px] font-medium text-paper">{item.title}</span>
                    <span className="font-mono text-[9px] text-fog/50">
                      {formatRelative(item.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-fog-2">
                    {truncate(item.detail, 320)}
                  </p>
                </div>
                <Link href={item.href} className="btn btn-primary shrink-0 !px-3 !py-1.5 !text-[11px]">
                  {item.action}
                </Link>
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}
