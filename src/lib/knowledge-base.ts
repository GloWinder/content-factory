import { readFile } from "node:fs/promises";
import path from "node:path";

const KNOWLEDGE_FILES = [
  "00-index.md",
  "04-audience.md",
  "07-problems.md",
  "08-needs.md",
  "09-advantages.md",
  "10-expertise.md",
  "11-cases.md",
  "12-competitors.md",
  "13-tone-of-voice.md",
  "15-restrictions.md",
  "16-primary-cta.md",
  "19-approval-workflow.md",
];

export type KnowledgeBaseSnapshot = {
  directory: string;
  files: string[];
  text: string;
};

export async function readKnowledgeBase(projectSlug: string): Promise<KnowledgeBaseSnapshot> {
  const directory = path.join(process.cwd(), "brand", projectSlug);
  const files: string[] = [];
  const parts: string[] = [];

  for (const file of KNOWLEDGE_FILES) {
    try {
      const content = await readFile(path.join(directory, file), "utf8");
      const clean = content.trim();
      if (!clean) continue;
      files.push(file);
      parts.push(`# ${file}\n${clean.slice(0, 6000)}`);
    } catch {
      // Файла нет — пропускаем. База знаний не дополняется вымышленными данными.
    }
  }

  return {
    directory,
    files,
    text: parts.join("\n\n").slice(0, 30_000),
  };
}
