import { prisma } from "@/lib/db";
import { getDefaultProjectOrNull } from "@/lib/project";
import { PageHeader, Section, EmptyState, StatCard } from "@/components/ui";
import { PLAN_HORIZON_LABELS } from "@/lib/content-plan";
import { saveStrategyAction } from "@/actions/content-plan";
import { ActionForm } from "@/components/action-form";
import { LinkButton } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Контент-стратегия" };

const AUTOMATION_LEVELS: { value: string; label: string; hint: string }[] = [
  {
    value: "RECOMMENDATIONS_ONLY",
    label: "Только рекомендации",
    hint: "Система предлагает, вы подтверждаете каждый шаг.",
  },
  {
    value: "DRAFT_PREPARATION",
    label: "Подготовка черновиков",
    hint: "Система может создавать черновики утверждённых тем, публикация — только с подтверждением.",
  },
  {
    value: "AUTO_PRODUCTION",
    label: "Автоматическое производство",
    hint: "Система готовит материалы по плану, публикация требует отдельного разрешения.",
  },
];

export default async function StrategyPage() {
  const project = await getDefaultProjectOrNull();
  if (!project) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8">
        <PageHeader eyebrow="Планирование" title="Контент-стратегия" />
        <EmptyState
          title="Проектов пока нет"
          description="Создайте первый проект, чтобы настроить стратегию."
          action={<LinkButton href="/setup" variant="primary">Создать проект</LinkButton>}
        />
      </main>
    );
  }

  const [strategy, channels, plansCount, campaignsCount] = await Promise.all([
    prisma.contentStrategy.findUnique({ where: { projectId: project.id } }),
    prisma.channel.findMany({
      where: { projectId: project.id },
      orderBy: { priority: "asc" },
      select: { id: true, name: true },
    }),
    prisma.contentPlan.count({ where: { projectId: project.id } }),
    prisma.campaign.count({ where: { projectId: project.id } }),
  ]);

  const rubrics: string[] = strategy ? JSON.parse(strategy.rubricsJson) : [];
  const frequency: Record<string, number> = strategy
    ? JSON.parse(strategy.channelFrequencyJson)
    : {};

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <PageHeader
        eyebrow="Планирование"
        title="Контент-стратегия"
        description="Цели, рубрики, частота по каналам и уровень автоматизации. Стратегия задаёт основу контент-плана."
        actions={
          <>
            <LinkButton href="/planning/plan">Контент-план</LinkButton>
            <LinkButton href="/planning/campaigns">Кампании</LinkButton>
          </>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatCard label="Планы" value={plansCount} hint="Созданных контент-планов" />
        <StatCard label="Кампании" value={campaignsCount} hint="Всех статусов" accent="amber" />
        <StatCard
          label="Каналы"
          value={channels.length}
          hint="Подключённых площадок"
          accent="cyan"
        />
      </div>

      <Section
        title="Настройки стратегии"
        description="Личный блог может обходиться без коммерческой частоты — задайте только то, что реально нужно."
      >
        <ActionForm action={saveStrategyAction} submitLabel="Сохранить стратегию">
          <input type="hidden" name="expectedVersion" value={strategy?.version ?? 0} />

          <div className="grid gap-3">
            <label className="block">
              <span className="mb-1 block text-xs text-fog">Главная цель</span>
              <input
                name="goal"
                defaultValue={strategy?.goal ?? ""}
                placeholder="Например: подписки и обсуждения"
                className="input"
                maxLength={300}
              />
              <span className="mt-1 block text-[10px] text-fog/70">
                Для личного блога: охваты, подписки, обсуждения, репутация. Для бизнеса: заявки, записи, продажи.
              </span>
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs text-fog">Горизонт планирования</span>
                <select name="planningHorizon" defaultValue={strategy?.planningHorizon ?? "month"} className="input">
                  {Object.entries(PLAN_HORIZON_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-fog">Недель в произвольном периоде</span>
                <input
                  name="planningHorizonWeeks"
                  type="number"
                  min={1}
                  max={52}
                  defaultValue={strategy?.planningHorizonWeeks ?? 4}
                  className="input"
                />
              </label>
            </div>

            <label className="block">
              <span className="mb-1 block text-xs text-fog">Рубрики (каждая с новой строки)</span>
              <textarea
                name="rubrics"
                rows={4}
                defaultValue={rubrics.join("\n")}
                placeholder={"инструкции\nсравнения\nистории"}
                className="input font-mono text-xs"
              />
              <span className="mt-1 block text-[10px] text-fog/70">
                Рубрики помогают чередовать материалы и не допускать однотипных соседей.
              </span>
            </label>

            <fieldset className="rounded-lg border border-line-soft p-3">
              <legend className="px-1 text-xs text-fog">Частота по каналам (материалов в неделю)</legend>
              {channels.length === 0 ? (
                <p className="text-xs text-fog">Каналы не настроены. Добавьте их на странице проекта.</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {channels.map((channel) => (
                    <label key={channel.id} className="flex items-center justify-between gap-2 rounded border border-line-soft px-2.5 py-1.5">
                      <span className="min-w-0 truncate text-xs text-paper">{channel.name}</span>
                      <input
                        name={`freq_${channel.id}`}
                        type="number"
                        min={0}
                        max={14}
                        defaultValue={frequency[channel.id] ?? 1}
                        className="input w-16 text-center"
                        aria-label={`Материалов в неделю: ${channel.name}`}
                      />
                    </label>
                  ))}
                </div>
              )}
            </fieldset>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs text-fog">Материалы без привязки к дате, %</span>
                <input
                  name="evergreenRatio"
                  type="number"
                  min={0}
                  max={100}
                  defaultValue={strategy?.evergreenRatio ?? 50}
                  className="input"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-fog">Максимум акционных, %</span>
                <input
                  name="promotionalMaxShare"
                  type="number"
                  min={0}
                  max={100}
                  defaultValue={strategy?.promotionalMaxShare ?? 20}
                  className="input"
                />
                <span className="mt-1 block text-[10px] text-fog/70">
                  Защита от «слишком частых продаж» в плане.
                </span>
              </label>
            </div>

            <fieldset className="rounded-lg border border-line-soft p-3">
              <legend className="px-1 text-xs text-fog">Уровень автоматизации</legend>
              <div className="grid gap-2">
                {AUTOMATION_LEVELS.map((level) => (
                  <label key={level.value} className="flex items-start gap-2 rounded border border-line-soft px-2.5 py-2">
                    <input
                      type="radio"
                      name="automationLevel"
                      value={level.value}
                      defaultChecked={(strategy?.automationLevel ?? "RECOMMENDATIONS_ONLY") === level.value}
                      className="mt-0.5"
                    />
                    <span className="min-w-0">
                      <span className="block text-xs font-medium text-paper">{level.label}</span>
                      <span className="block text-[10px] leading-snug text-fog">{level.hint}</span>
                    </span>
                  </label>
                ))}
                <div className="rounded border border-line-soft bg-white/[0.02] px-2.5 py-2 text-[10px] text-fog/80">
                  Автопубликация: будет добавлена на этапе публикационных интеграций. Сейчас не реализована.
                </div>
              </div>
            </fieldset>
          </div>
        </ActionForm>
      </Section>
    </main>
  );
}
