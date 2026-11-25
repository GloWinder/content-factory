"use client";

import { useActionState } from "react";
import type { ReactNode } from "react";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

function Message({ state }: { state: ActionState }) {
  if (!state) return null;
  return (
    <div
      className={`rounded-lg border px-3 py-2 text-[11px] leading-relaxed ${
        state.ok
          ? "border-lime/25 bg-lime/10 text-lime"
          : "border-rose/25 bg-rose/10 text-rose"
      }`}
    >
      {state.message}
      {state.fieldErrors && (
        <ul className="mt-1 list-inside list-disc space-y-0.5 opacity-90">
          {Object.entries(state.fieldErrors)
            .flatMap(([field, messages]) => messages.map((message) => `${field}: ${message}`))
            .slice(0, 6)
            .map((line) => (
              <li key={line}>{line}</li>
            ))}
        </ul>
      )}
    </div>
  );
}

export function ActionForm({
  action,
  children,
  submitLabel,
  className = "",
  variant = "primary",
  footer,
  resetOnSuccess = false,
  disabled = false,
}: {
  action: Action;
  children: ReactNode;
  submitLabel: string;
  className?: string;
  variant?: "primary" | "default" | "danger";
  footer?: ReactNode;
  resetOnSuccess?: boolean;
  disabled?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const buttonClass =
    variant === "primary" ? "btn btn-primary" : variant === "danger" ? "btn btn-danger" : "btn";

  return (
    <form
      action={formAction}
      className={`space-y-3 ${className}`}
      key={resetOnSuccess && state?.ok ? state.message : undefined}
    >
      {children}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={buttonClass} disabled={pending || disabled}>
          {pending ? "Выполняем…" : disabled ? "Недоступно" : submitLabel}
        </button>
        {footer}
      </div>
      <Message state={state} />
    </form>
  );
}

export function ActionButton({
  action,
  fields,
  label,
  variant = "default",
  confirmText,
  className = "",
  disabled = false,
}: {
  action: Action;
  fields: Record<string, string>;
  label: string;
  variant?: "default" | "primary" | "danger" | "ghost";
  confirmText?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const cls =
    variant === "primary"
      ? "btn btn-primary"
      : variant === "danger"
        ? "btn btn-danger"
        : variant === "ghost"
          ? "btn btn-ghost"
          : "btn";

  return (
    <form
      action={formAction}
      className={`inline-flex flex-col items-start gap-1 ${className}`}
      onSubmit={(event) => {
        if (confirmText && !window.confirm(confirmText)) {
          event.preventDefault();
        }
      }}
    >
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <button type="submit" className={`${cls} !px-2.5 !py-1.5 !text-[11px]`} disabled={pending || disabled}>
        {pending ? "…" : label}
      </button>
      {state && (
        <span
          className={`max-w-[220px] text-[10px] leading-tight ${
            state.ok ? "text-lime/80" : "text-rose/90"
          }`}
        >
          {state.message}
        </span>
      )}
    </form>
  );
}

export function InlineAction({
  action,
  fields,
  children,
  submitLabel,
  className = "",
}: {
  action: Action;
  fields: Record<string, string>;
  children?: ReactNode;
  submitLabel: string;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className={`space-y-2 ${className}`}>
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
      <button type="submit" className="btn btn-primary !px-3 !py-1.5 !text-[11px]" disabled={pending}>
        {pending ? "…" : submitLabel}
      </button>
      <Message state={state} />
    </form>
  );
}
