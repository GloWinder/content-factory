import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProjectOrNull } from "@/lib/project";
import { BRAND_STEPS, missingFields } from "@/lib/brand-profile";
import { PROJECT_TYPE_LABELS, normalizeProjectType } from "@/lib/project-types";
import { EmptyState, PageHeader, Section } from "@/components/ui";
import { ProjectTypeQuestion, SetupWizard } from "@/components/setup-wizard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Мастер настройки" };

export default async function SetupPage({
  searchParams,
}: {
  searchParams: Promise<{ step?: string; type?: string; done?: string; error?: string }>;
}) {
  const { step, type, done, error } = await searchParams;
  const activeProject = await getDefaultProjectOrNull();
  const project = activeProject
    ? await prisma.project.findUnique({
        where: { id: activeProject.id },
        select: {
          id: true,
          name: true,
          slug: true,
          siteUrl: true,
          projectType: true,
          enabledBlocksJson: true,
        },
      })
    : null;
  if (!project) {
    // Пустая БД: не «Проект не найден», а понятный первый шаг онбординга.
    return (
      <div className="animate-fade-up">
        <PageHeader
          eyebrow="Мастер настройки"
          title="Первоначальная настройка проекта"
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
  const profile = await prisma.brandProfile.findUnique({ where: { projectId: project.id } });

  const profileData = {
    ...(profile ?? {}),
    siteUrl: profile?.siteUrl ?? project.siteUrl ?? null,
  };

  const initialValues: Record<string, string> = {};
  for (const item of BRAND_STEPS) {
    if (item.field === "projectName") {
      initialValues[item.id] = project.name;
    } else if (item.field === "siteUrl") {
      initialValues[item.id] = project.siteUrl ?? profile?.siteUrl ?? "";
    } else {
      initialValues[item.id] = (profile?.[item.field] as string | null) ?? "";
    }
  }

  const missing = missingFields(profileData);
  const requested = step ? BRAND_STEPS.findIndex((item) => item.id === step) : -1;
  const firstMissing =
    missing.length > 0 ? BRAND_STEPS.findIndex((item) => item.id === missing[0].id) : 0;
  const initialStep = requested >= 0 ? requested : firstMissing;
  const normalizedType = normalizeProjectType(project.projectType);
  // Первый вопрос показываем, когда тип ещё не выбирали в этом мастере
  // (null в БД) или когда пришли по ?type=1.
  const showTypeQuestion = type === "1" || project.projectType === null;

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Мастер настройки"
        title="Первоначальная настройка проекта"
        description="Вопросы об основе контента, аудитории, темах и процессе публикации. Ответы сохраняются в SQLite и в Markdown-файлы каталога brand/. Пустые поля становятся TODO — недостающие данные не придумываются."
        actions={
          <>
            <Link href="/setup?type=1" className="btn">
              Сменить тип проекта
            </Link>
            <Link href="/brand" className="btn">
              База знаний
            </Link>
            <Link href="/projects" className="btn">
              Проекты
            </Link>
          </>
        }
      />

      <div className="mb-5 grid gap-2 sm:grid-cols-3">
        <div className="rounded-xl border border-line bg-panel/50 px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-fog/60">Проект</div>
          <div className="mt-0.5 truncate text-[12px] font-medium text-paper">{project.name}</div>
        </div>
        <div className="rounded-xl border border-line bg-panel/50 px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-fog/60">Тип проекта</div>
          <div className="mt-0.5 text-[12px] text-paper">
            {PROJECT_TYPE_LABELS[normalizedType]}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-panel/50 px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-fog/60">
            Заполнено / TODO
          </div>
          <div className="mt-0.5 font-mono text-[12px]">
            <span className="text-lime">{BRAND_STEPS.length - missing.length}</span>
            <span className="text-fog/60"> / {BRAND_STEPS.length} · </span>
            <span className="text-amber">{missing.length}</span>
          </div>
        </div>
      </div>

      {showTypeQuestion ? (
        <ProjectTypeQuestion projectType={project.projectType} />
      ) : (
        <SetupWizard
          initialValues={initialValues}
          initialStep={initialStep}
          projectName={project.name}
          projectType={project.projectType}
          enabledBlocksJson={project.enabledBlocksJson}
          done={done === "1"}
          error={error}
        />
      )}

      <div className="mt-5">
        <Section title="Что происходит при сохранении" description="Прозрачный контракт">
          <div className="grid gap-3 text-[11px] leading-relaxed text-fog-2 sm:grid-cols-3">
            <div className="rounded-lg border border-line-soft bg-ink/30 p-3">
              <div className="mb-1 text-[10px] uppercase tracking-wider text-lime">SQLite</div>
              Ответ шага пишется в <span className="font-mono">BrandProfile</span>; проект — в{" "}
              <span className="font-mono">Project</span>.
            </div>
            <div className="rounded-lg border border-line-soft bg-ink/30 p-3">
              <div className="mb-1 text-[10px] uppercase tracking-wider text-lime">Markdown</div>
              Пересобираются все файлы{" "}
              <span className="font-mono">brand/{project.slug}/</span>, включая каналы и рынок.
            </div>
            <div className="rounded-lg border border-line-soft bg-ink/30 p-3">
              <div className="mb-1 text-[10px] uppercase tracking-wider text-lime">Версия</div>
              Создаётся запись <span className="font-mono">BrandVersion</span>: история, сравнение и
              восстановление.
            </div>
          </div>
        </Section>
      </div>
    </div>
  );
}
