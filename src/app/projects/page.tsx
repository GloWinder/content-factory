import Link from "next/link";
import { prisma } from "@/lib/db";
import { getActiveProjectId, listProjects } from "@/lib/project";
import { BRAND_FIELD_KEYS, BRAND_STEPS } from "@/lib/brand-profile";
import { createProjectAction, setActiveProjectAction } from "@/actions/project";
import { ActionForm } from "@/components/action-form";
import { PageHeader, Section, EmptyState, Progress } from "@/components/ui";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Проекты" };

export default async function ProjectsPage() {
  const [projects, cookieProjectId] = await Promise.all([listProjects(), getActiveProjectId()]);
  const activeId =
    projects.find((project) => project.id === cookieProjectId)?.id ?? projects[0]?.id ?? null;

  const profiles = await prisma.brandProfile.findMany({
    where: { projectId: { in: projects.map((project) => project.id) } },
  });
  const profilesByProject = new Map(profiles.map((profile) => [profile.projectId, profile]));

  const counts = await prisma.project.findMany({
    where: { id: { in: projects.map((project) => project.id) } },
    select: {
      id: true,
      _count: { select: { topics: true, articles: true, channels: true, researchRuns: true } },
    },
  });
  const countsById = new Map(counts.map((row) => [row.id, row._count]));

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Проекты"
        title="Портфель контент-заводов"
        description="Каждый проект — отдельная база знаний, каналы публикации, исследования, темы и статьи. Активный проект выбирается переключателем в боковой панели."
      />

      <div className="grid gap-5 xl:grid-cols-3">
        <Section title="Новый проект" description="Создание и запуск мастера" className="xl:col-span-1">
          <ActionForm action={createProjectAction} submitLabel="Создать и открыть мастер">
            <div>
              <label className="label" htmlFor="name">
                Название проекта
              </label>
              <input id="name" name="name" className="field" required />
            </div>
            <div>
              <label className="label" htmlFor="siteUrl">
                Адрес сайта
              </label>
              <input
                id="siteUrl"
                name="siteUrl"
                className="field"
                placeholder="Если известен. Иначе оставьте пусто — будет TODO."
              />
            </div>
            <div>
              <label className="label" htmlFor="description">
                Краткое описание
              </label>
              <textarea id="description" name="description" className="field min-h-20" />
            </div>
            <p className="text-[10px] leading-relaxed text-fog">
              После создания откроется мастер из 20 шагов. Пустые ответы сохраняются как TODO.
            </p>
          </ActionForm>
        </Section>

        <div className="space-y-3 xl:col-span-2">
          {projects.map((project) => {
            const profile = profilesByProject.get(project.id);
            const filled = BRAND_FIELD_KEYS.filter((key) => Boolean(profile?.[key]?.trim())).length;
            const percent = Math.round((filled / BRAND_FIELD_KEYS.length) * 100);
            const stats = countsById.get(project.id);
            const active = project.id === activeId;

            return (
              <div
                key={project.id}
                className={`panel p-4 ${active ? "border-lime/30" : ""}`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href="/project"
                        className="text-sm font-semibold text-paper hover:text-lime"
                      >
                        {project.name}
                      </Link>
                      {active && (
                        <span className="rounded-full border border-lime/25 bg-lime/10 px-2 py-0.5 text-[9px] font-medium text-lime">
                          активный
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[9px] text-fog/60">
                      <span>{project.slug}</span>
                      <span>·</span>
                      <span>{formatDate(project.createdAt)}</span>
                      {project.siteUrl && (
                        <>
                          <span>·</span>
                          <span className="truncate">{project.siteUrl}</span>
                        </>
                      )}
                    </div>
                    {project.description && (
                      <p className="mt-2 max-w-xl text-[11px] leading-relaxed text-fog">
                        {project.description}
                      </p>
                    )}
                  </div>
                  <div className="w-full max-w-[200px] shrink-0">
                    <div className="flex items-center justify-between text-[10px] text-fog">
                      <span>База знаний</span>
                      <span className="font-mono text-lime">{percent}%</span>
                    </div>
                    <div className="mt-1">
                      <Progress value={filled} max={BRAND_FIELD_KEYS.length} />
                    </div>
                    <div className="mt-1 text-[9px] text-fog/60">
                      TODO: {BRAND_FIELD_KEYS.length - filled} из {BRAND_FIELD_KEYS.length}
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-2 border-t border-line-soft pt-3 text-[10px] text-fog">
                  <span className="chip !text-[9px]">тем: {stats?.topics ?? 0}</span>
                  <span className="chip !text-[9px]">статей: {stats?.articles ?? 0}</span>
                  <span className="chip !text-[9px]">каналов: {stats?.channels ?? 0}</span>
                  <span className="chip !text-[9px]">исследований: {stats?.researchRuns ?? 0}</span>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <form action={setActiveProjectAction}>
                    <input type="hidden" name="projectId" value={project.id} />
                    <input type="hidden" name="redirectTo" value="/setup" />
                    <button type="submit" className="btn btn-primary !px-2.5 !py-1.5 !text-[11px]">
                      {filled === 0 ? "Запустить мастер" : "Продолжить мастер"}
                    </button>
                  </form>
                  <form action={setActiveProjectAction}>
                    <input type="hidden" name="projectId" value={project.id} />
                    <input type="hidden" name="redirectTo" value="/brand" />
                    <button type="submit" className="btn !px-2.5 !py-1.5 !text-[11px]">
                      База знаний
                    </button>
                  </form>
                  <form action={setActiveProjectAction}>
                    <input type="hidden" name="projectId" value={project.id} />
                    <input type="hidden" name="redirectTo" value="/market" />
                    <button type="submit" className="btn !px-2.5 !py-1.5 !text-[11px]">
                      Рынок
                    </button>
                  </form>
                  <span className="ml-auto font-mono text-[9px] text-fog/40">
                    шагов мастера: {BRAND_STEPS.length}
                  </span>
                </div>
              </div>
            );
          })}

          {projects.length === 0 && (
            <EmptyState
              title="Проектов пока нет"
              description="Создайте первый проект и заполните мастер настройки."
            />
          )}
        </div>
      </div>
    </div>
  );
}
