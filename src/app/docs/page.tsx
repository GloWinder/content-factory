import { readFile } from "node:fs/promises";
import path from "node:path";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { PageHeader, Section } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Документация" };

const DOC_SECTIONS: Record<string, { title: string; file: string }> = {
  settings: { title: "Настройки", file: "docs/ux/content-factory-ux-audit.md" },
  models: { title: "Модели", file: "docs/ux/content-factory-ux-audit.md" },
  budgets: { title: "Лимиты и стоимость", file: "docs/architecture.md" },
  "writer-profile": { title: "Профиль автора", file: "docs/writer-prompt-modifiers/architecture.md" },
  "style-references": { title: "Примеры стиля", file: "docs/writer-style-references/architecture.md" },
  prompts: { title: "Промпты", file: "docs/writer-prompt-modifiers/architecture.md" },
  "prompt-versions": { title: "Версии промптов", file: "docs/writer-prompt-modifiers/architecture.md" },
  "prompt-preview": { title: "Предпросмотр промпта", file: "docs/writer-prompt-modifiers/architecture.md" },
};

async function readDoc(relative: string): Promise<string> {
  try {
    return await readFile(path.join(process.cwd(), relative), "utf8");
  } catch {
    return `Документ \`${relative}\` пока не найден.`;
  }
}

export default async function DocsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const section = Array.isArray(query.section) ? query.section[0] : query.section;
  const selected = section ? DOC_SECTIONS[section] : null;

  if (selected) {
    const content = await readDoc(selected.file);
    return (
      <div className="animate-fade-up">
        <PageHeader eyebrow="Документация" title={selected.title} description={`docs section: ${section}`} />
        <Section title={selected.title} description={selected.file}>
          <article className="markdown">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
          </article>
        </Section>
      </div>
    );
  }

  const [audit, architecture, readme] = await Promise.all([
    readDoc("docs/browser-skill-audit.md"),
    readDoc("docs/architecture.md"),
    readDoc("README.md"),
  ]);

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Документация"
        title="Руководство и документация"
        description="Справочные материалы по browser skill, архитектуре Content Factory MVP и основным разделам."
        actions={
          <>
            <a href="#audit" className="btn">Аудит skill</a>
            <a href="#architecture" className="btn">Архитектура</a>
            <a href="#readme" className="btn">README</a>
          </>
        }
      />

      <div className="space-y-5">
        <Section id="audit" title="Аудит browser skill" description="docs/browser-skill-audit.md">
          <article className="markdown"><ReactMarkdown remarkPlugins={[remarkGfm]}>{audit}</ReactMarkdown></article>
        </Section>
        <Section id="architecture" title="Архитектура" description="docs/architecture.md">
          <article className="markdown"><ReactMarkdown remarkPlugins={[remarkGfm]}>{architecture}</ReactMarkdown></article>
        </Section>
        <Section id="readme" title="README" description="Справочная информация">
          <article className="markdown"><ReactMarkdown remarkPlugins={[remarkGfm]}>{readme}</ReactMarkdown></article>
        </Section>
      </div>
    </div>
  );
}
