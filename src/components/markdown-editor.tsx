"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

export function MarkdownEditor({
  action,
  autosaveAction,
  article,
  nextStatuses,
  highlightStart,
  highlightEnd,
}: {
  action: Action;
  autosaveAction: Action;
  article: {
    id: string;
    title: string;
    markdown: string;
    excerpt: string | null;
    seoTitle: string | null;
    seoDescription: string | null;
    author: string | null;
    editor: string | null;
    readingTime: number | null;
  };
  nextStatuses: { value: string; label: string }[];
  highlightStart?: number;
  highlightEnd?: number;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const [markdown, setMarkdown] = useState(article.markdown);
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const [dirty, setDirty] = useState(false);
  const [autosaveStatus, setAutosaveStatus] = useState<string>("");
  const formRef = useRef<HTMLFormElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const savingRef = useRef(false);
  const words = markdown.split(/\s+/).filter(Boolean).length;
  const minutes = Math.max(1, Math.ceil(words / 180));

  useEffect(() => {
    if (highlightStart === undefined || !Number.isFinite(highlightStart)) return;
    const end = highlightEnd && highlightEnd > highlightStart ? highlightEnd : highlightStart + 200;
    const timer = window.setTimeout(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      textarea.focus();
      textarea.setSelectionRange(highlightStart, Math.min(end, textarea.value.length));
      const line = textarea.value.slice(0, highlightStart).split("\n").length;
      textarea.scrollTop = Math.max(0, (line - 8) * 20);
    }, 50);
    return () => window.clearTimeout(timer);
  }, [highlightStart, highlightEnd]);

  useEffect(() => {
    const timer = window.setInterval(async () => {
      if (!dirty || savingRef.current || !formRef.current) return;
      savingRef.current = true;
      setAutosaveStatus("Автосохранение…");
      try {
        const result = await autosaveAction(null, new FormData(formRef.current));
        if (result?.ok) {
          setDirty(false);
          const time = new Date().toLocaleTimeString("ru-RU", {
            hour: "2-digit",
            minute: "2-digit",
          });
          setAutosaveStatus(`Автосохранено в ${time}`);
        } else {
          setAutosaveStatus(result?.message ?? "Автосохранение не удалось");
        }
      } catch {
        setAutosaveStatus("Автосохранение не удалось");
      } finally {
        savingRef.current = false;
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [autosaveAction, dirty]);

  return (
    <form
      ref={formRef}
      action={formAction}
      className="space-y-4"
      onInput={() => setDirty(true)}
    >
      <input type="hidden" name="articleId" value={article.id} />

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="title">
            Заголовок
          </label>
          <input id="title" name="title" defaultValue={article.title} className="field" required />
        </div>
        <div>
          <label className="label" htmlFor="author">
            Автор
          </label>
          <input id="author" name="author" defaultValue={article.author ?? ""} className="field" />
        </div>
        <div>
          <label className="label" htmlFor="editor">
            Редактор
          </label>
          <input id="editor" name="editor" defaultValue={article.editor ?? ""} className="field" />
        </div>
        <div>
          <label className="label" htmlFor="seoTitle">
            SEO title
          </label>
          <input
            id="seoTitle"
            name="seoTitle"
            defaultValue={article.seoTitle ?? ""}
            className="field"
          />
        </div>
        <div>
          <label className="label" htmlFor="seoDescription">
            SEO description
          </label>
          <input
            id="seoDescription"
            name="seoDescription"
            defaultValue={article.seoDescription ?? ""}
            className="field"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="excerpt">
            Лид / excerpt
          </label>
          <textarea
            id="excerpt"
            name="excerpt"
            defaultValue={article.excerpt ?? ""}
            className="field min-h-16"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
        <span className="text-fog/60">
          {dirty ? "Есть несохранённые изменения" : autosaveStatus || "Автосохранение каждые 15 секунд"}
        </span>
        {article.readingTime !== null && (
          <span className="font-mono text-fog/40">сохранено: {article.readingTime} мин</span>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-line">
        <div className="flex items-center justify-between gap-2 border-b border-line bg-ink/50 px-3 py-2">
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => setTab("edit")}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                tab === "edit" ? "bg-lime/10 text-lime" : "text-fog hover:text-paper"
              }`}
            >
              Markdown
            </button>
            <button
              type="button"
              onClick={() => setTab("preview")}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                tab === "preview" ? "bg-lime/10 text-lime" : "text-fog hover:text-paper"
              }`}
            >
              Предпросмотр
            </button>
          </div>
          <span className="font-mono text-[10px] text-fog/60">
            {words} слов · {minutes} мин
          </span>
        </div>

        {tab === "edit" ? (
          <textarea
            ref={textareaRef}
            name="markdown"
            value={markdown}
            onChange={(event) => setMarkdown(event.target.value)}
            aria-label="Markdown статьи"
            className="min-h-[440px] w-full resize-y bg-ink/40 p-4 font-mono text-[12.5px] leading-relaxed text-fog-2 outline-none"
            spellCheck={false}
          />
        ) : (
          <>
            <input type="hidden" name="markdown" value={markdown} />
            <div className="markdown max-h-[620px] overflow-y-auto p-5">
              {markdown.trim() ? (
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
              ) : (
                <p className="text-fog">Пока пусто. Переключитесь в Markdown и начните писать.</p>
              )}
            </div>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[220px] flex-1">
          <label className="label" htmlFor="changeNote">
            Комментарий к версии
          </label>
          <input
            id="changeNote"
            name="changeNote"
            placeholder="Что изменилось?"
            className="field"
          />
        </div>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Сохраняем…" : "Сохранить версию"}
        </button>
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
        </div>
      )}

      {nextStatuses.length > 0 && (
        <div className="rounded-lg border border-line bg-ink/30 px-3 py-2 text-[11px] text-fog">
          Следующие статусы: {nextStatuses.map((item) => item.label).join(" · ")}
        </div>
      )}
    </form>
  );
}
