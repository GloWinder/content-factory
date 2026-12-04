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
import { SLOT_STATUS_LABELS, type SlotStatus } from "@/lib/content-plan";

export const dynamic = "force-dynamic";
export const metadata = { title: "Очередь материалов" };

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

  const slots = await prisma.contentPlanSlot.findMany({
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
  });

  const filtered = campaign ? slots.filter((slot) => slot.campaign?.id === campaign) : slots;

  const withoutDate = filtered.filter((slot) => slot.status === "IDEA");
  const scheduled = filtered.filter((slot) => slot.status === "SCHEDULED");
  const inProduction = filtered.filter((slot) => slot.status === "IN_PRODUCTION");
  const needsReview = filtered.filter((slot) => slot.status === "READY_FOR_REVIEW");
  const blocked = filtered.filter((slot) => slot.status === "BLOCKED");
  const readyToPublish = filtered.filter((slot) => slot.status === "READY_TO_SCHEDULE");

  const groups = [
    { key: "no_date", title: "Без даты", items: withoutDate, status: "IDEA" },
    {
      key: "in_production",
      title: "В производстве",
      items: inProduction,
      status: "IN_PRODUCTION",
    },
    {
      key: "needs_review",
      title: "Требуют проверки",
      items: needsReview,
      status: "READY_FOR_REVIEW",
    },
    { key: "scheduled", title: "Запланированные", items: scheduled, status: "SCHEDULED" },
    {
      key: "ready",
      title: "Готовы к планированию",
      items: readyToPublish,
      status: "READY_TO_SCHEDULE",
    },
    { key: "blocked", title: "Заблокированные", items: blocked, status: "BLOCKED" },
  ];

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <PageHeader
        eyebrow="Планирование"
        title="Очередь материалов"
        description="Все места плана по состоянию: что без даты, что в производстве, что требует решения."
        actions={
          <>
            <LinkButton href="/planning/plan">Контент-план</LinkButton>
            <LinkButton href="/planning/calendar">Календарь</LinkButton>
            <LinkButton href="/planning/campaigns">Кампании</LinkButton>
          </>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Без даты" value={withoutDate.length} />
        <StatCard label="В производстве" value={inProduction.length} accent="violet" />
        <StatCard label="На проверке" value={needsReview.length} accent="amber" />
        <StatCard label="Запланировано" value={scheduled.length} accent="cyan" />
        <StatCard label="Готовы" value={readyToPublish.length} accent="lime" />
        <StatCard label="Заблокировано" value={blocked.length} accent="rose" />
      </div>

      <Section title="Фильтр по статусу">
        <div className="flex flex-wrap gap-1.5">
          <LinkButton href="/planning/queue">Все</LinkButton>
          {groups
            .filter((group) => group.items.length > 0)
            .map((group) => (
              <LinkButton key={group.key} href={`/planning/queue?status=${group.status}`}>
                {group.title} ({group.items.length})
              </LinkButton>
            ))}
        </div>
      </Section>

      {filtered.length === 0 ? (
        <Section title="Очередь">
          <EmptyState
            title="Очередь пуста"
            description="Создайте контент-план — места появятся в очереди."
            action={
              <LinkButton href="/planning/plan" variant="primary">
                К контент-плану
              </LinkButton>
            }
          />
        </Section>
      ) : (
        groups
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
                        <td className="text-fog-2">{slot.scheduledAt.toLocaleString("ru-RU")}</td>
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
                          {slot.campaign
                            ? slot.campaign.name
                            : slot.campaignExcluded
                              ? "исключён"
                              : "—"}
                        </td>
                        <td>
                          <StatusBadge
                            status={SLOT_STATUS_LABELS[slot.status as SlotStatus] ?? slot.status}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          ))
      )}
    </main>
  );
}
