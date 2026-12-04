import { prisma } from "@/lib/db";
import { getDefaultProjectOrNull } from "@/lib/project";
import {
  PageHeader,
  Section,
  EmptyState,
  StatusBadge,
  LinkButton,
  StatCard,
} from "@/components/ui";
import {
  SLOT_STATUSES,
  SLOT_STATUS_LABELS,
  evaluateSlotReadiness,
  findSlotConflict,
  noResearchBasis,
  type SlotResearchBasis,
  type SlotStatus,
} from "@/lib/content-plan";
import { formatDateTime } from "@/lib/format";
import {
  moveSlotAction,
  transitionSlotAction,
  updateSlotAction,
  deleteSlotAction,
  createChannelVariantAction,
} from "@/actions/content-plan";
import {
  applyCampaignToArticleAction,
  excludeFromCampaignAction,
} from "@/actions/campaigns";
import { preparePublicationPackageAction } from "@/actions/publication-packages";
import { ActionForm, ActionButton } from "@/components/action-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Очередь материалов" };

const READINESS_LABELS: Record<string, string> = {
  ready: "готово",
  improvable: "можно улучшить",
  needs_decision: "нужно решение",
  blocks_launch: "блокирует",
};

function parseBasis(json: string | null): SlotResearchBasis | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as SlotResearchBasis;
    return parsed && typeof parsed.reason === "string" ? parsed : null;
  } catch {
    return null;
  }
}

