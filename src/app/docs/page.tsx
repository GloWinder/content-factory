import { readFile } from "node:fs/promises";
import path from "node:path";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { PageHeader, Section } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Документация" };

async function readDoc(relative: string): Promise<string> {
  try {
    return await readFile(path.join(/* turbopackIgnore: true */ process.cwd(), relative), "utf8");
  } catch {
    return `Документ \`${relative}\` пока не создан.`;
  }
}

export default async function DocsPage() {
  const [audit, architecture, readme] = await Promise.all([
    readDoc("docs/browser-skill-audit.md"),
    readDoc("docs/architecture.md"),
    readDoc("README.md"),
  ]);

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Документация"
        title="Архитектура и аудит браузерного skill"
        description="Отчёт о проверке возможностей браузерного skill, архитектура локального MVP и инструкция запуска."
        actions={
          <>
            <a href="#audit" className="btn">Аудит skill</a>
            <a href="#architecture" className="btn">Архитектура</a>
            <a href="#readme" className="btn">README</a>
          </>
        }
      />

      <div className="space-y-5">
        <Section
          id="audit"
          title="Аудит браузерного skill"
          description="docs/browser-skill-audit.md"
        >
          <article className="markdown">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{audit}</ReactMarkdown>
          </article>
        </Section>

        <Section
          id="architecture"
          title="Архитектура"
          description="docs/architecture.md"
        >
          <article className="markdown">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{architecture}</ReactMarkdown>
          </article>
        </Section>

        <Section id="readme" title="README" description="Запуск и ограничения">
          <article className="markdown">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{readme}</ReactMarkdown>
          </article>
        </Section>
      </div>
    </div>
  );
}
