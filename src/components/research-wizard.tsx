"use client";

import { useActionState, useState } from "react";
import { createComprehensiveResearchAction } from "@/actions/comprehensive-research";
import {
  COMPREHENSIVE_BLOCKS,
  getDefaultBlockLimits,
  getDefaultTotalLimit,
  sumBlockLimits,
} from "@/lib/comprehensive-config";

const DEPTHS = [
  { value: "quick", label: "Быстро", hint: "1–2 конкурента, до 70 результатов" },
  { value: "standard", label: "Стандарт", hint: "3–5 конкурентов, до 120 результатов" },
  { value: "deep", label: "Глубоко", hint: "5–10 конкурентов, до 220 результатов" },
];

function toLimitStrings(limits: Record<string, number>): Record<string, string> {
  return Object.fromEntries(Object.entries(limits).map(([key, value]) => [key, String(value)]));
}

export function ResearchWizard() {
  const [step, setStep] = useState(0);
  const [values, setValues] = useState({
    productService: "",
    targetAudience: "",
    region: "Россия",
    seedQueries: "",
    competitors: "",
    depth: "standard",
    maxResults: String(getDefaultTotalLimit("standard")),
  });
  const [limits, setLimits] = useState<Record<string, string>>(() =>
    toLimitStrings(getDefaultBlockLimits("standard")),
  );
  const [state, formAction, pending] = useActionState(createComprehensiveResearchAction, null);

  function set<K extends keyof typeof values>(key: K, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function setDepth(depth: string) {
    setValues((current) => ({
      ...current,
      depth,
      maxResults: String(getDefaultTotalLimit(depth)),
    }));
    setLimits(toLimitStrings(getDefaultBlockLimits(depth)));
  }

  function setLimit(key: string, value: string) {
    setLimits((current) => ({ ...current, [key]: value }));
  }

  const stepOneReady =
    values.productService.trim().length > 0 &&
    values.targetAudience.trim().length > 0 &&
    values.region.trim().length > 0;

  const numericLimits = Object.fromEntries(
    Object.entries(limits).map(([key, value]) => [key, Number(value) || 0]),
  );
  const blockLimitsSum = sumBlockLimits(numericLimits);
  const totalLimit = Number(values.maxResults) || 0;
  const limitsConflict = blockLimitsSum > totalLimit;

  return (
    <div className="grid gap-5 lg:grid-cols-[240px_1fr]">
      <aside className="panel h-fit p-4">
        <div className="font-mono text-[9px] uppercase tracking-wider text-fog/60">Шаги мастера</div>
        <div className="mt-3 space-y-2">
          {[
            ["1", "Контекст", "Продукт, аудитория, регион"],
            ["2", "Запросы и конкуренты", "Исходные данные"],
            ["3", "Глубина", "Объём и запуск"],
          ].map(([number, title, hint], index) => (
            <div
              key={number}
              className={`rounded-lg border px-3 py-2 ${
                index === step
                  ? "border-lime/30 bg-lime/[0.06]"
                  : "border-line-soft bg-ink/30"
              }`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`grid h-5 w-5 place-items-center rounded font-mono text-[9px] ${
                    index < step
                      ? "bg-lime/15 text-lime"
                      : index === step
                        ? "bg-white/10 text-paper"
                        : "bg-white/5 text-fog/60"
                  }`}
                >
                  {index < step ? "✓" : number}
                </span>
                <span className="text-[11px] text-fog-2">{title}</span>
              </div>
              <div className="mt-1 pl-7 text-[9px] text-fog/60">{hint}</div>
            </div>
          ))}
        </div>
        <div className="mt-4 rounded-lg border border-line bg-ink/30 p-3 text-[10px] leading-relaxed text-fog">
          Все 7 блоков обязательны. Исследование нельзя завершить, пока не собраны Wordstat, выдача,
          конкуренты, боли, потребности, решения и пробелы.
        </div>
      </aside>

      <div className="panel p-5 sm:p-6">
        <form action={formAction} className="space-y-4">
          <div className={step === 0 ? "space-y-3" : "hidden"}>
            <div>
              <label className="label" htmlFor="productService">
                Продукт или услуга
              </label>
              <input
                id="productService"
                name="productService"
                className="field"
                value={values.productService}
                onChange={(event) => set("productService", event.target.value)}
                placeholder="Что продаём. Только факты, без выдуманных преимуществ."
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="targetAudience">
                Целевая аудитория
              </label>
              <textarea
                id="targetAudience"
                name="targetAudience"
                className="field min-h-24"
                value={values.targetAudience}
                onChange={(event) => set("targetAudience", event.target.value)}
                placeholder="Сегменты, роли, отрасли, размер бизнеса."
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="region">
                Регион
              </label>
              <input
                id="region"
                name="region"
                className="field"
                value={values.region}
                onChange={(event) => set("region", event.target.value)}
                required
              />
            </div>
          </div>

          <div className={step === 1 ? "space-y-3" : "hidden"}>
            <div>
              <label className="label" htmlFor="seedQueries">
                Исходные запросы
              </label>
              <textarea
                id="seedQueries"
                name="seedQueries"
                className="field min-h-28"
                value={values.seedQueries}
                onChange={(event) => set("seedQueries", event.target.value)}
                placeholder="По одной фразе в строке. Если пусто — агент возьмёт их из контекста."
              />
              <p className="mt-1 text-[9px] text-fog/60">
                Для Wordstat лучше давать широкие фразы без операторов.
              </p>
            </div>
            <div>
              <label className="label" htmlFor="competitors">
                Известные конкуренты
              </label>
              <textarea
                id="competitors"
                name="competitors"
                className="field min-h-28"
                value={values.competitors}
                onChange={(event) => set("competitors", event.target.value)}
                placeholder="Названия и ссылки, по одному на строку. Если неизвестны — оставьте пусто; агент найдёт по выдаче."
              />
            </div>
          </div>

          <div className={step === 2 ? "space-y-3" : "hidden"}>
            <div>
              <label className="label" htmlFor="depth">
                Глубина исследования
              </label>
              <select
                id="depth"
                name="depth"
                className="field"
                value={values.depth}
                onChange={(event) => setDepth(event.target.value)}
              >
                {DEPTHS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label} — {item.hint}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="maxResults">
                Общий safety-limit исследования
              </label>
              <input
                id="maxResults"
                name="maxResults"
                type="number"
                min={10}
                max={1000}
                className="field"
                value={values.maxResults}
                onChange={(event) => set("maxResults", event.target.value)}
              />
              <p className="mt-1 text-[9px] text-fog/60">
                Жёсткий предел по всем блокам. Когда он достигнут, блоки помечаются truncated, а
                исследование — PARTIAL. Минимум 10, максимум 1000.
              </p>
            </div>

            <div className="rounded-lg border border-line bg-ink/30 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-mono text-[9px] uppercase tracking-wider text-lime">
                    Лимиты по блокам
                  </div>
                  <p className="mt-0.5 text-[9px] text-fog/60">
                    Настраиваются отдельно. Находки не объединяются ради лимита.
                  </p>
                </div>
                <span className="font-mono text-[9px] text-fog-2">
                  сумма: {blockLimitsSum} / {totalLimit}
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {COMPREHENSIVE_BLOCKS.map((block) => (
                  <label key={block.key} className="block">
                    <span className="mb-1 block text-[10px] text-fog-2">{block.title}</span>
                    <input
                      type="number"
                      name={`limit_${block.key}`}
                      min={1}
                      max={200}
                      className="field"
                      value={limits[block.key] ?? ""}
                      onChange={(event) => setLimit(block.key, event.target.value)}
                      required
                    />
                  </label>
                ))}
              </div>
              {limitsConflict && (
                <p className="mt-2 rounded-lg border border-amber/25 bg-amber/[0.06] px-2.5 py-2 text-[10px] leading-relaxed text-amber">
                  Сумма лимитов блоков больше общего safety-limit. Часть блоков остановится
                  раньше, чем исчерпает свой лимит: это нормально, но проверьте настройку.
                </p>
              )}
            </div>

            <div className="rounded-lg border border-line bg-ink/30 p-3 text-[11px] leading-relaxed text-fog-2">
              <div className="mb-1 font-mono text-[9px] uppercase tracking-wider text-lime">
                Что будет собрано
              </div>
              7 обязательных блоков: Wordstat, поисковая выдача, конкуренты, боли, потребности,
              решения конкурентов и информационные пробелы. Каждый вывод получит метку FOUND,
              INFERRED, EXPERT или UNKNOWN. Если блок достиг лимита, сохранённые находки остаются,
              блок получает truncated, а продолжить его можно кнопкой в карточке исследования.
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
            {step > 0 && (
              <button type="button" className="btn" onClick={() => setStep((value) => value - 1)}>
                ← Назад
              </button>
            )}
            {step < 2 ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={step === 0 && !stepOneReady}
                onClick={() => setStep((value) => Math.min(2, value + 1))}
              >
                Далее →
              </button>
            ) : (
              <button type="submit" className="btn btn-primary" disabled={pending}>
                {pending ? "Создаём…" : "Запустить исследование"}
              </button>
            )}
            <span className="ml-auto font-mono text-[9px] uppercase tracking-wider text-fog/50">
              шаг {step + 1} из 3
            </span>
          </div>

          {state && (
            <div
              className={`rounded-lg border px-3 py-2 text-[11px] ${
                state.ok
                  ? "border-lime/25 bg-lime/10 text-lime"
                  : "border-rose/25 bg-rose/10 text-rose"
              }`}
            >
              {state.message}
              {state.fieldErrors && (
                <ul className="mt-1 list-inside list-disc">
                  {Object.entries(state.fieldErrors)
                    .flatMap(([field, messages]) => messages.map((message) => `${field}: ${message}`))
                    .map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                </ul>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
