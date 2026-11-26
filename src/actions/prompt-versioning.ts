"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { getDefaultProject } from "@/lib/project";
import { activatePromptVersion, createEditableCopy, restorePromptVersion } from "@/lib/prompt-versioning";

const createSchema = z.object({
  taskKey: z.string().min(1),
  system: z.string().trim().min(10).max(20000),
  changeSummary: z.string().trim().max(1000).optional(),
  scope: z.string().trim().max(40).default("PROJECT"),
});

const activateSchema = z.object({
  taskKey: z.string().min(1),
  versionId: z.string().min(1),
});

function revalidate() {
  revalidatePath("/prompts");
}

export async function createEditableCopyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("prompt_version.create_copy", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const parsed = parseWith(createSchema, raw);
    if (!parsed.success) return parsed.state;
    const version = await createEditableCopy({
      projectId: project.id,
      taskKey: parsed.data.taskKey,
      system: parsed.data.system,
      changeSummary: parsed.data.changeSummary,
      scope: parsed.data.scope,
    });
    revalidate();
    return actionOk(`Создана неактивная версия v${version.version}.`);
  });
}

export async function activatePromptVersionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("prompt_version.activate", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const parsed = parseWith(activateSchema, raw);
    if (!parsed.success) return parsed.state;
    const version = await activatePromptVersion({ projectId: project.id, taskKey: parsed.data.taskKey, versionId: parsed.data.versionId });
    revalidate();
    return actionOk(`Версия v${version.version} активирована.`);
  });
}

export async function restorePromptVersionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runAction("prompt_version.restore", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const parsed = parseWith(createSchema, raw);
    if (!parsed.success) return parsed.state;
    const version = await restorePromptVersion({
      projectId: project.id,
      taskKey: parsed.data.taskKey,
      system: parsed.data.system,
      changeSummary: parsed.data.changeSummary ?? "Restored version",
    });
    revalidate();
    return actionOk(`Создана восстановленная версия v${version.version} (неактивная).`);
  });
}
