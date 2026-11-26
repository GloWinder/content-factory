"use client";

import { useState } from "react";
import { useActionState } from "react";
import { createEditableCopyAction } from "@/actions/prompt-versioning";
import { useUnsavedChangesGuard } from "@/components/unsaved-changes-guard";
import type { ActionState } from "@/lib/action-result";

export function PromptEditorForm({ taskKey, initialSystem }: { taskKey: string; initialSystem: string }) {
  const guard = useUnsavedChangesGuard(initialSystem);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const submit = async (_prev: ActionState, formData: FormData): Promise<ActionState> => {
    const result = await createEditableCopyAction(null, formData);
    if (result?.ok) guard.markSaved();
    return result;
  };
  const [state, formAction, pending] = useActionState(submit, null);

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="taskKey" value={taskKey} />
      <label className="block text-xs text-fog">
        Инструкция (system)
        <textarea
          name="system"
          className="field mt-1 min-h-40 font-mono"
          value={guard.value}
          onChange={(event) => guard.onChange(event.target.value)}
        />
      </label>
      <label className="block text-xs text-fog">
        Описание изменения
        <input name="changeSummary" className="field mt-1" placeholder="Например: смягчить тон" />
      </label>
      <input type="hidden" name="scope" value="PROJECT" />

      {guard.dirty && (
        <div className="rounded-lg border border-amber/30 bg-amber/10 p-2 text-xs text-amber">
          Есть несохранённые изменения. Если уйти со страницы, они будут потеряны.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending || !guard.dirty}>
          {pending ? "Сохраняется…" : "Сохранить новую неактивную версию"}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (guard.dirty) setConfirmLeave(true);
            else guard.reset();
          }}
        >
          Отмена
        </button>
        {guard.dirty && <span className="text-xs text-amber">Есть несохранённые изменения</span>}
      </div>

      {state && (
        <div className={`rounded-lg border px-3 py-2 text-xs ${state.ok ? "border-lime/25 bg-lime/10 text-lime" : "border-rose/25 bg-rose/10 text-rose"}`}>
          {state.message}
        </div>
      )}

      {confirmLeave && (
        <div className="rounded-lg border border-line bg-panel p-3 text-xs text-fog-2">
          <p>Есть несохранённые изменения. Если уйти, они будут потеряны.</p>
          <div className="mt-2 flex gap-2">
            <button type="button" className="btn btn-primary !px-2 !py-1 !text-[10px]" onClick={() => setConfirmLeave(false)}>Остаться</button>
            <button type="button" className="btn !px-2 !py-1 !text-[10px]" onClick={() => { guard.reset(); setConfirmLeave(false); }}>Уйти без сохранения</button>
          </div>
        </div>
      )}
    </form>
  );
}