export default async function QueuePage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; campaign?: string }>;
}) {
  const { status, campaign } = await searchParams;
  const project = await getDefaultProjectOrNull();
  if (!project) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8">
        <PageHeader eyebrow="Планирование" title="Очередь материалов" />
        <EmptyState
          title="Проектов пока нет"
          description="Создайте первый проект, чтобы увидеть очередь."
          action={<LinkButton href="/setup" variant="primary">Создать проект</LinkButton>}
        />
      </main>
    );
  }

  const [slots, channels, campaigns] = await Promise.all([
    prisma.contentPlanSlot.findMany({
      where: {
        projectId: project.id,
        ...(status ? { status } : {}),
      },
      orderBy: { scheduledAt: "asc" },
      include: {
        channel: { select: { id: true, name: true } },
        campaign: { select: { id: true, name: true } },
        article: { select: { id: true, title: true, status: true } },
      },
      take: 300,
    }),
    prisma.channel.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true },
      orderBy: { priority: "asc" },
    }),
    prisma.campaign.findMany({
      where: { projectId: project.id, status: "ACTIVE", enabled: true },
      select: { id: true, name: true, recurrenceMode: true },
      orderBy: { priority: "asc" },
    }),
  ]);

  const filtered = campaign ? slots.filter((slot) => slot.campaign?.id === campaign) : slots;

  const withoutDate = filtered.filter((slot) => slot.status === "IDEA");
  const inProduction = filtered.filter((slot) => slot.status === "IN_PRODUCTION");
  const needsReview = filtered.filter((slot) => slot.status === "READY_FOR_REVIEW");
  const scheduled = filtered.filter((slot) => slot.status === "SCHEDULED");
  const blocked = filtered.filter((slot) => slot.status === "BLOCKED");

  // Честный конфликт: два места одного канала в одно время.
  const conflict = findSlotConflict(
    filtered.map((slot) => ({
      id: slot.id,
      channelId: slot.channelId,
      scheduledAt: slot.scheduledAt,
    })),
  );

  const groups = [
    { key: "no_date", title: "Без даты", items: withoutDate, status: "IDEA" },
    { key: "in_production", title: "В производстве", items: inProduction, status: "IN_PRODUCTION" },
    { key: "needs_review", title: "Требуют проверки", items: needsReview, status: "READY_FOR_REVIEW" },
    { key: "scheduled", title: "Запланированные", items: scheduled, status: "SCHEDULED" },
    { key: "blocked", title: "Заблокированные", items: blocked, status: "BLOCKED" },
  ];

  const actionSlots = filtered.slice(0, 30);

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <PageHeader
        eyebrow="Планирование"
        title="Очередь материалов"
        description="Места плана по состоянию: перенос, смена канала, кампании, версии для площадок и публикационные комплекты. Без вызова моделей."
        actions={
          <>
            <LinkButton href="/planning/plan">Контент-план</LinkButton>
            <LinkButton href="/planning/calendar">Календарь</LinkButton>
            <LinkButton href="/planning/packages">Комплекты</LinkButton>
          </>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Без даты" value={withoutDate.length} />
        <StatCard label="В производстве" value={inProduction.length} accent="violet" />
        <StatCard label="На проверке" value={needsReview.length} accent="amber" />
        <StatCard label="Запланировано" value={scheduled.length} accent="cyan" />
        <StatCard label="Заблокировано" value={blocked.length} accent="rose" />
      </div>

      {conflict && (
        <div className="mb-6 rounded-lg border border-rose/25 bg-rose/10 px-3 py-2 text-[11px] text-rose">
          Конфликт расписания: два места канала «
          {channels.find((c) => c.id === conflict.channelId)?.name ?? "—"}» на{" "}
          {formatDateTime(conflict.at)}. Перенесите одно из них.
        </div>
      )}

      <Section title="Фильтр по статусу">
        <div className="flex flex-wrap gap-1.5">
          <LinkButton href="/planning/queue">Все</LinkButton>
          {SLOT_STATUSES.map((slotStatus) => (
            <LinkButton key={slotStatus} href={`/planning/queue?status=${slotStatus}`}>
              {SLOT_STATUS_LABELS[slotStatus as SlotStatus] ?? slotStatus}
            </LinkButton>
          ))}
        </div>
      </Section>

      {filtered.length === 0 ? (
        <Section title="Очередь">
          <EmptyState
            title="Очередь пуста"
            description="Создайте контент-план — места появятся в очереди."
            action={<LinkButton href="/planning/plan" variant="primary">К контент-плану</LinkButton>}
          />
        </Section>
      ) : (
        <>
          {groups
            .filter((group) => group.items.length > 0)
            .map((group) => (
              <Section key={group.key} title={`${group.title} (${group.items.length})`}>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Дата и время</th>
                        <th>Канал</th>
                        <th>Материал</th>
                        <th>Кампания</th>
                        <th>Статус</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.items.map((slot) => (
                        <tr key={slot.id}>
                          <td className="text-fog-2">{formatDateTime(slot.scheduledAt)}</td>
                          <td className="text-[11px] text-fog">{slot.channel?.name ?? "—"}</td>
                          <td className="text-[11px] text-fog">
                            {slot.article ? (
                              <a
                                href={`/articles/${slot.article.id}`}
                                className="underline decoration-line hover:text-paper"
                              >
                                {slot.article.title}
                              </a>
                            ) : (
                              "не создан"
                            )}
                          </td>
                          <td className="text-[11px] text-fog">
                            {slot.campaign ? slot.campaign.name : slot.campaignExcluded ? "исключён" : "—"}
                          </td>
                          <td>
                            <StatusBadge status={SLOT_STATUS_LABELS[slot.status as SlotStatus] ?? slot.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Section>
            ))}

          <Section
            title="Действия с местами"
            description="Перенос даты, смена канала и статуса, кампании, версии для площадок и комплекты. Исходные материалы не изменяются; вызовов моделей нет."
          >
            <div className="grid gap-3">
              {actionSlots.map((slot) => {
                const basis = parseBasis(slot.researchBasisJson);
                const readiness = evaluateSlotReadiness({
                  topicId: slot.topicId,
                  researchBasis: basis ?? noResearchBasis(),
                  hasArticle: Boolean(slot.article),
                  textReady: slot.article?.status === "PUBLISHED" || slot.article?.status === "DRAFT",
                  imagesStatus: slot.article ? "not_required" : "needs_review",
                  reviewDone: slot.status === "READY_FOR_REVIEW" || slot.status === "SCHEDULED",
                  campaignApplied: Boolean(slot.campaign),
                  publicationAllowed: false,
                });
                const readyCount = readiness.filter((check) => check.status === "ready").length;
                return (
                  <div key={slot.id} className="panel p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-paper">
                          {formatDateTime(slot.scheduledAt)} · {slot.channel?.name ?? "без канала"}
                          {slot.campaign ? ` · кампания «${slot.campaign.name}»` : ""}
                        </div>
                        <div className="mt-0.5 text-[11px] text-fog">
                          {slot.article ? (
                            <a href={`/articles/${slot.article.id}`} className="underline decoration-line hover:text-paper">
                              {slot.article.title}
                            </a>
                          ) : (
                            "материал не создан"
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge status={SLOT_STATUS_LABELS[slot.status as SlotStatus] ?? slot.status} />
                        <span className="rounded border border-line-soft px-1.5 py-0.5 text-[10px] text-fog">
                          Готовность: {readyCount}/{readiness.length}
                        </span>
                      </div>
                    </div>

                    <details className="mt-2">
                      <summary className="cursor-pointer text-[11px] text-fog">Проверка готовности и основание</summary>
                      <ul className="mt-1 space-y-0.5">
                        {readiness.map((check) => (
                          <li key={check.key} className="text-[10px] text-fog">
                            <span className={check.status === "ready" ? "text-lime" : check.status === "needs_decision" ? "text-amber" : "text-fog"}>
                              {check.label}
                            </span>
                            {" — "}
                            {READINESS_LABELS[check.status] ?? check.status}. {check.detail}
                          </li>
                        ))}
                        {basis?.reason ? <li className="text-[10px] text-fog">Основание: {basis.reason}</li> : null}
                      </ul>
                    </details>

                    <div className="mt-3 grid gap-2 lg:grid-cols-2">
                      <ActionForm action={moveSlotAction} submitLabel="Перенести" className="rounded border border-line-soft p-2.5">
                        <input type="hidden" name="slotId" value={slot.id} />
                        <label className="block">
                          <span className="mb-1 block text-[10px] text-fog">Новая дата и время</span>
                          <input name="scheduledAt" type="datetime-local" required className="input !py-1.5 text-xs" />
                        </label>
                      </ActionForm>

                      <ActionForm action={transitionSlotAction} submitLabel="Сменить статус" className="rounded border border-line-soft p-2.5">
                        <input type="hidden" name="slotId" value={slot.id} />
                        <label className="block">
                          <span className="mb-1 block text-[10px] text-fog">Статус</span>
                          <select name="status" defaultValue={slot.status} className="input !py-1.5 text-xs">
                            {SLOT_STATUSES.map((slotStatus) => (
                              <option key={slotStatus} value={slotStatus}>
                                {SLOT_STATUS_LABELS[slotStatus as SlotStatus] ?? slotStatus}
                              </option>
                            ))}
                          </select>
                        </label>
                      </ActionForm>

                      <ActionForm action={updateSlotAction} submitLabel="Сменить канал" className="rounded border border-line-soft p-2.5">
                        <input type="hidden" name="slotId" value={slot.id} />
                        <label className="block">
                          <span className="mb-1 block text-[10px] text-fog">Канал</span>
                          <select name="channelId" defaultValue={slot.channelId ?? ""} className="input !py-1.5 text-xs">
                            <option value="">— без канала —</option>
                            {channels.map((channel) => (
                              <option key={channel.id} value={channel.id}>{channel.name}</option>
                            ))}
                          </select>
                        </label>
                      </ActionForm>

                      {slot.campaign ? (
                        <ActionButton
                          action={excludeFromCampaignAction}
                          fields={{ slotId: slot.id }}
                          label="Исключить из кампании"
                          variant="ghost"
                        />
                      ) : slot.campaignExcluded ? (
                        <span className="rounded border border-line-soft px-2 py-1 text-[10px] text-fog">
                          Материал исключён из кампаний вручную.
                        </span>
                      ) : null}
                    </div>

                    {slot.article && campaigns.length > 0 && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-[11px] text-fog">Кампания и площадка</summary>
                        <div className="mt-2 grid gap-2 lg:grid-cols-2">
                          <ActionForm
                            action={applyCampaignToArticleAction}
                            submitLabel="Применить кампанию"
                            className="rounded border border-line-soft p-2.5"
                          >
                            <input type="hidden" name="articleId" value={slot.article.id} />
                            <input type="hidden" name="slotId" value={slot.id} />
                            <label className="block">
                              <span className="mb-1 block text-[10px] text-fog">Кампания</span>
                              <select name="campaignId" required className="input !py-1.5 text-xs">
                                {campaigns.map((campaign) => (
                                  <option key={campaign.id} value={campaign.id}>
                                    {campaign.name}
                                    {campaign.recurrenceMode === "MANUAL_PLACEMENT" ? " (только вручную)" : ""}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="block">
                              <span className="mb-1 block text-[10px] text-fog">Идентификатор операции</span>
                              <input name="operationId" required minLength={3} className="input !py-1.5 font-mono text-[11px]" placeholder="например: ручная-вставка-декабрь" />
                            </label>
                          </ActionForm>

                          <ActionForm
                            action={createChannelVariantAction}
                            submitLabel="Создать версию для площадки"
                            className="rounded border border-line-soft p-2.5"
                          >
                            <input type="hidden" name="articleId" value={slot.article.id} />
                            <label className="block">
                              <span className="mb-1 block text-[10px] text-fog">Площадка</span>
                              <select name="channelId" required defaultValue={slot.channelId ?? ""} className="input !py-1.5 text-xs">
                                <option value="">— выберите канал —</option>
                                {channels.map((channel) => (
                                  <option key={channel.id} value={channel.id}>{channel.name}</option>
                                ))}
                              </select>
                            </label>
                          </ActionForm>

                          <ActionForm
                            action={preparePublicationPackageAction}
                            submitLabel="Подготовить комплект"
                            className="rounded border border-line-soft p-2.5"
                          >
                            <input type="hidden" name="articleId" value={slot.article.id} />
                            <input type="hidden" name="slotId" value={slot.id} />
                            <label className="block">
                              <span className="mb-1 block text-[10px] text-fog">Площадка</span>
                              <select name="channelId" required defaultValue={slot.channelId ?? ""} className="input !py-1.5 text-xs">
                                <option value="">— выберите канал —</option>
                                {channels.map((channel) => (
                                  <option key={channel.id} value={channel.id}>{channel.name}</option>
                                ))}
                              </select>
                            </label>
                            <label className="block">
                              <span className="mb-1 block text-[10px] text-fog">Идентификатор операции</span>
                              <input name="operationId" required minLength={3} className="input !py-1.5 font-mono text-[11px]" placeholder="например: комплект-декабрь-тг-1" />
                            </label>
                          </ActionForm>

                          <div className="flex items-start">
                            <ActionButton
                              action={deleteSlotAction}
                              fields={{ slotId: slot.id }}
                              label="Удалить место плана"
                              variant="danger"
                              confirmText="Удалить место плана? Материал не будет удалён."
                            />
                          </div>
                        </div>
                      </details>
                    )}
                  </div>
                );
              })}
              {filtered.length > actionSlots.length && (
                <p className="text-[11px] text-fog">
                  Показаны первые {actionSlots.length} мест из {filtered.length} (фильтруйте по статусу).
                </p>
              )}
            </div>
          </Section>
        </>
      )}
    </main>
  );
}
