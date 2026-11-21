"use client";

import { useActionState, useState } from "react";
import type { ActionState } from "@/lib/action-result";
import {
  TOPIC_SCORE_CRITERIA,
  TOPIC_SCORE_NOTE,
  topicScoreWeightTotal,
  type TopicScoreCriterionKey,
  type TopicScoreWeights,
} from "@/lib/topic-score";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

export function TopicScoreWeightsForm({
  action,
  weights,
}: {
  action: Action;
  weights: TopicScoreWeights;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const [values, setValues] = useState<TopicScoreWeights>(weights);
  const total = topicScoreWeightTotal(values);

  return (
    <form action={formAction} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {TOPIC_SCORE_CRITERIA.map((criterion) => (
          <div key={criterion.key} className="rounded-lg border border-line-soft bg-ink/30 p-3">
            <label className="label !mb-1" htmlFor={`weight-${criterion.key}`}>
              {criterion.label}
            </label>
            <div className="flex items-center gap-2">
              <input
                id={`weight-${criterion.key}`}
                name={criterion.key}
                type="number"
                min={0}
                max={100}
                step={1}
                className="field !py-1.5 font-mono"
                value={values[criterion.key]}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    [criterion.key as TopicScoreCriterionKey]: Number(event.target.value || 0),
                  }))
                }
                required
              />
              <span className="text-[11px] text-fog">%</span>
            </div>
            <p className="mt-1 text-[9px] leading-relaxed text-fog/60">{criterion.hint}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-soft bg-ink/20 px-3 py-2.5">
        <div className="text-[11px]">
          <span className="text-fog">Сумма весов: </span>
          <span className={`font-mono ${total === 100 ? "text-lime" : "text-rose"}`}>{total}%</span>
          {total !== 100 && (
            <span className="ml-2 text-[10px] text-rose">Для сохранения нужна ровно 100%.</span>
          )}
        </div>
        <button type="submit" className="btn btn-primary" disabled={pending || total !== 100}>
          {pending ? "Сохраняем…" : "Сохранить веса"}
        </button>
      </div>

      <p className="text-[10px] leading-relaxed text-amber">{TOPIC_SCORE_NOTE}</p>

      {state && (
        <div
          className={`rounded-lg border px-3 py-2 text-[11px] leading-relaxed ${
            state.ok
              ? "border-lime/25 bg-lime/10 text-lime"
              : "border-rose/25 bg-rose/10 text-rose"
          }`}
        >
          {state.message}
        </div>
      )}
    </form>
  );
}
