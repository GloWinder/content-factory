import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatRelative, truncate } from "@/lib/format";
import { countWords } from "@/lib/markdown";
import { ARTICLE_STATUSES, ARTICLE_STATUS_META } from "@/lib/statuses";
import { createArticleAction } from "@/actions/articles";
import { ActionForm } from "@/components/action-form";
import { PageHeader, Section, StatusBadge, EmptyState } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Статьи" };

export default async function ArticlesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  const { status, q } = await searchParams;
  const project = await getDefaultProject();
  const [topics, channels, articles, grouped] = await Promise.all([
    prisma.topic.findMany({
      where: {
        projectId: project.id,
        status: { in: ["approved", "briefed"] },
        brief: { is: { status: "ready" } },
        articles: { none: {} },
      },
      orderBy: { title: "asc" },
      select: { id: true, title: true },
    }),
    prisma.channel.findMany({
      where: { projectId: project.id },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.article.findMany({
      where: {
        projectId: project.id,
        ...(status && ARTICLE_STATUSES.includes(status as (typeof ARTICLE_STATUSES)[number])
          ? { status }
          : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q } },
                { markdown: { contains: q } },
                { topic: { title: { contains: q } } },
              ],
            }
          : {}),
      },
      include: {
        topic: { select: { id: true, title: true } },
        channel: { select: { name: true } },
        _count: { select: { versions: true, images: true, publications: true } },
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.article.groupBy({
      by: ["status"],
      where: { projectId: project.id },
      _count: { _all: true },
    }),
  ]);

  const counts = new Map(grouped.map((row) => [row.status, row._count._all]));

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Статьи"
        title="Производство статей"
        description="Markdown хранится в SQLite, каждая правка создаёт версию. Статус меняется только по разрешённым переходам, история пишется в журнал."
        actions={
          <Link href="/topics" className="btn">
            Темы статей
          </Link>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        <Link
          href="/articles"
          className={`chip !text-[10px] ${!status ? "!border-lime/30 !bg-lime/10 !text-lime" : ""}`}
        >
          Все <span className="font-mono">{articles.length}</span>
        </Link>
        {ARTICLE_STATUSES.map((item) => (
          <Link
            key={item}
            href={`/articles?status=${item}`}
            className={`chip !text-[10px] ${status === item ? "!border-lime/30 !bg-lime/10 !text-lime" : ""}`}
          >
            {ARTICLE_STATUS_META[item].label}
            <span className="font-mono text-fog/60">{counts.get(item) ?? 0}</span>
          </Link>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <form method="get" className="flex min-w-[260px] flex-1 gap-2">
          {status && <input type="hidden" name="status" value={status} />}
          <input
            name="q"
            defaultValue={q ?? ""}
            className="field max-w-md"
            placeholder="Поиск по заголовку, теме или тексту…"
          />
          <button type="submit" className="btn">
            Найти
          </button>
        </form>
        <details className="w-full sm:w-auto">
          <summary className="btn cursor-pointer list-none">+ Новая статья</summary>
          <div className="mt-2 rounded-xl border border-line bg-panel p-4 sm:w-[420px]">
            <ActionForm action={createArticleAction} submitLabel="Создать статью">
              <div>
                <label className="label" htmlFor="title">
                  Заголовок
                </label>
                <input id="title" name="title" className="field" required />
              </div>
              <div>
                <label className="label" htmlFor="topicId">
                  Тема
                </label>
                <select id="topicId" name="topicId" className="field" defaultValue="" required>
                  <option value="">Выберите тему с готовым ТЗ</option>
                  {topics.map((topic) => (
                    <option key={topic.id} value={topic.id}>
                      {topic.title}
                    </option>
                  ))}
                </select>
                {topics.length === 0 && (
                  <p className="mt-1 text-[9px] text-amber">
                    Нет тем с готовым ТЗ. Создайте и подготовьте ТЗ в разделе тем.
                  </p>
                )}
              </div>
              <div>
                <label className="label" htmlFor="channelId">
                  Канал публикации
                </label>
                <select id="channelId" name="channelId" className="field" defaultValue="">
                  <option value="">Без канала</option>
                  {channels.map((channel) => (
                    <option key={channel.id} value={channel.id}>
                      {channel.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="status">
                  Стартовый статус
                </label>
                <select id="status" name="status" className="field" defaultValue="draft">
                  {ARTICLE_STATUSES.map((item) => (
                    <option key={item} value={item}>
                      {ARTICLE_STATUS_META[item].label}
                    </option>
                  ))}
                </select>
              </div>
            </ActionForm>
          </div>
        </details>
      </div>

      {articles.length === 0 ? (
        <EmptyState
          title="Статей не найдено"
          description="Измените фильтр или создайте новую статью."
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Статья</th>
                <th>Статус</th>
                <th>Тема</th>
                <th>Объём</th>
                <th>Версии</th>
                <th>Обновлена</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {articles.map((article) => (
                <tr key={article.id}>
                  <td className="min-w-[260px]">
                    <Link
                      href={`/articles/${article.id}`}
                      className="font-medium text-paper hover:text-lime"
                    >
                      {truncate(article.title, 76)}
                    </Link>
                    <div className="mt-0.5 font-mono text-[9px] text-fog/50">{article.slug}</div>
                  </td>
                  <td>
                    <StatusBadge status={article.status} />
                  </td>
                  <td className="text-[11px] text-fog">
                    {article.topic ? (
                      <Link href={`/topics/${article.topic.id}`} className="hover:text-lime">
                        {truncate(article.topic.title, 36)}
                      </Link>
                    ) : (
                      "—"
                    )}
                    {article.channel && (
                      <div className="mt-0.5 font-mono text-[9px] text-fog/60">
                        канал: {article.channel.name}
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap text-[11px] text-fog">
                    {countWords(article.markdown)} сл.
                  </td>
                  <td className="text-[11px] text-fog">{article._count.versions}</td>
                  <td className="whitespace-nowrap text-[11px] text-fog">
                    {formatRelative(article.updatedAt)}
                  </td>
                  <td>
                    <Link
                      href={`/articles/${article.id}`}
                      className="btn !px-2.5 !py-1.5 !text-[11px]"
                    >
                      Открыть
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <Section title="Правило публикации" description="Безопасность по умолчанию">
          <p className="text-[11px] leading-relaxed text-fog-2">
            Переход в <span className="font-mono text-lime">cms-draft</span> создаёт публикацию
            только в режиме draft. Публикация со статусом publish требует отдельного подтверждения.
          </p>
        </Section>
        <Section title="Markdown" description="Хранение и версии">
          <p className="text-[11px] leading-relaxed text-fog-2">
            Текст статьи хранится в Markdown в поле <span className="font-mono">Article.markdown</span>.
            Каждое сохранение создаёт <span className="font-mono">ArticleVersion</span>.
          </p>
        </Section>
        <Section title="Статусы" description="15 состояний">
          <p className="text-[11px] leading-relaxed text-fog-2">
            Переходы ограничены доменным модулем. Недопустимый переход возвращает ошибку и не
            меняет данные.
          </p>
        </Section>
      </div>
    </div>
  );
}
