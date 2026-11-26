import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { PageHeader, Section } from "@/components/ui";
import { WriterProfileEditor } from "@/components/writer-profile-editor";
import {
  compileProfile,
  ensureDefaultWriterProfile,
  listPromptModifiers,
  resolveWriterContext,
  WRITER_PRESETS,
} from "@/lib/writer-prompt-modifiers";

export const dynamic = "force-dynamic";
export const metadata = { title: "Как писать статьи проекта" };

export default async function WriterProfilePage() {
  const project = await getDefaultProject();
  const profile = await ensureDefaultWriterProfile(project.id);
  const modifiers = await listPromptModifiers(profile.id);
  const context = await resolveWriterContext({ projectId: project.id });
  const articles = await prisma.article.findMany({
    where: { projectId: project.id },
    orderBy: { updatedAt: "desc" },
    take: 50,
    select: {
      id: true,
      title: true,
      status: true,
      channelId: true,
      writerProfileId: true,
      channel: { select: { name: true } },
      brief: { select: { targetAudience: true, segment: true } },
    },
  });
  const articleItems = articles.map((article) => ({
    id: article.id,
    title: article.title,
    status: article.status,
    channelId: article.channelId,
    channelName: article.channel?.name ?? null,
    audience: article.brief?.targetAudience?.trim() || article.brief?.segment?.trim() || null,
    writerProfileId: article.writerProfileId,
  }));

  const compiled = await compileProfile(profile.id, {
    channel: context.channel,
    goal: "PRACTICAL_SOLUTION",
    audience: context.audience,
    targetCharacters: null,
  });

  return (
    <div className="animate-fade-up">
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-fog">
        <Link href="/settings" className="hover:text-paper">Настройки</Link>
        <span>→</span>
        <span>Автор и стиль</span>
        <span>→</span>
        <span className="text-paper">Профиль автора</span>
        <Link href="/docs?section=writer-profile" className="ml-auto hover:text-paper">Открыть документацию</Link>
        <Link href="/style-references" className="hover:text-paper">Примеры стиля</Link>
      </div>
      <PageHeader
        eyebrow="Writer Profile"
        title="Как писать статьи проекта"
        description="Управляемые правила для Writer: тон, аудитория, структура, запреты и итоговое редакторское резюме. Без model calls и без изменения существующих артефактов."
      />
      <Section title="Профиль" description="Один default профиль на проект. Правила видимы и редактируются.">
        <WriterProfileEditor
          profile={profile}
          modifiers={modifiers}
          articles={articleItems}
          compiled={compiled}
          presets={WRITER_PRESETS}
          audience={context.audience}
          channel={context.channel}
        />
      </Section>
    </div>
  );
}