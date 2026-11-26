"use client";

import { useMemo, useState } from "react";
import { ActionForm, ActionButton } from "@/components/action-form";
import {
  applyWriterPresetAction,
  assignWriterProfileToArticleAction,
  createPromptModifierAction,
  deletePromptModifierAction,
  restoreDefaultModifiersAction,
  updatePromptModifierAction,
  updateWriterProfileAction,
} from "@/actions/writer-prompt-modifiers";
import { WRITER_PRESETS, cleanInstruction, isProtectedModifier, pluralizeInstructions } from "@/lib/writer-prompt-modifiers";
import { FieldHelp } from "@/components/field-help";
import type { CompiledWriterPrompt, PromptModifier, WriterProfile } from "@/lib/writer-prompt-modifiers";

const CATEGORIES = ["TONE", "AUDIENCE", "STYLE", "STRUCTURE", "OPENING", "RETENTION", "CTA", "LENGTH", "FACTUALITY", "VOCABULARY", "FORBIDDEN_PATTERN", "CUSTOM"];
const STRENGTHS = ["REQUIRED", "PREFERRED", "OPTIONAL", "FORBIDDEN"];
const SCOPES = ["PROJECT", "ARTICLE"];

const STRENGTH_LABELS: Record<string, string> = {
  REQUIRED: "обязательно",
  PREFERRED: "желательно",
  OPTIONAL: "можно использовать",
  FORBIDDEN: "запрещено",
};

const SCOPE_LABELS: Record<string, string> = {
  PROJECT: "для всех статей проекта",
  ARTICLE: "только для этой статьи",
};

const SOURCE_LABELS: Record<string, string> = {
  PROJECT_DEFAULT: "базовый профиль проекта",
  PRESET: "готовый стиль",
  USER_CREATED: "добавлено пользователем",
  CHANNEL_PROFILE: "требование площадки",
  ARTICLE_OVERRIDE: "настройка текущей статьи",
};

function humanTitle(instruction: string) {
  const first = instruction.split(/[.!?]/)[0]?.trim() ?? instruction.trim();
  return first.length > 72 ? `${first.slice(0, 69)}…` : first;
}

function humanizeSimpleText(value: string) {
  return value
    .replace(/\bWriter\b/g, "Автор")
    .replace(/\bBrief\b/g, "ТЗ")
    .replace(/\bConcept\b/g, "Концепция")
    .replace(/\bwarning\b/gi, "предупреждение")
    .replace(/\bCTA\b/g, "призыв к действию")
    .replace(/retention mechanics/gi, "механика удержания внимания")
    .replace(/\bSources\b/g, "источники")
    .replace(/target length/gi, "целевой объём")
    .replace(/\bDZEN\b/g, "Дзен")
    .replace(/\bPreset\b/g, "готовый стиль")
    .replace(/\bARTICLE\b/g, "текущая статья");
}

const ARTICLE_STATUS_LABELS: Record<string, string> = {
  archived: "архив",
  scheduled: "запланировано",
  idea: "идея",
  "waiting-expert": "ожидание эксперта",
  "seo-review": "SEO-проверка",
  "cms-draft": "черновик CMS",
  "needs-update": "нужно обновить",
  approved: "утверждено",
  "fact-check": "проверка фактов",
  draft: "черновик",
  "human-review": "ручная проверка",
  published: "опубликовано",
};

function articleStatusLabel(value: string) {
  return ARTICLE_STATUS_LABELS[value] ?? value;
}

function sectionTitle(value: string) {
  if (value === "CTA") return "Призыв к действию";
  if (value === "Length") return "Целевой объём";
  if (value === "Sources") return "Источники";
  if (value === "Forbidden Claims") return "Запрещённые утверждения";
  if (value === "Selected Concept") return "Выбранная концепция";
  return value;
}

