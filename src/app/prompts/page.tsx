import { PageHeader, Section } from "@/components/ui";
import { PROMPT_REGISTRY } from "@/lib/model-backed/prompt-registry";
import { FieldHelp } from "@/components/field-help";

export const dynamic = "force-dynamic";
export const metadata = { title: "Промпты" };

export default function PromptsPage() {
  const tasks = Object.values(PROMPT_REGISTRY);

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Prompts"
        title="Промпты"
        description="Реестр задач, версий и итоговых инструкций. Preview не выполняет model call."
        actions={<FieldHelp helpKey="writer.profile" label="Что такое промпт?" />}
      />
      <Section title="Задачи" description="Текущие prompt keys и версии.">
        <div className="space-y-3">
          {tasks.map((task) => (
            <div key={task.id} className="rounded-lg border border-line p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium text-paper">{task.id}</h3>
                <span className="chip !text-[9px]">v{task.version}</span>
              </div>
              <p className="mt-2 text-xs text-fog-2">{task.system}</p>
              <p className="mt-2 font-mono text-[10px] text-fog/60">taskType: {task.taskType}</p>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}