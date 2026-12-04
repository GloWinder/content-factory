import { prisma } from "@/lib/db";
import { getDefaultProjectOrNull } from "@/lib/project";
import { PageHeader, Section, EmptyState, StatusBadge, LinkButton } from "@/components/ui";
import { PLAN_HORIZON_LABELS, SLOT_STATUS_LABELS, type PlanHorizon, type SlotStatus } from "@/lib/content-plan";
import { generateContentPlanAction, approveContentPlanAction } from "@/actions/content-plan";
import { ActionForm } from "@/components/action-form";
import { formatDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Контент-план" };

export default async function PlanPage() {
  const project = await getDefaultProjectOrNull();
  if (!project) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8">
        <PageHeader eyebrow="Планирование" title="Контент-план" />
        <EmptyState
          title="Проектов пока нет"
          description="Создайте первый проект, чтобы построить план."
          action={<LinkButton href="/setup" variant="primary">Создать проект</LinkButton>}
        />
      </main>
    );
  }

  const plans = await prisma.contentPlan.findMany({
    where: { projectId: project.id },
    orderBy: { periodStart: "desc" },
    take: 10,
    include: { _count: { select: { slots: true } } },
  });

  const latestPlan = plans[0];
  const slots = latestPlan
    ? await prisma.contentPlanSlot.findMany({
        where: { planId: latestPlan.id },
        orderBy: { scheduledAt: "asc" },
        include: { channel: { select: { name: true } }, campaign: { select: { name: true } } },
        take: 100,
      })
    : [];

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <PageHeader
        eyebrow="Планирование"
        title="Контент-план"
        description="План материалов на период: места, каналы, рубрики и связь с кампаниями."
        actions={
          <>
            <LinkButton href="/planning">Стратегия</LinkButton>
            <LinkButton href="/planning/calendar">Календарь</LinkButton>
            <LinkButton href="/planning/queue">Очередь</LinkButton>
          </>
        }
      />

      <Section
        title="Создать план"
        description="Система предложит места на основе стратегии и исследования. Если исследования нет, план честно помечается как неподтверждённый."
      >
        <ActionForm action={generateContentPlanAction} submitLabel="Создать план" resetOnSuccess>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs text-fog">Горизонт</span>
              <select name="horizon" defaultValue="month" className="input">
                {Object.entries(PLAN_HORIZON_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-fog">Дата начала периода</span>
              <input name="periodStart" type="date" required className="input" />
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-xs text-fog">Ключ операции</span>
              <input
                name="operationKey"
                required
                minLength={3}
                placeholder="например: декабрь-промо-блог"
                className="input font-mono text-xs"
                maxLength={120}
              />
              <span className="mt-1 block text-[10px] text-fog/70">
                Осмысленный ключ — идентичность операции. Одинаковый ключ не создаст дубликат: повторный запуск безопасен.
              </span>
            </label>
          </div>
        </ActionForm>
      </Section>

      {plans.length === 0 ? (
        <Section title="Планы">
          <EmptyState
            title="Контент-план ещё не создан"
            description="Система может предложить план на основе аудитории, исследования, каналов и ваших целей."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <LinkButton href="/planning" variant="primary">Настроить стратегию</LinkButton>
              </div>
            }
          />
        </Section>
      ) : (
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-2">
            {plans.map((plan) => (
              <div key={plan.id} className="panel p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-paper">{plan.name}</div>
                    <div className="mt-1 text-[11px] text-fog">
                      {PLAN_HORIZON_LABELS[plan.horizon as PlanHorizon] ?? plan.horizon} · {plan._count.slots} мест
                    </div>
                  </div>
                  <StatusBadge status={plan.status} />
                </div>
              </div>
            ))}
          </div>

          {latestPlan && latestPlan.status === "DRAFT" && (
            <Section
              title="Утвердить план"
              description="Если план опирается на неподтверждённое исследование, утверждение потребует явной причины принятия риска — она фиксируется в журнале аудита."
            >
              <ActionForm action={approveContentPlanAction} submitLabel="Утвердить план">
                <input type="hidden" name="planId" value={latestPlan.id} />
                <label className="block">
                  <span className="mb-1 block text-xs text-fog">Причина принятия риска (если нет исследования)</span>
                  <textarea
                    name="riskReason"
                    rows={2}
                    className="input"
                    placeholder="Например: план основан на прошлом утверждённом исследовании той же аудитории"
                    maxLength={500}
                  />
                  <span className="mt-1 block text-[10px] text-fog/70">
                    Обязательна, если хотя бы одно место плана не подтверждено исследованием.
                  </span>
                </label>
              </ActionForm>
            </Section>
          )}

          {latestPlan && (
            <Section
              title={`Места плана: ${latestPlan.name}`}
              description="Каждое место показывает дату, канал, рубрику и статус. Кампания подключается к месту, но исходный материал не меняется."
            >
              {slots.length === 0 ? (
                <EmptyState title="В плане нет мест" description="Проверьте каналы и частоту в стратегии." />
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Дата и время</th>
                        <th>Канал</th>
                        <th>Рубрика</th>
                        <th>Кампания</th>
                        <th>Статус</th>
                      </tr>
                    </thead>
                    <tbody>
                      {slots.map((slot) => (
                        <tr key={slot.id}>
                          <td className="text-fog-2">{formatDateTime(slot.scheduledAt)}</td>
                          <td className="text-[11px] text-fog">{slot.channel?.name ?? "—"}</td>
                          <td className="text-[11px] text-fog">{slot.rubric ?? "—"}</td>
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
              )}
            </Section>
          )}
        </>
      )}
    </main>
  );
}