function styleTraits(modifiers: PromptModifier[]) {
  const traits: string[] = [];
  const add = (needle: string, label: string) => {
    if (modifiers.some((modifier) => modifier.enabled && modifier.instruction.toLowerCase().includes(needle)) && !traits.includes(label)) traits.push(label);
  };
  add("мягк", "мягко");
  add("разговор", "разговорно");
  add("прост", "простыми словами");
  add("пример", "с примерами");
  add("списк", "умеренно списки");
  add("вступлен", "короткое вступление");
  add("канцелярит", "без канцелярита");
  add("факт", "фактично");
  return traits.slice(0, 6);
}

function groupModifiers(modifiers: PromptModifier[]) {
  return {
    required: modifiers.filter((modifier) => modifier.enabled && modifier.strength === "REQUIRED" && modifier.scope === "PROJECT"),
    preferred: modifiers.filter((modifier) => modifier.enabled && (modifier.strength === "PREFERRED" || modifier.strength === "OPTIONAL") && modifier.scope === "PROJECT"),
    forbidden: modifiers.filter((modifier) => modifier.enabled && modifier.strength === "FORBIDDEN" && modifier.scope === "PROJECT"),
    article: modifiers.filter((modifier) => modifier.scope === "ARTICLE"),
    disabled: modifiers.filter((modifier) => !modifier.enabled),
  };
}

