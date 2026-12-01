import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { buildEditorialRevisionPreview } from "@/lib/model-backed/editorial-revision-service";
import { QUALITY_AXIS_LABELS, type QualityAxisResult } from "@/lib/model-backed/editorial-revision";
import { HUMAN_EDITING_MODE_LABELS, HUMAN_EDITING_MODES } from "@/lib/content-pipeline";
import { ActionForm } from "@/components/action-form";
import {
  applyEditorialRevisionAction,
  previewEditorialRevisionAction,
} from "@/actions/model-backed-quality";

export const dynamic = "force-dynamic";
export const metadata = { title: "Редакторская правка MODEL_BACKED" };

const STATUS_CLASS: Record<string, string> = {
  PASS: "text-lime",
  WARN: "text-amber",
  FAIL: "text-rose",
};

function json<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function AxisTable({ axes, title }: { axes: QualityAxisResult[]; title: string }) {
  return (
    <details open className="mt-3">
      <summary className="min-h-10 cursor-pointer py-2 text-sm text-cyan">{title}</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-xs text-fog-2">
          <thead className="text-fog/60">
            <tr>
              <th className="py-1 pr-3">Ось</th>
              <th className="py-1 pr-3">Статус</th>
              <th className="py-1 pr-3">Severity</th>
              <th className="py-1">Наблюдения</th>
            </tr>
          </thead>
          <tbody>
            {axes.map((axis) => (
              <tr key={axis.axis} className="border-t border-line align-top">
                <td className="py-1.5 pr-3 font-medium text-paper">{axis.label}</td>
                <td className={`py-1.5 pr-3 font-mono ${STATUS_CLASS[axis.status] ?? ""}`}>{axis.status}</td>
                <td className="py-1.5 pr-3 font-mono">{axis.severity}</td>
                <td className="py-1.5">
                  {axis.findings.length === 0 ? <span className="text-fog/60">ok</span> : axis.findings.join(" ")}
                  {axis.evidence.length > 0 && (
                    <div className="mt-0.5 text-[10px] text-fog/60">{axis.evidence.join(" · ")}</div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[10px] text-fog/60">
        Осей: {axes.length} ({Object.values(QUALITY_AXIS_LABELS).length} заявлено в контуре).
      </p>
    </details>
  );
}

export default async function EditorialRevisionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const article = await prisma.article.findUnique({
    where: { id },
    select: { id: true, title: true, testRunId: true },
  });
  if (!article) notFound();

  const preview = await buildEditorialRevisionPreview(id);
  if (!preview) notFound();

  const versions = await prisma.articleVersion.findMany({
    where: { articleId: id },
    orderBy: { version: "desc" },
    select: {
      id: true,
      version: true,
      status: true,
      markdown: true,
      changeNote: true,
      provenanceJson: true,
      reviewJson: true,
      diffJson: true,
      createdAt: true,
    },
  });

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/articles/${id}`} className="text-xs text-cyan">← Статья</Link>
        {article.testRunId && (
          <Link href={`/model-review/${article.testRunId}`} className="text-xs text-cyan">
            Ручная проверка запуска
          </Link>
        )}
      </div>

      <header className="rounded-xl border border-cyan/25 bg-cyan/[0.06] p-5">
        <h1 className="text-2xl font-semibold text-paper">Редакторская правка MODEL_BACKED</h1>
        <p className="mt-2 text-sm text-fog">
          Детерминированная правка поверх существующего черновика. Model calls: 0. Исходная версия не изменяется —
          создаётся новая версия с provenance, review и diff.
        </p>
        <p className="mt-1 font-mono text-[11px] text-fog/70">
          article: {article.id} · generationOrigin: {preview.generationOrigin} · канал: {preview.channel} · язык: {preview.language}
        </p>
      </header>

      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-paper">Recovery / Resume preview</h2>
        <dl className="mt-3 grid gap-2 text-sm text-fog-2 md:grid-cols-2">
          <div><dt className="text-xs text-fog/60">Исходная версия</dt><dd>v{preview.sourceVersion} ({preview.sourceVersionId || "-"})</dd></div>
          <div><dt className="text-xs text-fog/60">Целевая версия</dt><dd>v{preview.targetVersion}</dd></div>
          <div><dt className="text-xs text-fog/60">Всего версий</dt><dd>{preview.versionsCount}</dd></div>
          <div><dt className="text-xs text-fog/60">Ручное подтверждение</dt><dd>{preview.requiresManualConfirmation ? "требуется" : "не требуется"}</dd></div>
          <div><dt className="text-xs text-fog/60">Review до</dt><dd className="font-mono">{preview.reviewBefore.verdict} (pass {preview.reviewBefore.summary.pass} / warn {preview.reviewBefore.summary.warn} / fail {preview.reviewBefore.summary.fail})</dd></div>
          <div><dt className="text-xs text-fog/60">Review после</dt><dd className="font-mono">{preview.reviewAfter.verdict} (pass {preview.reviewAfter.summary.pass} / warn {preview.reviewAfter.summary.warn} / fail {preview.reviewAfter.summary.fail})</dd></div>
          <div><dt className="text-xs text-fog/60">Diff</dt><dd>+{preview.diffSummary.added} / −{preview.diffSummary.removed}</dd></div>
          <div><dt className="text-xs text-fog/60">Инвариант правки</dt><dd className="font-mono">{preview.invariant.ok ? "ok" : `issues: ${preview.invariant.issues.join(" ")}`}</dd></div>
          <div className="md:col-span-2"><dt className="text-xs text-fog/60">Применённые правила</dt><dd>{preview.appliedRules.length === 0 ? "нет" : preview.appliedRules.join("; ")}</dd></div>
        </dl>
        {preview.blockers.length > 0 && (
          <div className="mt-3 rounded-lg border border-rose/25 bg-rose/10 p-3 text-sm text-rose">
            <p className="font-medium">Блокеры применения</p>
            <ul className="mt-1 list-inside list-disc space-y-0.5 text-xs">
              {preview.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
            </ul>
          </div>
        )}
        {preview.humanRequiredIssues.length > 0 && (
          <div className="mt-3 rounded-lg border border-amber/30 bg-amber/10 p-3 text-sm text-amber">
            <p className="font-medium">Требует человека (детерминированная правка не закрывает)</p>
            <ul className="mt-1 list-inside list-disc space-y-0.5 text-xs">
              {preview.humanRequiredIssues.map((issue) => <li key={issue}>{issue}</li>)}
            </ul>
          </div>
        )}
      </section>

      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-paper">Quality review по 11 осям</h2>
        <AxisTable axes={preview.reviewBefore.axes} title="До правки" />
        <AxisTable axes={preview.reviewAfter.axes} title="После правки" />
      </section>

      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-paper">Provenance (v{preview.targetVersion})</h2>
        <dl className="mt-3 grid gap-2 text-xs text-fog-2 md:grid-cols-2">
          <div><dt className="text-fog/60">generationOrigin</dt><dd className="font-mono">{preview.provenance.generationOrigin}</dd></div>
          <div><dt className="text-fog/60">revisionOrigin</dt><dd className="font-mono">{preview.provenance.revisionOrigin}</dd></div>
          <div><dt className="text-fog/60">transformation</dt><dd className="font-mono">{preview.provenance.transformation}</dd></div>
          <div><dt className="text-fog/60">modelCalls</dt><dd className="font-mono">{preview.provenance.modelCalls}</dd></div>
          <div><dt className="text-fog/60">model / prompt</dt><dd className="font-mono">{preview.provenance.model ?? "—"} · {preview.provenance.promptId ?? "—"} {preview.provenance.promptVersion ?? ""}</dd></div>
          <div><dt className="text-fog/60">writerProfile</dt><dd className="font-mono">{preview.provenance.writerProfileId ?? "—"} v{preview.provenance.writerProfileVersion ?? "—"}</dd></div>
          <div><dt className="text-fog/60">modifiers</dt><dd className="font-mono">{preview.provenance.modifiers.length} ({preview.provenance.modifiers.join(", ") || "нет"})</dd></div>
          <div><dt className="text-fog/60">sources / claims</dt><dd className="font-mono">{preview.provenance.sources.length} / {preview.provenance.claims.length}</dd></div>
          <div className="md:col-span-2"><dt className="text-fog/60">rationale</dt><dd>{preview.provenance.rationale}</dd></div>
        </dl>
      </section>

      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-paper">Применение правки</h2>
        <ActionForm
          action={previewEditorialRevisionAction}
          submitLabel="Пересчитать preview"
          variant="default"
        >
          <input type="hidden" name="articleId" value={id} />
          <p className="text-xs text-fog">
            Preview читает данные заново и ничего не записывает. Применение создаёт новую версию и требует подтверждения.
          </p>
        </ActionForm>

        <div className="mt-4 border-t border-line pt-4">
          <ActionForm
            action={applyEditorialRevisionAction}
            submitLabel={preview.applied ? `Применить и создать v${preview.targetVersion}` : "Применение недоступно"}
            variant={preview.applied ? "primary" : "default"}
            disabled={!preview.applied}
          >
            <input type="hidden" name="articleId" value={id} />
            <input type="hidden" name="confirm" value="1" />
            <label className="block text-xs text-fog">
              Режим правки
              <select name="mode" defaultValue="BALANCED" className="mt-1 w-full rounded-lg border border-line bg-ink/40 p-2 text-sm text-paper">
                {HUMAN_EDITING_MODES.map((mode) => (
                  <option key={mode} value={mode}>{HUMAN_EDITING_MODE_LABELS[mode]}</option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-fog">
              Причина правки (для provenance)
              <input
                type="text"
                name="rationale"
                maxLength={500}
                placeholder="Например: согласован период; убраны неподтверждённые обобщения"
                className="mt-1 w-full rounded-lg border border-line bg-ink/40 p-2 text-sm text-paper"
              />
            </label>
          </ActionForm>
        </div>
      </section>

      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-paper">Diff v{preview.sourceVersion} → v{preview.targetVersion}</h2>
        <div className="mt-3 max-h-[420px] overflow-auto rounded-lg border border-line bg-ink/40 p-3 font-mono text-xs">
          {preview.revision.diff.map((line, index) => (
            <div
              key={`${index}-${line.type}`}
              className={line.type === "add" ? "text-lime" : line.type === "remove" ? "text-rose" : "text-fog-2"}
            >
              {line.type === "add" ? "+ " : line.type === "remove" ? "- " : "  "}
              {line.text || "∅"}
            </div>
          ))}
          {preview.revision.diff.length === 0 && <p className="text-fog">Изменений нет.</p>}
        </div>
      </section>

      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-paper">Версии статьи ({versions.length})</h2>
        <ul className="mt-3 space-y-2 text-xs text-fog-2">
          {versions.map((version) => {
            const provenance = json<Record<string, unknown> | null>(version.provenanceJson, null);
            const review = json<Record<string, unknown> | null>(version.reviewJson, null);
            const diff = json<Record<string, unknown> | null>(version.diffJson, null);
            return (
              <li key={version.id} className="rounded-lg border border-line p-2">
                <span className="font-medium text-paper">v{version.version}</span> · {version.status} · {version.markdown.length} символов · {version.createdAt.toISOString()}
                {provenance ? <span className="ml-2 chip">provenance</span> : null}
                {review ? <span className="ml-1 chip">review</span> : null}
                {diff ? <span className="ml-1 chip">diff</span> : null}
                {version.changeNote ? <div className="mt-1 whitespace-pre-wrap text-fog">{version.changeNote}</div> : null}
                {provenance ? (
                  <div className="mt-1 font-mono text-[10px] text-fog/70">
                    {String(provenance.revisionOrigin ?? "-")} · {String(provenance.transformation ?? "-")} · modelCalls: {String(provenance.modelCalls ?? "-")}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
    </main>
  );
}
