import { prisma } from "@/lib/db";
import { PROMPT_REGISTRY, type ModelBackedTaskType } from "@/lib/model-backed/prompt-registry";

export type PromptTaskDescriptor = {
  key: string;
  title: string;
  implemented: boolean;
  version: string | null;
};

export const PROMPT_TASK_CATALOG: PromptTaskDescriptor[] = [
  { key: "RESEARCH_SUMMARY", title: "Research summary", implemented: false, version: null },
  { key: "FACTORY_TITLES", title: "Заголовки", implemented: true, version: "v1" },
  { key: "FACTORY_CONCEPTS", title: "Концепции", implemented: true, version: "v1" },
  { key: "FACTORY_BRIEF", title: "ТЗ", implemented: true, version: "v1" },
  { key: "FACTORY_ARTICLE", title: "Статья", implemented: true, version: "v1" },
  { key: "REVISION", title: "Редакция", implemented: false, version: null },
  { key: "HEADLINE_REVIEW", title: "Проверка заголовков", implemented: false, version: null },
  { key: "CRITIC", title: "Критик", implemented: false, version: null },
];

export type PromptVariableDescriptor = {
  key: string;
  title: string;
  required: boolean;
  example: string;
};

export const PROMPT_VARIABLES: Record<string, PromptVariableDescriptor[]> = {
  FACTORY_TITLES: [
    { key: "topic", title: "Тема", required: true, example: "Семейный бюджет" },
    { key: "audience", title: "Аудитория", required: true, example: "женщины 30–55" },
    { key: "goal", title: "Цель", required: true, example: "PRACTICAL_SOLUTION" },
    { key: "channel", title: "Площадка", required: true, example: "DZEN" },
  ],
  FACTORY_CONCEPTS: [
    { key: "topic", title: "Тема", required: true, example: "Семейный бюджет" },
    { key: "audience", title: "Аудитория", required: true, example: "женщины 30–55" },
    { key: "channel", title: "Площадка", required: true, example: "DZEN" },
  ],
  FACTORY_BRIEF: [
    { key: "topic", title: "Тема", required: true, example: "Семейный бюджет" },
    { key: "concept", title: "Концепция", required: true, example: "concept-1" },
  ],
  FACTORY_ARTICLE: [
    { key: "topic", title: "Тема", required: true, example: "Семейный бюджет" },
    { key: "brief", title: "ТЗ", required: true, example: "утверждённый ТЗ" },
    { key: "writerProfile", title: "Профиль автора", required: false, example: "Практичный разговорный автор" },
  ],
};

export function registrySystemPrompt(taskKey: string): string | null {
  const entry = PROMPT_REGISTRY[taskKey as ModelBackedTaskType];
  return entry?.system ?? null;
}

export async function listPromptVersions(projectId: string, taskKey: string) {
  return prisma.promptVersion.findMany({ where: { projectId, taskKey }, orderBy: { version: "desc" } });
}

export async function getActivePromptVersion(projectId: string, taskKey: string) {
  return prisma.promptVersion.findFirst({ where: { projectId, taskKey, active: true } });
}

export async function createEditableCopy(input: {
  projectId: string;
  taskKey: string;
  system: string;
  changeSummary?: string;
  scope?: string;
}): Promise<{ id: string; version: number; active: boolean }> {
  const aggregate = await prisma.promptVersion.aggregate({ where: { projectId: input.projectId, taskKey: input.taskKey }, _max: { version: true } });
  const nextVersion = (aggregate._max.version ?? 0) + 1;
  return prisma.promptVersion.create({
    data: {
      projectId: input.projectId,
      taskKey: input.taskKey,
      version: nextVersion,
      system: input.system,
      active: false,
      scope: input.scope ?? "PROJECT",
      changeSummary: input.changeSummary ?? "Editable copy",
      provenanceJson: JSON.stringify({ origin: "EDITABLE_COPY", createdAt: new Date().toISOString() }),
      createdBy: "local-user",
    },
    select: { id: true, version: true, active: true },
  });
}

export async function activatePromptVersion(input: { projectId: string; taskKey: string; versionId: string }) {
  await prisma.promptVersion.updateMany({ where: { projectId: input.projectId, taskKey: input.taskKey, active: true }, data: { active: false } });
  return prisma.promptVersion.update({ where: { id: input.versionId }, data: { active: true, updatedAt: new Date() } });
}

export async function restorePromptVersion(input: { projectId: string; taskKey: string; system: string; changeSummary?: string }) {
  const aggregate = await prisma.promptVersion.aggregate({ where: { projectId: input.projectId, taskKey: input.taskKey }, _max: { version: true } });
  const nextVersion = (aggregate._max.version ?? 0) + 1;
  return prisma.promptVersion.create({
    data: {
      projectId: input.projectId,
      taskKey: input.taskKey,
      version: nextVersion,
      system: input.system,
      active: false,
      scope: "PROJECT",
      changeSummary: input.changeSummary ?? "Restored",
      provenanceJson: JSON.stringify({ origin: "RESTORE", createdAt: new Date().toISOString() }),
      createdBy: "local-user",
    },
    select: { id: true, version: true, active: true },
  });
}

export function validatePromptVariables(taskKey: string, variables: Record<string, string>): string[] {
  const descriptors = PROMPT_VARIABLES[taskKey] ?? [];
  const missing = descriptors.filter((item) => item.required && !variables[item.key]?.trim()).map((item) => item.title);
  return missing;
}
