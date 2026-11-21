import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { getMarketOverview } from "@/lib/market";
import { formatNumber, truncate } from "@/lib/format";
import {
  EmptyState,
  PageHeader,
  Priority,
  Section,
  StatCard,
  StatusBadge,
} from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Рынок" };

export default async function MarketPage() {
  const project = await getDefaultProject();
  const [market, competitorCount, gapCount] = await Promise.all([
    getMarketOverview(project.id),
    prisma.competitor.count({ where: { projectId: project.id } }),
    prisma.contentGap.count({ where: { projectId: project.id } }),
  ]);

  const topKeywords = market.topKeywords.slice(0, 25);
  const hasResearch = market.runs.length > 0;

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Исследование рынка"
        title="Топовые темы, боли и конкуренты"
        description="Сводка по активному проекту: что ищет аудитория, какие боли подтверждены, как конкуренты их решают и что можно улучшить. Данные берутся из исследований и ручных записей — ничего не додумывается."
        actions={
          <>
            <Link href="/research" className="btn btn-primary">
              Исследования
            </Link>
            <Link href="/brand" className="btn">
              База знаний
            </Link>
          </>
        }
      />

      {!hasResearch && (
        <div className="mb-5 rounded-xl border border-amber/20 bg-amber/[0.06] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber">
            TODO: данных исследования пока нет
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-fog-2">
            Создайте исследование, соберите Wordstat через браузерный skill и импортируйте
            нормализованные строки. Пустые разделы останутся помечены как TODO.
          </p>
        </div>
      )}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Ключевые фразы" value={formatNumber(market.topKeywords.length)} hint="Топ по частоте" />
        <StatCard label="Кластеры" value={market.clusters.length} accent="cyan" hint="Группы запросов" />
        <StatCard label="Боли" value={market.pains.length} accent="rose" hint="Подтверждённые проблемы" />
        <StatCard label="Конкуренты" value={competitorCount} accent="violet" hint="С решениями болей" />
        <StatCard label="Улучшения" value={gapCount} accent="amber" hint="Контент-гэпы" />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Section
            title="Топовые темы и запросы"
            description="Ключевые фразы по частоте. Источник — Wordstat через браузерный skill."
          >
            {topKeywords.length === 0 ? (
              <EmptyState
                title="Ключевых фраз нет"
                description="Импортируйте данные исследования через API или добавьте seed-запросы."
                action={
                  <Link href="/research" className="btn btn-primary !text-[11px]">
                    Открыть исследования
                  </Link>
                }
              />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Фраза</th>
                      <th>Частота</th>
                      <th>Кластер</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topKeywords.map((keyword, index) => (
                      <tr key={`${keyword.phrase}-${index}`}>
                        <td className="font-mono text-[10px] text-fog/50">
                          {String(index + 1).padStart(2, "0")}
                        </td>
                        <td className="text-fog-2">{keyword.phrase}</td>
                        <td className="font-mono text-[11px] text-lime">
                          {formatNumber(keyword.frequency)}
                        </td>
                        <td className="text-[11px] text-fog">{keyword.cluster ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <Section title="Кластеры запросов" description="Темы, сгруппированные по смыслу">
            {market.clusters.length === 0 ? (
              <p className="text-[11px] text-fog">Кластеры появятся после импорта с полем cluster.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {market.clusters.map((cluster) => (
                  <span key={cluster.name} className="chip !text-[10px]">
                    {cluster.name}
                    <span className="font-mono text-[9px] text-fog/60">
                      {cluster.keywords} · {formatNumber(cluster.frequency)}
                    </span>
                  </span>
                ))}
              </div>
            )}
          </Section>

          <Section title="Боли аудитории" description="Проблемы, которые подтверждены исследованием">
            {market.pains.length === 0 ? (
              <p className="text-[11px] text-fog">Боли не зафиксированы.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {market.pains.map((pain) => (
                  <div
                    key={pain.title}
                    className="rounded-lg border border-line-soft bg-ink/30 p-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[11px] text-fog-2">{pain.title}</span>
                      <span className="shrink-0 font-mono text-[9px] text-rose">
                        S{pain.severity}
                      </span>
                    </div>
                    {pain.description && (
                      <p className="mt-1 text-[10px] leading-relaxed text-fog">
                        {truncate(pain.description, 180)}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="Потребности аудитории" description="Какой результат нужен клиентам">
            {market.needs.length === 0 ? (
              <p className="text-[11px] text-fog">Потребности не зафиксированы.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {market.needs.map((need) => (
                  <span key={need.title} className="chip !text-[10px]">
                    {need.title}
                    <span className="font-mono text-[9px] text-fog/60">P{need.priority}</span>
                  </span>
                ))}
              </div>
            )}
          </Section>
        </div>

        <div className="space-y-5">
          <Section title="Запуски исследований" description="Последние исследования проекта">
            {market.runs.length === 0 ? (
              <p className="text-[11px] text-fog">Исследований нет.</p>
            ) : (
              <div className="space-y-2">
                {market.runs.map((run) => (
                  <div
                    key={run.name}
                    className="rounded-lg border border-line-soft bg-ink/30 p-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[11px] leading-snug text-fog-2">{run.name}</span>
                      <StatusBadge status={run.status} kind="research" />
                    </div>
                    <div className="mt-1 flex gap-2 font-mono text-[9px] text-fog/50">
                      <span>{run.region}</span>
                      <span>·</span>
                      <span>{run.keywords} фраз</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="Что можно улучшить" description="Контент-гэпы и возможности">
            {market.improvements.length === 0 ? (
              <p className="text-[11px] text-fog">
                Контент-гэпы не зафиксированы. Добавьте их после анализа конкурентов.
              </p>
            ) : (
              <div className="space-y-2">
                {market.improvements.map((gap) => (
                  <div
                    key={gap.title}
                    className="rounded-lg border border-line-soft bg-ink/30 p-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[11px] leading-snug text-fog-2">{gap.title}</span>
                      <Priority value={gap.priority} />
                    </div>
                    <p className="mt-1 text-[10px] leading-relaxed text-lime/80">
                      {gap.opportunity ?? "TODO: возможность не описана."}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="Как конкуренты решают боли" description="Решения и слабые места">
            {market.competitors.length === 0 ? (
              <p className="text-[11px] text-fog">
                Конкуренты не зафиксированы. Добавьте их в мастере или исследовании.
              </p>
            ) : (
              <div className="space-y-3">
                {market.competitors.map((competitor) => (
                  <div
                    key={competitor.name}
                    className="rounded-lg border border-line-soft bg-ink/30 p-3"
                  >
                    <div className="text-[12px] font-medium text-paper">{competitor.name}</div>
                    <div className="mt-1.5 space-y-1 text-[10px] leading-relaxed">
                      <p className="text-lime/80">+ {competitor.strengths ?? "TODO"}</p>
                      <p className="text-rose/80">− {competitor.weaknesses ?? "TODO"}</p>
                    </div>
                    <div className="mt-2">
                      <div className="mb-1 text-[9px] uppercase tracking-wider text-fog/60">
                        Решения болей
                      </div>
                      {competitor.solutions.length === 0 ? (
                        <p className="text-[10px] text-fog">TODO: решения не зафиксированы.</p>
                      ) : (
                        <ul className="space-y-0.5 text-[10px] text-fog-2">
                          {competitor.solutions.map((solution) => (
                            <li key={solution}>• {solution}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}
