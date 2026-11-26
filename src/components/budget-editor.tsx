"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { upsertTokenBudgetAction } from "@/actions/token-efficiency";
import { FieldHelp } from "@/components/field-help";

type Budget = {
  id: string;
  environment: string;
  scopeType: string;
  scopeValue: string | null;
  periodType: string;
  limitType: string;
  limitValue: number;
  warningThreshold: number | null;
  action: string;
  enabled: boolean;
  version: number;
};

const SCOPE_OPTIONS = ["GLOBAL", "PROJECT", "ENVIRONMENT", "ROLE", "AGENT", "TASK_TYPE", "MODEL", "JOB"];
const PERIOD_OPTIONS = ["DAY", "WEEK", "MONTH"];
const LIMIT_OPTIONS = ["CALL_COUNT", "INPUT_TOKENS", "OUTPUT_TOKENS", "TOTAL_TOKENS", "LIST_COST", "PROVIDER_COST"];
const ACTION_LABELS: Record<string, string> = {
  WARN: "WARN — Предупредить",
  REQUIRE_APPROVAL: "REQUIRE_APPROVAL — Запросить подтверждение",
  PAUSE: "PAUSE — Приостановить",
  BLOCK: "BLOCK — Заблокировать",
};
const SCOPE_NEEDS_VALUE = new Set(["ROLE", "AGENT", "TASK_TYPE", "MODEL", "ENVIRONMENT"]);

function emptyState(editBudget?: Budget | null) {
  return {
    scopeType: editBudget?.scopeType ?? "",
    scopeValue: editBudget?.scopeValue ?? "",
    periodType: editBudget?.periodType ?? "",
    limitType: editBudget?.limitType ?? "",
    limitValue: editBudget ? String(editBudget.limitValue) : "",
    warningThreshold: editBudget?.warningThreshold == null ? "" : String(editBudget.warningThreshold),
    action: editBudget?.action ?? "",
    enabled: editBudget?.enabled ?? true,
  };
}

function sameComposite(left: Budget, values: ReturnType<typeof emptyState>) {
  return (
    left.scopeType === values.scopeType &&
    (left.scopeValue ?? "") === values.scopeValue.trim() &&
    left.periodType === values.periodType &&
    left.limitType === values.limitType
  );
}

