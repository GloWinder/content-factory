import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import {
  BRAND_STEPS,
  channelTypeLabel,
  missingFields,
  type BrandFieldKey,
} from "@/lib/brand-profile";
import {
  createChannelAction,
  deleteChannelAction,
  importBrandKnowledgeAction,
  restoreBrandVersionAction,
  saveBrandProfileAction,
  updateChannelAction,
} from "@/actions/brand";
import { ActionButton, ActionForm } from "@/components/action-form";
import {
  EmptyState,
  KeyValue,
  PageHeader,
  Section,
  StatCard,
  StatusBadge,
} from "@/components/ui";
import { formatDateTime, formatRelative } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Бренд" };

const CHANNEL_TYPES = [
  ["site", "Сайт"],
  ["blog", "Блог"],
  ["social_group", "Группа в соцсети"],
  ["telegram", "Telegram"],
  ["vk", "ВКонтакте"],
  ["dzen", "Дзен"],
  ["youtube", "YouTube"],
  ["other", "Другое"],
] as const;

export default async function BrandPage({
  searchParams,
}: {
  searchParams: Promise<{ imported?: string }>;
}) {
  const { imported } = await searchParams;
  const project = await getDefaultProject();
  const [profile, channels, versions] = await Promise.all([
    prisma.brandProfile.findUnique({ where: { projectId: project.id } }),
    prisma.channel.findMany({ where: { projectId: project.id }, orderBy: { createdAt: "asc" } }),
    prisma.brandVersion.findMany({
      where: { projectId: project.id },
      orderBy: { version: "desc" },
      take: 20,
    }),
  ]);

  const profileData = {
    ...(profile ?? {}),
    siteUrl: profile?.siteUrl ?? project.siteUrl ?? null,
  };
  const missing = missingFields(profileData);
  const percent = Math.round(
    ((BRAND_STEPS.length - 1 - missing.length) / (BRAND_STEPS.length - 1)) * 100,
  );

  const editSteps = BRAND_STEPS.filter(
    (step) => step.field !== "projectName" && step.field !== "siteUrl",
  );

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="База знаний"
        title={`Бренд: ${project.name}`}
        description="Ответы мастера хранятся в SQLite и в Markdown-файлах каталога brand/. Здесь можно редактировать сведения, управлять каналами публикации, импортировать и экспортировать базу знаний, смотреть историю и восстанавливать версии."
        actions={
          <>
            <Link href="/setup" className="btn btn-primary">
              Мастер настройки
            </Link>
            <Link href="/market" className="btn">
              Рынок
            </Link>
            <a
              href={`/api/brand/export?projectId=${project.id}`}
              className="btn"
              download
            >
              Экспорт JSON
            </a>
          </>
        }
      />

      {imported === "1" && (
        <div className="mb-4 rounded-xl border border-lime/25 bg-lime/[0.07] px-4 py-3 text-[11px] leading-relaxed text-lime">
          База знаний импортирована. Проект стал активным, Markdown-файлы и версия обновлены.
        </div>
      )}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Заполнено" value={`${percent}%`} hint={`${BRAND_STEPS.length - 1 - missing.length} из ${BRAND_STEPS.length - 1} полей`} />
        <StatCard
          label="TODO"
          value={missing.length}
          hint="Поля без данных: не придумываем"
          accent={missing.length > 0 ? "amber" : "lime"}
        />
        <StatCard label="Каналы" value={channels.length} hint="Сайты, блоги, группы" accent="cyan" />
        <StatCard label="Версии" value={versions.length} hint="История изменений" accent="violet" />
      </div>

      {missing.length > 0 && (
        <div className="mb-5 rounded-xl border border-amber/20 bg-amber/[0.06] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber">
            TODO: {missing.length} незаполненных полей
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-fog-2">
            Эти данные не предоставлены. Content Factory не создаёт кейсы, отзывы, клиентов, цифры,
            опыт и преимущества. Заполните вручную или оставьте TODO.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {missing.map((step) => (
              <Link
                key={step.id}
                href={`/setup?step=${step.id}`}
                className="chip !text-[10px] !border-amber/25 !bg-amber/10 !text-amber hover:!bg-amber/15"
              >
                {step.number}. {step.title}
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Section title="Редактирование сведений" description="Сохранение создаёт новую версию">
            <ActionForm action={saveBrandProfileAction} submitLabel="Сохранить базу знаний">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="projectName">
                    Название проекта
                  </label>
                  <input
                    id="projectName"
                    name="projectName"
                    className="field"
                    defaultValue={project.name}
                    required
                  />
                </div>
                <div>
                  <label className="label" htmlFor="siteUrl">
                    Адрес сайта
                  </label>
                  <input
                    id="siteUrl"
                    name="siteUrl"
                    className="field"
                    defaultValue={profileData.siteUrl ?? ""}
                    placeholder="TODO: если сайта нет"
                  />
                </div>
                {editSteps.map((step) => (
                  <div key={step.id} className={step.multiline ? "sm:col-span-2" : ""}>
                    <label className="label" htmlFor={step.field}>
                      {step.number}. {step.title}
                    </label>
                    <textarea
                      id={step.field}
                      name={step.field}
                      className="field min-h-20"
                      defaultValue={profile?.[step.field as BrandFieldKey] ?? ""}
                      placeholder={step.placeholder}
                    />
                    <p className="mt-1 text-[9px] leading-relaxed text-fog/60">{step.hint}</p>
                  </div>
                ))}
              </div>
            </ActionForm>
          </Section>

          <Section
            title="Каналы публикации"
            description="Сайты, блоги и группы, куда публикуются статьи"
          >
            {channels.length === 0 ? (
              <EmptyState
                title="Каналов пока нет"
                description="Добавьте сайт, блог или группу в соцсети. Канал можно привязать к теме и статье."
              />
            ) : (
              <div className="space-y-2">
                {channels.map((channel) => (
                  <details
                    key={channel.id}
                    className="rounded-lg border border-line-soft bg-ink/30 p-3"
                  >
                    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2">
                      <span className="text-[12px] font-medium text-paper">{channel.name}</span>
                      <span className="chip !text-[9px]">{channelTypeLabel(channel.type)}</span>
                      <span className="chip !text-[9px]">{channel.status}</span>
                      <span className="ml-auto font-mono text-[9px] text-fog/60">
                        P{channel.priority}
                      </span>
                    </summary>
                    <div className="mt-2 space-y-1">
                      <KeyValue label="Ссылка">{channel.url ?? "TODO"}</KeyValue>
                      <KeyValue label="Платформа">{channel.platform ?? "—"}</KeyValue>
                      <KeyValue label="Аудитория">{channel.audience ?? "TODO"}</KeyValue>
                    </div>
                    {channel.description && (
                      <p className="mt-2 text-[11px] leading-relaxed text-fog">
                        {channel.description}
                      </p>
                    )}

                    <div className="mt-3 border-t border-line-soft pt-3">
                      <ActionForm
                        action={updateChannelAction}
                        submitLabel="Сохранить канал"
                        variant="default"
                      >
                        <input type="hidden" name="channelId" value={channel.id} />
                        <div className="grid gap-2 sm:grid-cols-2">
                          <input
                            name="name"
                            className="field"
                            defaultValue={channel.name}
                            required
                            placeholder="Название"
                          />
                          <select name="type" className="field" defaultValue={channel.type}>
                            {CHANNEL_TYPES.map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                          <input
                            name="url"
                            className="field"
                            defaultValue={channel.url ?? ""}
                            placeholder="https://…"
                          />
                          <input
                            name="platform"
                            className="field"
                            defaultValue={channel.platform ?? ""}
                            placeholder="Платформа"
                          />
                          <input
                            name="audience"
                            className="field"
                            defaultValue={channel.audience ?? ""}
                            placeholder="Аудитория канала"
                          />
                          <select name="status" className="field" defaultValue={channel.status}>
                            <option value="planned">Запланирован</option>
                            <option value="active">Активен</option>
                            <option value="paused">На паузе</option>
                            <option value="archived">В архиве</option>
                          </select>
                          <select
                            name="priority"
                            className="field"
                            defaultValue={String(channel.priority)}
                          >
                            {[5, 4, 3, 2, 1].map((value) => (
                              <option key={value} value={value}>
                                P{value}
                              </option>
                            ))}
                          </select>
                        </div>
                        <textarea
                          name="description"
                          className="field min-h-16"
                          defaultValue={channel.description ?? ""}
                          placeholder="Описание канала"
                        />
                      </ActionForm>
                      <div className="mt-2">
                        <ActionButton
                          action={deleteChannelAction}
                          fields={{ channelId: channel.id }}
                          label="Удалить канал"
                          variant="danger"
                          confirmText={`Удалить канал «${channel.name}»? Связи с темами и статьями будут сняты.`}
                        />
                      </div>
                    </div>
                  </details>
                ))}
              </div>
            )}

            <div className="mt-4 border-t border-line-soft pt-4">
              <div className="mb-2 text-[10px] uppercase tracking-wider text-fog/60">
                Новый канал
              </div>
              <ActionForm action={createChannelAction} submitLabel="Добавить канал">
                <div className="grid gap-2 sm:grid-cols-2">
                  <input name="name" className="field" placeholder="Название канала" required />
                  <select name="type" className="field" defaultValue="blog">
                    {CHANNEL_TYPES.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <input name="url" className="field" placeholder="https://…" />
                  <input name="platform" className="field" placeholder="Платформа" />
                  <input name="audience" className="field" placeholder="Аудитория" />
                  <select name="status" className="field" defaultValue="planned">
                    <option value="planned">Запланирован</option>
                    <option value="active">Активен</option>
                    <option value="paused">На паузе</option>
                    <option value="archived">В архиве</option>
                  </select>
                  <select name="priority" className="field" defaultValue="3">
                    {[5, 4, 3, 2, 1].map((value) => (
                      <option key={value} value={value}>
                        P{value}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  name="description"
                  className="field min-h-16"
                  placeholder="Описание канала"
                />
              </ActionForm>
            </div>
          </Section>
        </div>

        <div className="space-y-5">
          <Section title="Где хранится" description="SQLite + Markdown">
            <KeyValue label="Проект">{project.name}</KeyValue>
            <KeyValue label="Slug">{project.slug}</KeyValue>
            <KeyValue label="SQLite">
              <span className="font-mono">BrandProfile</span>
            </KeyValue>
            <KeyValue label="Каталог">
              <span className="font-mono">brand/{project.slug}/</span>
            </KeyValue>
            <KeyValue label="Обновлено">{formatDateTime(profile?.updatedAt ?? null)}</KeyValue>
            <p className="mt-2 text-[10px] leading-relaxed text-fog">
              Markdown-файлы пересобираются после каждого сохранения. Ручные правки в них будут
              перезаписаны — редактируйте базу знаний в интерфейсе.
            </p>
          </Section>

          <Section title="Экспорт и импорт" description="JSON-база знаний">
            <a
              href={`/api/brand/export?projectId=${project.id}`}
              className="btn w-full justify-center"
              download
            >
              Скачать базу знаний (JSON)
            </a>
            <p className="mt-2 text-[10px] leading-relaxed text-fog">
              Экспорт включает проект, бренд, каналы, исследования, боли, потребности, конкурентов,
              их решения, контент-гэпы, направления, темы и статьи.
            </p>
            <div className="mt-3 border-t border-line-soft pt-3">
              <ActionForm action={importBrandKnowledgeAction} submitLabel="Импортировать">
                <input
                  type="file"
                  name="file"
                  accept="application/json,.json"
                  className="field !py-1.5 !text-[11px]"
                  required
                />
                <p className="text-[10px] leading-relaxed text-fog">
                  Импорт объединяет данные по slug проекта, названиям каналов и slug тем/статей.
                  Существующие записи обновляются, дубли не создаются.
                </p>
              </ActionForm>
            </div>
          </Section>

          <Section title="История версий" description="Просмотр и восстановление">
            {versions.length === 0 ? (
              <EmptyState
                title="Версий пока нет"
                description="Сохраните базу знаний, чтобы создать первую версию."
              />
            ) : (
              <div className="space-y-2">
                {versions.map((version) => (
                  <div
                    key={version.id}
                    className="rounded-lg border border-line-soft bg-ink/30 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-lime">v{version.version}</span>
                      <span className="text-[9px] text-fog/60">
                        {formatRelative(version.createdAt)}
                      </span>
                    </div>
                    <div className="mt-1 text-[10px] leading-relaxed text-fog-2">
                      {version.changeNote ?? "Без комментария"}
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="font-mono text-[9px] text-fog/50">
                        {Math.round(version.markdown.length / 1024)} КБ · {version.actor}
                      </span>
                      <ActionButton
                        action={restoreBrandVersionAction}
                        fields={{ versionId: version.id }}
                        label="Восстановить"
                        confirmText={`Восстановить версию v${version.version}? Текущее состояние сохранится как новая версия.`}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Section>

          {profile && (
            <Section title="Служебное" description="Паспорт базы знаний">
              <KeyValue label="Профиль">{profile.id}</KeyValue>
              <KeyValue label="Создан">{formatDateTime(profile.createdAt)}</KeyValue>
              <KeyValue label="Изменён">{formatDateTime(profile.updatedAt)}</KeyValue>
              <KeyValue label="Статус">
                <StatusBadge status={missing.length === 0 ? "approved" : "idea"} kind="topic" />
              </KeyValue>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
