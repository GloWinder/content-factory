import { prisma } from "@/lib/db";
import { getDefaultProjectOrNull } from "@/lib/project";
import { PageHeader, Section, EmptyState, StatusBadge, LinkButton } from "@/components/ui";
import { SLOT_STATUS_LABELS, type SlotStatus } from "@/lib/content-plan";

export const dynamic = "force-dynamic";
export const metadata = { title: "Контент-календарь" };

const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

function startOfWeek(date: Date): Date {
  const result = new Date(date);
  const day = (result.getDay() + 6) % 7;
  result.setDate(result.getDate() - day);
  result.setHours(0, 0, 0, 0);
  return result;
}

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; from?: string }>;
}) {
  const { view = "month", from } = await searchParams;
  const project = await getDefaultProjectOrNull();
  if (!project) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8">
        <PageHeader eyebrow="Планирование" title="Контент-календарь" />
        <EmptyState
          title="Проектов пока нет"
          description="Создайте первый проект, чтобы увидеть календарь."
          action={<LinkButton href="/setup" variant="primary">Создать проект</LinkButton>}
        />
      </main>
    );
  }

  const fromDate = from ? new Date(from) : startOfWeek(new Date());
  if (Number.isNaN(fromDate.getTime())) fromDate.setTime(startOfWeek(new Date()).getTime());

  const slots = await prisma.contentPlanSlot.findMany({
    where: { projectId: project.id },
    orderBy: { scheduledAt: "asc" },
    include: {
      channel: { select: { name: true } },
      campaign: { select: { name: true } },
      article: { select: { title: true } },
    },
    take: 500,
  });

  if (slots.length === 0) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8">
        <PageHeader eyebrow="Планирование" title="Контент-календарь" />
        <Section title="Календарь">
          <EmptyState
            title="Календарь пуст"
            description="Создайте контент-план — места появятся в календаре."
            action={<LinkButton href="/planning/plan" variant="primary">К контент-плану</LinkButton>}
          />
        </Section>
      </main>
    );
  }

  const byDay = new Map<string, typeof slots>();
  for (const slot of slots) {
    const key = slot.scheduledAt.toISOString().slice(0, 10);
    const list = byDay.get(key) ?? [];
    list.push(slot);
    byDay.set(key, list);
  }

  const days: Date[] = [];
  if (view === "week") {
    for (let i = 0; i < 7; i++) {
      const day = new Date(fromDate);
      day.setDate(day.getDate() + i);
      days.push(day);
    }
  } else {
    const first = new Date(fromDate);
    first.setDate(1);
    const monthStart = startOfWeek(first);
    for (let i = 0; i < 42; i++) {
      const day = new Date(monthStart);
      day.setDate(day.getDate() + i);
      days.push(day);
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <PageHeader
        eyebrow="Планирование"
        title="Контент-календарь"
        description="Что запланировано по дням и каналам. Публикация не выполняется автоматически."
        actions={
          <>
            <LinkButton href="/planning/calendar?view=week">Неделя</LinkButton>
            <LinkButton href="/planning/calendar?view=month">Месяц</LinkButton>
            <LinkButton href="/planning/plan">Контент-план</LinkButton>
          </>
        }
      />

      <Section title={view === "week" ? "Неделя" : "Месяц"}>
        <div className="grid grid-cols-7 gap-1 sm:gap-2">
          {WEEKDAYS.map((day) => (
            <div
              key={day}
              className="pb-1 text-center font-mono text-[9px] uppercase tracking-wider text-fog/60"
            >
              {day}
            </div>
          ))}
          {days.map((day) => {
            const key = day.toISOString().slice(0, 10);
            const daySlots = byDay.get(key) ?? [];
            const inMonth = view !== "month" || day.getMonth() === fromDate.getMonth();
            return (
              <div
                key={key}
                className={`min-h-20 rounded-lg border p-1 sm:min-h-24 sm:p-1.5 ${
                  inMonth
                    ? "border-line-soft bg-white/[0.015]"
                    : "border-line/40 bg-transparent opacity-40"
                }`}
              >
                <div className="mb-1 text-[10px] text-fog/70">{day.getDate()}</div>
                <div className="space-y-1">
                  {daySlots.slice(0, 3).map((slot) => (
                    <div
                      key={slot.id}
                      className="truncate rounded border border-line-soft bg-ink/40 px-1 py-0.5 text-[9px] leading-tight text-fog"
                      title={`${slot.scheduledAt.toLocaleTimeString("ru-RU", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })} · ${slot.channel?.name ?? ""} · ${
                        slot.campaign ? `кампания «${slot.campaign.name}»` : "без кампании"
                      }`}
                    >
                      <span className="text-fog/70">
                        {slot.scheduledAt.toLocaleTimeString("ru-RU", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>{" "}
                      {slot.channel?.name ?? "—"}
                      {slot.campaign ? ` · ${slot.campaign.name}` : ""}
                    </div>
                  ))}
                  {daySlots.length > 3 && (
                    <div className="text-[9px] text-fog/60">ещё {daySlots.length - 3}</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      <Section
        title="Список ближайших мест"
        description="Полный список с материалом, кампанией и статусом."
      >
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
              {slots.slice(0, 50).map((slot) => (
                <tr key={slot.id}>
                  <td className="text-fog-2">{slot.scheduledAt.toLocaleString("ru-RU")}</td>
                  <td className="text-[11px] text-fog">{slot.channel?.name ?? "—"}</td>
                  <td className="text-[11px] text-fog">{slot.article?.title ?? "не создан"}</td>
                  <td className="text-[11px] text-fog">
                    {slot.campaign ? slot.campaign.name : slot.campaignExcluded ? "исключён" : "—"}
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
    </main>
  );
}
