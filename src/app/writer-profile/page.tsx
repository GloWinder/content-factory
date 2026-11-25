import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { PageHeader, Section } from "@/components/ui";
import { WriterProfileEditor } from "@/components/writer-profile-editor";
import {
  compileProfile,
  ensureDefaultWriterProfile,
  listPromptModifiers,
  WRITER_PRESETS,
} from "@/lib/writer-prompt-modifiers";

export const dynamic = "force-dynamic";
export const metadata = { title: "Как писать статьи проекта" };

export default async function WriterProfilePage() {
  const project = await getDefaultProject();
  const profile = await ensureDefaultWriterProfile(project.id);
  const modifiers = await listPromptModifiers(profile.id);
  const articles = await prisma.article.findMany({
    where: { projectId: project.id },
    orderBy: { updatedAt: "desc" },
    take: 50,
    select: { id: true, title: true },
  });
  const compiled = await compileProfile(profile.id, {
    channel: project.environment,
    goal: "PRACTICAL_SOLUTION",
    audience: project.name,
    targetCharacters: 3700,
  });

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Writer Profile"
        title="Как писать статьи проекта"
        description="Управляемые правила для Writer: тон, аудитория, структура, запреты и итоговое редакторское резюме. Без model calls и без изменения существующих артефактов."
      />
      <Section title="Профиль" description="Один default профиль на проект. Правила видимы и редактируются.">
        <WriterProfileEditor profile={profile} modifiers={modifiers} articles={articles} compiled={compiled} presets={WRITER_PRESETS} />
      </Section>
    </div>
  );
}