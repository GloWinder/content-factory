import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { BRAND_STEPS, missingFields } from "@/lib/brand-profile";
import { PageHeader, Section } from "@/components/ui";
import { SetupWizard } from "@/components/setup-wizard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Мастер настройки" };

export default async function SetupPage({
  searchParams,
}: {
  searchParams: Promise<{ step?: string; done?: string; error?: string }>;
}) {
  const { step, done, error } = await searchParams;
  const project = await getDefaultProject();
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
      initialValues[item.id] = profile?.[item.field] ?? "";
    }
  }

  const missing = missingFields(profileData);
  const requested = step ? BRAND_STEPS.findIndex((item) => item.id === step) : -1;
  const firstMissing =
    missing.length > 0 ? BRAND_STEPS.findIndex((item) => item.id === missing[0].id) : 0;
  const initialStep = requested >= 0 ? requested : firstMissing;

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Мастер настройки"
        title="Первоначальная настройка проекта"
        description="20 последовательных вопросов о бизнесе, аудитории, позиционировании и процессе публикации. Ответы сохраняются в SQLite и в Markdown-файлы каталога brand/. Пустые поля становятся TODO — недостающие данные не придумываются."
        actions={
          <>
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
          <div className="text-[10px] uppercase tracking-wider text-fog/60">Заполнено</div>
          <div className="mt-0.5 font-mono text-[12px] text-lime">
            {BRAND_STEPS.length - missing.length} / {BRAND_STEPS.length}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-panel/50 px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-fog/60">TODO</div>
          <div className="mt-0.5 font-mono text-[12px] text-amber">{missing.length}</div>
        </div>
      </div>

      <SetupWizard
        initialValues={initialValues}
        initialStep={initialStep}
        projectName={project.name}
        done={done === "1"}
        error={error}
      />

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
