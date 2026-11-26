import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime, formatNumber } from "@/lib/format";
import { evaluateBriefReadiness } from "@/lib/brief-readiness";
import { TOPIC_STATUS_META, TOPIC_TRANSITIONS, BRIEF_STATUS_META } from "@/lib/statuses";
import { TOPIC_FORMATS, TOPIC_FORMAT_HINTS, TOPIC_FORMAT_LABELS } from "@/lib/topic-formats";
import { DIRECTION_STATUS_LABELS, DIRECTION_STATUS_TONES } from "@/lib/direction-status";
import {
  TOPIC_SCORE_CRITERIA,
  TOPIC_SCORE_NOTE,
  TOPIC_SCORE_SETTING_KEY,
  calculateTopicScore,
  parseTopicScoreWeights,
  topicScoreTone,
  topicScoreValuesFrom,
} from "@/lib/topic-score";
import {
  createArticleFromTopicAction,
  createBriefAction,
  requestTopicResearchAction,
  transitionTopicAction,
  updateTopicScoreAction,
  updateTopicAction,
} from "@/actions/topics";
import {
  generateTitleVariantsAction,
  rejectTitleVariantAction,
  selectTitleVariantAction,
  createTitleVariantManualAction,
  archiveTitleVariantAction,
  restoreTitleVariantAction,
} from "@/actions/title-variants";
import {
  TITLE_VARIANT_STATUS_LABELS,
  TITLE_VARIANT_STATUS_TONES,
  TITLE_VARIANT_SOURCE_LABELS,
} from "@/lib/title-variants";
import { ActionButton, ActionForm } from "@/components/action-form";
import { PageHeader, Section, StatusBadge, Priority, EmptyState, KeyValue } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function TopicDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const project = await getDefaultProject();
  const topic = await prisma.topic.findFirst({
    where: { id, projectId: project.id },
    include: {
      direction: true,
      channel: true,
      pain: {
        select: {
          id: true,
          title: true,
          status: true,
          evidenceLevel: true,
          excluded: true,
          mergedIntoId: true,
          solutions: { select: { id: true } },
        },
      },
      need: { select: { id: true, title: true, status: true } },
      product: { select: { id: true, name: true } },
      keywordCluster: { select: { id: true, name: true } },
      brief: { include: { expertAnswers: { orderBy: { createdAt: "asc" } } } },
      articles: { orderBy: { updatedAt: "desc" } },
      titleVariants: { orderBy: [{ status: "asc" }, { createdAt: "asc" }] },
    },
  });

  if (!topic) notFound();

  const [history, researchJobs, directions, pains, needs, products, clusters, channels, weightsSetting] =
    await Promise.all([
      prisma.statusHistory.findMany({
        where: { projectId: project.id, entityType: "topic", entityId: topic.id },
        orderBy: { createdAt: "asc" },
      }),
      prisma.job.findMany({
        where: {
          projectId: project.id,
          type: "research.topic",
          payload: { contains: topic.id },
        },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
    prisma.direction.findMany({
      where: { projectId: project.id, status: "approved" },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.painPoint.findMany({
      where: { projectId: project.id, excluded: false, mergedIntoId: null },
      select: { id: true, title: true },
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
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.channel.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.setting.findUnique({
      where: {
        projectId_key: { projectId: project.id, key: TOPIC_SCORE_SETTING_KEY },
      },
      select: { value: true },
    }),
  ]);

  const scoreWeights = parseTopicScoreWeights(weightsSetting?.value);
  const scoreValues = topicScoreValuesFrom(topic);
  const score = calculateTopicScore(scoreValues, scoreWeights);
  const briefReadiness = topic.brief
    ? evaluateBriefReadiness({
        direction: topic.direction,
        topic,
        pain: topic.pain,
        need: topic.need,
        brief: topic.brief,
      })
    : null;
  const transitions = TOPIC_TRANSITIONS[topic.status as keyof typeof TOPIC_TRANSITIONS] ?? [];
  const directionApproved = !topic.direction || topic.direction.status === "approved";
  const directionOptions = topic.direction && !directions.some((item) => item.id === topic.directionId)
    ? [{ id: topic.direction.id, name: topic.direction.name }, ...directions]
    : directions;

  const intentOptions = [
    ["", "Не задан"],
    ["informational", "Информационный"],
    ["commercial", "Коммерческий"],
    ["comparative", "Сравнительный"],
    ["transactional", "Транзакционный"],
    ["navigational", "Навигационный"],
  ] as const;

  return (
    <div className="animate-fade-up">
      <div className="mb-4">
        <Link href="/topics" className="text-[11px] text-fog hover:text-lime">
          ← Все темы
        </Link>
      </div>

      <PageHeader
        eyebrow="Паспорт темы"
        title={topic.title}
        description={topic.angle ?? "Уникальный угол не задан."}
        actions={
          <>
            <span className="chip !text-[9px]">{TOPIC_FORMAT_LABELS[topic.format] ?? topic.format}</span>
            <StatusBadge status={topic.status} kind="topic" />
            <Priority value={topic.priority} />
          </>
        }
      />

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Section title="Запросы и спрос" description="Wordstat, интент и география">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <KeyValue label="Основной запрос">{topic.targetQuery ?? "—"}</KeyValue>
                <KeyValue label="Частотность">
                  {topic.frequency === null ? "—" : formatNumber(topic.frequency)}
                </KeyValue>
                <KeyValue label="Динамика">{topic.dynamics ?? "—"}</KeyValue>
                <KeyValue label="Регион">{topic.region ?? "—"}</KeyValue>
              </div>
              <div>
                <KeyValue label="Интент">{topic.intent ?? "—"}</KeyValue>
                <KeyValue label="Сегмент">{topic.segment ?? "—"}</KeyValue>
                <KeyValue label="Кластер">{topic.keywordCluster?.name ?? "—"}</KeyValue>
                <KeyValue label="Продукт">{topic.product?.name ?? "—"}</KeyValue>
              </div>
            </div>
            {topic.additionalQueries && (
              <div className="mt-3">
                <div className="label">Дополнительные запросы</div>
                <pre className="whitespace-pre-wrap rounded-lg border border-line bg-ink/40 p-3 text-[11px] leading-relaxed text-fog-2">
                  {topic.additionalQueries}
                </pre>
              </div>
            )}
          </Section>

          <Section title="Смысл и пробел" description="Боль, потребность, конкуренты и уникальный угол">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <KeyValue label="Боль">{topic.pain?.title ?? "—"}</KeyValue>
                <KeyValue label="Потребность">{topic.need?.title ?? "—"}</KeyValue>
              </div>
              <div>
                <KeyValue label="Формат">
                  {TOPIC_FORMAT_LABELS[topic.format] ?? topic.format}
                </KeyValue>
                <KeyValue label="Сложность">S{topic.complexity}</KeyValue>
              </div>
            </div>
            <div className="mt-3 space-y-3">
              <div>
                <div className="label">Уникальный угол</div>
                <p className="text-[11px] leading-relaxed text-lime/80">{topic.angle ?? "—"}</p>
              </div>
              <div>
                <div className="label">Пробел</div>
                <p className="text-[11px] leading-relaxed text-amber/80">{topic.gap ?? "—"}</p>
              </div>
              <div>
                <div className="label">Конкурентные решения</div>
                <p className="text-[11px] leading-relaxed text-fog-2">
                  {topic.competitorSolutions ?? "—"}
                </p>
              </div>
              <div>
                <div className="label">Выдача и конкуренты</div>
                <p className="text-[11px] leading-relaxed text-fog-2">{topic.serpSummary ?? "—"}</p>
              </div>
            </div>
          </Section>

          <Section title="Производство" description="Экспертиза, каннибализация и существующие материалы">
            <div className="space-y-3">
              <div>
                <div className="label">Экспертные сведения</div>
                <p className="text-[11px] leading-relaxed text-violet/80">{topic.expertInfo ?? "—"}</p>
              </div>
              <div>
                <div className="label">Проверка существующих материалов</div>
                <p className="text-[11px] leading-relaxed text-fog-2">
                  {topic.existingMaterialNote ?? "—"}
                </p>
              </div>
              <div>
                <div className="label">Каннибализация</div>
                <p className="text-[11px] leading-relaxed text-fog-2">
                  {topic.cannibalizationNote ?? "Конфликт по основному запросу не найден."}
                </p>
              </div>
              <p className="text-[10px] leading-relaxed text-fog/60">
                {TOPIC_FORMAT_HINTS[topic.format] ?? ""}
              </p>
            </div>
          </Section>

          <Section
            title="Внутренняя оценка"
            description="Приоритизация темы, а не прогноз позиции в поиске"
          >
            <div className="flex flex-wrap items-end gap-2">
              <span className={`font-mono text-3xl font-semibold ${topicScoreTone(score.total)}`}>
                {score.total.toFixed(1)}
              </span>
              <span className="pb-1 text-[11px] text-fog">из 100</span>
              <span className="pb-1 text-[10px] text-fog/60">
                внутренний приоритет
              </span>
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-amber">{TOPIC_SCORE_NOTE}</p>

            <div className="mt-4 space-y-2">
              {score.breakdown.map((item) => (
                <div key={item.key}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-[10px]">
                    <span className="text-fog-2">{item.label}</span>
                    <span className="font-mono text-[9px] text-fog/60">
                      {item.value}/5 · вес {item.weight}% · +{item.contribution.toFixed(1)}
                    </span>
                  </div>
                  <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-white/5">
                    <div
                      className="h-full rounded-full bg-lime/60"
                      style={{ width: `${(item.value / 5) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <details className="mt-4 border-t border-line-soft pt-3">
              <summary className="cursor-pointer text-[10px] text-cyan hover:underline">
                Изменить оценки по критериям
              </summary>
              <ActionForm action={updateTopicScoreAction} submitLabel="Пересчитать оценку" className="mt-3">
                <input type="hidden" name="topicId" value={topic.id} />
                <div className="grid gap-2 sm:grid-cols-2">
                  {TOPIC_SCORE_CRITERIA.map((criterion) => (
                    <div key={criterion.key}>
                      <label className="label" htmlFor={`score-${criterion.key}`}>
                        {criterion.label}
                      </label>
                      <select
                        id={`score-${criterion.key}`}
                        name={criterion.field}
                        className="field"
                        defaultValue={scoreValues[criterion.key]}
                      >
                        {[0, 1, 2, 3, 4, 5].map((value) => (
                          <option key={value} value={value}>
                            {value} — {value === 0 ? "нет" : value === 5 ? "максимум" : "средне"}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
                <p className="text-[9px] leading-relaxed text-fog/60">
                  Веса задаются в настройках проекта. Оценка 0–5 по каждому критерию.
                </p>
              </ActionForm>
            </details>
          </Section>

          <Section
            title="Варианты заголовков"
            description="Выберите рабочий заголовок до брифа"
            action={
              topic.titleVariants.filter((variant) => variant.status !== "ARCHIVED").length === 0 ? (
                <ActionButton
                  action={generateTitleVariantsAction}
                  fields={{ topicId: topic.id, count: "5" }}
                  label="Собрать варианты"
                  variant="primary"
                />
              ) : undefined
            }
          >
            {(() => {
              const activeVariants = topic.titleVariants.filter(
                (variant) => variant.status === "PROPOSED" || variant.status === "SELECTED",
              );
              const selectedVariant = activeVariants.find((variant) => variant.status === "SELECTED") ?? null;
              const proposedVariants = activeVariants.filter((variant) => variant.status === "PROPOSED");
              const hiddenVariants = topic.titleVariants.filter(
                (variant) => variant.status === "REJECTED" || variant.status === "ARCHIVED",
              );
              const variantButtonLabel = selectedVariant ? "Сменить заголовок" : "Выбрать";

              if (topic.titleVariants.length === 0) {
                return (
                  <EmptyState
                    title="Вариантов пока нет"
                    description="Соберите варианты из данных темы или добавьте заголовок вручную."
                    action={
                      <ActionButton
                        action={generateTitleVariantsAction}
                        fields={{ topicId: topic.id, count: "5" }}
                        label="Собрать варианты"
                        variant="primary"
                      />
                    }
                  />
                );
              }

              return (
                <div className="space-y-3">
                  {selectedVariant ? (
                    <div className="rounded-lg border border-lime/25 bg-lime/[0.06] p-3">
                      <div className="label">Рабочий заголовок</div>
                      <p className="text-[12px] font-medium text-paper">{selectedVariant.title}</p>
                      {selectedVariant.angle && (
                        <p className="mt-1 text-[10px] leading-relaxed text-fog">{selectedVariant.angle}</p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[9px] ${
                            TITLE_VARIANT_STATUS_TONES[selectedVariant.status] ?? ""
                          }`}
                        >
                          {TITLE_VARIANT_STATUS_LABELS[selectedVariant.status] ?? selectedVariant.status}
                        </span>
                        <span className="text-[9px] text-fog/60">
                          {TITLE_VARIANT_SOURCE_LABELS[selectedVariant.source] ?? selectedVariant.source}
                        </span>
                        {selectedVariant.selectedAt && (
                          <span className="font-mono text-[9px] text-fog/50">
                            {formatDateTime(selectedVariant.selectedAt)}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-amber/25 bg-amber/[0.06] p-3 text-[10px] leading-relaxed text-amber">
                      Заголовок ещё не выбран. Выберите вариант ниже — он станет рабочим названием темы.
                    </div>
                  )}

                  {proposedVariants.length > 0 && (
                    <div className="space-y-2">
                      {proposedVariants.map((variant) => (
                        <div
                          key={variant.id}
                          className="rounded-lg border border-line-soft bg-ink/30 p-2.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[12px] text-fog-2">{variant.title}</p>
                              {variant.rationale && (
                                <p className="mt-0.5 text-[9px] leading-relaxed text-fog/60">
                                  {variant.rationale}
                                </p>
                              )}
                            </div>
                            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                              <ActionButton
                                action={selectTitleVariantAction}
                                fields={{
                                  variantId: variant.id,
                                  expectedStatus: variant.status,
                                }}
                                label={variantButtonLabel}
                                variant="primary"
                              />
                              <ActionButton
                                action={rejectTitleVariantAction}
                                fields={{ variantId: variant.id }}
                                label="Отклонить"
                              />
                              <ActionButton
                                action={archiveTitleVariantAction}
                                fields={{ variantId: variant.id }}
                                label="В архив"
                                variant="ghost"
                              />
                            </div>
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[9px] text-fog/50">
                            <span
                              className={`rounded-full border px-1.5 py-0.5 ${
                                TITLE_VARIANT_STATUS_TONES[variant.status] ?? ""
                              }`}
                            >
                              {TITLE_VARIANT_STATUS_LABELS[variant.status] ?? variant.status}
                            </span>
                            <span>{TITLE_VARIANT_SOURCE_LABELS[variant.source] ?? variant.source}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <details className="border-t border-line-soft pt-3">
                    <summary className="cursor-pointer text-[10px] text-cyan hover:underline">
                      Добавить заголовок вручную
                    </summary>
                    <ActionForm
                      action={createTitleVariantManualAction}
                      submitLabel="Добавить вариант"
                      variant="default"
                      className="mt-3"
                      resetOnSuccess
                    >
                      <input type="hidden" name="topicId" value={topic.id} />
                      <div>
                        <label className="label" htmlFor="variantTitle">
                          Заголовок
                        </label>
                        <input id="variantTitle" name="title" className="field" required />
                        <p className="mt-1 text-[9px] text-fog/60">
                          От 15 до 120 символов. Дубликаты отклоняются.
                        </p>
                      </div>
                      <div>
                        <label className="label" htmlFor="variantAngle">
                          Угол
                        </label>
                        <textarea id="variantAngle" name="angle" className="field min-h-12" />
                      </div>
                      <div>
                        <label className="label" htmlFor="variantRationale">
                          Почему этот вариант
                        </label>
                        <textarea id="variantRationale" name="rationale" className="field min-h-12" />
                      </div>
                    </ActionForm>
                  </details>

                  {hiddenVariants.length > 0 && (
                    <details className="border-t border-line-soft pt-3">
                      <summary className="cursor-pointer text-[10px] text-fog hover:text-lime">
                        Отклонённые и архивные ({hiddenVariants.length})
                      </summary>
                      <div className="mt-2 space-y-2">
                        {hiddenVariants.map((variant) => (
                          <div
                            key={variant.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-soft bg-ink/20 p-2"
                          >
                            <div className="min-w-0">
                              <p className="text-[11px] text-fog/70 line-through">{variant.title}</p>
                              <span className="text-[9px] text-fog/40">
                                {TITLE_VARIANT_STATUS_LABELS[variant.status] ?? variant.status}
                              </span>
                            </div>
                            {variant.status === "ARCHIVED" && (
                              <ActionButton
                                action={restoreTitleVariantAction}
                                fields={{ variantId: variant.id }}
                                label="Восстановить"
                                variant="ghost"
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              );
            })()}
          </Section>

          <Section
            title="Техническое задание"
            description="ТЗ и готовность к написанию статьи"
            action={
              !topic.brief ? (
                <ActionButton
                  action={createBriefAction}
                  fields={{ topicId: topic.id }}
                  label="Создать ТЗ"
                  variant="primary"
                />
              ) : (
                <Link href={`/briefs/${topic.brief.id}`} className="btn btn-primary">
                  Открыть ТЗ
                </Link>
              )
            }
          >
            {topic.brief && briefReadiness ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="chip !text-[9px]">
                    {BRIEF_STATUS_META[briefReadiness.status]?.label ?? briefReadiness.status}
                  </span>
                  <span className={`text-[10px] ${briefReadiness.ok ? "text-lime" : "text-amber"}`}>
                    {briefReadiness.ok
                      ? "Все критические данные есть"
                      : `Не хватает: ${briefReadiness.missing.join("; ")}`}
                  </span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {briefReadiness.checks.map((check) => (
                    <div
                      key={check.key}
                      className="flex items-start gap-2 rounded-lg border border-line-soft bg-ink/30 p-2"
                    >
                      <span className={check.ok ? "text-lime" : "text-rose"}>
                        {check.ok ? "✓" : "✗"}
                      </span>
                      <div>
                        <div className="text-[10px] text-fog-2">{check.label}</div>
                        <p className="text-[9px] leading-relaxed text-fog/60">{check.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="text-[10px] text-fog/60">
                  Ответов эксперта: {topic.brief.expertAnswers.filter((answer) => answer.answer).length} из{" "}
                  {topic.brief.expertAnswers.length}. Полное ТЗ — на отдельной странице.
                </div>
              </div>
            ) : (
              <EmptyState
                title="ТЗ пока нет"
                description="Создайте ТЗ из утверждённой темы. Если критических данных не хватает, оно получит статус waiting-expert."
                action={
                  <ActionButton
                    action={createBriefAction}
                    fields={{ topicId: topic.id }}
                    label="Создать ТЗ"
                    variant="primary"
                  />
                }
              />
            )}
          </Section>

          <Section
            title="Статьи по теме"
            description="Одна тема — одна производственная статья"
            action={
              topic.articles.length === 0 && directionApproved && briefReadiness?.ok ? (
                <ActionButton
                  action={createArticleFromTopicAction}
                  fields={{ topicId: topic.id }}
                  label="Создать статью"
                  variant="primary"
                />
              ) : undefined
            }
          >
            {!directionApproved && (
              <div className="mb-3 rounded-lg border border-amber/25 bg-amber/[0.06] p-3 text-[10px] leading-relaxed text-amber">
                Создание статьи заблокировано: направление «{topic.direction?.name}» не утверждено.
              </div>
            )}
            {directionApproved && !briefReadiness?.ok && topic.articles.length === 0 && (
              <div className="mb-3 rounded-lg border border-amber/25 bg-amber/[0.06] p-3 text-[10px] leading-relaxed text-amber">
                {!topic.brief
                  ? "Создание статьи заблокировано: сначала создайте ТЗ."
                  : `Создание статьи заблокировано: ТЗ в статусе waiting-expert. Не хватает: ${briefReadiness?.missing.join("; ")}.`}
              </div>
            )}
            {topic.articles.length > 0 ? (
              <div className="space-y-2">
                {topic.articles.map((article) => (
                  <Link
                    key={article.id}
                    href={`/articles/${article.id}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-line-soft bg-ink/30 p-3 transition hover:border-line"
                  >
                    <span className="text-[12px] text-fog-2">{article.title}</span>
                    <StatusBadge status={article.status} />
                  </Link>
                ))}
              </div>
            ) : (
              <EmptyState
                title="Статья ещё не создана"
                description="Статья создастся со статусом approved-topic и первой версией."
              />
            )}
          </Section>

          <Section title="Редактировать тему" description="Все поля паспорта">
            <ActionForm action={updateTopicAction} submitLabel="Сохранить тему" variant="default">
              <input type="hidden" name="topicId" value={topic.id} />
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="title">
                    Рабочий заголовок
                  </label>
                  <input id="title" name="title" className="field" defaultValue={topic.title} required />
                </div>
                <div>
                  <label className="label" htmlFor="directionId">
                    Направление
                  </label>
                  <select id="directionId" name="directionId" className="field" defaultValue={topic.directionId ?? ""}>
                    <option value="">Без направления</option>
                    {directionOptions.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="channelId">
                    Канал
                  </label>
                  <select id="channelId" name="channelId" className="field" defaultValue={topic.channelId ?? ""}>
                    <option value="">Без канала</option>
                    {channels.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="targetQuery">
                    Основной запрос
                  </label>
                  <input id="targetQuery" name="targetQuery" className="field" defaultValue={topic.targetQuery ?? ""} />
                </div>
                <div>
                  <label className="label" htmlFor="frequency">
                    Частотность
                  </label>
                  <input
                    id="frequency"
                    name="frequency"
                    type="number"
                    min={0}
                    className="field"
                    defaultValue={topic.frequency ?? ""}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="additionalQueries">
                    Дополнительные запросы
                  </label>
                  <textarea
                    id="additionalQueries"
                    name="additionalQueries"
                    className="field min-h-16"
                    defaultValue={topic.additionalQueries ?? ""}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="dynamics">
                    Динамика
                  </label>
                  <input id="dynamics" name="dynamics" className="field" defaultValue={topic.dynamics ?? ""} />
                </div>
                <div>
                  <label className="label" htmlFor="region">
                    Регион
                  </label>
                  <input id="region" name="region" className="field" defaultValue={topic.region ?? ""} />
                </div>
                <div>
                  <label className="label" htmlFor="intent">
                    Интент
                  </label>
                  <select id="intent" name="intent" className="field" defaultValue={topic.intent ?? ""}>
                    {intentOptions.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="segment">
                    Сегмент
                  </label>
                  <input id="segment" name="segment" className="field" defaultValue={topic.segment ?? ""} />
                </div>
                <div>
                  <label className="label" htmlFor="painId">
                    Боль
                  </label>
                  <select id="painId" name="painId" className="field" defaultValue={topic.painId ?? ""}>
                    <option value="">Без боли</option>
                    {pains.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="needId">
                    Потребность
                  </label>
                  <select id="needId" name="needId" className="field" defaultValue={topic.needId ?? ""}>
                    <option value="">Без потребности</option>
                    {needs.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="productId">
                    Продукт
                  </label>
                  <select id="productId" name="productId" className="field" defaultValue={topic.productId ?? ""}>
                    <option value="">Без продукта</option>
                    {products.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="keywordClusterId">
                    Кластер
                  </label>
                  <select
                    id="keywordClusterId"
                    name="keywordClusterId"
                    className="field"
                    defaultValue={topic.keywordClusterId ?? ""}
                  >
                    <option value="">Без кластера</option>
                    {clusters.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="format">
                    Формат
                  </label>
                  <select id="format" name="format" className="field" defaultValue={topic.format}>
                    {TOPIC_FORMATS.map((item) => (
                      <option key={item} value={item}>
                        {TOPIC_FORMAT_LABELS[item]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="complexity">
                    Сложность
                  </label>
                  <select id="complexity" name="complexity" className="field" defaultValue={topic.complexity}>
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
                  <select id="priority" name="priority" className="field" defaultValue={topic.priority}>
                    {[5, 4, 3, 2, 1].map((value) => (
                      <option key={value} value={value}>
                        P{value}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="status">
                    Статус
                  </label>
                  <input
                    id="status"
                    className="field opacity-60"
                    value={TOPIC_STATUS_META[topic.status as keyof typeof TOPIC_STATUS_META]?.label ?? topic.status}
                    readOnly
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="angle">
                    Уникальный угол
                  </label>
                  <textarea id="angle" name="angle" className="field min-h-14" defaultValue={topic.angle ?? ""} />
                </div>
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="gap">
                    Пробел
                  </label>
                  <textarea id="gap" name="gap" className="field min-h-14" defaultValue={topic.gap ?? ""} />
                </div>
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="competitorSolutions">
                    Конкурентные решения
                  </label>
                  <textarea
                    id="competitorSolutions"
                    name="competitorSolutions"
                    className="field min-h-14"
                    defaultValue={topic.competitorSolutions ?? ""}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="serpSummary">
                    Выдача и конкуренты
                  </label>
                  <textarea
                    id="serpSummary"
                    name="serpSummary"
                    className="field min-h-14"
                    defaultValue={topic.serpSummary ?? ""}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="expertInfo">
                    Экспертные сведения
                  </label>
                  <textarea
                    id="expertInfo"
                    name="expertInfo"
                    className="field min-h-14"
                    defaultValue={topic.expertInfo ?? ""}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="existingMaterialNote">
                    Проверка существующих материалов
                  </label>
                  <textarea
                    id="existingMaterialNote"
                    name="existingMaterialNote"
                    className="field min-h-14"
                    defaultValue={topic.existingMaterialNote ?? ""}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="cannibalizationNote">
                    Каннибализация
                  </label>
                  <textarea
                    id="cannibalizationNote"
                    name="cannibalizationNote"
                    className="field min-h-14"
                    defaultValue={topic.cannibalizationNote ?? ""}
                  />
                </div>
              </div>
            </ActionForm>
          </Section>
        </div>

        <div className="space-y-5">
          <Section title="Переходы" description="Доступные статусы темы">
            <div className="flex flex-wrap gap-2">
              {transitions.map((toStatus) => (
                <ActionButton
                  key={toStatus}
                  action={transitionTopicAction}
                  fields={{ topicId: topic.id, toStatus, expectedStatus: topic.status }}
                  label={TOPIC_STATUS_META[toStatus].label}
                  variant={toStatus === "approved" || toStatus === "briefed" ? "primary" : "default"}
                />
              ))}
              {transitions.length === 0 && <span className="text-[11px] text-fog">Нет переходов.</span>}
            </div>
          </Section>

          <Section title="Исследование темы" description="Очередь задач для агентов">
            <p className="mb-2 text-[10px] leading-relaxed text-fog">
              Задание попадёт в очередь: Wordstat, очистка, интент, кластеры, боль и потребность,
              выдача, конкуренты, пробелы, существующие материалы, каннибализация и формат.
            </p>
            <ActionButton
              action={requestTopicResearchAction}
              fields={{ topicId: topic.id }}
              label="Отправить на исследование"
              variant="primary"
            />
            {researchJobs.length > 0 && (
              <div className="mt-3 space-y-2 border-t border-line-soft pt-3">
                {researchJobs.map((job) => (
                  <div key={job.id} className="rounded-lg border border-line-soft bg-ink/30 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[9px] text-fog/60">
                        {formatDateTime(job.createdAt)}
                      </span>
                      <span className="chip !text-[9px]">{job.status}</span>
                    </div>
                    {job.result && (
                      <p className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap text-[10px] leading-relaxed text-fog-2">
                        {job.result}
                      </p>
                    )}
                    {job.error && (
                      <p className="mt-1 text-[10px] text-rose/90">{job.error}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="История статусов" description="Аудит переходов">
            <div className="space-y-2">
              {history.map((entry) => (
                <div key={entry.id} className="flex gap-2 text-[10px]">
                  <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-lime/70" />
                  <div>
                    <div className="text-fog-2">
                      {entry.fromStatus ? `${entry.fromStatus} → ` : ""}
                      {entry.toStatus}
                    </div>
                    <div className="font-mono text-[9px] text-fog/50">
                      {formatDateTime(entry.createdAt)}
                    </div>
                  </div>
                </div>
              ))}
              {history.length === 0 && <p className="text-[11px] text-fog">История пуста.</p>}
            </div>
          </Section>

          {topic.direction && (
            <Section title="Направление" description="Контентный контекст">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href="/directions"
                  className="text-sm font-medium text-paper hover:text-lime"
                >
                  {topic.direction.name}
                </Link>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[9px] ${
                    DIRECTION_STATUS_TONES[topic.direction.status] ?? DIRECTION_STATUS_TONES.draft
                  }`}
                >
                  {DIRECTION_STATUS_LABELS[topic.direction.status] ?? topic.direction.status}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-fog">
                {topic.direction.description ?? "Описание не заполнено."}
              </p>
              {topic.direction.goal && (
                <p className="mt-2 text-[10px] text-lime/80">Цель: {topic.direction.goal}</p>
              )}
              {topic.direction.expertise && (
                <p className="mt-1 text-[10px] text-violet/80">
                  Экспертиза: {topic.direction.expertise}
                </p>
              )}
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
