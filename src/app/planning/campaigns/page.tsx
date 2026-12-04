import { prisma } from "@/lib/db";
import { getDefaultProjectOrNull } from "@/lib/project";
import { PageHeader, Section, EmptyState, StatusBadge, LinkButton, KeyValue } from "@/components/ui";
import {
  CAMPAIGN_TYPES,
  CAMPAIGN_TYPE_LABELS,
  CAMPAIGN_STATUS_LABELS,
  RECURRENCE_MODES,
  RECURRENCE_MODE_LABELS,
  AFTER_END_ACTIONS,
  AFTER_END_ACTION_LABELS,
  isCampaignActive,
  afterEndBehavior,
  toCampaignDomain,
  type CampaignType,
  type CampaignStatus,
  type RecurrenceMode,
  type AfterEndAction,
} from "@/lib/campaign";
import { createCampaignAction, transitionCampaignAction } from "@/actions/campaigns";
import { ActionForm, ActionButton } from "@/components/action-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Кампании" };

export default async function CampaignsPage() {
  const project = await getDefaultProjectOrNull();
  if (!project) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8">
        <PageHeader eyebrow="Планирование" title="Кампании" />
        <EmptyState
          title="Проектов пока нет"
          description="Создайте первый проект, чтобы настроить кампании."
          action={<LinkButton href="/setup" variant="primary">Создать проект</LinkButton>}
        />
      </main>
    );
  }

  const [campaigns, channels] = await Promise.all([
    prisma.campaign.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { slots: true, variants: true } } },
    }),
    prisma.channel.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const now = new Date();

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <PageHeader
        eyebrow="Планирование"
        title="Кампании"
        description="Временные акционные материалы и мягкие упоминания. Кампания не изменяет исходные материалы: создаются отдельные варианты."
        actions={
          <>
            <LinkButton href="/planning">Стратегия</LinkButton>
            <LinkButton href="/planning/plan">Контент-план</LinkButton>
            <LinkButton href="/planning/queue">Очередь</LinkButton>
          </>
        }
      />

      <Section
        title="Создать кампанию"
        description="Кампания действует ограниченный период. После окончания новые вставки не создаются."
      >
        <ActionForm action={createCampaignAction} submitLabel="Создать кампанию" resetOnSuccess>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-xs text-fog">Название</span>
              <input name="name" required maxLength={120} className="input" placeholder="Новогодняя запись" />
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-xs text-fog">Описание</span>
              <textarea name="description" rows={2} maxLength={2000} className="input" placeholder="Что продвигаем и в какие сроки" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-fog">Тип</span>
              <select name="campaignType" defaultValue="PROMOTION" className="input">
                {CAMPAIGN_TYPES.map((type) => (
                  <option key={type} value={type}>{CAMPAIGN_TYPE_LABELS[type]}</option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs text-fog">Начало</span>
                <input name="startAt" type="date" required className="input" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-fog">Окончание</span>
                <input name="endAt" type="date" required className="input" />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block text-xs text-fog">Предложение</span>
              <input name="offerText" maxLength={500} className="input" placeholder="Запись на новогодние даты открыта" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-fog">Призыв к действию</span>
              <input name="callToAction" maxLength={200} className="input" placeholder="Запишитесь заранее" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-fog">Промокод (необязательно)</span>
              <input name="promoCode" maxLength={60} className="input" placeholder="НОВОГОДНИЕ2027" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-fog">Правило повторения</span>
              <select name="recurrenceMode" defaultValue="MIXED" className="input">
                {RECURRENCE_MODES.map((mode) => (
                  <option key={mode} value={mode}>{RECURRENCE_MODE_LABELS[mode]}</option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="mb-1 block text-xs text-fog">Каждый N-й</span>
                <input name="everyNMaterials" type="number" min={2} max={50} defaultValue={3} className="input" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-fog">Акц. в неделю</span>
                <input name="standalonePerWeek" type="number" min={0} max={20} defaultValue={1} className="input" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-fog">Макс. упоминаний</span>
                <input name="maxMentions" type="number" min={1} max={1000} className="input" placeholder="без лимита" />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block text-xs text-fog">После окончания</span>
              <select name="afterEndAction" defaultValue="STOP_INSERTIONS" className="input">
                {AFTER_END_ACTIONS.map((action) => (
                  <option key={action} value={action}>{AFTER_END_ACTION_LABELS[action]}</option>
                ))}
              </select>
            </label>
            <fieldset className="rounded-lg border border-line-soft p-3">
              <legend className="px-1 text-xs text-fog">Каналы (пусто = все)</legend>
              {channels.length === 0 ? (
                <p className="text-xs text-fog">Каналы не настроены — кампания будет действовать во всех каналах проекта.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {channels.map((channel) => (
                    <label key={channel.id} className="flex items-center gap-1.5 rounded border border-line-soft px-2 py-1 text-xs text-paper">
                      <input type="checkbox" name="channelIds" value={channel.id} />
                      {channel.name}
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-xs text-fog">Запрещённые формулировки (каждая с новой строки)</span>
              <textarea
                name="forbiddenClaims"
                rows={2}
                className="input font-mono text-xs"
                defaultValue={"гарантия результата\nгарантируем результат"}
              />
              <span className="mt-1 block text-[10px] text-fog/70">
                По умолчанию запрещены гарантии результата. Кампания не вставляет их в материалы.
              </span>
            </label>
          </div>
        </ActionForm>
      </Section>

      {campaigns.length === 0 ? (
        <Section title="Список кампаний">
          <EmptyState
            title="Кампаний пока нет"
            description="Создайте первую кампанию — например, сезонную акцию с ограниченным сроком."
          />
        </Section>
      ) : (
        campaigns.map((campaign) => {
          const domain = toCampaignDomain(campaign);
          const active = isCampaignActive(domain, now);
          const afterEnd = afterEndBehavior(domain, now);
          return (
            <Section
              key={campaign.id}
              title={campaign.name}
              description={campaign.description ?? undefined}
              action={
                <StatusBadge
                  status={CAMPAIGN_STATUS_LABELS[campaign.status as CampaignStatus] ?? campaign.status}
                />
              }
            >
              <KeyValue label="Тип">
                {CAMPAIGN_TYPE_LABELS[campaign.campaignType as CampaignType] ?? campaign.campaignType}
              </KeyValue>
              <KeyValue label="Период">
                {domain.startAt.toLocaleDateString("ru-RU")} — {domain.endAt.toLocaleDateString("ru-RU")}
              </KeyValue>
              <KeyValue label="Правило">
                {RECURRENCE_MODE_LABELS[campaign.recurrenceMode as RecurrenceMode] ?? campaign.recurrenceMode}
              </KeyValue>
              {campaign.everyNMaterials ? (
                <KeyValue label="Каждый N-й">каждый {campaign.everyNMaterials}-й материал</KeyValue>
              ) : null}
              {campaign.standalonePerWeek ? (
                <KeyValue label="Акционных в неделю">{String(campaign.standalonePerWeek)}</KeyValue>
              ) : null}
              <KeyValue label="После окончания">
                {AFTER_END_ACTION_LABELS[campaign.afterEndAction as AfterEndAction] ?? campaign.afterEndAction}
              </KeyValue>
              <KeyValue label="Вариантов материалов">{String(campaign._count.variants)}</KeyValue>
              <p className={`mt-3 rounded-lg border px-3 py-2 text-[11px] ${
                active
                  ? "border-lime/25 bg-lime/10 text-lime"
                  : "border-amber/25 bg-amber/10 text-amber"
              }`}>
                {afterEnd.description}
                {!active && now < domain.startAt && " До начала кампания не применяется."}
              </p>
              {campaign.status !== "FINISHED" && campaign.status !== "CANCELED" && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <ActionButton
                    action={transitionCampaignAction}
                    fields={{ campaignId: campaign.id, status: campaign.status === "ACTIVE" ? "PAUSED" : "ACTIVE" }}
                    label={campaign.status === "ACTIVE" ? "Приостановить" : "Запустить"}
                  />
                  <ActionButton
                    action={transitionCampaignAction}
                    fields={{ campaignId: campaign.id, status: "FINISHED" }}
                    label="Завершить"
                  />
                </div>
              )}
            </Section>
          );
        })
      )}
    </main>
  );
}
