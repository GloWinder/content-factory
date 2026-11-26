import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { PageHeader, Section } from "@/components/ui";
import { StyleReferencesEditor } from "@/components/style-references-editor";
import { ensureDefaultWriterProfile } from "@/lib/writer-prompt-modifiers";
import { listStyleReferencesForProfile } from "@/actions/style-references";

export const dynamic = "force-dynamic";
export const metadata = { title: "Примеры стиля" };

export default async function StyleReferencesPage() {
  const project = await getDefaultProject();
  const profile = await ensureDefaultWriterProfile(project.id);
  const references = await listStyleReferencesForProfile(profile.id);
  const articles = await prisma.article.findMany({
    where: { projectId: project.id },
    orderBy: { updatedAt: "desc" },
    take: 50,
    select: { id: true, title: true, status: true },
  });
  const versions = await prisma.articleVersion.findMany({
    where: { article: { projectId: project.id } },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, version: true, title: true, createdAt: true, article: { select: { title: true } } },
  });

  return (
    <div className="animate-fade-up">
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-fog">
        <Link href="/settings" className="hover:text-paper">Настройки</Link>
        <span>→</span>
        <span>Автор и стиль</span>
        <span>→</span>
        <span className="text-paper">Примеры стиля</span>
        <Link href="/docs?section=style-references" className="ml-auto hover:text-paper">Открыть документацию</Link>
        <Link href="/writer-profile" className="hover:text-paper">Профиль автора</Link>
      </div>
      <PageHeader
        eyebrow="Style References"
        title="Примеры стиля"
        description="Хорошие и плохие примеры используются только для анализа наблюдаемых характеристик. Тексты не копируются и не передаются в prompt целиком."
      />
      <Section title="Референсы" description="Добавление, анализ, подтверждение и provenance. Без model calls.">
        <StyleReferencesEditor profileId={profile.id} references={references} articles={articles} versions={versions} />
      </Section>
    </div>
  );
}