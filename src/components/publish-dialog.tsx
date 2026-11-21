"use client";

import { useActionState, useState } from "react";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

export function PublishDialog({
  action,
  publicationId,
  expectedStatus,
  slug,
  confirmationRequired,
}: {
  action: Action;
  publicationId: string;
  expectedStatus: string;
  slug: string;
  confirmationRequired: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const [open, setOpen] = useState(false);
  const phrase = `ПОДТВЕРЖДАЮ ПУБЛИКАЦИЮ: ${slug}`;

  if (!confirmationRequired) {
    return (
      <form action={formAction} className="inline-flex flex-col items-start gap-1">
        <input type="hidden" name="publicationId" value={publicationId} />
        <input type="hidden" name="expectedStatus" value={expectedStatus} />
        <button type="submit" className="btn btn-danger !px-2.5 !py-1.5 !text-[11px]" disabled={pending}>
          {pending ? "Публикуем…" : "Опубликовать"}
        </button>
        {state && (
          <span className={`text-[10px] ${state.ok ? "text-lime/80" : "text-rose/90"}`}>
            {state.message}
          </span>
        )}
      </form>
    );
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-danger !px-2.5 !py-1.5 !text-[11px]"
        onClick={() => setOpen(true)}
      >
        Опубликовать
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-ink/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="publish-dialog-title"
        >
          <div className="w-full max-w-lg rounded-xl border border-rose/30 bg-panel p-5 shadow-2xl">
            <div className="text-[10px] uppercase tracking-wider text-rose">
              Окончательное подтверждение
            </div>
            <h2 id="publish-dialog-title" className="mt-1 text-base font-semibold text-paper">
              Опубликовать материал в CMS?
            </h2>
            <p className="mt-2 text-[11px] leading-relaxed text-fog-2">
              Будет вызван WordPress с командой publish. После публикации материал станет доступен
              на сайте. Введите точную фразу:
            </p>
            <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-rose/20 bg-rose/[0.06] p-2 text-[10px] text-rose">
              {phrase}
            </pre>
            <form action={formAction} className="mt-3 space-y-3">
              <input type="hidden" name="publicationId" value={publicationId} />
              <input type="hidden" name="expectedStatus" value={expectedStatus} />
              <input
                name="confirmation"
                className="field font-mono"
                placeholder={phrase}
                aria-label="Фраза подтверждения публикации"
                required
                autoFocus
              />
              <input
                name="note"
                className="field"
                placeholder="Комментарий к публикации"
                aria-label="Комментарий к публикации"
              />
              <div className="flex flex-wrap justify-end gap-2">
                {!state?.ok && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setOpen(false)}
                    disabled={pending}
                  >
                    Отмена
                  </button>
                )}
                {!state?.ok ? (
                  <button type="submit" className="btn btn-danger" disabled={pending}>
                    {pending ? "Публикуем…" : "Подтвердить и опубликовать"}
                  </button>
                ) : (
                  <button type="button" className="btn btn-primary" onClick={() => setOpen(false)}>
                    Закрыть
                  </button>
                )}
              </div>
              {state && !state.ok && (
                <div className="rounded-lg border border-rose/25 bg-rose/10 px-3 py-2 text-[11px] text-rose">
                  {state.message}
                </div>
              )}
              {state?.ok && (
                <div className="rounded-lg border border-lime/25 bg-lime/10 px-3 py-2 text-[11px] text-lime">
                  {state.message}
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {state && (
        <span className={`mt-1 block text-[10px] ${state.ok ? "text-lime/80" : "text-rose/90"}`}>
          {state.message}
        </span>
      )}
    </>
  );
}