function RuleCard({
  modifier,
  editing,
  onEdit,
  onCancel,
}: {
  modifier: PromptModifier;
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
}) {
  const protectedRule = isProtectedModifier(modifier);
  return (
    <article className="rounded-lg border border-line bg-ink/20 p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-medium text-paper">{humanTitle(modifier.instruction)}</h4>
          <p className="mt-1 text-xs text-fog-2">{cleanInstruction(modifier.instruction)}</p>
          <p className="mt-2 text-[10px] text-fog/70">
            {STRENGTH_LABELS[modifier.strength] ?? modifier.strength} · {SCOPE_LABELS[modifier.scope] ?? modifier.scope} · Источник: {SOURCE_LABELS[modifier.source] ?? modifier.source}
            {!modifier.enabled ? " · отключено" : ""}
            {protectedRule ? " · базовое правило" : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn !px-2 !py-1 !text-[10px]" onClick={onEdit}>Редактировать</button>
          <ActionButton
            action={updatePromptModifierAction}
            fields={{
              modifierId: modifier.id,
              category: modifier.category,
              instruction: modifier.instruction,
              strength: modifier.strength,
              priority: String(modifier.priority),
              scope: modifier.scope,
              enabled: modifier.enabled ? "false" : "true",
              ...(protectedRule && modifier.enabled ? { confirm: "DISABLE_PROTECTED_RULE" } : {}),
            }}
            label={modifier.enabled ? "Отключить" : "Включить"}
            variant="default"
            className="mt-0"
            confirmText={protectedRule && modifier.enabled ? "Это базовое правило. Отключить?" : undefined}
          />
          {!protectedRule && (
            <ActionButton action={deletePromptModifierAction} fields={{ modifierId: modifier.id }} label="Удалить" variant="danger" className="mt-0" />
          )}
        </div>
      </div>

      {editing && (
        <ActionForm action={updatePromptModifierAction} submitLabel="Сохранить" className="mt-3">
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
          <button type="button" className="btn mt-2 !px-2 !py-1 !text-[10px]" onClick={onCancel}>Отмена</button>
        </ActionForm>
      )}

      <details className="mt-3">
        <summary className="cursor-pointer text-[10px] text-fog/60">Экспертные подробности</summary>
        <div className="mt-2 space-y-1 text-[10px] text-fog/60">
          <div>ID: {modifier.id}</div>
          <div>Категория: {modifier.category}</div>
          <div>Сила: {modifier.strength}</div>
          <div>Область: {modifier.scope}</div>
          <div>Приоритет: {modifier.priority}</div>
          <div>Источник: {modifier.source}</div>
          <div>Provenance: {modifier.provenanceJson}</div>
        </div>
      </details>
    </article>
  );
}

export function WriterProfileEditor({
  profile,
  modifiers,
  articles,
  compiled,
  presets,
  audience,
  channel,
}: {
  profile: WriterProfile;
  modifiers: PromptModifier[];
  articles: Array<{ id: string; title: string; status: string; channelName: string | null; audience: string | null; writerProfileId: string | null }>;
  compiled: CompiledWriterPrompt;
  presets: typeof WRITER_PRESETS;
  audience: string;
  channel: string;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [articleQuery, setArticleQuery] = useState("");

  const grouped = groupModifiers(modifiers);
  const traits = styleTraits(modifiers);

  const filteredArticles = useMemo(() => {
    const query = articleQuery.trim().toLowerCase();
    if (!query) return articles;
    return articles.filter((article) => article.title.toLowerCase().includes(query));
  }, [articleQuery, articles]);
  const selectedArticle = filteredArticles[0] ?? articles[0] ?? null;
  const appliedPresets = Array.from(new Set(modifiers
    .filter((modifier) => modifier.source === "PRESET")
    .map((modifier) => {
      try { return JSON.parse(modifier.provenanceJson)?.presetKey; } catch { return null; }
    })
    .filter(Boolean))) as string[];

  const quickModifiers = [
    { label: "Мягче", category: "TONE", instruction: "Используй мягкие формулировки. Не обвиняй читателя и не давай категоричных указаний.", strength: "REQUIRED" },
    { label: "Проще", category: "VOCABULARY", instruction: "Используй обычные слова. Объясняй термины при первом употреблении.", strength: "PREFERRED" },
    { label: "Разговорнее", category: "STYLE", instruction: "Пиши естественным разговорным русским без канцелярита и искусственной фамильярности.", strength: "PREFERRED" },
    { label: "Меньше списков", category: "STRUCTURE", instruction: "Используй списки только там, где они упрощают действие. Основную мысль раскрывай связным текстом.", strength: "PREFERRED" },
    { label: "Больше примеров", category: "STYLE", instruction: "Добавляй конкретный бытовой пример, когда он помогает понять рекомендацию.", strength: "PREFERRED" },
  ];

  const renderGroup = (title: string, items: PromptModifier[], summary: string) => (
    <section className="rounded-lg border border-line p-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-medium text-paper">{title} ({items.length})</h3>
        <span className="text-[10px] text-fog/60">{summary}</span>
      </div>
      {items.length === 0 ? (
        <p className="mt-2 text-xs text-fog">Правил нет.</p>
      ) : (
        <>
          <div className="mt-3 space-y-2">
            {items.slice(0, 3).map((modifier) => (
              <RuleCard
                key={modifier.id}
                modifier={modifier}
                editing={editingId === modifier.id}
                onEdit={() => setEditingId(modifier.id)}
                onCancel={() => setEditingId(null)}
              />
            ))}
          </div>
          {items.length > 3 && (
            <details className="mt-3">
              <summary className="cursor-pointer text-xs text-cyan">Показать все ({items.length - 3})</summary>
              <div className="mt-3 space-y-2">
                {items.slice(3).map((modifier) => (
                  <RuleCard
                    key={modifier.id}
                    modifier={modifier}
                    editing={editingId === modifier.id}
                    onEdit={() => setEditingId(modifier.id)}
                    onCancel={() => setEditingId(null)}
                  />
                ))}
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );

  return (
    <div className="space-y-6">
      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-paper">Как Автор будет писать статьи <FieldHelp helpKey="writer.profile" label="Что такое профиль автора?" /></h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-line p-3">
            <h3 className="text-xs font-medium uppercase tracking-wider text-fog/60">Автор проекта</h3>
            <p className="mt-2 text-sm font-medium text-paper">{profile.name}</p>
            <p className="mt-1 text-xs text-fog-2">{profile.description ?? "—"}</p>
          </div>
          <div className="rounded-lg border border-line p-3">
            <h3 className="text-xs font-medium uppercase tracking-wider text-fog/60">Для кого пишет</h3>
            <p className="mt-2 text-sm text-paper">{audience}</p>
          </div>
          <div className="rounded-lg border border-line p-3">
            <h3 className="text-xs font-medium uppercase tracking-wider text-fog/60">Где публикуется</h3>
            <p className="mt-2 text-sm text-paper">{channel}</p>
          </div>
          <div className="rounded-lg border border-line p-3">
            <h3 className="text-xs font-medium uppercase tracking-wider text-fog/60">Как пишет</h3>
            <p className="mt-2 text-xs text-fog-2">{traits.length ? traits.join(", ") : "нейтрально"}</p>
          </div>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-line p-3">
            <h3 className="text-xs font-medium uppercase tracking-wider text-fog/60">Обязательно соблюдает</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-fog-2">
              {grouped.required.slice(0, 5).map((modifier) => <li key={modifier.id}>{cleanInstruction(modifier.instruction)}</li>)}
              {grouped.required.length === 0 && <li>—</li>}
            </ul>
          </div>
          <div className="rounded-lg border border-line p-3">
            <h3 className="text-xs font-medium uppercase tracking-wider text-fog/60">Не использует</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-fog-2">
              {grouped.forbidden.slice(0, 5).map((modifier) => <li key={modifier.id}>{cleanInstruction(modifier.instruction)}</li>)}
              {grouped.forbidden.length === 0 && <li>—</li>}
            </ul>
          </div>
        </div>
        <div className="mt-4">
          <h3 className="text-xs font-medium uppercase tracking-wider text-fog/60">Быстрые настройки</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {quickModifiers.map((modifier) => (
              <ActionForm key={modifier.label} action={createPromptModifierAction} submitLabel={modifier.label} className="inline-block">
                <input type="hidden" name="profileId" value={profile.id} />
                <input type="hidden" name="category" value={modifier.category} />
                <input type="hidden" name="strength" value={modifier.strength} />
                <input type="hidden" name="scope" value="PROJECT" />
                <input type="hidden" name="priority" value="10" />
                <input type="hidden" name="enabled" value="true" />
                <input type="hidden" name="source" value="USER_CREATED" />
                <input type="hidden" name="instruction" value={modifier.instruction} />
              </ActionForm>
            ))}
            <ActionForm action={createPromptModifierAction} submitLabel="Своя инструкция" className="inline-block">
              <input type="hidden" name="profileId" value={profile.id} />
              <input type="hidden" name="category" value="CUSTOM" />
              <input type="hidden" name="strength" value="PREFERRED" />
              <input type="hidden" name="scope" value="PROJECT" />
              <input type="hidden" name="priority" value="100" />
              <input type="hidden" name="enabled" value="true" />
              <input type="hidden" name="source" value="USER_CREATED" />
              <input type="hidden" name="instruction" value="Пользовательская инструкция" />
            </ActionForm>
          </div>
          <p className="mt-2 text-[10px] text-fog/60">Быстрые настройки создают правило для всех новых статей проекта. Model call не выполняется.</p>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <details>
            <summary className="btn !px-2 !py-1 !text-[10px] cursor-pointer">Настроить автора</summary>
            <div className="mt-4 space-y-6">
              <section className="rounded-lg border border-line p-4">
                <h3 className="text-sm font-medium text-paper">Настройки профиля</h3>
                <ActionForm action={updateWriterProfileAction} submitLabel="Сохранить профиль" className="mt-3">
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

              <section className="rounded-lg border border-line p-4">
                <h3 className="text-sm font-medium text-paper">Готовые стили</h3>
                <p className="mt-1 text-xs text-fog">Preset добавляет видимые правила. Повторное применение не создаёт дубликаты.</p>
                <p className="mt-1 text-[10px] text-fog/60">
                  {appliedPresets.length
                    ? `Применённые готовые стили: ${appliedPresets.join(", ")}.`
                    : "Готовые стили пока не применялись. Текущие правила созданы базовым профилем проекта. Готовый стиль добавляет видимые правила и не заменяет профиль."}
                </p>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  {presets.map((preset) => (
                    <div key={preset.key} className="rounded-lg border border-line p-3">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-medium text-paper">{preset.name}</h4>
                        {appliedPresets.includes(preset.key) && <span className="chip !text-[9px]">применён</span>}
                      </div>
                      <p className="mt-1 text-xs text-fog-2">{preset.description}</p>
                      <p className="mt-2 text-[10px] text-fog/60">Будет добавлено {pluralizeInstructions(preset.modifiers.length)}. Дубликаты не создаются. Готовый стиль добавляет правила и не заменяет профиль.</p>
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs text-cyan">Посмотреть</summary>
                        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-fog-2">
                          {preset.modifiers.map((modifier, index) => <li key={index}>{cleanInstruction(modifier.instruction)}</li>)}
                        </ul>
                      </details>
                      <ActionForm action={applyWriterPresetAction} submitLabel="Применить" className="mt-3">
                        <input type="hidden" name="profileId" value={profile.id} />
                        <input type="hidden" name="presetKey" value={preset.key} />
                      </ActionForm>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-lg border border-line p-4">
                <h3 className="text-sm font-medium text-paper">Добавить правило</h3>
                <ActionForm action={createPromptModifierAction} submitLabel="Добавить правило" className="mt-3">
                  <input type="hidden" name="profileId" value={profile.id} />
                  <textarea
                    name="instruction"
                    className="field min-h-24"
                    placeholder="Пиши мягче и не разговаривай с читателем сверху вниз"
                    required
                  />
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs text-cyan">Расширенные параметры</summary>
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                      <label className="block text-xs text-fog">Категория
                        <select name="category" className="field mt-1" defaultValue="CUSTOM">{CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}</select>
                      </label>
                      <label className="block text-xs text-fog">Сила
                        <select name="strength" className="field mt-1" defaultValue="PREFERRED">{STRENGTHS.map((item) => <option key={item} value={item}>{item}</option>)}</select>
                      </label>
                      <label className="block text-xs text-fog">Область
                        <select name="scope" className="field mt-1" defaultValue="PROJECT">{SCOPES.map((item) => <option key={item} value={item}>{item}</option>)}</select>
                      </label>
                      <label className="block text-xs text-fog">Приоритет
                        <input name="priority" type="number" min="1" max="10000" defaultValue="100" className="field mt-1" />
                      </label>
                    </div>
                  </details>
                  <input type="hidden" name="enabled" value="true" />
                  <input type="hidden" name="source" value="USER_CREATED" />
                </ActionForm>
              </section>

              <section className="rounded-lg border border-line p-4">
                <h3 className="text-sm font-medium text-paper">Правила ({pluralizeInstructions(modifiers.length)})</h3>
                <div className="mt-4 space-y-4">
                  {renderGroup("Обязательные", grouped.required, "Обязательные правила проекта")}
                  {renderGroup("Желаемый стиль", grouped.preferred, "Желательные и необязательные правила")}
                  {renderGroup("Запрещено", grouped.forbidden, "Запрещённые формулировки и приёмы")}
                  {renderGroup("Только для текущей статьи", grouped.article, "Правила с областью ARTICLE")}
                </div>
                {grouped.disabled.length > 0 && (
                  <p className="mt-3 text-xs text-fog">Отключённых правил: {grouped.disabled.length}. Они не попадают в compiled prompt.</p>
                )}
                <ActionForm action={restoreDefaultModifiersAction} submitLabel="Восстановить базовые правила" className="mt-3">
                  <input type="hidden" name="profileId" value={profile.id} />
                </ActionForm>
              </section>

              <section className="rounded-lg border border-line p-4">
                <h3 className="text-sm font-medium text-paper">Применить профиль к статье</h3>
                <p className="mt-2 text-xs text-fog">Профиль будет использован при следующем создании или редакции версии статьи. Текущий текст не изменится. Model call сейчас не выполняется.</p>
                <div className="mt-3 space-y-3">
                  <input
                    type="search"
                    className="field"
                    placeholder="Поиск статьи"
                    value={articleQuery}
                    onChange={(event) => setArticleQuery(event.target.value)}
                  />
                  <ActionForm action={assignWriterProfileToArticleAction} submitLabel="Применить профиль" className="mt-2">
                    <div className="flex flex-wrap items-end gap-3">
                      <label className="block text-xs text-fog">
                        Статья
                        <select name="articleId" className="field mt-1">
                          <option value="">Выберите статью</option>
                          {filteredArticles.map((article) => (
                            <option key={article.id} value={article.id}>
                              {article.title} · {articleStatusLabel(article.status)} · {article.channelName ?? "Канал не указан"} · {article.audience ?? "Аудитория не указана"}{article.writerProfileId ? " · профиль применён" : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                      <input type="hidden" name="profileId" value={profile.id} />
                    </div>
                  </ActionForm>
                  {selectedArticle && (
                    <div className="rounded-lg border border-line p-3 text-xs text-fog-2">
                      <div>Текущая статья: {selectedArticle.title}</div>
                      <div>Канал: {selectedArticle.channelName ?? "Канал не указан"}</div>
                      <div>Аудитория: {selectedArticle.audience ?? "Аудитория не указана"}</div>
                      {selectedArticle.audience === null && (
                        <div className="mt-1 text-amber">Для статьи аудитория не указана. Используется аудитория проекта: {audience.replace(/[.!?…]+$/, "")}.</div>
                      )}
                      {selectedArticle.channelName === null && (
                        <div className="mt-1 text-amber">Для статьи канал не указан. Используется канал проекта: {channel.replace(/[.!?…]+$/, "")}.</div>
                      )}
                      <div>Профиль применён: {selectedArticle.writerProfileId ? "да" : "нет"}</div>
                    </div>
                  )}
                </div>
              </section>

              <section className="rounded-lg border border-line p-4">
                <h3 className="text-sm font-medium text-paper">Экспертные подробности</h3>
                <div className="mt-3 space-y-2 text-[10px] text-fog/60">
                  <div>Профиль: {profile.name} · версия {profile.version} · {profile.active ? "активен" : "отключён"}</div>
                  <div>Hash: {compiled.compiledHash} · Prompt version: {compiled.promptVersion}</div>
                  <div>Modifier IDs: {compiled.modifierIds.join(", ") || "—"}</div>
                  <div>Инструкций: {pluralizeInstructions(compiled.resolvedInstructions.length)}</div>
                </div>
                <div className="mt-3 space-y-3">
                  {compiled.sections.map((section) => (
                    <div key={section.title} className="rounded-lg border border-line p-3">
                      <h4 className="text-xs font-medium uppercase tracking-wider text-fog/60">{sectionTitle(section.title)}</h4>
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-fog-2">
                        {section.items.map((item, index) => <li key={`${section.title}-${index}`}>{humanizeSimpleText(cleanInstruction(item))}</li>)}
                      </ul>
                    </div>
                  ))}
                </div>
                {compiled.rejectedConflicts.length > 0 && (
                  <div className="mt-3 rounded-lg border border-rose/30 bg-rose/10 p-3 text-sm text-rose">
                    <p className="font-medium">Обнаружены конфликты обязательных правил.</p>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
                      {compiled.rejectedConflicts.map((conflict, index) => <li key={index}>{conflict.reason}: {conflict.left} ↔ {conflict.right}</li>)}
                    </ul>
                  </div>
                )}
              </section>
            </div>
          </details>
        </div>
      </section>
    </div>
  );
}