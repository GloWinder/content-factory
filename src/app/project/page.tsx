import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDate } from "@/lib/format";
import { BRAND_FIELD_KEYS, channelTypeLabel, missingFields } from "@/lib/brand-profile";
import { updateProjectAction } from "@/actions/project";
import { ENVIRONMENTS, ENVIRONMENT_META } from "@/lib/environments";
import { ActionForm } from "@/components/action-form";
import { KeyValue, PageHeader, Section, StatCard } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = { title: "Проект" };

export default async function ProjectPage() {
  const project = await getDefaultProject();
  const [audiences, products, competitors, counts, brandProfile, channels] = await Promise.all([
    prisma.audience.findMany({ where: { projectId: project.id }, orderBy: { createdAt: "asc" } }),
    prisma.product.findMany({ where: { projectId: project.id }, orderBy: { createdAt: "asc" } }),
    prisma.competitor.findMany({ where: { projectId: project.id }, orderBy: { createdAt: "asc" } }),
    Promise.all([
      prisma.researchRun.count({ where: { projectId: project.id } }),
      prisma.direction.count({ where: { projectId: project.id } }),
      prisma.topic.count({ where: { projectId: project.id } }),
      prisma.article.count({ where: { projectId: project.id } }),
    ]),
    prisma.brandProfile.findUnique({ where: { projectId: project.id } }),
    prisma.channel.findMany({ where: { projectId: project.id }, orderBy: { createdAt: "asc" } }),
  ]);

  const [runs, directions, topics, articles] = counts;

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Проект"
        title={project.name}
        description={project.description ?? "Описание проекта пока не заполнено."}
        actions={
          <>
            <Link href="/brand" className="btn">
              База знаний
            </Link>
            <Link href="/setup" className="btn btn-primary">
              Мастер настройки
            </Link>
          </>
        }
      />

      {(() => {
        const profileData = {
          ...(brandProfile ?? {}),
          siteUrl: brandProfile?.siteUrl ?? project.siteUrl ?? null,
        };
        const missing = missingFields(profileData);
        const filled = BRAND_FIELD_KEYS.length - missing.length;
        return (
          <div className="mb-5 rounded-xl border border-line bg-panel/50 p-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="text-[11px] font-medium text-fog-2">
                База знаний: {filled} из {BRAND_FIELD_KEYS.length}
              </div>
              <div className="h-1.5 min-w-[120px] flex-1 overflow-hidden rounded-full bg-white/5">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-lime/60 to-lime"
                  style={{ width: `${Math.round((filled / BRAND_FIELD_KEYS.length) * 100)}%` }}
                />
              </div>
              {missing.length > 0 ? (
                <span className="chip !text-[9px] !border-amber/25 !bg-amber/10 !text-amber">
                  TODO: {missing.length}
                </span>
              ) : (
                <span className="chip !text-[9px] !border-lime/25 !bg-lime/10 !text-lime">
                  заполнено
                </span>
              )}
              <Link href="/brand" className="text-[11px] text-lime hover:underline">
                Открыть →
              </Link>
            </div>
          </div>
        );
      })()}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Исследования" value={runs} hint="Wordstat и контент-гэпы" />
        <StatCard label="Направления" value={directions} hint="Тематические кластеры" accent="cyan" />
        <StatCard label="Темы" value={topics} hint="Очередь тем статей" accent="violet" />
        <StatCard label="Статьи" value={articles} hint="Все статусы" accent="amber" />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Section
          title="Карточка проекта"
          description="Используется в промптах, брифах и SEO-метаданных"
          className="xl:col-span-2"
        >
          <ActionForm action={updateProjectAction} submitLabel="Сохранить проект">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="label" htmlFor="name">
                  Название
                </label>
                <input id="name" name="name" defaultValue={project.name} className="field" required />
              </div>
              <div className="sm:col-span-2">
                <label className="label" htmlFor="mission">
                  Миссия
                </label>
                <textarea
                  id="mission"
                  name="mission"
                  defaultValue={project.mission ?? ""}
                  className="field min-h-20"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label" htmlFor="description">
                  Описание
                </label>
                <textarea
                  id="description"
                  name="description"
                  defaultValue={project.description ?? ""}
                  className="field min-h-24"
                />
              </div>
              <div>
                <label className="label" htmlFor="siteUrl">
                  Сайт
                </label>
                <input
                  id="siteUrl"
                  name="siteUrl"
                  defaultValue={project.siteUrl ?? ""}
                  className="field"
                />
              </div>
              <div>
                <label className="label" htmlFor="defaultLocale">
                  Локаль
                </label>
                <input
                  id="defaultLocale"
                  name="defaultLocale"
                  defaultValue={project.defaultLocale}
                  className="field"
                />
              </div>
              <div>
                <label className="label" htmlFor="environment">
                  Environment
                </label>
                <select
                  id="environment"
                  name="environment"
                  className="field"
                  defaultValue={project.environment}
                >
                  {ENVIRONMENTS.map((environment) => (
                    <option key={environment} value={environment}>
                      {environment} — {ENVIRONMENT_META[environment].description}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </ActionForm>
        </Section>

        <Section title="Паспорт" description="Служебные данные">
          <KeyValue label="Slug">{project.slug}</KeyValue>
          <KeyValue label="Создан">{formatDate(project.createdAt)}</KeyValue>
          <KeyValue label="Обновлён">{formatDate(project.updatedAt, true)}</KeyValue>
          <KeyValue label="Аудитории">{audiences.length}</KeyValue>
          <KeyValue label="Продукты">{products.length}</KeyValue>
          <KeyValue label="Конкуренты">{competitors.length}</KeyValue>
          <KeyValue label="Публикация">только draft</KeyValue>
          <KeyValue label="Секреты">в env, не в БД</KeyValue>
        </Section>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Section title="Аудитории" description="Для кого производим контент">
          <div className="space-y-2">
            {audiences.map((audience) => (
              <div key={audience.id} className="rounded-lg border border-line-soft bg-ink/30 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-sm font-medium text-paper">{audience.name}</div>
                  <span className="chip !text-[9px]">{audience.segment ?? "сегмент не задан"}</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-fog">
                  {audience.description ?? "Описание не заполнено."}
                </p>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Продукты" description="Что продвигаем через контент">
          <div className="space-y-2">
            {products.map((product) => (
              <div key={product.id} className="rounded-lg border border-line-soft bg-ink/30 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-sm font-medium text-paper">{product.name}</div>
                  <span className="chip !text-[9px]">{product.status}</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-fog">
                  {product.description ?? "Описание не заполнено."}
                </p>
                {product.valueProp && (
                  <p className="mt-1 text-[10px] text-lime/80">{product.valueProp}</p>
                )}
              </div>
            ))}
          </div>
        </Section>
      </div>

      <div className="mt-5">
        <Section
          title="Каналы публикации"
          description="Сайты, блоги и группы, куда выходят статьи"
          action={
            <Link href="/brand" className="text-[11px] text-lime hover:underline">
              Управлять каналами →
            </Link>
          }
        >
          {channels.length === 0 ? (
            <p className="text-[11px] text-fog">
              Каналы не заданы. Добавьте их в базе знаний, чтобы привязывать темы и статьи.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {channels.map((channel) => (
                <div
                  key={channel.id}
                  className="rounded-lg border border-line-soft bg-ink/30 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[12px] font-medium text-paper">{channel.name}</span>
                    <span className="chip !text-[9px]">{channelTypeLabel(channel.type)}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-2 font-mono text-[9px] text-fog/60">
                    <span>{channel.status}</span>
                    <span>·</span>
                    <span>P{channel.priority}</span>
                    {channel.audience && (
                      <>
                        <span>·</span>
                        <span>{channel.audience}</span>
                      </>
                    )}
                  </div>
                  {channel.url && (
                    <div className="mt-1 truncate font-mono text-[9px] text-cyan/80">
                      {channel.url}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Section>
      </div>

      <div className="mt-5">
        <Section title="Конкуренты" description="Наблюдения и контентные пробелы">
          <div className="grid gap-3 md:grid-cols-3">
            {competitors.map((competitor) => (
              <div key={competitor.id} className="rounded-lg border border-line-soft bg-ink/30 p-3">
                <div className="text-sm font-medium text-paper">{competitor.name}</div>
                <p className="mt-1 text-[11px] leading-relaxed text-fog">
                  {competitor.description ?? "Описание не заполнено."}
                </p>
                <div className="mt-2 space-y-1 text-[10px]">
                  <p className="text-lime/80">+ {competitor.strengths ?? "—"}</p>
                  <p className="text-rose/80">− {competitor.weaknesses ?? "—"}</p>
                </div>
                {competitor.url && (
                  <div className="mt-2 truncate font-mono text-[9px] text-fog/50">{competitor.url}</div>
                )}
              </div>
            ))}
          </div>
        </Section>
      </div>
    </div>
  );
}