export function BudgetEditor({
  environment,
  editBudget,
  budgets = [],
  readinessStatus,
  readinessBlockers = [],
}: {
  environment: string;
  editBudget?: Budget | null;
  budgets?: Budget[];
  readinessStatus?: string;
  readinessBlockers?: string[];
}) {
  const [values, setValues] = useState(emptyState(editBudget));
  const [state, formAction, pending] = useActionState(upsertTokenBudgetAction, null);
  const isEdit = Boolean(editBudget);
  const router = useRouter();
  const lastSavedRef = useRef<string | null>(null);

  const editBudgetId = editBudget?.id;
  useEffect(() => {
    if (editBudgetId) {
      document.getElementById("budget-editor")?.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }, [editBudgetId]);

  useEffect(() => {
    if (!state?.ok) return;
    const match = budgets.find((budget) => sameComposite(budget, values));
    if (!match || lastSavedRef.current === match.id) return;
    lastSavedRef.current = match.id;
    const params = new URLSearchParams({ tab: "budgets", environment, saved: match.id });
    if (isEdit) params.set("edit", match.id);
    router.replace(`/token-efficiency?${params.toString()}`);
  }, [state, budgets, values, environment, isEdit, router]);

  const requiredFilled =
    values.scopeType.trim() !== "" &&
    values.periodType.trim() !== "" &&
    values.limitType.trim() !== "" &&
    values.limitValue.trim() !== "" &&
    values.action.trim() !== "";

  const compositeKey = `${values.scopeType || "—"}${values.scopeValue.trim() ? ` / ${values.scopeValue.trim()}` : ""} / ${values.periodType || "—"} / ${values.limitType || "—"}`;
  const scopeValueDisabled = !SCOPE_NEEDS_VALUE.has(values.scopeType);
  const duplicateBudget = !isEdit ? budgets.find((budget) => sameComposite(budget, values)) ?? null : null;

  return (
    <>
      <div data-testid="budget-readiness-preview" className="mb-3 rounded-lg border border-cyan/20 bg-cyan/[0.05] p-2 text-[10px] text-cyan">
        Readiness preview: {readinessStatus ?? "UNKNOWN"}
        {readinessBlockers.length ? ` — ${readinessBlockers.join("; ")}` : " — model calls не выполняются"}
      </div>
      {duplicateBudget && (
        <div className="mb-3 rounded-lg border border-amber/30 bg-amber/10 p-2 text-[10px] text-amber">
          Такой budget уже существует: {duplicateBudget.scopeType}/{duplicateBudget.periodType}/{duplicateBudget.limitType}.
          <Link
            href={`/token-efficiency?tab=budgets&environment=${encodeURIComponent(environment)}&edit=${duplicateBudget.id}`}
            className="ml-2 underline"
          >
            Открыть существующий для редактирования
          </Link>
        </div>
      )}
      <form action={formAction} className="mt-4 space-y-3">
        <input type="hidden" name="environment" value={environment} />
        {editBudget && <input type="hidden" name="budgetId" value={editBudget.id} />}
        {editBudget && <input type="hidden" name="expectedVersion" value={editBudget.version} />}
        {editBudget && <input type="hidden" name="scopeType" value={editBudget.scopeType} />}
        {editBudget && <input type="hidden" name="scopeValue" value={editBudget.scopeValue ?? ""} />}
        {editBudget && <input type="hidden" name="periodType" value={editBudget.periodType} />}
        {editBudget && <input type="hidden" name="limitType" value={editBudget.limitType} />}
        <div className="rounded-lg border border-line-soft bg-ink/30 p-3 text-xs text-fog-2">
          <div className="font-medium text-paper">{isEdit ? "Редактирование бюджета" : "Создание бюджета"}</div>
          <div className="mt-1 font-mono text-[10px] text-cyan">{compositeKey}</div>
          {isEdit && editBudget && (
            <div className="mt-2 grid gap-1 text-[10px] text-fog">
              <div>Было: limit {editBudget.limitValue}, action {editBudget.action}, enabled {String(editBudget.enabled)}</div>
              <div>Будет: limit {values.limitValue || "—"}, action {values.action || "—"}, enabled {String(values.enabled)}</div>
            </div>
          )}
          {!isEdit && <div className="mt-2 text-[10px] text-fog">Будет создан новый budget с указанным composite key.</div>}
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block text-[10px] text-fog">
            Scope
            <select
              name="scopeType"
              className="field mt-1"
              value={values.scopeType}
              onChange={(event) => setValues((current) => ({ ...current, scopeType: event.target.value, scopeValue: SCOPE_NEEDS_VALUE.has(event.target.value) ? current.scopeValue : "" }))}
              disabled={isEdit}
            >
              <option value="">Выберите scope</option>
              {SCOPE_OPTIONS.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label className="block text-[10px] text-fog">
            Scope value
            <input
              name="scopeValue"
              className="field mt-1"
              value={values.scopeValue}
              onChange={(event) => setValues((current) => ({ ...current, scopeValue: event.target.value }))}
              disabled={scopeValueDisabled || isEdit}
              placeholder={scopeValueDisabled ? "Не требуется для этого scope" : "например, WRITER_MODEL или model id"}
            />
            <span className="mt-1 block text-[9px] text-fog/60">
              {scopeValueDisabled ? "Для PROJECT/GLOBAL оставьте пустым; значение 8 вводить в Limit value, а не сюда." : "Только для ROLE/AGENT/TASK_TYPE/MODEL/ENVIRONMENT."}
            </span>
          </label>
          <label className="block text-[10px] text-fog">
            Period
            <select
              name="periodType"
              className="field mt-1"
              value={values.periodType}
              onChange={(event) => setValues((current) => ({ ...current, periodType: event.target.value }))}
              disabled={isEdit}
            >
              <option value="">Выберите period</option>
              {PERIOD_OPTIONS.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label className="block text-[10px] text-fog">
            Limit type
            <select
              name="limitType"
              className="field mt-1"
              value={values.limitType}
              onChange={(event) => setValues((current) => ({ ...current, limitType: event.target.value }))}
              disabled={isEdit}
            >
              <option value="">Выберите limit</option>
              {LIMIT_OPTIONS.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label className="block text-[10px] text-fog">
            Limit value
            <FieldHelp helpKey="budget.limitValue" label="Что означает значение лимита?" />
            <input
              name="limitValue"
              type="number"
              step="0.000001"
              min="0"
              className="field mt-1"
              value={values.limitValue}
              onChange={(event) => setValues((current) => ({ ...current, limitValue: event.target.value }))}
            />
          </label>
          <label className="block text-[10px] text-fog">
            Warning threshold
            <input
              name="warningThreshold"
              type="number"
              step="0.05"
              min="0"
              max="1"
              className="field mt-1"
              value={values.warningThreshold}
              onChange={(event) => setValues((current) => ({ ...current, warningThreshold: event.target.value }))}
            />
          </label>
          <label className="block text-[10px] text-fog">
            Action
            <FieldHelp helpKey="budget.action" label="Что означает действие при превышении?" />
            <select
              name="action"
              className="field mt-1"
              value={values.action}
              onChange={(event) => setValues((current) => ({ ...current, action: event.target.value }))}
            >
              <option value="">Выберите action</option>
              {Object.entries(ACTION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            {values.action === "BLOCK" && <span className="mt-1 block text-[9px] text-rose">Следующий вызов будет запрещён при превышении лимита.</span>}
          </label>
          <label className="flex items-center gap-2 text-[10px] text-fog-2">
            <input type="hidden" name="enabled" value="false" />
            <input
              type="checkbox"
              name="enabled"
              value="true"
              checked={values.enabled}
              onChange={(event) => setValues((current) => ({ ...current, enabled: event.target.checked }))}
            />
            Budget включён
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className="btn btn-primary" disabled={pending || !requiredFilled || Boolean(duplicateBudget)}>
            {pending ? "Выполняем…" : isEdit ? "Сохранить изменения" : "Создать бюджет"}
          </button>
          {isEdit && (
            <Link href={`/token-efficiency?tab=budgets&environment=${encodeURIComponent(environment)}`} className="btn">
              Отмена
            </Link>
          )}
        </div>
        {state && (
          <div className={`rounded-lg border px-3 py-2 text-[11px] leading-relaxed ${state.ok ? "border-lime/25 bg-lime/10 text-lime" : "border-rose/25 bg-rose/10 text-rose"}`}>
            {state.message}
          </div>
        )}
      </form>
    </>
  );
}