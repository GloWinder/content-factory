import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProjectOrNull } from "@/lib/project";
import { formatDate, formatRelative } from "@/lib/format";
import { BRAND_FIELD_KEYS, channelTypeLabel, missingFields } from "@/lib/brand-profile";
import { updateProjectAction, renameProjectAction, updateProjectTypeAction, toggleProjectBlockAction } from "@/actions/project";
import { ENVIRONMENTS, ENVIRONMENT_META } from "@/lib/environments";
import { ActionForm } from "@/components/action-form";
import { EmptyState, KeyValue, PageHeader, Section, StatCard } from "@/components/ui";
import { buildResearchDecisionContext } from "@/lib/research-decision-context";
import {
  evaluateProjectReadiness,
  PROJECT_TYPE_LABELS,
  PROJECT_TYPES,
  PROJECT_TYPE_DESCRIPTIONS,
  isCommercialCollapsed,
} from "@/lib/project-types";

export const dynamic = "force-dynamic";

export const metadata = { title: "Проект" };

export default async function ProjectPage() {
  const project = await getDefaultProjectOrNull();
  if (!project) {
    // Пустая БД: понятный первый шаг вместо ошибки «Проект не найден».
    return (
      <div className="animate-fade-up">
        <PageHeader
          eyebrow="Проект"
          title="Карточка проекта"
          description="Проект — основа всей работы: аудитория, каналы, исследование и выпуск материалов."
        />
        <EmptyState
          title="Проектов пока нет"
          description="Создайте первый проект, чтобы настроить аудиторию, каналы и выпуск материалов."
          action={
            <Link href="/projects" className="btn btn-primary">
              Создать проект
            </Link>
          }
        />
      </div>
    );
  }
  const [audiences, products, competitors, counts, brandProfile, channels, researchRunsRaw] =
    await Promise.all([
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
      prisma.researchRun.findMany({
        where: { projectId: project.id, status: "completed" },
        select: { id: true, approvedAt: true, completedAt: true },
        orderBy: { completedAt: "asc" },
        take: 5,
      }),
    ]);

  const [runs, directions, topics, articles] = counts;

  // Исследовательский профиль: контекст последнего завершённого исследования.
  const researchRuns = researchRunsRaw;
  const latestCompletedRun = researchRuns.at(-1) ?? null;
  const researchContextByRun = new Map<string, Awaited<ReturnType<typeof buildResearchDecisionContext>>>();
  if (latestCompletedRun) {
    const context = await buildResearchDecisionContext({
      projectId: project.id,
      researchRunId: latestCompletedRun.id,
    });
    if (context) {
      researchContextByRun.set(latestCompletedRun.id, context);
    }
  }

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

      {(() => {
        // Исследовательский профиль: «Что мы знаем об аудитории и теме».
        const latestRun = researchRuns.at(-1) ?? null;
        const context = latestRun
          ? researchContextByRun.get(latestRun.id) ?? null
          : null;
        const evidenceStatusMeta: Record<string, string> = {
          Актуально: "!text-lime !border-lime/25 !bg-lime/10",
          "Частично устарело": "!text-amber !border-amber/25 !bg-amber/10",
          "Требует обновления": "!text-amber !border-amber/25 !bg-amber/10",
          "Не проверено": "!text-fog !border-line !bg-white/5",
          "Есть противоречия": "!text-rose !border-rose/25 !bg-rose/10",
        };
        const evidenceStatus = (() => {
          if (!context) return "Не проверено";
          if (context.limitations.length > 0) return "Есть противоречия";
          if (context.evidenceStatus === "REAL_SOURCE") return "Актуально";
          if (context.evidenceStatus === "FIXTURE") return "Частично устарело";
          return "Не проверено";
        })();
        const completedAtText = context?.completedAt
          ? formatRelative(context.completedAt)
          : null;
        return (
          <div className="mb-5">
            <Section
              title="Что мы знаем об аудитории и теме"
              description={
                latestRun
                  ? "Сводка последнего завершённого исследования с provenance"
                  : "Исследования ещё нет — данные не проверены"
              }
              action={
                <Link href="/research" className="text-[11px] text-lime hover:underline">
                  Открыть исследование →
                </Link>
              }
            >
              {!context ? (
                <p className="text-[11px] leading-relaxed text-fog">
                  Исследование аудитории и темы не запускалось. Пока система не знает боли,
                  потребности и запросы аудитории: материалы создаются без этой основы.
                  Это не блокирует работу, но рекомендуется запустить исследование.
                </p>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`chip !text-[9px] ${
                        evidenceStatusMeta[evidenceStatus] ?? ""
                      }`}
                    >
                      {evidenceStatus}
                    </span>
                    <span className="font-mono text-[9px] text-fog/60">
                      {context.researchType === "researchRun" ? "ResearchRun" : "Comprehensive"} ·{" "}
                      {completedAtText ?? "дата неизвестна"}
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-fog">
                    Аудитория: <span className="text-paper">{context.audience || "—"}</span>
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {[
                      { key: "pains", label: "Боли", items: context.pains },
                      { key: "needs", label: "Потребности", items: context.needs },
                      { key: "queries", label: "Запросы", items: context.queries },
                      { key: "gaps", label: "Пробелы", items: context.gaps },
                    ].map((group) => (
                      <div
                        key={group.key}
                        className="rounded-lg border border-line-soft bg-ink/30 p-2.5"
                      >
                        <div className="font-mono text-[9px] uppercase tracking-wider text-fog/50">
                          {group.label} · {group.items.length}
                        </div>
                        <ul className="mt-1 space-y-1">
                          {group.items.slice(0, 3).map((item) => (
                            <li
                              key={item.id}
                              className="truncate text-[10px] text-fog-2"
                              title={item.title}
                            >
                              {item.title}
                            </li>
                          ))}
                          {group.items.length === 0 && (
                            <li className="text-[10px] text-fog/50">нет данных</li>
                          )}
                          {group.items.length > 3 && (
                            <li className="text-[10px] text-fog/50">
                              ещё {group.items.length - 3}
                            </li>
                          )}
                        </ul>
                      </div>
                    ))}
                  </div>
                  {context.limitations.length > 0 && (
                    <p className="text-[10px] leading-relaxed text-amber/90">
                      Ограничения: {context.limitations.join("; ")}
                    </p>
                  )}
                </div>
              )}
            </Section>
          </div>
        );
      })()}

      {(() => {
        // Готовность проекта: «Что уже настроено».
        const profileData = {
          ...(brandProfile ?? {}),
          siteUrl: brandProfile?.siteUrl ?? project.siteUrl ?? null,
        };
        const missing = missingFields(profileData);
        const readiness = evaluateProjectReadiness({
          project: {
            projectType: project.projectType,
            brandProfileFilledCount: BRAND_FIELD_KEYS.length - missing.length,
            brandProfileTotal: BRAND_FIELD_KEYS.length,
            hasAuthorProfile: Boolean(brandProfile?.businessDescription),
            channelsCount: channels.length,
            hasApprovedResearch: researchRuns.some((run) => run.approvedAt !== null),
            hasResearch: researchRuns.length > 0,
            hasStrategy: directions > 0,
            publicationConfigured: channels.length > 0,
          },
        });
        const statusMeta = {
          done: { label: "Готово", tone: "text-lime" },
          improvable: { label: "Можно улучшить", tone: "text-cyan" },
          needs_decision: { label: "Требует решения", tone: "text-amber" },
          blocks_launch: { label: "Блокирует запуск", tone: "text-rose" },
        } as const;
        return (
          <div className="mb-5">
            <Section
              title="Что уже настроено"
              description="Готовность проекта к запуску: необязательные коммерческие поля не блокируют"
            >
              <div className="grid gap-2 md:grid-cols-2">
                {readiness.map((item) => {
                  const meta = statusMeta[item.status];
                  return (
                    <div
                      key={item.key}
                      className="rounded-lg border border-line-soft bg-ink/30 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-paper">{item.label}</span>
                        <span className={`text-[10px] ${meta.tone}`}>{meta.label}</span>
                      </div>
                      <p className="mt-1 text-[10px] leading-relaxed text-fog/70">{item.detail}</p>
                    </div>
                  );
                })}
              </div>
            </Section>
          </div>
        );
      })()}

      <div className="mb-5 grid gap-5 xl:grid-cols-3">
        <Section
          title="Переименовать проект"
          description="Меняет только отображаемое имя: ID, slug и история не затрагиваются"
          className="xl:col-span-1"
        >
          <ActionForm action={renameProjectAction} submitLabel="Переименовать">
            <input
              name="name"
              defaultValue={project.name}
              className="field"
              required
              placeholder="Новое название проекта"
            />
            <p className="text-[9px] leading-relaxed text-fog/60">
              Слаг, каталог brand/, связи и журнал аудита остаются прежними.
              Полное текущее название: «{project.name}».
            </p>
          </ActionForm>
        </Section>

        <Section
          title="Тип проекта"
          description="Задаёт рекомендуемый набор полей; ничего не запрещает"
          className="xl:col-span-1"
        >
          <ActionForm action={updateProjectTypeAction} submitLabel="Сменить тип">
            <select name="projectType" defaultValue={project.projectType} className="field">
              {PROJECT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {PROJECT_TYPE_LABELS[type]} — {PROJECT_TYPE_DESCRIPTIONS[type]}
                </option>
              ))}
            </select>
            <p className="text-[9px] leading-relaxed text-fog/60">
              Смена типа не удаляет заполненные данные: меняется только основной путь мастера.
            </p>
          </ActionForm>
          {isCommercialCollapsed(project.projectType, project.enabledBlocksJson) && (
            <div className="mt-3 rounded-lg border border-line-soft bg-ink/30 p-2.5">
              <div className="text-[10px] text-fog-2">Коммерческие блоки свёрнуты</div>
              <p className="mt-0.5 text-[10px] leading-relaxed text-fog/60">
                Услуги, продукты и целевые действия не входят в основной путь этого типа.
                Их можно включить — данные не блокируют готовность.
              </p>
              <div className="mt-2">
                <ActionForm action={toggleProjectBlockAction} submitLabel="Включить коммерческий блок">
                  <input type="hidden" name="block" value="commercial" />
                  <input type="hidden" name="enable" value="on" />
                </ActionForm>
              </div>
            </div>
          )}
        </Section>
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
