import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { truncate } from "@/lib/format";
import {
  DIRECTION_FUNNEL_LABELS,
  DIRECTION_STATUS_LABELS,
  DIRECTION_STATUS_TONES,
  DIRECTION_STATUSES,
} from "@/lib/direction-status";
import { TOPIC_FORMATS, TOPIC_FORMAT_LABELS } from "@/lib/topic-formats";
import {
  approveDirectionAction,
  createDirectionAction,
  createTopicsFromDirectionAction,
  generateTopicsFromDirectionAction,
  mergeDirectionsAction,
  rejectDirectionAction,
  requestDirectionResearchAction,
  splitDirectionAction,
  updateDirectionAction,
} from "@/actions/directions";
import { ActionButton, ActionForm } from "@/components/action-form";
import { EmptyState, PageHeader, Priority, Section, StatCard } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Тематические направления" };

const FUNNEL_OPTIONS = Object.entries(DIRECTION_FUNNEL_LABELS);
const STATUS_OPTIONS = DIRECTION_STATUSES.filter((status) => status !== "archived");

export default async function DirectionsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { status } = await searchParams;
  const project = await getDefaultProject();

  const [directions, products, pains, needs, clusters, allDirections, channels] =
    await Promise.all([
    prisma.direction.findMany({
      where: {
        projectId: project.id,
        ...(status && STATUS_OPTIONS.includes(status as (typeof STATUS_OPTIONS)[number])
          ? { status }
          : {}),
      },
      include: {
        product: { select: { name: true } },
        mainPain: {
          include: {
            solutions: { include: { competitor: { select: { name: true } } } },
          },
        },
        mainNeed: { select: { title: true } },
        clusters: {
          include: {
            cluster: {
              include: { _count: { select: { keywords: true } } },
            },
          },
        },
        topics: { orderBy: { updatedAt: "desc" }, take: 8 },
        painPoints: {
          include: {
            need: { select: { title: true } },
            solutions: { include: { competitor: { select: { name: true } } } },
          },
        },
        mergedFrom: { select: { id: true, name: true } },
        splitFrom: { select: { id: true, name: true } },
      },
      orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
    }),
    prisma.product.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true },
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
    prisma.keywordCluster.findMany({
      where: { projectId: project.id },
      include: { _count: { select: { keywords: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.direction.findMany({
      where: { projectId: project.id, status: { not: "merged" } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.channel.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const approved = directions.filter((direction) => direction.status === "approved").length;
  const candidates = directions.filter((direction) => direction.status === "draft").length;
  const topicsCount = directions.reduce((sum, direction) => sum + direction.topics.length, 0);

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Тематические направления"
        title="Общие направления из данных, а не из ключей"
        description="Направление связывает продукт, сегмент, боль, потребность, спрос, конкурентов, пробелы, экспертизу и коммерческую цель. Пока направление не утверждено, темы и статьи по нему создавать нельзя."
        actions={
          <>
            <Link href="/opportunities" className="btn">
              Матрица возможностей
            </Link>
            <Link href="/research/wizard" className="btn">
              Новое исследование
            </Link>
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Направлений" value={directions.length} hint="В текущем срезе" />
        <StatCard label="Утверждено" value={approved} accent="lime" />
        <StatCard label="Кандидатов" value={candidates} accent="amber" />
        <StatCard label="Тем" value={topicsCount} accent="cyan" />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        <Link
          href="/directions"
          className={`chip !text-[10px] ${!status ? "!border-lime/30 !bg-lime/10 !text-lime" : ""}`}
        >
          Все
        </Link>
        {STATUS_OPTIONS.map((value) => (
          <Link
            key={value}
            href={`/directions?status=${value}`}
            className={`chip !text-[10px] ${status === value ? "!border-lime/30 !bg-lime/10 !text-lime" : ""}`}
          >
            {DIRECTION_STATUS_LABELS[value]}
          </Link>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Section
          title="Новое направление"
          description="Кандидат до утверждения"
          className="xl:col-span-1"
        >
          <ActionForm action={createDirectionAction} submitLabel="Создать кандидата">
            <div>
              <label className="label" htmlFor="name">
                Название
              </label>
              <input
                id="name"
                name="name"
                className="field"
                placeholder="Например: Операционная эффективность"
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="targetSegment">
                Целевой сегмент
              </label>
              <input id="targetSegment" name="targetSegment" className="field" />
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
                <label className="label" htmlFor="funnelStage">
                  Этап воронки
                </label>
                <select id="funnelStage" name="funnelStage" className="field" defaultValue="consideration">
                  {FUNNEL_OPTIONS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="label" htmlFor="mainPainId">
                Основная боль
              </label>
              <select id="mainPainId" name="mainPainId" className="field" defaultValue="">
                <option value="">Без боли</option>
                {pains.map((pain) => (
                  <option key={pain.id} value={pain.id}>
                    {pain.title} {pain.segment ? `· ${pain.segment}` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="mainNeedId">
                Основная потребность
              </label>
              <select id="mainNeedId" name="mainNeedId" className="field" defaultValue="">
                <option value="">Без потребности</option>
                {needs.map((need) => (
                  <option key={need.id} value={need.id}>
                    {need.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="clusterIds">
                Поисковые кластеры
              </label>
              <select id="clusterIds" name="clusterIds" multiple className="field min-h-20">
                {clusters.map((cluster) => (
                  <option key={cluster.id} value={cluster.id}>
                    {cluster.name} · {cluster._count.keywords}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="expertise">
                Экспертность компании
              </label>
              <textarea id="expertise" name="expertise" className="field min-h-16" />
            </div>
            <div>
              <label className="label" htmlFor="formats">
                Потенциальные форматы
              </label>
              <input
                id="formats"
                name="formats"
                className="field"
                placeholder="Гайд, разбор, кейс, чек-лист"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label" htmlFor="recommendedMaterials">
                  Материалов
                </label>
                <input
                  id="recommendedMaterials"
                  name="recommendedMaterials"
                  type="number"
                  min={1}
                  max={50}
                  defaultValue={3}
                  className="field"
                />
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
              <label className="label" htmlFor="commercialLink">
                Коммерческая связь
              </label>
              <textarea
                id="commercialLink"
                name="commercialLink"
                className="field min-h-14"
                placeholder="Как направление ведёт к продукту или сделке"
              />
            </div>
            <div>
              <label className="label" htmlFor="evidence">
                Доказательства
              </label>
              <textarea
                id="evidence"
                name="evidence"
                className="field min-h-14"
                placeholder="FOUND: источники, запросы, цитаты"
              />
            </div>
            <div>
              <label className="label" htmlFor="assumptions">
                Аналитические предположения
              </label>
              <textarea
                id="assumptions"
                name="assumptions"
                className="field min-h-14"
                placeholder="INFERRED: что требует проверки"
              />
            </div>
            <div>
              <label className="label" htmlFor="description">
                Описание
              </label>
              <textarea id="description" name="description" className="field min-h-16" />
            </div>
            <p className="text-[10px] leading-relaxed text-fog">
              Кандидат не даёт создавать темы и статьи, пока не нажат «Утвердить».
            </p>
          </ActionForm>
        </Section>

        <div className="space-y-4 xl:col-span-2">
          {directions.map((direction) => {
            const relatedPains = direction.painPoints;
            const relatedNeeds = [
              ...new Set(
                relatedPains
                  .map((pain) => pain.need?.title)
                  .filter((value): value is string => Boolean(value)),
              ),
            ];
            const solutions = [
              ...new Map(
                relatedPains
                  .flatMap((pain) => pain.solutions)
                  .map((solution) => [
                    solution.id,
                    `${solution.competitor.name}: ${solution.title}`,
                  ]),
              ).values(),
            ];
            const weaknesses = relatedPains
              .map((pain) => pain.solutionWeaknesses)
              .filter((value): value is string => Boolean(value));
            const isApproved = direction.status === "approved";

            return (
              <div key={direction.id} className="panel p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-paper">{direction.name}</h2>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[9px] ${
                          DIRECTION_STATUS_TONES[direction.status] ?? DIRECTION_STATUS_TONES.draft
                        }`}
                      >
                        {DIRECTION_STATUS_LABELS[direction.status] ?? direction.status}
                      </span>
                      <Priority value={direction.priority} />
                    </div>
                    <div className="mt-1 flex flex-wrap gap-2 text-[10px] text-fog">
                      <span>{direction.targetSegment ?? direction.targetAudience ?? "Сегмент TODO"}</span>
                      <span>·</span>
                      <span>{direction.product?.name ?? "Продукт TODO"}</span>
                      <span>·</span>
                      <span>
                        {DIRECTION_FUNNEL_LABELS[direction.funnelStage] ?? direction.funnelStage}
                      </span>
                      <span>·</span>
                      <span>материалов: {direction.recommendedMaterials}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-1.5">
                    {!isApproved && direction.status !== "merged" && (
                      <ActionButton
                        action={approveDirectionAction}
                        fields={{ directionId: direction.id }}
                        label="Утвердить"
                        variant="primary"
                      />
                    )}
                    {isApproved && (
                      <span className="chip !text-[9px] !border-lime/25 !bg-lime/10 !text-lime">
                        темы разрешены
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-3 grid gap-2 text-[10px] leading-relaxed sm:grid-cols-2">
                  <div className="rounded-lg border border-line-soft bg-ink/30 p-2.5">
                    <span className="text-fog/60">Основная боль: </span>
                    <span className="text-fog-2">{direction.mainPain?.title ?? "TODO"}</span>
                  </div>
                  <div className="rounded-lg border border-line-soft bg-ink/30 p-2.5">
                    <span className="text-fog/60">Основная потребность: </span>
                    <span className="text-fog-2">{direction.mainNeed?.title ?? "TODO"}</span>
                  </div>
                  <div className="rounded-lg border border-line-soft bg-ink/30 p-2.5 sm:col-span-2">
                    <span className="text-fog/60">Связанные боли: </span>
                    <span className="text-fog-2">
                      {relatedPains.length > 0
                        ? relatedPains.map((pain) => pain.title).join("; ")
                        : "TODO"}
                    </span>
                  </div>
                  <div className="rounded-lg border border-line-soft bg-ink/30 p-2.5 sm:col-span-2">
                    <span className="text-fog/60">Связанные потребности: </span>
                    <span className="text-fog-2">
                      {relatedNeeds.length > 0 ? relatedNeeds.join("; ") : "TODO"}
                    </span>
                  </div>
                  <div className="rounded-lg border border-line-soft bg-ink/30 p-2.5 sm:col-span-2">
                    <span className="text-fog/60">Решения конкурентов: </span>
                    <span className="text-fog-2">
                      {solutions.length > 0 ? solutions.join("; ") : "TODO"}
                    </span>
                  </div>
                  <div className="rounded-lg border border-line-soft bg-ink/30 p-2.5 sm:col-span-2">
                    <span className="text-fog/60">Недостатки решений: </span>
                    <span className="text-fog-2">
                      {weaknesses.length > 0 ? weaknesses.join("; ") : "TODO"}
                    </span>
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {direction.clusters.map((link) => (
                    <span key={link.id} className="chip !text-[9px]">
                      {link.cluster.name} · {link.cluster._count.keywords}
                    </span>
                  ))}
                  {direction.clusters.length === 0 && (
                    <span className="chip !text-[9px]">кластеры TODO</span>
                  )}
                  {direction.formats && (
                    <span className="chip !text-[9px]">форматы: {direction.formats}</span>
                  )}
                </div>

                <div className="mt-2 grid gap-2 text-[10px] leading-relaxed sm:grid-cols-2">
                  <div>
                    <span className="text-fog/60">Экспертность: </span>
                    <span className="text-violet/80">{direction.expertise ?? "TODO"}</span>
                  </div>
                  <div>
                    <span className="text-fog/60">Коммерческая связь: </span>
                    <span className="text-fog-2">{direction.commercialLink ?? "TODO"}</span>
                  </div>
                  <div>
                    <span className="text-fog/60">Доказательства: </span>
                    <span className="text-lime/80">{direction.evidence ?? "TODO"}</span>
                  </div>
                  <div>
                    <span className="text-fog/60">Предположения: </span>
                    <span className="text-cyan/80">{direction.assumptions ?? "TODO"}</span>
                  </div>
                </div>

                {direction.topics.length > 0 && (
                  <div className="mt-3 border-t border-line-soft pt-2">
                    <div className="mb-1 text-[9px] uppercase tracking-wider text-fog/60">
                      Темы направления
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {direction.topics.map((topic) => (
                        <Link
                          key={topic.id}
                          href={`/topics/${topic.id}`}
                          className="chip !text-[9px] hover:!border-cyan/30 hover:!text-cyan"
                        >
                          {truncate(topic.title, 64)}
                        </Link>
                      ))}
                    </div>
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-start gap-2 border-t border-line-soft pt-3">
                  <details className="w-full">
                    <summary className="cursor-pointer text-[10px] text-cyan hover:underline">
                      Действия и редактирование
                    </summary>
                    <div className="mt-2 grid gap-4 rounded-lg border border-line bg-ink/20 p-3 lg:grid-cols-2">
                      <ActionForm
                        action={rejectDirectionAction}
                        submitLabel="Отклонить"
                        variant="default"
                      >
                        <input type="hidden" name="directionId" value={direction.id} />
                        <input
                          name="reason"
                          className="field"
                          placeholder="Причина отклонения"
                          aria-label="Причина отклонения направления"
                          required
                        />
                      </ActionForm>

                      <ActionForm
                        action={requestDirectionResearchAction}
                        submitLabel="На дополнительное исследование"
                        variant="default"
                      >
                        <input type="hidden" name="directionId" value={direction.id} />
                        <textarea
                          name="note"
                          className="field min-h-12"
                          placeholder="Что проверить?"
                          aria-label="Что проверить в дополнительном исследовании"
                        />
                      </ActionForm>

                      <ActionForm
                        action={mergeDirectionsAction}
                        submitLabel="Объединить"
                        variant="default"
                      >
                        <input type="hidden" name="primaryId" value={direction.id} />
                        <select
                          name="secondaryIds"
                          multiple
                          className="field min-h-16"
                          aria-label="Направления для объединения"
                        >
                          {allDirections
                            .filter((item) => item.id !== direction.id)
                            .map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name}
                              </option>
                            ))}
                        </select>
                        <p className="text-[9px] text-fog">
                          Выбранные направления станут merged, их темы перейдут сюда.
                        </p>
                      </ActionForm>

                      <ActionForm
                        action={splitDirectionAction}
                        submitLabel="Разделить"
                        variant="default"
                      >
                        <input type="hidden" name="directionId" value={direction.id} />
                        <input
                          name="name"
                          className="field"
                          placeholder="Название новой ветки"
                          aria-label="Название новой ветки направления"
                          required
                        />
                        <input
                          name="targetSegment"
                          className="field"
                          placeholder="Целевой сегмент"
                          aria-label="Целевой сегмент новой ветки"
                        />
                        <select
                          name="priority"
                          className="field"
                          defaultValue={direction.priority}
                          aria-label="Приоритет новой ветки"
                        >
                          {[5, 4, 3, 2, 1].map((value) => (
                            <option key={value} value={value}>
                              P{value}
                            </option>
                          ))}
                        </select>
                      </ActionForm>

                      <div className="lg:col-span-2">
                        <ActionForm
                          action={updateDirectionAction}
                          submitLabel="Сохранить изменения"
                          variant="default"
                        >
                          <input type="hidden" name="directionId" value={direction.id} />
                          <div className="grid gap-2 sm:grid-cols-2">
                            <input
                              name="name"
                              className="field"
                              defaultValue={direction.name}
                              aria-label="Название направления"
                              required
                            />
                            <input
                              name="targetSegment"
                              className="field"
                              defaultValue={direction.targetSegment ?? direction.targetAudience ?? ""}
                              placeholder="Сегмент"
                              aria-label="Целевой сегмент направления"
                            />
                            <select
                              name="productId"
                              className="field"
                              defaultValue={direction.productId ?? ""}
                              aria-label="Продукт направления"
                            >
                              <option value="">Без продукта</option>
                              {products.map((product) => (
                                <option key={product.id} value={product.id}>
                                  {product.name}
                                </option>
                              ))}
                            </select>
                            <select
                              name="funnelStage"
                              className="field"
                              defaultValue={direction.funnelStage}
                              aria-label="Этап воронки направления"
                            >
                              {FUNNEL_OPTIONS.map(([value, label]) => (
                                <option key={value} value={value}>
                                  {label}
                                </option>
                              ))}
                            </select>
                            <select
                              name="mainPainId"
                              className="field"
                              defaultValue={direction.mainPainId ?? ""}
                              aria-label="Основная боль направления"
                            >
                              <option value="">Без боли</option>
                              {pains.map((pain) => (
                                <option key={pain.id} value={pain.id}>
                                  {pain.title}
                                </option>
                              ))}
                            </select>
                            <select
                              name="mainNeedId"
                              className="field"
                              defaultValue={direction.mainNeedId ?? ""}
                              aria-label="Основная потребность направления"
                            >
                              <option value="">Без потребности</option>
                              {needs.map((need) => (
                                <option key={need.id} value={need.id}>
                                  {need.title}
                                </option>
                              ))}
                            </select>
                            <select
                              name="clusterIds"
                              multiple
                              className="field min-h-16 sm:col-span-2"
                              defaultValue={direction.clusters.map((link) => link.clusterId)}
                              aria-label="Поисковые кластеры направления"
                            >
                              {clusters.map((cluster) => (
                                <option key={cluster.id} value={cluster.id}>
                                  {cluster.name}
                                </option>
                              ))}
                            </select>
                            <input
                              name="expertise"
                              className="field sm:col-span-2"
                              defaultValue={direction.expertise ?? ""}
                              placeholder="Экспертность"
                              aria-label="Экспертность компании по направлению"
                            />
                            <input
                              name="formats"
                              className="field"
                              defaultValue={direction.formats ?? ""}
                              placeholder="Форматы"
                              aria-label="Форматы материалов направления"
                            />
                            <input
                              name="commercialLink"
                              className="field"
                              defaultValue={direction.commercialLink ?? ""}
                              placeholder="Коммерческая связь"
                              aria-label="Коммерческая связь направления"
                            />
                            <input
                              name="recommendedMaterials"
                              type="number"
                              min={1}
                              max={50}
                              className="field"
                              defaultValue={direction.recommendedMaterials}
                              aria-label="Рекомендуемое количество материалов"
                            />
                            <select
                              name="priority"
                              className="field"
                              defaultValue={direction.priority}
                              aria-label="Приоритет направления"
                            >
                              {[5, 4, 3, 2, 1].map((value) => (
                                <option key={value} value={value}>
                                  P{value}
                                </option>
                              ))}
                            </select>
                            <textarea
                              name="evidence"
                              className="field min-h-12 sm:col-span-2"
                              defaultValue={direction.evidence ?? ""}
                              placeholder="Доказательства"
                              aria-label="Доказательства направления"
                            />
                            <textarea
                              name="assumptions"
                              className="field min-h-12 sm:col-span-2"
                              defaultValue={direction.assumptions ?? ""}
                              placeholder="Предположения"
                              aria-label="Аналитические предположения направления"
                            />
                            <textarea
                              name="description"
                              className="field min-h-12 sm:col-span-2"
                              defaultValue={direction.description ?? ""}
                              placeholder="Описание"
                              aria-label="Описание направления"
                            />
                          </div>
                        </ActionForm>
                      </div>

                      <div className="lg:col-span-2">
                        {isApproved ? (
                          <div className="grid gap-4 lg:grid-cols-2">
                            <ActionForm
                              action={generateTopicsFromDirectionAction}
                              submitLabel="Собрать темы из кластеров"
                              variant="primary"
                            >
                              <input type="hidden" name="directionId" value={direction.id} />
                              <p className="text-[10px] leading-relaxed text-fog">
                                Запросы берутся из кластеров, мусор отбрасывается, основной запрос
                                проверяется на каннибализацию, формат подбирается по задаче.
                              </p>
                              <div className="grid grid-cols-2 gap-2">
                                <select name="limit" className="field" defaultValue={5} aria-label="Сколько тем собрать">
                                  {[3, 5, 8, 10, 15, 20].map((value) => (
                                    <option key={value} value={value}>
                                      до {value} тем
                                    </option>
                                  ))}
                                </select>
                                <select name="channelId" className="field" defaultValue="" aria-label="Канал для собранных тем">
                                  <option value="">Без канала</option>
                                  {channels.map((channel) => (
                                    <option key={channel.id} value={channel.id}>
                                      {channel.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </ActionForm>

                            <ActionForm
                              action={createTopicsFromDirectionAction}
                              submitLabel="Создать темы вручную"
                              variant="default"
                            >
                              <input type="hidden" name="directionId" value={direction.id} />
                              <textarea
                                name="titles"
                                className="field min-h-20"
                                placeholder="По одной теме в строке"
                                defaultValue={direction.mainPain?.title ?? ""}
                                aria-label="Темы для создания вручную"
                                required
                              />
                              <div className="grid grid-cols-3 gap-2">
                                <select
                                  name="priority"
                                  className="field"
                                  defaultValue={direction.priority}
                                  aria-label="Приоритет создаваемых тем"
                                >
                                  {[5, 4, 3, 2, 1].map((value) => (
                                    <option key={value} value={value}>
                                      P{value}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  name="format"
                                  className="field"
                                  defaultValue="article"
                                  aria-label="Формат создаваемых тем"
                                >
                                  {TOPIC_FORMATS.map((format) => (
                                    <option key={format} value={format}>
                                      {TOPIC_FORMAT_LABELS[format]}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  name="channelId"
                                  className="field"
                                  defaultValue=""
                                  aria-label="Канал создаваемых тем"
                                >
                                  <option value="">Без канала</option>
                                  {channels.map((channel) => (
                                    <option key={channel.id} value={channel.id}>
                                      {channel.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </ActionForm>
                          </div>
                        ) : (
                          <div className="rounded-lg border border-amber/25 bg-amber/[0.06] p-3 text-[10px] leading-relaxed text-amber">
                            Создание тем и статей заблокировано до утверждения направления.
                          </div>
                        )}
                      </div>
                    </div>
                  </details>
                </div>
              </div>
            );
          })}

          {directions.length === 0 && (
            <EmptyState
              title="Направлений пока нет"
              description="Создайте кандидата или сформируйте направление из боли в матрице возможностей."
              action={
                <Link href="/opportunities" className="btn btn-primary !text-[11px]">
                  Открыть матрицу
                </Link>
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}
