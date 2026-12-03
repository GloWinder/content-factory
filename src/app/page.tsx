import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProjectOrNull } from "@/lib/project";
import { formatNumber, formatRelative, truncate } from "@/lib/format";
import { ARTICLE_STATUSES, ARTICLE_STATUS_META } from "@/lib/statuses";
import { PageHeader, Section, StatCard, StatusBadge, EmptyState, Progress } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const project = await getDefaultProjectOrNull();
  if (!project) {
    return (
      <div className="animate-fade-up">
        <PageHeader
          eyebrow="Главная"
          title="Контент-завод"
          description="Проект — основа всей работы: аудитория, каналы, исследование и выпуск материалов."
        />
        <EmptyState
          title="Проектов пока нет"
          description="Создайте первый проект, чтобы настроить аудиторию, каналы и выпуск материалов."
          action={
            <Link href="/projects" className="btn btn-primary">
              Создать проект
            </Link>
          }
        />
      </div>
    );
  }
  const [
    statusCounts,
    recentArticles,
    recentJobs,
    publications,
    researchRuns,
    auditLogs,
    topicCount,
    keywordCount,
    imageCount,
    queuedJobs,
  ] = await Promise.all([
    prisma.article.groupBy({
      by: ["status"],
      where: { projectId: project.id },
      _count: { _all: true },
    }),
    prisma.article.findMany({
      where: { projectId: project.id },
      include: { topic: { select: { title: true } } },
      orderBy: { updatedAt: "desc" },
      take: 7,
    }),
    prisma.job.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    prisma.publication.findMany({
      where: { projectId: project.id },
      include: { article: { select: { title: true } } },
      orderBy: { updatedAt: "desc" },
      take: 4,
    }),
    prisma.researchRun.findMany({
      where: { projectId: project.id },
      include: { _count: { select: { keywords: true, seedQueries: true } } },
      orderBy: { updatedAt: "desc" },
      take: 3,
    }),
    prisma.auditLog.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
    prisma.topic.count({ where: { projectId: project.id } }),
    prisma.keyword.count({ where: { projectId: project.id } }),
    prisma.imageAsset.count({ where: { projectId: project.id } }),
    prisma.job.count({ where: { projectId: project.id, status: "queued" } }),
  ]);

  const counts = new Map(statusCounts.map((row) => [row.status, row._count._all]));
  const totalArticles = statusCounts.reduce((sum, row) => sum + row._count._all, 0);
  const inProduction = ["draft", "fact-check", "seo-review", "human-review", "images"].reduce(
    (sum, status) => sum + (counts.get(status) ?? 0),
    0,
  );
  const published = counts.get("published") ?? 0;
  const maxCount = Math.max(1, ...ARTICLE_STATUSES.map((status) => counts.get(status) ?? 0));

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Главная"
        title={`Контент-завод «${project.name}»`}
        description={project.mission ?? project.description ?? undefined}
        actions={
          <>
            <Link href="/articles" className="btn">
              Открыть статьи
            </Link>
            <Link href="/research" className="btn btn-primary">
              Новое исследование
            </Link>
          </>
        }
      />

      <div className="mb-5 grid gap-2 sm:grid-cols-3">
        {[
          ["Публикация", "только draft", "Реальный CMS не подключён"],
          ["Изображения", "генерация off", "Только промпты и ручные ассеты"],
          ["Wordstat", "browser skill", "Авторизация и CSV — вручную"],
        ].map(([label, value, hint]) => (
          <div
            key={label}
            className="flex items-center gap-3 rounded-xl border border-line bg-panel/50 px-3 py-2.5"
          >
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-lime shadow-[0_0_8px_var(--color-lime)]" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-[10px] uppercase tracking-wider text-fog/60">{label}</span>
                <span className="text-[11px] font-medium text-fog-2">{value}</span>
              </div>
              <div className="truncate text-[10px] text-fog/60">{hint}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Всего статей" value={totalArticles} hint="Все статусы производственной линии" />
        <StatCard
          label="В производстве"
          value={inProduction}
          hint="Черновики, проверки и изображения"
          accent="cyan"
        />
        <StatCard label="Опубликовано" value={published} hint="Демо-публикации" accent="lime" />
        <StatCard
          label="Задания в очереди"
          value={queuedJobs}
          hint="Ждут OpenCode или локального запуска"
          accent="amber"
        />
        <StatCard
          label="Темы / фразы"
          value={`${topicCount} / ${formatNumber(keywordCount)}`}
          hint={`${imageCount} ассетов изображений`}
          accent="violet"
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Section
            title="Производственная линия"
            description="15 статусов статьи. Переходы ограничены доменными правилами."
            action={
              <Link href="/articles" className="text-[11px] text-lime hover:underline">
                Все статьи →
              </Link>
            }
          >
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {ARTICLE_STATUSES.map((status) => {
                const count = counts.get(status) ?? 0;
                const meta = ARTICLE_STATUS_META[status];
                return (
                  <Link
                    key={status}
                    href={`/articles?status=${status}`}
                    className="group rounded-lg border border-line-soft bg-ink/30 p-2.5 transition hover:border-line hover:bg-white/[0.03]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[10px] leading-tight text-fog group-hover:text-fog-2">
                        {meta.label}
                      </span>
                      <span className="font-mono text-sm font-semibold text-paper">{count}</span>
                    </div>
                    <div className="mt-2">
                      <Progress value={count} max={maxCount} />
                    </div>
                  </Link>
                );
              })}
            </div>
          </Section>

          <Section
            title="Последние статьи"
            description="Что менялось в производстве"
            action={
              <Link href="/articles" className="text-[11px] text-lime hover:underline">
                Открыть раздел →
              </Link>
            }
          >
            {recentArticles.length === 0 ? (
              <EmptyState title="Статей пока нет" description="Создайте тему и статью в разделе «Темы статей»." />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Статья</th>
                      <th>Статус</th>
                      <th>Обновлена</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentArticles.map((article) => (
                      <tr key={article.id}>
                        <td>
                          <Link
                            href={`/articles/${article.id}`}
                            className="font-medium text-paper hover:text-lime"
                          >
                            {truncate(article.title, 64)}
                          </Link>
                          <div className="mt-0.5 text-[10px] text-fog/60">
                            {article.topic?.title ?? "Без темы"} · {article.readingTime ?? 1} мин
                          </div>
                        </td>
                        <td>
                          <StatusBadge status={article.status} />
                        </td>
                        <td className="whitespace-nowrap text-[11px] text-fog">
                          {formatRelative(article.updatedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        </div>

        <div className="space-y-5">
          <Section
            title="Очередь заданий"
            description="OpenCode забирает задания через API"
            action={
              <Link href="/jobs" className="text-[11px] text-lime hover:underline">
                Все →
              </Link>
            }
          >
            <div className="space-y-2">
              {recentJobs.map((job) => (
                <Link
                  key={job.id}
                  href="/jobs"
                  className="block rounded-lg border border-line-soft bg-ink/30 p-2.5 transition hover:border-line"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[11px] leading-snug text-fog-2">
                      {truncate(job.title, 52)}
                    </span>
                    <StatusBadge status={job.status} kind="job" />
                  </div>
                  <div className="mt-1 flex items-center gap-2 font-mono text-[9px] text-fog/50">
                    <span>{job.type}</span>
                    <span>·</span>
                    <span>{formatRelative(job.createdAt)}</span>
                  </div>
                </Link>
              ))}
              {recentJobs.length === 0 && <EmptyState title="Очередь пуста" />}
            </div>
          </Section>

          <Section
            title="Публикации"
            description="По умолчанию только draft"
            action={
              <Link href="/publications" className="text-[11px] text-lime hover:underline">
                Все →
              </Link>
            }
          >
            <div className="space-y-2">
              {publications.map((publication) => (
                <div
                  key={publication.id}
                  className="rounded-lg border border-line-soft bg-ink/30 p-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[11px] leading-snug text-fog-2">
                      {truncate(publication.article.title, 48)}
                    </span>
                    <StatusBadge status={publication.status} kind="publication" />
                  </div>
                  <div className="mt-1 font-mono text-[9px] uppercase tracking-wider text-fog/50">
                    {publication.channel} · {publication.mode}
                  </div>
                </div>
              ))}
              {publications.length === 0 && <EmptyState title="Публикаций пока нет" />}
            </div>
          </Section>

          <Section
            title="Исследования"
            description="Wordstat через браузерный skill"
            action={
              <Link href="/research" className="text-[11px] text-lime hover:underline">
                Все →
              </Link>
            }
          >
            <div className="space-y-2">
              {researchRuns.map((run) => (
                <Link
                  key={run.id}
                  href={`/research/${run.id}`}
                  className="block rounded-lg border border-line-soft bg-ink/30 p-2.5 transition hover:border-line"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[11px] leading-snug text-fog-2">{run.name}</span>
                    <StatusBadge status={run.status} kind="research" />
                  </div>
                  <div className="mt-1 flex gap-2 font-mono text-[9px] text-fog/50">
                    <span>{run.region}</span>
                    <span>·</span>
                    <span>{run._count.keywords} фраз</span>
                    <span>·</span>
                    <span>{run._count.seedQueries} seed</span>
                  </div>
                </Link>
              ))}
            </div>
          </Section>
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Section
          title="Журнал"
          description="Аудит действий локального пользователя"
          action={
            <Link href="/log" className="text-[11px] text-lime hover:underline">
              Весь журнал →
            </Link>
          }
        >
          <div className="space-y-2">
            {auditLogs.map((log) => (
              <div key={log.id} className="flex gap-3 border-b border-line-soft pb-2 last:border-0">
                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-lime/70" />
                <div className="min-w-0">
                  <div className="text-[11px] leading-snug text-fog-2">{log.summary}</div>
                  <div className="mt-0.5 font-mono text-[9px] text-fog/50">
                    {log.action} · {formatRelative(log.createdAt)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Контур проекта" description="Что подключено в локальном MVP">
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              ["Next.js + SQLite", "Локальный сервер и Prisma"],
              ["Wordstat", "Браузерный skill, без API"],
              ["OpenCode", "Исследования и задания"],
              ["CMS", "Отключён: только draft"],
              ["Генерация картинок", "Отключена в MVP"],
              ["Секреты", "Только env, не в БД"],
            ].map(([title, hint]) => (
              <div key={title} className="rounded-lg border border-line-soft bg-ink/30 p-3">
                <div className="text-[11px] font-medium text-paper">{title}</div>
                <div className="mt-0.5 text-[10px] text-fog">{hint}</div>
              </div>
            ))}
          </div>
        </Section>
      </div>
    </div>
  );
}
