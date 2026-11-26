"use client";

import { useState } from "react";
import { getUxHelp } from "@/lib/ux-help";

export function FieldHelp({ helpKey, label = "Что означает эта настройка?" }: { helpKey: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const help = getUxHelp(helpKey);
  if (!help) return null;

  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full border border-line text-[10px] text-fog hover:text-paper"
      >
        ?
      </button>
      {open && (
        <div className="absolute left-0 top-5 z-20 w-72 rounded-lg border border-line bg-panel p-3 text-xs text-fog-2 shadow-lg">
          <div className="font-medium text-paper">{help.title}</div>
          <p className="mt-1">{help.short}</p>
          {help.effect && <p className="mt-2"><span className="text-fog/60">Влияет:</span> {help.effect}</p>}
          {help.whenToChange && <p className="mt-1"><span className="text-fog/60">Когда менять:</span> {help.whenToChange}</p>}
          {help.safeDefault && <p className="mt-1"><span className="text-fog/60">Безопасное значение:</span> {help.safeDefault}</p>}
          {help.risk && <p className="mt-1"><span className="text-fog/60">Риск:</span> {help.risk}</p>}
          {help.scope && <p className="mt-1"><span className="text-fog/60">Область:</span> {help.scope}</p>}
          {help.costImpact && <p className="mt-1"><span className="text-fog/60">Стоимость:</span> {help.costImpact}</p>}
          {help.docsRoute && <a href={help.docsRoute} className="mt-2 inline-block text-cyan hover:underline">Подробнее</a>}
        </div>
      )}
    </span>
  );
}