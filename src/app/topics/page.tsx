import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatNumber } from "@/lib/format";
import { TOPIC_STATUSES, TOPIC_STATUS_META, BRIEF_STATUS_META } from "@/lib/statuses";
import { TOPIC_FORMATS, TOPIC_FORMAT_HINTS, TOPIC_FORMAT_LABELS } from "@/lib/topic-formats";
import {
  TOPIC_SCORE_SETTING_KEY,
  calculateTopicScore,
  parseTopicScoreWeights,
  topicScoreTone,
  topicScoreValuesFrom,
} from "@/lib/topic-score";
import { createTopicAction } from "@/actions/topics";
import { ActionForm } from "@/components/action-form";
import { EmptyState, PageHeader, Priority, Section, StatCard, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Темы статей" };

export default async function TopicsPage({
  searchParams,
}: {
  searchParams: Promise<{
    direction?: string;
    status?: string;
    format?: string;
    q?: string;
    sort?: string;
  }>;
}) {
  const { direction, status, format, q, sort } = await searchParams;
  const sortBy = sort === "priority" ? "priority" : "score";
  const project = await getDefaultProject();

  const [directions, pains, needs, products, clusters, channels, topics, weightsSetting] =
    await Promise.all([
    prisma.direction.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true, status: true },
      orderBy: { name: "asc" },
    }),
    prisma.painPoint.findMany({
      where: { projectId: project.id, excluded: false, mergedIntoId: null },
      select: { id: true, title: true, segment: true },
      orderBy: [{ priority: "desc" }, { title: "asc" }],
      take: 200,
    }),
    prisma.audienceNeed.findMany({
      where: { projectId: project.id },
      select: { id: true, title: true },
      orderBy: { priority: "desc" },
      take: 200,
    }),
    prisma.product.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.keywordCluster.findMany({
      where: { projectId: project.id },
      include: { _count: { select: { keywords: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.channel.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.topic.findMany({
      where: {
        projectId: project.id,
        ...(direction ? { directionId: direction } : {}),
        ...(status && TOPIC_STATUSES.includes(status as (typeof TOPIC_STATUSES)[number])
          ? { status }
          : {}),
        ...(format && TOPIC_FORMATS.includes(format as (typeof TOPIC_FORMATS)[number])
          ? { format }
          : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q } },
                { targetQuery: { contains: q } },
                { angle: { contains: q } },
              ],
            }
          : {}),
      },
      include: {
        direction: { select: { name: true } },
        channel: { select: { name: true } },
        pain: { select: { title: true } },
        need: { select: { title: true } },
        product: { select: { name: true } },
        keywordCluster: { select: { name: true } },
        brief: { select: { id: true, status: true } },
        articles: { select: { id: true, status: true } },
      },
      orderBy: [{ priority: "desc" }, { updatedAt: "desc" }],
      take: 100,
    }),
    prisma.setting.findUnique({
      where: {
        projectId_key: { projectId: project.id, key: TOPIC_SCORE_SETTING_KEY },
      },
      select: { value: true },
    }),
  ]);

  const approvedDirections = directions.filter((item) => item.status === "approved");
  const scoreWeights = parseTopicScoreWeights(weightsSetting?.value);
  const scoredTopics = topics
    .map((topic) => ({
      ...topic,
      score: calculateTopicScore(topicScoreValuesFrom(topic), scoreWeights),
    }))
    .sort((a, b) =>
      sortBy === "score"
        ? b.score.total - a.score.total || b.priority - a.priority
        : b.priority - a.priority || b.score.total - a.score.total,
    );
  const counts = scoredTopics.reduce<Record<string, number>>((acc, topic) => {
    acc[topic.status] = (acc[topic.status] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Темы статей"
        title="Темы из утверждённых направлений"
        description="Тема — не автоматический пересказ кластера. Сначала проверяются запросы, интент, боль, потребность, выдача, конкуренты, каннибализация и формат. Только утверждённое направление разрешает производство."
        actions={
          <>
            <Link href="/directions" className="btn">
              Направления
            </Link>
            <Link href="/opportunities" className="btn">
              Матрица
            </Link>
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Тем в срезе" value={scoredTopics.length} hint="С учётом фильтров" />
        <StatCard label="Идеи" value={counts.idea ?? 0} accent="violet" />
        <StatCard label="В работе" value={(counts.in_progress ?? 0) + (counts.briefed ?? 0)} accent="cyan" />
        <StatCard label="Опубликовано" value={counts.published ?? 0} accent="lime" />
        <StatCard label="Архив" value={counts.archived ?? 0} accent="amber" />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        <Link
          href="/topics"
          className={`chip !text-[10px] ${!status && !format ? "!border-lime/30 !bg-lime/10 !text-lime" : ""}`}
        >
          Все
        </Link>
        {TOPIC_STATUSES.map((item) => (
          <Link
            key={item}
            href={`/topics?status=${item}${format ? `&format=${format}` : ""}`}
            className={`chip !text-[10px] ${status === item ? "!border-lime/30 !bg-lime/10 !text-lime" : ""}`}
          >
            {TOPIC_STATUS_META[item].label}
          </Link>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        {TOPIC_FORMATS.map((item) => (
          <Link
            key={item}
            href={`/topics?format=${item}${status ? `&status=${status}` : ""}`}
            className={`chip !text-[9px] ${format === item ? "!border-cyan/30 !bg-cyan/10 !text-cyan" : ""}`}
          >
            {TOPIC_FORMAT_LABELS[item]}
          </Link>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="text-[9px] uppercase tracking-wider text-fog/50">Сортировка:</span>
        <Link
          href={`/topics?sort=score${status ? `&status=${status}` : ""}${format ? `&format=${format}` : ""}`}
          className={`chip !text-[9px] ${sortBy === "score" ? "!border-lime/30 !bg-lime/10 !text-lime" : ""}`}
        >
          По внутренней оценке
        </Link>
        <Link
          href={`/topics?sort=priority${status ? `&status=${status}` : ""}${format ? `&format=${format}` : ""}`}
          className={`chip !text-[9px] ${sortBy === "priority" ? "!border-cyan/30 !bg-cyan/10 !text-cyan" : ""}`}
        >
          По приоритету
        </Link>
        <span className="text-[9px] text-fog/50">
          Оценка — внутренний приоритет, не вероятность выхода в топ.
        </span>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Section title="Новая тема" description="Только по утверждённому направлению" className="xl:col-span-1">
          <ActionForm action={createTopicAction} submitLabel="Создать тему">
            <div>
              <label className="label" htmlFor="title">
                Рабочий заголовок
              </label>
              <input id="title" name="title" className="field" required />
            </div>
            <div>
              <label className="label" htmlFor="directionId">
                Направление
              </label>
              <select id="directionId" name="directionId" className="field" defaultValue="" required>
                <option value="">Выберите утверждённое</option>
                {approvedDirections.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
              {approvedDirections.length === 0 && (
                <p className="mt-1 text-[9px] text-amber">
                  Нет утверждённых направлений. Сначала утвердите направление.
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label" htmlFor="format">
                  Формат
                </label>
                <select id="format" name="format" className="field" defaultValue="article">
                  {TOPIC_FORMATS.map((item) => (
                    <option key={item} value={item}>
                      {TOPIC_FORMAT_LABELS[item]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="status">
                  Статус
                </label>
                <select id="status" name="status" className="field" defaultValue="idea">
                  {TOPIC_STATUSES.map((item) => (
                    <option key={item} value={item}>
                      {TOPIC_STATUS_META[item].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="label" htmlFor="targetQuery">
                Основной запрос
              </label>
              <input id="targetQuery" name="targetQuery" className="field" placeholder="Один главный запрос" />
            </div>
            <div>
              <label className="label" htmlFor="additionalQueries">
                Дополнительные запросы
              </label>
              <textarea
                id="additionalQueries"
                name="additionalQueries"
                className="field min-h-16"
                placeholder="По одному в строке"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label" htmlFor="frequency">
                  Частотность
                </label>
                <input id="frequency" name="frequency" type="number" min={0} className="field" />
              </div>
              <div>
                <label className="label" htmlFor="region">
                  Регион
                </label>
                <input id="region" name="region" className="field" defaultValue="Россия" />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="dynamics">
                Динамика
              </label>
              <input id="dynamics" name="dynamics" className="field" placeholder="Рост/падение, период" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label" htmlFor="intent">
                  Интент
                </label>
                <select id="intent" name="intent" className="field" defaultValue="">
                  <option value="">Не задан</option>
                  <option value="informational">Информационный</option>
                  <option value="commercial">Коммерческий</option>
                  <option value="comparative">Сравнительный</option>
                  <option value="transactional">Транзакционный</option>
                  <option value="navigational">Навигационный</option>
                </select>
              </div>
              <div>
                <label className="label" htmlFor="segment">
                  Сегмент
                </label>
                <input id="segment" name="segment" className="field" />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="painId">
                Боль
              </label>
              <select id="painId" name="painId" className="field" defaultValue="">
                <option value="">Без боли</option>
                {pains.map((pain) => (
                  <option key={pain.id} value={pain.id}>
                    {pain.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="needId">
                Потребность
              </label>
              <select id="needId" name="needId" className="field" defaultValue="">
                <option value="">Без потребности</option>
                {needs.map((need) => (
                  <option key={need.id} value={need.id}>
                    {need.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label" htmlFor="productId">
                  Продукт
                </label>
                <select id="productId" name="productId" className="field" defaultValue="">
                  <option value="">Без продукта</option>
                  {products.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="keywordClusterId">
                  Кластер
                </label>
                <select id="keywordClusterId" name="keywordClusterId" className="field" defaultValue="">
                  <option value="">Без кластера</option>
                  {clusters.map((cluster) => (
                    <option key={cluster.id} value={cluster.id}>
                      {cluster.name}
                    </option>
                  ))}
                </select>
              </div>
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
              <label className="label" htmlFor="competitorSolutions">
                Конкурентные решения
              </label>
              <textarea id="competitorSolutions" name="competitorSolutions" className="field min-h-16" />
            </div>
            <div>
              <label className="label" htmlFor="gap">
                Пробел
              </label>
              <textarea id="gap" name="gap" className="field min-h-16" />
            </div>
            <div>
              <label className="label" htmlFor="angle">
                Уникальный угол
              </label>
              <textarea id="angle" name="angle" className="field min-h-16" />
            </div>
            <div>
              <label className="label" htmlFor="expertInfo">
                Экспертные сведения
              </label>
              <textarea id="expertInfo" name="expertInfo" className="field min-h-16" />
            </div>
            <div>
              <label className="label" htmlFor="serpSummary">
                Выдача и конкуренты
              </label>
              <textarea id="serpSummary" name="serpSummary" className="field min-h-16" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label" htmlFor="complexity">
                  Сложность
                </label>
                <select id="complexity" name="complexity" className="field" defaultValue="3">
                  {[1, 2, 3, 4, 5].map((value) => (
                    <option key={value} value={value}>
                      S{value}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="priority">
                  Приоритет
                </label>
                <select id="priority" name="priority" className="field" defaultValue="3">
                  {[5, 4, 3, 2, 1].map((value) => (
                    <option key={value} value={value}>
                      P{value}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="label" htmlFor="existingMaterialNote">
                Проверка существующих материалов
              </label>
              <textarea
                id="existingMaterialNote"
                name="existingMaterialNote"
                className="field min-h-14"
                placeholder="Какие материалы уже есть и почему не каннибализация"
              />
            </div>
            <div>
              <label className="label" htmlFor="riskReason">
                Причина принятия риска
              </label>
              <textarea
                id="riskReason"
                name="riskReason"
                className="field min-h-14"
                placeholder="Обязательна, если тема расходится с исследованием: почему продолжаем несмотря на предупреждение"
              />
              <p className="mt-1 text-[9px] leading-relaxed text-fog">
                Если сработает предупреждение о расхождении темы с исследованием,
                тема создастся только с указанной причиной принятия риска.
              </p>
            </div>
            <p className="text-[10px] leading-relaxed text-fog">
              Запрос проверяется на каннибализацию. Один кластер не обязан становиться статьёй:
              выберите формат под задачу пользователя.
            </p>
          </ActionForm>
        </Section>

        <div className="space-y-3 xl:col-span-2">
          {scoredTopics.map((topic) => (
            <div key={topic.id} className="panel p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/topics/${topic.id}`}
                      className="text-sm font-semibold text-paper hover:text-lime"
                    >
                      {topic.title}
                    </Link>
                    <span className="chip !text-[9px]">
                      {TOPIC_FORMAT_LABELS[topic.format] ?? topic.format}
                    </span>
                    <StatusBadge status={topic.status} kind="topic" />
                    <Priority value={topic.priority} />
                    <span
                      className={`chip !text-[9px] ${topicScoreTone(topic.score.total)}`}
                      title="Внутренний приоритет темы, не вероятность выхода в топ"
                    >
                      оценка {topic.score.total.toFixed(1)}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-2 font-mono text-[9px] text-fog/60">
                    <span>{topic.direction?.name ?? "Без направления"}</span>
                    <span>·</span>
                    <span>{topic.product?.name ?? "Без продукта"}</span>
                    <span>·</span>
                    <span>{topic.keywordCluster?.name ?? "Без кластера"}</span>
                    <span>·</span>
                    <span>сложность S{topic.complexity}</span>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-1.5">
                  {topic.brief && <span className="chip !text-[9px]">бриф</span>}
                  {topic.articles.length > 0 && <span className="chip !text-[9px] !text-lime">статья</span>}
                </div>
              </div>

              <div className="mt-2 grid gap-2 text-[10px] leading-relaxed sm:grid-cols-2">
                <div>
                  <span className="text-fog/60">Основной запрос: </span>
                  <span className="text-cyan">{topic.targetQuery ?? "TODO"}</span>
                  {topic.frequency !== null && (
                    <span className="font-mono text-lime"> · {formatNumber(topic.frequency)}</span>
                  )}
                </div>
                <div>
                  <span className="text-fog/60">Интент / регион: </span>
                  <span className="text-fog-2">
                    {topic.intent ?? "TODO"} · {topic.region ?? "TODO"}
                  </span>
                </div>
                <div>
                  <span className="text-fog/60">Сегмент: </span>
                  <span className="text-fog-2">{topic.segment ?? "TODO"}</span>
                </div>
                <div>
                  <span className="text-fog/60">Динамика: </span>
                  <span className="text-fog-2">{topic.dynamics ?? "TODO"}</span>
                </div>
                <div>
                  <span className="text-fog/60">Боль: </span>
                  <span className="text-fog-2">{topic.pain?.title ?? "TODO"}</span>
                </div>
                <div>
                  <span className="text-fog/60">Потребность: </span>
                  <span className="text-fog-2">{topic.need?.title ?? "TODO"}</span>
                </div>
                <div>
                  <span className="text-fog/60">Угол: </span>
                  <span className="text-lime/80">{topic.angle ?? "TODO"}</span>
                </div>
                <div>
                  <span className="text-fog/60">Пробел: </span>
                  <span className="text-amber/80">{topic.gap ?? "TODO"}</span>
                </div>
                <div>
                  <span className="text-fog/60">Конкуренты: </span>
                  <span className="text-fog-2">{topic.competitorSolutions ?? "TODO"}</span>
                </div>
                <div>
                  <span className="text-fog/60">Экспертиза: </span>
                  <span className="text-violet/80">{topic.expertInfo ?? "TODO"}</span>
                </div>
              </div>

              {topic.additionalQueries && (
                <div className="mt-2 rounded border border-line-soft bg-ink/30 p-2 text-[9px] leading-relaxed text-fog">
                  Доп. запросы: {topic.additionalQueries}
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
                <Link
                  href={`/topics/${topic.id}`}
                  className="btn !px-2.5 !py-1.5 !text-[11px]"
                >
                  Открыть тему
                </Link>
                {topic.brief && (
                  <span className="text-[10px] text-fog">ТЗ: {BRIEF_STATUS_META[topic.brief.status as keyof typeof BRIEF_STATUS_META]?.label ?? topic.brief.status}</span>
                )}
                {topic.articles[0] && (
                  <Link
                    href={`/articles/${topic.articles[0].id}`}
                    className="btn btn-primary !px-2.5 !py-1.5 !text-[11px]"
                  >
                    Статья
                  </Link>
                )}
                <span className="ml-auto text-[9px] text-fog/50">
                  {TOPIC_FORMAT_HINTS[topic.format] ?? ""}
                </span>
              </div>
            </div>
          ))}

          {scoredTopics.length === 0 && (
            <EmptyState
              title="Тем пока нет"
              description="Создайте тему по утверждённому направлению или сформируйте её из боли в матрице."
              action={
                <Link href="/directions" className="btn btn-primary !text-[11px]">
                  Открыть направления
                </Link>
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}
