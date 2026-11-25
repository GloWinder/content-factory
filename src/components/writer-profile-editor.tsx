"use client";

import { useState } from "react";
import { ActionForm, ActionButton } from "@/components/action-form";
import {
  applyWriterPresetAction,
  assignWriterProfileToArticleAction,
  createPromptModifierAction,
  deletePromptModifierAction,
  updatePromptModifierAction,
  updateWriterProfileAction,
} from "@/actions/writer-prompt-modifiers";
import { WRITER_PRESETS } from "@/lib/writer-prompt-modifiers";
import type { CompiledWriterPrompt, PromptModifier, WriterProfile } from "@/lib/writer-prompt-modifiers";

const CATEGORIES = ["TONE", "AUDIENCE", "STYLE", "STRUCTURE", "OPENING", "RETENTION", "CTA", "LENGTH", "FACTUALITY", "VOCABULARY", "FORBIDDEN_PATTERN", "CUSTOM"];
const STRENGTHS = ["REQUIRED", "PREFERRED", "OPTIONAL", "FORBIDDEN"];
const SCOPES = ["PROJECT", "ARTICLE"];

export function WriterProfileEditor({
  profile,
  modifiers,
  articles,
  compiled,
  presets,
}: {
  profile: WriterProfile;
  modifiers: PromptModifier[];
  articles: Array<{ id: string; title: string }>;
  compiled: CompiledWriterPrompt;
  presets: typeof WRITER_PRESETS;
}) {
  const [selectedPreset, setSelectedPreset] = useState("");

  return (
    <div className="space-y-6">
      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-paper">Профиль написания</h2>
        <p className="mt-2 text-sm text-fog">Как Writer будет писать статьи проекта. Настройки детерминированно собираются в prompt и сохраняются с версией профиля.</p>
        <ActionForm action={updateWriterProfileAction} submitLabel="Сохранить профиль" className="mt-4">
          <input type="hidden" name="profileId" value={profile.id} />
          <div className="grid gap-3 md:grid-cols-2">
            <label className="block text-xs text-fog">Название
              <input name="name" defaultValue={profile.name} className="field mt-1" required />
            </label>
            <label className="block text-xs text-fog">Язык
              <input name="language" defaultValue={profile.language} className="field mt-1" />
            </label>
            <label className="block text-xs text-fog md:col-span-2">Описание
              <textarea name="description" defaultValue={profile.description ?? ""} className="field mt-1 min-h-20" />
            </label>
            <label className="flex items-center gap-2 text-xs text-fog-2">
              <input type="checkbox" name="active" value="true" defaultChecked={profile.active} />
              Профиль активен
            </label>
          </div>
        </ActionForm>
      </section>

      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-paper">Готовые стили</h2>
        <p className="mt-2 text-sm text-fog">Preset создаёт видимые правила. Повторное применение не создаёт дубликаты.</p>
        <ActionForm action={applyWriterPresetAction} submitLabel="Применить preset" className="mt-4">
          <input type="hidden" name="profileId" value={profile.id} />
          <div className="flex flex-wrap items-end gap-3">
            <label className="block text-xs text-fog">
              Preset
              <select name="presetKey" className="field mt-1" value={selectedPreset} onChange={(event) => setSelectedPreset(event.target.value)}>
                <option value="">Выберите preset</option>
                {presets.map((preset) => <option key={preset.key} value={preset.key}>{preset.name}</option>)}
              </select>
            </label>
            <p className="text-xs text-fog/70">{presets.find((item) => item.key === selectedPreset)?.description ?? ""}</p>
          </div>
        </ActionForm>
      </section>

      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-paper">Добавить правило</h2>
        <ActionForm action={createPromptModifierAction} submitLabel="Добавить правило" className="mt-4">
          <input type="hidden" name="profileId" value={profile.id} />
          <div className="grid gap-3 md:grid-cols-2">
            <label className="block text-xs text-fog">Категория
              <select name="category" className="field mt-1">{CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}</select>
            </label>
            <label className="block text-xs text-fog">Сила
              <select name="strength" className="field mt-1" defaultValue="PREFERRED">{STRENGTHS.map((item) => <option key={item} value={item}>{item}</option>)}</select>
            </label>
            <label className="block text-xs text-fog">Scope
              <select name="scope" className="field mt-1" defaultValue="PROJECT">{SCOPES.map((item) => <option key={item} value={item}>{item}</option>)}</select>
            </label>
            <label className="block text-xs text-fog">Приоритет
              <input name="priority" type="number" min="1" max="10000" defaultValue="100" className="field mt-1" />
            </label>
            <label className="block text-xs text-fog md:col-span-2">Инструкция
              <textarea name="instruction" className="field mt-1 min-h-20" required />
            </label>
            <label className="flex items-center gap-2 text-xs text-fog-2">
              <input type="checkbox" name="enabled" value="true" defaultChecked />
              Правило включено
            </label>
          </div>
        </ActionForm>
      </section>

      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-paper">Правила профиля ({modifiers.length})</h2>
        <div className="mt-4 space-y-3">
          {modifiers.map((modifier) => (
            <details key={modifier.id} className="rounded-lg border border-line p-3">
              <summary className="cursor-pointer text-sm text-paper">
                {modifier.enabled ? "✓" : "○"} {modifier.category} · {modifier.strength} · priority {modifier.priority}
              </summary>
              <p className="mt-2 text-xs text-fog-2">{modifier.instruction}</p>
              <p className="mt-1 text-[10px] text-fog/60">Scope: {modifier.scope} · Source: {modifier.source} · ID: {modifier.id}</p>
              <ActionForm action={updatePromptModifierAction} submitLabel="Обновить правило" className="mt-3">
                <input type="hidden" name="modifierId" value={modifier.id} />
                <div className="grid gap-2 md:grid-cols-4">
                  <select name="category" defaultValue={modifier.category} className="field">{CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}</select>
                  <select name="strength" defaultValue={modifier.strength} className="field">{STRENGTHS.map((item) => <option key={item} value={item}>{item}</option>)}</select>
                  <select name="scope" defaultValue={modifier.scope} className="field">{SCOPES.map((item) => <option key={item} value={item}>{item}</option>)}</select>
                  <input name="priority" type="number" min="1" max="10000" defaultValue={modifier.priority} className="field" />
                </div>
                <textarea name="instruction" defaultValue={modifier.instruction} className="field mt-2 min-h-20" required />
                <label className="mt-2 flex items-center gap-2 text-xs text-fog-2">
                  <input type="checkbox" name="enabled" value="true" defaultChecked={modifier.enabled} />
                  Включено
                </label>
              </ActionForm>
              <ActionButton action={deletePromptModifierAction} fields={{ modifierId: modifier.id }} label="Удалить" variant="danger" className="mt-2" />
            </details>
          ))}
          {modifiers.length === 0 && <p className="text-sm text-fog">Правила отсутствуют.</p>}
        </div>
      </section>

      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-paper">Применить профиль к статье</h2>
        <ActionForm action={assignWriterProfileToArticleAction} submitLabel="Применить" className="mt-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="block text-xs text-fog">
              Статья
              <select name="articleId" className="field mt-1">
                <option value="">Выберите статью</option>
                {articles.map((article) => <option key={article.id} value={article.id}>{article.title}</option>)}
              </select>
            </label>
            <input type="hidden" name="profileId" value={profile.id} />
          </div>
        </ActionForm>
      </section>

      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-paper">Итоговое редакторское резюме</h2>
        <p className="mt-2 text-sm text-fog-2">{compiled.resolvedInstructions.length} инструкций, {compiled.modifierIds.length} активных правил, hash {compiled.compiledHash}.</p>
        {compiled.preservationWarnings.length > 0 && (
          <div className="mt-3 rounded-lg border border-amber/30 bg-amber/10 p-3 text-sm text-amber">
            <p className="font-medium">Внимание: instructions или Brief изменяют параметры Concept.</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
              {compiled.preservationWarnings.map((warning) => <li key={warning}>{warning}</li>)}
            </ul>
          </div>
        )}
        <div className="mt-3 space-y-3">
          {compiled.sections.map((section) => (
            <div key={section.title} className="rounded-lg border border-line p-3">
              <h3 className="text-xs font-medium uppercase tracking-wider text-fog/60">{section.title}</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-fog-2">
                {section.items.map((item, index) => <li key={`${section.title}-${index}`}>{item}</li>)}
              </ul>
            </div>
          ))}
        </div>
        {compiled.rejectedConflicts.length > 0 && (
          <div className="mt-4 rounded-lg border border-rose/30 bg-rose/10 p-3 text-sm text-rose">
            <p className="font-medium">Обнаружены конфликты обязательных правил.</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
              {compiled.rejectedConflicts.map((conflict, index) => <li key={index}>{conflict.reason}: {conflict.left} ↔ {conflict.right}</li>)}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}