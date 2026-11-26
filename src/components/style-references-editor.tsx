"use client";

import { useState } from "react";
import { ActionForm, ActionButton } from "@/components/action-form";
import {
  confirmStyleReferenceAction,
  createStyleReferenceAction,
  deleteStyleReferenceAction,
  updateStyleObservationAction,
} from "@/actions/style-references";
import type { StyleObservation, StyleReference } from "@/lib/style-references";
import { FieldHelp } from "@/components/field-help";

type ReferenceWithObservations = { reference: StyleReference; observations: StyleObservation[] };

export function StyleReferencesEditor({
  profileId,
  references,
  articles,
  versions,
}: {
  profileId: string;
  references: ReferenceWithObservations[];
  articles: Array<{ id: string; title: string; status: string }>;
  versions: Array<{ id: string; version: number; title: string; createdAt: Date; article: { title: string } }>;
}) {
  const [polarity, setPolarity] = useState<"POSITIVE" | "NEGATIVE">("POSITIVE");
  const [sourceMode, setSourceMode] = useState<"TEXT" | "ARTICLE_VERSION">("TEXT");

  return (
    <div className="space-y-6">
      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-paper">Добавить пример стиля <FieldHelp helpKey="style.reference" label="Что такое пример стиля?" /></h2>
        <p className="mt-2 text-sm text-fog">
          Пример используется для анализа наблюдаемых характеристик. Система не должна копировать формулировки, уникальные метафоры или структуру текста.
        </p>
        <ActionForm action={createStyleReferenceAction} submitLabel="Добавить и проанализировать" className="mt-4">
          <div className="grid gap-3 md:grid-cols-2">
            <label className="block text-xs text-fog">Название
              <input name="name" className="field mt-1" required />
            </label>
            <label className="block text-xs text-fog">Тип примера
              <select name="polarity" className="field mt-1" value={polarity} onChange={(event) => setPolarity(event.target.value as "POSITIVE" | "NEGATIVE")}>
                <option value="POSITIVE">Хороший пример</option>
                <option value="NEGATIVE">Плохой пример</option>
              </select>
            </label>
            <label className="block text-xs text-fog">Источник
              <select name="sourceMode" className="field mt-1" value={sourceMode} onChange={(event) => setSourceMode(event.target.value as "TEXT" | "ARTICLE_VERSION")}>
                <option value="TEXT">Вставленный текст</option>
                <option value="ARTICLE_VERSION">Существующая версия статьи</option>
              </select>
            </label>
            <label className="block text-xs text-fog">Разрешённое использование
              <select name="allowedUse" className="field mt-1" defaultValue="STYLE_ANALYSIS_ONLY">
                <option value="STYLE_ANALYSIS_ONLY">Только анализ стиля</option>
                <option value="STRUCTURE_REFERENCE">Структурный референс</option>
                <option value="TONE_REFERENCE">Референс тона</option>
                <option value="NEGATIVE_REFERENCE">Негативный референс</option>
                <option value="PROJECT_EXAMPLE">Пример проекта</option>
              </select>
            </label>
            {sourceMode === "ARTICLE_VERSION" ? (
              <label className="block text-xs text-fog md:col-span-2">ArticleVersion
                <select name="articleVersionId" className="field mt-1">
                  <option value="">Выберите версию</option>
                  {versions.map((version) => (
                    <option key={version.id} value={version.id}>{version.article.title} · v{version.version} · {version.createdAt.toISOString().slice(0, 10)}</option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="block text-xs text-fog md:col-span-2">Текст примера
                <textarea name="sourceText" className="field mt-1 min-h-40" required minLength={40} />
              </label>
            )}
            {sourceMode === "ARTICLE_VERSION" && <input type="hidden" name="sourceText" value="ArticleVersion reference" />}
            <label className="block text-xs text-fog">Права на материал
              <select name="ownershipStatus" className="field mt-1" defaultValue="USER_OWNED">
                <option value="USER_OWNED">Пользовательский</option>
                <option value="LICENSED">Лицензированный</option>
                <option value="THIRD_PARTY">Чужой</option>
                <option value="UNKNOWN">Неизвестно</option>
              </select>
            </label>
            <label className="block text-xs text-fog md:col-span-2">Примечание
              <textarea name="notes" className="field mt-1 min-h-16" />
            </label>
          </div>
        </ActionForm>
      </section>

      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-paper">Референсы ({references.length})</h2>
        <p className="mt-2 text-sm text-fog">Хорошие и плохие примеры разделены. Наблюдения подтверждаются пользователем.</p>
        <div className="mt-4 space-y-4">
          {references.map(({ reference, observations }) => (
            <details key={reference.id} className="rounded-lg border border-line p-4" open={observations.length === 0}>
              <summary className="cursor-pointer text-sm text-paper">
                {reference.polarity === "POSITIVE" ? "Хороший пример" : "Плохой пример"}: {reference.name} · {reference.status} · observations: {observations.length}
              </summary>
              <div className="mt-3 space-y-2 text-xs text-fog-2">
                <div>Тип: {reference.referenceType} · Ownership: {reference.ownershipStatus} · Allowed use: {reference.allowedUse}</div>
                {reference.notes && <div>Примечание: {reference.notes}</div>}
              </div>
              {observations.length > 0 && (
                <ActionForm action={confirmStyleReferenceAction} submitLabel="Добавить выбранные правила в профиль" className="mt-4 space-y-3">
                  <input type="hidden" name="referenceId" value={reference.id} />
                  <input type="hidden" name="profileId" value={profileId} />
                  <input type="hidden" name="allowedUse" value={reference.allowedUse} />
                  <div className="space-y-2">
                    {observations.map((observation) => (
                      <div key={observation.id} className="rounded-lg border border-line p-3">
                        <label className="flex items-start gap-3">
                          <input type="checkbox" name={`selected_${observation.id}`} defaultChecked={observation.selected} className="mt-1" />
                          <span>
                            <span className="text-sm text-paper">{observation.label}</span>
                            <span className="ml-2 text-[10px] text-fog/60">{observation.confidence} · {observation.extractionMethod}{observation.editedByUser ? " · edited" : ""}</span>
                            {observation.description && <p className="mt-1 text-xs text-fog-2">{observation.description}</p>}
                          </span>
                        </label>
                        <ActionForm action={updateStyleObservationAction} submitLabel="Сохранить наблюдение" className="mt-2">
                          <input type="hidden" name="id" value={observation.id} />
                          <input name="label" defaultValue={observation.label} className="field" />
                          <textarea name="description" defaultValue={observation.description ?? ""} className="field mt-2 min-h-16" />
                          <input type="hidden" name="selected" value={observation.selected ? "true" : "false"} />
                        </ActionForm>
                      </div>
                    ))}
                  </div>
                  <input type="hidden" name="submit" value="confirm" />
                </ActionForm>
              )}
              <ActionButton action={deleteStyleReferenceAction} fields={{ referenceId: reference.id }} label="Удалить референс" variant="danger" className="mt-3" />
            </details>
          ))}
          {references.length === 0 && <p className="text-sm text-fog">Референсы пока не добавлены.</p>}
        </div>
      </section>
    </div>
  );
}