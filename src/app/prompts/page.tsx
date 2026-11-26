import Link from "next/link";
import { getDefaultProject } from "@/lib/project";
import { PageHeader, Section } from "@/components/ui";
import { FieldHelp } from "@/components/field-help";
import {
  PROMPT_TASK_CATALOG,
  PROMPT_VARIABLES,
  getActivePromptVersion,
  listPromptVersions,
  registrySystemPrompt,
  validatePromptVariables,
} from "@/lib/prompt-versioning";
import { ActionForm } from "@/components/action-form";
import {
  activatePromptVersionAction,
  createEditableCopyAction,
  restorePromptVersionAction,
} from "@/actions/prompt-versioning";

export const dynamic = "force-dynamic";
export const metadata = { title: "Промпты" };

export default async function PromptsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const project = await getDefaultProject();
  const taskKey = (Array.isArray(query.task) ? query.task[0] : query.task) ?? "FACTORY_ARTICLE";
  const task = PROMPT_TASK_CATALOG.find((item) => item.key === taskKey) ?? PROMPT_TASK_CATALOG[4];
  const versions = await listPromptVersions(project.id, taskKey);
  const active = await getActivePromptVersion(project.id, taskKey);
  const baseSystem = registrySystemPrompt(taskKey) ?? "";
  const activeSystem = active?.system ?? baseSystem;
  const variables = PROMPT_VARIABLES[taskKey] ?? [];
  const missing = validatePromptVariables(taskKey, { topic: "Семейный бюджет", audience: "женщины 30–55", goal: "PRACTICAL_SOLUTION", channel: "DZEN", concept: "concept-1", brief: "ТЗ", writerProfile: "Профиль" });

  return (
    <div className="animate-fade-up">
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-fog">
        <Link href="/settings" className="hover:text-paper">Настройки</Link>
        <span>→</span>
        <span>Промпты</span>
        <span>→</span>
        <span className="text-paper">{task.title}</span>
      </div>
      <PageHeader
        eyebrow="Prompt Management"
        title="Промпты"
        description="Версии, переменные, предпросмотр и активация. Preview не выполняет model call. Safety layer заблокирован."
      />
      <div className="mb-5 flex flex-wrap gap-2">
        {PROMPT_TASK_CATALOG.map((item) => (
          <Link key={item.key} href={`/prompts?task=${item.key}`} className={`chip !text-[10px] ${item.key === taskKey ? "border-lime/40 text-lime" : ""}`}>
            {item.title}
          </Link>
        ))}
      </div>

      <Section title="Активная версия" description={`Задача: ${task.title} · активная v${active?.version ?? "—"}`}>
        <div className="rounded-lg border border-line p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-paper">{task.title} {task.implemented ? `v${active?.version ?? task.version}` : "· не реализован"}</h3>
            <FieldHelp helpKey="writer.profile" label="Что такое промпт?" />
          </div>
          {task.implemented ? (
            <>
              <p className="mt-2 text-xs text-fog-2 whitespace-pre-wrap">{activeSystem}</p>
              <p className="mt-2 text-[10px] text-fog/60">Prompt Preview modelCalls = 0.</p>
            </>
          ) : (
            <p className="mt-2 text-xs text-amber">Эта задача пока не реализована в Prompt Registry.</p>
          )}
        </div>
      </Section>

      <Section title="Переменные" description="Обязательные и необязательные входные данные.">
        <div className="space-y-2">
          {variables.map((variable) => (
            <div key={variable.key} className="rounded-lg border border-line p-2 text-xs">
              <span className="font-medium text-paper">{variable.title}</span>
              <span className="ml-2 text-[10px] text-fog/60">{variable.required ? "обязательно" : "необязательно"} · пример: {variable.example}</span>
            </div>
          ))}
          {variables.length === 0 && <p className="text-xs text-fog">Переменные не заданы.</p>}
          {missing.length > 0 && (
            <p className="mt-2 text-xs text-rose">Не хватает обязательных переменных: {missing.join(", ")}.</p>
          )}
        </div>
      </Section>

      <Section title="История версий" description="Изменения создают новую версию. Активная версия не перезаписывается.">
        <div className="space-y-2">
          {versions.map((version) => (
            <div key={version.id} className="rounded-lg border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-sm text-paper">v{version.version} {version.active ? "· активная" : ""}</span>
                <span className="text-[10px] text-fog/60">{version.scope} · {version.createdAt.toISOString().slice(0, 16)}</span>
              </div>
              <p className="mt-1 text-xs text-fog-2">{version.changeSummary ?? "—"}</p>
              <details className="mt-2">
                <summary className="cursor-pointer text-xs text-cyan">Экспертные подробности</summary>
                <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-ink/40 p-3 text-xs text-fog-2">{version.system}</pre>
                <p className="mt-2 font-mono text-[10px] text-fog/60">ID: {version.id} · provenance: {version.provenanceJson}</p>
              </details>
              {!version.active && (
                <div className="mt-2 flex gap-2">
                  <ActionForm action={activatePromptVersionAction} submitLabel="Активировать" className="inline-block">
                    <input type="hidden" name="taskKey" value={taskKey} />
                    <input type="hidden" name="versionId" value={version.id} />
                  </ActionForm>
                  <ActionForm action={restorePromptVersionAction} submitLabel="Восстановить как новую версию" className="inline-block">
                    <input type="hidden" name="taskKey" value={taskKey} />
                    <input type="hidden" name="system" value={version.system} />
                    <input type="hidden" name="changeSummary" value={`Restored v${version.version}`} />
                  </ActionForm>
                </div>
              )}
            </div>
          ))}
          {versions.length === 0 && <p className="text-xs text-fog">Версий пока нет. Создайте редактируемую копию.</p>}
        </div>
      </Section>

      <Section title="Создать редактируемую копию" description="Копия неактивна до явной активации. Активная версия не изменяется.">
        <ActionForm action={createEditableCopyAction} submitLabel="Сохранить как новую неактивную версию">
          <input type="hidden" name="taskKey" value={taskKey} />
          <label className="block text-xs text-fog">Инструкция (system)
            <textarea name="system" className="field mt-1 min-h-40 font-mono" defaultValue={activeSystem} />
          </label>
          <label className="mt-2 block text-xs text-fog">Описание изменения
            <input name="changeSummary" className="field mt-1" placeholder="Например: смягчить тон" />
          </label>
          <input type="hidden" name="scope" value="PROJECT" />
        </ActionForm>
      </Section>
    </div>
  );
}
