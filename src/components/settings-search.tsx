"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { searchSettings } from "@/lib/settings-search";

export function SettingsSearch() {
  const [query, setQuery] = useState("");
  const results = useMemo(() => searchSettings(query), [query]);

  return (
    <div className="mb-5">
      <label className="block text-xs text-fog" htmlFor="settings-search">
        Найти настройку
      </label>
      <input
        id="settings-search"
        type="search"
        className="field mt-1"
        placeholder="Например: автор, стиль, промпт, стоимость, токены"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {query.trim() && (
        <div className="mt-2 space-y-1">
          {results.length === 0 && <p className="text-xs text-fog">Ничего не найдено.</p>}
          {results.map((item) => (
            <Link key={item.key} href={item.route} className="block rounded-lg border border-line bg-panel/40 p-2 text-xs text-fog-2 hover:border-lime/30">
              <span className="font-medium text-paper">{item.title}</span>
              <span className="ml-2 text-[10px] text-fog/60">{item.route}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
