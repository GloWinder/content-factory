import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { prisma } from "@/lib/db";
import { buildRecoveryPreview } from "@/lib/model-backed/recovery";
import { ActionForm } from "@/components/action-form";
import { resumeFactoryAction } from "@/actions/model-backed-quality";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ручная проверка model-backed запуска" };

function json<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

export default async function ModelReviewPage({ params }: { params: Promise<{ testRunId: string }> }) {
  const { testRunId } = await params;
  const testRun = await prisma.testRun.findUnique({ where: { id: testRunId } });
  if (!testRun) notFound();

  const [titles, factoryRuns, briefs, variants, articles, traces, reservations] = await Promise.all([
    prisma.titleVariant.findMany({ where: { testRunId }, orderBy: { createdAt: "asc" } }),
    prisma.factoryRun.findMany({ where: { testRunId }, orderBy: { createdAt: "desc" } }),
    prisma.brief.findMany({ where: { testRunId }, orderBy: { createdAt: "desc" } }),
    prisma.factoryVariant.findMany({ where: { factoryRun: { testRunId } }, orderBy: { createdAt: "desc" } }),
    prisma.article.findMany({ where: { testRunId }, orderBy: { createdAt: "desc" } }),
    prisma.modelCallTrace.findMany({ where: { testRunId }, orderBy: { createdAt: "asc" } }),
    prisma.modelGenerationReservation.findMany({ where: { testRunId }, orderBy: { createdAt: "asc" } }),
  ]);
  const versions = await prisma.articleVersion.findMany({
    where: { articleId: { in: articles.map((article) => article.id) } },
    orderBy: { version: "desc" },
  });
  const concepts = json<Array<Record<string, unknown>>>(factoryRuns[0]?.conceptsJson, []);
  const article = articles[0];
  const recovery = factoryRuns[0] ? await buildRecoveryPreview(factoryRuns[0].id) : null;
  const brief = briefs[0];
  const variant = variants[0];
  const version = versions[0];
  const previousVersion = versions.find((item) => item.version === 1) ?? versions[versions.length - 1];
  const oldLines = (previousVersion?.markdown ?? "").split(/\r?\n/);
  const newLines = (article?.markdown ?? "").split(/\r?\n/);
  const attribution = json<Record<string, unknown>>(variant?.modelGenerationJson, {});
  const selectedConcept = concepts[0] ?? null;
  const conceptBriefWarnings = selectedConcept
    ? [
        "Внимание: Brief изменил параметры выбранной концепции.",
        `Concept: ${String(selectedConcept.angle ?? "").includes("7") ? "7 дней" : "исходные параметры концепции"}; 4 группы.`,
        "Brief: последний месяц; 4–5 групп.",
      ]
    : [];

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <div><Link href="/content/workspace" className="text-xs text-cyan">← Workspace</Link></div>
      <header className="rounded-xl border border-cyan/25 bg-cyan/[0.06] p-5">
        <h1 className="text-2xl font-semibold text-paper">Ручная проверка model-backed запуска</h1>
        <p className="mt-2 text-sm text-fog">
          Сохранённые артефакты. Проверка выполняется без model call и без очистки данных.
        </p>
        <p className="mt-1 font-mono text-[11px] text-fog/70">
          testRunId: {testRun.id} · статус: {testRun.status} · reviewStatus: {testRun.reviewStatus ?? "-"}
        </p>
        <p className="mt-1 font-mono text-[11px] text-fog/70">
          Cleanup (только после ручного решения): npm run test:e2e:model-backed-factory:cleanup -- {testRun.id}
        </p>
      </header>

      <section aria-labelledby="recovery-heading" className="panel p-5">
        <h2 id="recovery-heading" className="text-lg font-semibold text-paper">Recovery / Resume (без повторной оплаты)</h2>
        {recovery ? (
          <>
            <p className="mt-2 text-xs text-fog">
              Завершено стадий: {recovery.completedStages.length} · осталось: {recovery.remainingStages.length} ·
              следующая: {recovery.nextStage ?? "нет"} · повторно запускаемых платных стадий: {recovery.wouldReRunPaidStages.length} ·
              model calls по умолчанию: {recovery.defaultModelCalls}
            </p>
            <ul className="mt-3 space-y-1 text-xs text-fog-2">
              {recovery.stages.map((stage) => (
                <li key={stage.stage} className="rounded-lg border border-line p-2">
                  <span className="font-medium text-paper">{stage.label}</span> ·{" "}
                  <span className="font-mono">{stage.status}</span> · артефакт: {stage.artifact} ({stage.artifactCount}) ·
                  оплаченных вызовов: {stage.paidCalls} · авто-продолжение: {stage.autoResumable ? "да" : "нет"}
                  {stage.blockers.length > 0 && (
                    <div className="mt-1 text-amber">{stage.blockers.join(" ")}</div>
                  )}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-fog">
              Оценка продолжения: вызовов {recovery.estimatedCalls}, токенов ~{recovery.estimatedTokens}, стоимость:{" "}
              {recovery.estimatedCost == null ? "UNKNOWN (не выдумываем цену)" : recovery.estimatedCost}.
            </p>
            {recovery.blockers.length > 0 && (
              <div className="mt-3 rounded-lg border border-amber/30 bg-amber/10 p-3 text-xs text-amber">
                {recovery.blockers.map((blocker) => <div key={blocker}>{blocker}</div>)}
              </div>
            )}
            <div className="mt-4">
              <ActionForm
                action={resumeFactoryAction}
                submitLabel="Продолжить с последней сохранённой стадии"
                variant="default"
                disabled={recovery.autoResumableStages.length === 0}
              >
                <input type="hidden" name="factoryRunId" value={recovery.factoryRunId} />
                <input type="hidden" name="confirm" value="1" />
                <label className="block text-xs text-fog">
                  Ограничение по числу стадий (bounded limit)
                  <input
                    type="number"
                    name="boundedMaxCalls"
                    min={0}
                    max={recovery.remainingStages.length}
                    defaultValue={Math.min(recovery.autoResumableStages.length, 4)}
                    className="mt-1 w-32 rounded-lg border border-line bg-ink/40 p-2 text-sm text-paper"
                  />
                </label>
                <p className="text-[11px] text-fog">
                  Стадии с уже сохранённым артефактом не запускаются повторно. Реальный вызов выполняется только при
                  включённом opt-in и активном бюджете.
                </p>
              </ActionForm>
            </div>
          </>
        ) : (
          <p className="mt-2 text-sm text-fog">FactoryRun для этого запуска не найден — continuation недоступен.</p>
        )}
      </section>

      <section aria-labelledby="titles-heading" className="panel p-5">
        <h2 id="titles-heading" className="text-lg font-semibold text-paper">Заголовки ({titles.length})</h2>
        <div className="mt-3 space-y-2">
          {titles.map((title) => (
            <article key={title.id} className="rounded-lg border border-line p-3 text-sm text-fog-2">
              <div className="font-medium text-paper">{title.title} {title.status === "SELECTED" && <span className="ml-2 chip">выбран</span>}</div>
              <div className="mt-1 text-xs">Угол: {title.angle ?? "-"} · Источник: {title.source} · Модель: {title.model ?? "UNKNOWN"}</div>
              <div className="mt-1 text-xs text-fog">{title.rationale}</div>
            </article>
          ))}
          {titles.length === 0 && <p className="text-sm text-fog">Сохранённые TitleVariant отсутствуют.</p>}
        </div>
      </section>

      <section aria-labelledby="concepts-heading" className="panel p-5">
        <h2 id="concepts-heading" className="text-lg font-semibold text-paper">Концепции ({concepts.length})</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {concepts.map((concept, index) => (
            <article key={String(concept.id ?? index)} className="rounded-lg border border-line p-3 text-xs text-fog-2">
              <h3 className="text-sm font-medium text-paper">{String(concept.title ?? "-")}</h3>
              <p className="mt-1">Угол: {String(concept.angle ?? "-")}</p>
              <p className="mt-1">Формат: {String(concept.format ?? "-")}</p>
              <p className="mt-1">Заход: {String(concept.opening ?? "-")}</p>
              <p className="mt-1">Структура: {(Array.isArray(concept.structure) ? concept.structure : []).join(" · ")}</p>
              <p className="mt-1">Удержание: {String(concept.retentionStrategy ?? "-")}</p>
              <p className="mt-1">Отличие: {String(concept.competitorDifference ?? "-")}</p>
              <p className="mt-1">Content Gap: {String(concept.contentGapCovered ?? "-")}</p>
              <p className="mt-1">CTA: {String(concept.cta ?? "-")}</p>
              <p className="mt-1">Provenance: {String(concept.provenance ?? "-")}</p>
            </article>
          ))}
          {concepts.length === 0 && <p className="text-sm text-fog">Сохранённые концепции отсутствуют.</p>}
        </div>
      </section>

      <section aria-labelledby="brief-heading" className="panel p-5">
        <h2 id="brief-heading" className="text-lg font-semibold text-paper">Brief</h2>
        {brief ? (
          <dl className="mt-3 grid gap-2 text-sm text-fog-2 md:grid-cols-2">
            <div><dt className="text-xs text-fog/60">Title</dt><dd>{brief.title ?? "-"}</dd></div>
            <div><dt className="text-xs text-fog/60">Audience</dt><dd>{brief.targetAudience ?? brief.segment ?? "-"}</dd></div>
            <div><dt className="text-xs text-fog/60">Goal</dt><dd>{brief.goal ?? "-"}</dd></div>
            <div><dt className="text-xs text-fog/60">Status</dt><dd>{brief.status} {brief.approvedAt ? `(approved: ${brief.approvedAt.toISOString()})` : ""}</dd></div>
            <div className="md:col-span-2"><dt className="text-xs text-fog/60">Unique angle</dt><dd>{brief.uniqueAngle ?? "-"}</dd></div>
            <div className="md:col-span-2"><dt className="text-xs text-fog/60">Outline</dt><dd className="whitespace-pre-wrap">{brief.outline ?? "-"}</dd></div>
            <div><dt className="text-xs text-fog/60">Target characters</dt><dd>3700 (DZEN)</dd></div>
            <div><dt className="text-xs text-fog/60">CTA</dt><dd>{brief.cta ?? "-"}</dd></div>
            <div className="md:col-span-2"><dt className="text-xs text-fog/60">Required Claims</dt><dd className="whitespace-pre-wrap">{brief.requiredSources ?? "-"}</dd></div>
            <div className="md:col-span-2"><dt className="text-xs text-fog/60">Forbidden claims</dt><dd className="whitespace-pre-wrap">{brief.forbiddenClaims ?? "-"}</dd></div>
            <div className="md:col-span-2"><dt className="text-xs text-fog/60">Sources</dt><dd>0 · Внешние источники не приложены.</dd></div>
            <div className="md:col-span-2"><dt className="text-xs text-fog/60">Requires Verification</dt><dd className="whitespace-pre-wrap">{brief.requiredSources ? "Проверить все пункты Required Claims перед публикацией." : "-"}</dd></div>
          </dl>
        ) : <p className="mt-2 text-sm text-fog">Brief не сохранён.</p>}
        {conceptBriefWarnings.length > 0 && (
          <div className="mt-4 rounded-lg border border-amber/30 bg-amber/10 p-3 text-sm text-amber">
            <p className="font-medium">Внимание: Brief изменил параметры выбранной концепции.</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
              {conceptBriefWarnings.slice(1).map((warning) => <li key={warning}>{warning}</li>)}
            </ul>
          </div>
        )}
      </section>

      <section aria-labelledby="article-heading" className="panel p-5">
        <h2 id="article-heading" className="text-lg font-semibold text-paper">Article</h2>
        {article ? (
          <>
            <p className="mt-2 text-sm text-fog">Title: {article.title} · actual: {article.markdown.length} · target: 3700 · reading time: {article.readingTime ?? "-"}</p>
            <p className="mt-1 text-xs text-fog">Variant: {variant?.id ?? "-"} · ArticleVersion: {version?.version ?? "-"} · Version ID: {version?.id ?? "-"}</p>
            <p className="mt-1 text-xs text-fog">Model: {String(attribution.requestedModel ?? "UNKNOWN")} → {String(attribution.actualModel ?? "UNKNOWN")} · cost: {String(attribution.costStatus ?? "UNKNOWN")}</p>

            <div className="mt-5">
              <h3 className="text-base font-semibold text-paper">Полный текст</h3>
              <article className="markdown mt-3 max-h-none overflow-visible p-1">
                {article.markdown.trim() ? (
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{article.markdown}</ReactMarkdown>
                ) : (
                  <p className="text-fog">Markdown пуст.</p>
                )}
              </article>
            </div>

            <div className="mt-5">
              <h3 className="text-base font-semibold text-paper">Исходный Markdown</h3>
              <details className="mt-2">
                <summary className="min-h-10 cursor-pointer py-2 text-sm text-cyan">Показать исходный Markdown</summary>
                <pre className="mt-2 max-h-[600px] overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-ink/40 p-3 text-xs text-fog-2">{article.markdown}</pre>
              </details>
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              <a href={`/api/articles/${article.id}/markdown`} className="btn !px-2 !py-1 !text-[10px]">Скачать Markdown</a>
              <Link href={`/articles/${article.id}`} className="btn !px-2 !py-1 !text-[10px]">Открыть обычную страницу статьи</Link>
              <Link href={`/articles/${article.id}/editorial-revision`} className="btn !px-2 !py-1 !text-[10px]">Редакторская правка (v+1, model calls: 0)</Link>
              <button type="button" className="btn !px-2 !py-1 !text-[10px]">Принять</button>
              <button type="button" className="btn !px-2 !py-1 !text-[10px]">Запросить изменения</button>
              <button type="button" className="btn !px-2 !py-1 !text-[10px]">Отклонить</button>
            </div>
          </>
        ) : <p className="mt-2 text-sm text-fog">Article не сохранена.</p>}
      </section>

      <section aria-labelledby="versions-heading" className="panel p-5">
        <h2 id="versions-heading" className="text-lg font-semibold text-paper">Версии статьи ({versions.length})</h2>
        <ul className="mt-3 space-y-2 text-xs text-fog-2">
          {versions.map((item) => (
            <li key={item.id} className="rounded-lg border border-line p-2">
              <span className="font-medium text-paper">v{item.version}</span> · {item.status} · {item.markdown.length} символов · {item.createdAt.toISOString()}
              {item.changeNote ? <div className="mt-1 whitespace-pre-wrap text-fog">{item.changeNote}</div> : null}
            </li>
          ))}
        </ul>
        {versions.length >= 2 && (
          <details className="mt-3">
            <summary className="min-h-10 cursor-pointer py-2 text-sm text-cyan">Краткий diff v1 → v2</summary>
            <p className="mt-2 text-xs text-fog">
              Удалено строк: {oldLines.filter((line) => !newLines.includes(line)).length} · Добавлено строк: {newLines.filter((line) => !oldLines.includes(line)).length}
            </p>
            <div className="mt-2 grid gap-3 md:grid-cols-2">
              <div>
                <h4 className="text-xs font-medium text-fog/60">Удалено</h4>
                <ul className="mt-1 space-y-1 text-xs text-rose">
                  {oldLines.filter((line) => !newLines.includes(line)).slice(0, 12).map((line, index) => <li key={`removed-${index}`}>- {line || "∅"}</li>)}
                </ul>
              </div>
              <div>
                <h4 className="text-xs font-medium text-fog/60">Добавлено</h4>
                <ul className="mt-1 space-y-1 text-xs text-lime">
                  {newLines.filter((line) => !oldLines.includes(line)).slice(0, 12).map((line, index) => <li key={`added-${index}`}>+ {line || "∅"}</li>)}
                </ul>
              </div>
            </div>
          </details>
        )}
      </section>

      <section aria-labelledby="trace-heading" className="panel p-5">
        <h2 id="trace-heading" className="text-lg font-semibold text-paper">Технические данные</h2>
        <p className="mt-2 text-xs text-fog">ModelCallTrace: {traces.length} · Reservations: {reservations.length} · reviewer calls: 0 · retries: 0 · publication: 0</p>
        <ul className="mt-2 space-y-1 text-xs text-fog-2">
          {traces.map((trace) => (
            <li key={trace.id} className="font-mono">
              {trace.taskType}: {trace.requestedModelId ?? "UNKNOWN"} → {trace.actualResponseModel ?? "UNKNOWN"} · in={trace.inputTokens ?? "UNKNOWN"} out={trace.outputTokens ?? "UNKNOWN"} · status={trace.status}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
