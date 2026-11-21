import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime } from "@/lib/format";
import { ActionButton, ActionForm } from "@/components/action-form";
import { PageHeader, Progress, Section, StatCard } from "@/components/ui";
import {
  analyzeBenchmarkAction,
  approveGoldAction,
  cancelBenchmarkAction,
  completeBenchmarkAction,
  exportBenchmarkReportAction,
  generateBenchmarkMutationsAction,
  generateWriterArenaAction,
  runCriticArenaAction,
  saveBenchmarkHumanValidationAction,
  saveWriterEvaluationAction,
  setBenchmarkWriterSelectionAction,
  updateBenchmarkTopicAction,
} from "@/actions/benchmark";
import {
  BENCHMARK_STAGE_LABELS,
  BENCHMARK_STATUS_LABELS,
  benchmarkStageIndex,
  type BenchmarkStatus,
} from "@/lib/benchmark-types";

export const dynamic = "force-dynamic";

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function formatScore(value: unknown) {
  return typeof value === "number" ? value.toFixed(2) : "N/A";
}

export default async function BenchmarkRunPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const project = await getDefaultProject();
  const run = await prisma.benchmarkRun.findFirst({
    where: { id, projectId: project.id },
    include: {
      topics: { orderBy: { createdAt: "asc" } },
      writerVariants: {
        include: { evaluations: true, model: true },
        orderBy: [{ benchmarkTopicId: "asc" }, { randomizedOrder: "asc" }],
      },
      goldArticles: { where: { status: "APPROVED" }, include: { variant: true, topic: true } },
      mutations: {
        include: { defects: true, topic: true, gold: { include: { variant: true } } },
        orderBy: [{ benchmarkTopicId: "asc" }, { mutationType: "asc" }],
      },
      criticResults: {
        include: {
          model: true,
          findings: true,
          matches: { include: { machineDefect: true } },
          humanValidations: true,
          mutation: { include: { topic: true } },
        },
        orderBy: { createdAt: "asc" },
      },
      recommendations: true,
    },
  });
  if (!run) notFound();
  const job = await prisma.job.findFirst({
    where: { projectId: project.id, relatedType: "benchmarkRun", relatedId: run.id },
  });
  const articleIds = [
    ...new Set(
      run.writerVariants
        .map((variant) => variant.articleId)
        .concat(run.mutations.map((mutation) => mutation.articleId))
        .filter(Boolean) as string[],
    ),
  ];
  const articles = await prisma.article.findMany({
    where: { id: { in: articleIds } },
    select: { id: true, title: true, markdown: true },
  });
  const articleById = new Map(articles.map((article) => [article.id, article]));
  const configuration = parseJson<Record<string, unknown>>(run.configuration, {});
  const summary = parseJson<{
    sample?: Record<string, number>;
    writerLeaderboard?: Array<Record<string, unknown>>;
    criticLeaderboard?: Array<Record<string, unknown>>;
    writerCriticMatrix?: Array<Record<string, unknown>>;
    sameCross?: Array<Record<string, unknown>>;
    ruleDiagnostics?: Array<Record<string, unknown>>;
  }>(run.summary, {});
  const selectedTopics = run.topics.filter((topic) => topic.selectionStatus === "selected");
  const stage = benchmarkStageIndex(run.status);
  const writerModels = (configuration.writerModelSlots as Array<Record<string, unknown>>) ?? [];
  const criticModels = (configuration.criticModelSlots as Array<Record<string, unknown>>) ?? [];
  const selectedWriterModelIds = new Set(
    (Array.isArray(configuration.selectedWriterModelIds)
      ? configuration.selectedWriterModelIds
      : []
    ).filter((id): id is string => typeof id === "string"),
  );
  const activeWriterModels = writerModels.filter((model) =>
    selectedWriterModelIds.size ? selectedWriterModelIds.has(String(model.id)) : model.status === "CONFIGURED",
  );
  const selectedCriticModelIds = new Set(
    (Array.isArray(configuration.selectedCriticModelIds)
      ? configuration.selectedCriticModelIds
      : []
    ).filter((id): id is string => typeof id === "string"),
  );
  const activeCriticModels = criticModels.filter((model) =>
    selectedCriticModelIds.size ? selectedCriticModelIds.has(String(model.id)) : model.status === "CONFIGURED",
  );
  const approximateCalls = (configuration.approximateCalls as Record<string, number>) ?? {};
  const mutationByTopic = new Map<string, typeof run.mutations>();
  for (const mutation of run.mutations) {
    const list = mutationByTopic.get(mutation.benchmarkTopicId) ?? [];
    list.push(mutation);
    mutationByTopic.set(mutation.benchmarkTopicId, list);
  }
  const resultsByMutation = new Map<string, typeof run.criticResults>();
  for (const result of run.criticResults) {
    const list = resultsByMutation.get(result.mutationId) ?? [];
    list.push(result);
    resultsByMutation.set(result.mutationId, list);
  }
  const goldByTopic = new Map(run.goldArticles.map((gold) => [gold.benchmarkTopicId, gold]));
  const canCancel = !["completed", "cancelled", "failed"].includes(run.status);

  return (
    <div className="animate-fade-up">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Link href="/critic/benchmark" className="text-[11px] text-fog hover:text-lime">← Все benchmark</Link>
        <Link href={`/critic/benchmark/${run.id}/report`} className="text-[11px] text-cyan hover:underline">Отчёт</Link>
      </div>
      <PageHeader
        eyebrow="Critic Ground Truth Benchmark"
        title={run.name}
        description={run.description ?? "Диагностический benchmark с известным Ground Truth."}
        actions={
          <>
            <span className="chip !text-[9px]">{BENCHMARK_STATUS_LABELS[run.status as BenchmarkStatus] ?? run.status}</span>
            <span className="chip !text-[9px]">env: {project.environment}</span>
            <span className="chip !text-[9px] !text-amber">testRunId: {run.testRunId}</span>
            {canCancel && (
              <ActionButton
                action={cancelBenchmarkAction}
                fields={{ runId: run.id }}
                label="Отменить"
                variant="danger"
                confirmText="Отменить benchmark? Данные сохранятся до очистки TestRun."
              />
            )}
          </>
        }
      />

      <div className="mb-5 panel p-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-fog-2">Прогресс benchmark</span>
          <span className="font-mono text-[10px] text-lime">{BENCHMARK_STAGE_LABELS[stage]}</span>
        </div>
        <Progress value={stage} max={8} />
        <div className="mt-2 grid gap-1 text-[9px] text-fog/60 sm:grid-cols-3 lg:grid-cols-5">
          {BENCHMARK_STAGE_LABELS.map((label, index) => (
            <span key={label} className={index <= stage ? "text-lime" : ""}>{index + 1}. {label}</span>
          ))}
        </div>
        {job && (
          <div className="mt-2 text-[9px] text-fog/60">
            Job: {job.status} · {job.currentStage ?? "—"} · waitingFor {job.waitingFor ?? "—"}
          </div>
        )}
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Тем выбрано" value={`${selectedTopics.length} / ${run.topics.length}`} />
        <StatCard label="Writer variants" value={run.writerVariants.length} accent="cyan" />
        <StatCard label="Gold approved" value={run.goldArticles.length} accent="violet" />
        <StatCard label="Critic results" value={run.criticResults.length} accent="amber" />
      </div>

      {run.errorMessage && (
        <div className="mb-5 rounded-xl border border-rose/25 bg-rose/[0.05] p-3 text-[10px] whitespace-pre-wrap text-rose">
          {run.errorMessage}
        </div>
      )}

      {run.status === "topic-selection" && (
        <Section title="1. Темы" description={`10 реальных тем из исследования проекта; выберите ${run.topicsSelected}`} className="mb-5">
          <div className="mb-3 rounded-lg border border-amber/20 bg-amber/[0.04] p-3 text-[10px] text-amber">
            waitingFor: <strong>BENCHMARK_TOPIC_SELECTION</strong>. Статьи не генерируются до подтверждения.
            Модели: writers CONFIGURED {String(approximateCalls.configuredWriters ?? 0)} / {writerModels.length};
            critics CONFIGURED {String(approximateCalls.configuredCritics ?? 0)} / {criticModels.length}.
            Приблизительно model calls: writers {String(approximateCalls.writerCalls ?? 0)},
            critics {String(approximateCalls.criticCalls ?? 0)}.
            <div className="mt-2 flex flex-wrap gap-1">
              {writerModels.map((model) => (
                <span
                  key={String(model.id)}
                  className={`chip !text-[8px] ${model.status === "CONFIGURED" ? "!text-lime" : "!text-rose"}`}
                >
                  {String(model.name)}{model.modelId ? ` · ${String(model.modelId)}` : ""} · {String(model.status)}
                </span>
              ))}
              {criticModels.map((model) => (
                <span
                  key={String(model.id)}
                  className={`chip !text-[8px] ${model.status === "CONFIGURED" ? "!text-lime" : "!text-rose"}`}
                >
                  {String(model.name)}{model.modelId ? ` · ${String(model.modelId)}` : ""} · {String(model.status)}
                </span>
              ))}
            </div>
            <div className="mt-2 text-[9px] leading-relaxed text-fog-2">
              Writer Arena для этого прогона:{" "}
              <strong className="text-paper">
                {activeWriterModels.map((model) => String(model.name)).join(", ") || "модели не выбраны"}
              </strong>
              . DeepSeek Flash можно включить как бюджетный baseline вручную.
              Для первого Arena выберите ровно {run.topicsSelected} тему.
            </div>
            <div className="mt-1 text-[9px] leading-relaxed text-fog-2">
              Critic Arena для этого прогона:{" "}
              <strong className="text-paper">
                {activeCriticModels.map((model) => String(model.name)).join(", ") || "модели не выбраны"}
              </strong>
              .
            </div>
            <details className="mt-2 rounded-lg border border-line-soft bg-ink/20 p-2">
              <summary className="cursor-pointer text-[10px] text-cyan hover:underline">
                Выбрать writer-модели для этого Arena
              </summary>
              <ActionForm
                action={setBenchmarkWriterSelectionAction}
                submitLabel="Сохранить выбор моделей"
                className="mt-2"
              >
                <input type="hidden" name="runId" value={run.id} />
                <input type="hidden" name="expectedStatus" value={run.status} />
                <div className="grid gap-1 sm:grid-cols-2">
                  {writerModels.map((model) => (
                    <label key={String(model.id)} className="flex items-center gap-2 text-[10px] text-fog-2">
                      <input
                        type="checkbox"
                        name="writerModelIds"
                        value={String(model.id)}
                        disabled={model.status !== "CONFIGURED"}
                        defaultChecked={
                          selectedWriterModelIds.size
                            ? selectedWriterModelIds.has(String(model.id))
                            : model.status === "CONFIGURED"
                        }
                      />
                      {String(model.name)}
                      <span className="font-mono text-[8px] text-fog/50">
                        {model.modelId ? String(model.modelId) : ""}
                      </span>
                    </label>
                  ))}
                </div>
              </ActionForm>
            </details>
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            {run.topics.map((topic) => {
              const sourceData = parseJson<Record<string, unknown>>(topic.sourceDataJson, {});
              return (
                <div key={topic.id} className="rounded-xl border border-line bg-panel/60 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-[9px] uppercase tracking-wider text-fog/50">
                        {topic.articleType ?? "ARTICLE"} · {topic.sourceType} · {topic.researchCompleteness}
                      </div>
                      <div className="mt-1 text-[12px] font-medium text-paper">{topic.title}</div>
                    </div>
                    <span className="chip !text-[8px]">{topic.selectionStatus}</span>
                  </div>
                  <div className="mt-2 grid gap-1 text-[10px] text-fog-2 sm:grid-cols-2">
                    <div>Аудитория: {topic.audience ?? "—"}</div>
                    <div>Intent: {topic.intent ?? "—"}</div>
                    <div>Боль: {topic.pain ?? "—"}</div>
                    <div>Потребность: {topic.need ?? "—"}</div>
                    <div>Запрос: {topic.primaryQuery ?? "—"}</div>
                    <div>Completeness: {topic.researchCompleteness}</div>
                  </div>
                  <p className="mt-2 text-[10px] leading-relaxed text-fog">{topic.reason}</p>
                  <details className="mt-2">
                    <summary className="cursor-pointer text-[9px] text-cyan hover:underline">
                      Доступные данные исследования
                    </summary>
                    <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded border border-line-soft bg-black/20 p-2 text-[9px] text-fog-2">
                      {JSON.stringify(sourceData, null, 2)}
                    </pre>
                  </details>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <ActionButton
                      action={updateBenchmarkTopicAction}
                      fields={{ runId: run.id, topicId: topic.id, expectedStatus: run.status, selectionStatus: "selected" }}
                      label="Выбрать"
                      variant="primary"
                    />
                    <ActionButton
                      action={updateBenchmarkTopicAction}
                      fields={{ runId: run.id, topicId: topic.id, expectedStatus: run.status, selectionStatus: "rejected" }}
                      label="Отклонить"
                      variant="danger"
                    />
                  </div>
                  <details className="mt-2 border-t border-line-soft pt-2">
                    <summary className="cursor-pointer text-[10px] text-cyan hover:underline">Редактировать</summary>
                    <ActionForm action={updateBenchmarkTopicAction} submitLabel="Сохранить тему" className="mt-2">
                      <input type="hidden" name="runId" value={run.id} />
                      <input type="hidden" name="topicId" value={topic.id} />
                      <input type="hidden" name="expectedStatus" value={run.status} />
                      <input name="title" className="field" defaultValue={topic.title} required />
                      <select name="selectionStatus" className="field" defaultValue={topic.selectionStatus}>
                        <option value="selected">Выбрана</option>
                        <option value="rejected">Отклонена</option>
                        <option value="proposed">Предложена</option>
                      </select>
                      <input name="reason" className="field" placeholder="Причина" defaultValue={topic.selectionReason ?? ""} />
                    </ActionForm>
                  </details>
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
            <ActionButton
              action={generateWriterArenaAction}
              fields={{ runId: run.id, expectedStatus: run.status }}
              label={`Подтвердить темы и запустить Writer Arena (${selectedTopics.length})`}
              variant="primary"
              confirmText="Запустить Writer Arena? Identity input package будет одинаковым для всех моделей."
            />
            <span className="text-[10px] text-fog">Выбрано {selectedTopics.length}; лимит {run.topicsSelected}.</span>
          </div>
        </Section>
      )}

      {run.writerVariants.length > 0 && (
        <Section
          title="2. Writer Arena"
          description="Blind review: model name скрыт до сохранения оценки; порядок рандомизирован по теме"
          className="mb-5"
        >
          <div className="mb-3 flex flex-wrap gap-2 text-[10px]">
            <Link href={`/critic/benchmark/${run.id}/compare`} className="text-cyan hover:underline">
              Сравнить два варианта рядом
            </Link>
            <span className="text-fog/60">
              Оценено: {run.writerVariants.filter((variant) => variant.evaluations.length > 0).length} / {run.writerVariants.length}
            </span>
          </div>
          {run.topics.filter((topic) => run.writerVariants.some((variant) => variant.benchmarkTopicId === topic.id)).map((topic) => {
            const variants = run.writerVariants.filter((variant) => variant.benchmarkTopicId === topic.id);
            return (
              <div key={topic.id} className="mb-4 rounded-xl border border-line bg-panel/40 p-3">
                <div className="mb-2 flex flex-wrap items-start justify-between gap-2 border-b border-line-soft pb-2">
                  <div>
                    <div className="text-[12px] font-medium text-paper">{topic.title}</div>
                    <div className="mt-0.5 font-mono text-[9px] text-fog/60">
                      {topic.articleType} · оценено {variants.filter((variant) => variant.evaluations.length > 0).length} / {variants.length}
                    </div>
                  </div>
                  {goldByTopic.has(topic.id) && <span className="chip !text-[8px] !text-lime">GOLD APPROVED</span>}
                </div>
                <div className="space-y-3">
                  {variants.map((variant) => {
                    const evaluation = variant.evaluations[0] ?? null;
                    const article = variant.articleId ? articleById.get(variant.articleId) : null;
                    return (
                      <div key={variant.id} className="rounded-xl border border-line-soft bg-ink/20 p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="text-[11px] font-medium text-paper">Variant {variant.blindLabel}</div>
                            <div className="mt-0.5 font-mono text-[9px] text-fog/60">
                              {variant.status} · {article?.markdown.length ?? 0} символов · {variant.generatorMode}
                            </div>
                          </div>
                          {evaluation ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="chip !text-[8px]">{variant.modelNameSnapshot}</span>
                              <span className="chip !text-[8px]">{variant.providerSnapshot}</span>
                              <span className="chip !text-[8px]">rank {evaluation.rank ?? "—"}</span>
                            </div>
                          ) : (
                            <span className="chip !text-[8px] !text-amber">blind · модель скрыта</span>
                          )}
                        </div>
                        {variant.status === "NOT_CONFIGURED" && (
                          <p className="mt-1 text-[10px] text-rose">NOT_CONFIGURED: {variant.errorMessage}</p>
                        )}
                        {variant.status === "failed" && (
                          <p className="mt-1 text-[10px] text-rose">FAILED: {variant.errorMessage}</p>
                        )}
                        {article && (
                          <details className="mt-2">
                            <summary className="cursor-pointer text-[10px] text-cyan hover:underline">Полный текст</summary>
                            <pre className="mt-2 max-h-[520px] overflow-auto whitespace-pre-wrap rounded-lg border border-line-soft bg-black/20 p-3 font-sans text-[12px] leading-relaxed text-fog-2">
                              {article.markdown}
                            </pre>
                          </details>
                        )}
                        {article && (
                          <Link href={`/articles/${article.id}`} className="mt-1 inline-block text-[9px] text-cyan hover:underline">
                            Открыть статью целиком
                          </Link>
                        )}
                        {evaluation && (
                          <div className="mt-2 grid gap-1 rounded-lg border border-line-soft bg-panel/30 p-2 text-[9px] text-fog-2 sm:grid-cols-4">
                            <div>Overall {evaluation.overallQuality}/5</div>
                            <div>Useful {evaluation.usefulness}/5</div>
                            <div>Natural {evaluation.naturalness}/5</div>
                            <div>Specific {evaluation.specificity}/5</div>
                            <div>Practical {evaluation.practicality}/5</div>
                            <div>Water {evaluation.water}/5</div>
                            <div>WouldRead {String(evaluation.wouldRead)}</div>
                            <div>PublishAfterEdit {String(evaluation.wouldPublishAfterEditing)}</div>
                          </div>
                        )}
                        {article && (
                          <details className="mt-2">
                            <summary className="cursor-pointer text-[10px] text-cyan hover:underline">
                              {evaluation ? "Пересмотреть оценку" : "Оценить вариант"}
                            </summary>
                            <ActionForm action={saveWriterEvaluationAction} submitLabel="Сохранить оценку" className="mt-2">
                              <input type="hidden" name="runId" value={run.id} />
                              <input type="hidden" name="writerVariantId" value={variant.id} />
                              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                {[
                                  ["overallQuality", "Overall Quality"],
                                  ["usefulness", "Usefulness"],
                                  ["naturalness", "Naturalness"],
                                  ["specificity", "Specificity"],
                                  ["practicality", "Practicality"],
                                  ["water", "Water (больше хуже)"],
                                ].map(([name, label]) => (
                                  <label key={name} className="block text-[9px] text-fog">
                                    {label}
                                    <input name={name} type="number" min={0} max={5} className="field mt-1" defaultValue={(evaluation as unknown as Record<string, number>)?.[name] ?? 3} />
                                  </label>
                                ))}
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <label className="block text-[9px] text-fog">
                                  1–4 место
                                  <select name="rank" className="field mt-1" defaultValue={evaluation?.rank ?? ""}>
                                    <option value="">—</option>
                                    {variants.map((_, index) => (
                                      <option key={index + 1} value={index + 1}>{index + 1}</option>
                                    ))}
                                  </select>
                                </label>
                                <label className="block text-[9px] text-fog">
                                  Комментарий
                                  <input name="comments" className="field mt-1" defaultValue={evaluation?.comments ?? ""} />
                                </label>
                              </div>
                              <div className="flex flex-wrap gap-3 text-[10px] text-fog-2">
                                <label className="flex items-center gap-1">
                                  <input type="checkbox" name="wouldRead" defaultChecked={evaluation?.wouldRead ?? false} /> WouldRead
                                </label>
                                <label className="flex items-center gap-1">
                                  <input type="checkbox" name="wouldPublishAfterEditing" defaultChecked={evaluation?.wouldPublishAfterEditing ?? false} /> WouldPublishAfterEditing
                                </label>
                              </div>
                            </ActionForm>
                          </details>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </Section>
      )}

      {["writer-arena", "gold-selection", "mutations", "critic-arena", "human-validation", "analysis", "completed"].includes(run.status) && (
        <Section title="3. Gold Articles" description="GOLD только после APPOVE AS GOLD; Critic не выбирает GOLD" className="mb-5">
          <div className="grid gap-3 lg:grid-cols-2">
            {run.topics.filter((topic) => run.writerVariants.some((variant) => variant.benchmarkTopicId === topic.id)).map((topic) => {
              const variants = run.writerVariants.filter((variant) => variant.benchmarkTopicId === topic.id);
              const gold = goldByTopic.get(topic.id);
              return (
                <div key={topic.id} className="rounded-xl border border-line bg-panel/50 p-3">
                  <div className="text-[11px] font-medium text-paper">{topic.title}</div>
                  {gold ? (
                    <div className="mt-2 text-[10px] text-fog-2">
                      GOLD: {gold.variant?.modelNameSnapshot ?? "—"} · approved {formatDateTime(gold.approvedAt)}
                      {gold.editNote && <div className="mt-1">Note: {gold.editNote}</div>}
                    </div>
                  ) : (
                    <ActionForm action={approveGoldAction} submitLabel="APPROVE AS GOLD" variant="primary" className="mt-2">
                      <input type="hidden" name="runId" value={run.id} />
                      <input type="hidden" name="benchmarkTopicId" value={topic.id} />
                      <input type="hidden" name="expectedStatus" value={run.status} />
                      <select name="writerVariantId" className="field" required>
                        {variants.map((variant) => (
                          <option key={variant.id} value={variant.id}>
                            Вариант {variant.blindLabel} {variant.evaluations[0] ? `· rank ${variant.evaluations[0].rank ?? "—"}` : "· без оценки"}
                          </option>
                        ))}
                      </select>
                      <textarea name="editedMarkdown" className="field min-h-20" placeholder="Необязательная ручная редактура GOLD" />
                      <input name="note" className="field" placeholder="Комментарий к GOLD" />
                    </ActionForm>
                  )}
                </div>
              );
            })}
          </div>
        </Section>
      )}

      {run.goldArticles.length > 0 && (
        <Section title="4. Controlled mutations и Ground Truth" description="V0–V11; Ground Truth создаётся во время мутации и хранится отдельно" className="mb-5">
          {run.mutations.length === 0 ? (
            <ActionButton
              action={generateBenchmarkMutationsAction}
              fields={{ runId: run.id, expectedStatus: run.status }}
              label="Создать V0–V11 и Ground Truth"
              variant="primary"
              confirmText="Создать контролируемые мутации для всех GOLD? Это создаст новые ArticleVersion и MachineKnownDefect."
            />
          ) : (
            <div className="space-y-3">
              {[...mutationByTopic.entries()].map(([topicId, mutations]) => {
                const topic = run.topics.find((item) => item.id === topicId);
                return (
                  <div key={topicId} className="rounded-xl border border-line bg-panel/40 p-3">
                    <div className="text-[11px] font-medium text-paper">{topic?.title ?? topicId}</div>
                    <div className="mt-2 grid gap-1 text-[9px] sm:grid-cols-2 lg:grid-cols-3">
                      {mutations.map((mutation) => (
                        <div key={mutation.id} className="rounded border border-line-soft bg-ink/20 p-2">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="chip !text-[8px]">{mutation.label}</span>
                            <span className="chip !text-[8px]">{mutation.status}</span>
                            {mutation.negativeControlCategory && (
                              <span className="chip !text-[8px] !text-lime">NEGATIVE CONTROL</span>
                            )}
                          </div>
                          <div className="mt-1 text-fog/60">
                            defects: {mutation.defects.length}
                          </div>
                          {mutation.defects.map((defect) => (
                            <div key={defect.id} className="mt-1 text-[8px] text-fog-2">
                              {defect.expectedCategory} · {defect.expectedSeverityMin}–{defect.expectedSeverityMax}
                            </div>
                          ))}
                          {mutation.articleId && (
                            <Link href={`/articles/${mutation.articleId}`} className="mt-1 inline-block text-[8px] text-cyan hover:underline">
                              Открыть версию
                            </Link>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Section>
      )}

      {run.mutations.length > 0 && (
        <Section title="5. Critic Arena" description="Каждая mutation × каждая CONFIGURED Critic model; Ground Truth не передаётся Critic" className="mb-5">
          {run.criticResults.length === 0 && (
            <ActionButton
              action={runCriticArenaAction}
              fields={{ runId: run.id, expectedStatus: run.status }}
              label="Запустить Critic Arena"
              variant="primary"
              confirmText="Запустить все настроенные Critic models? Результаты будут получены до сравнения с Ground Truth."
            />
          )}
          {run.criticResults.length > 0 && (
            <div className="max-h-[700px] space-y-2 overflow-auto">
              {run.mutations.map((mutation) => {
                const results = resultsByMutation.get(mutation.id) ?? [];
                return (
                  <div key={mutation.id} className="rounded-lg border border-line-soft bg-ink/20 p-2">
                    <div className="text-[10px] font-medium text-paper">{mutation.label} · {mutation.topic.title}</div>
                    <div className="mt-1 grid gap-1 lg:grid-cols-2">
                      {results.map((result) => {
                        const tp = result.matches.filter((match) => match.matchType === "TRUE_POSITIVE").length;
                        const partial = result.matches.filter((match) => match.matchType === "PARTIAL_MATCH").length;
                        const fp = result.matches.filter((match) => match.matchType === "FALSE_POSITIVE").length;
                        const fn = result.matches.filter((match) => match.matchType === "FALSE_NEGATIVE").length;
                        return (
                          <div key={result.id} className="rounded border border-line-soft bg-panel/30 p-2 text-[9px]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="chip !text-[8px]">{result.criticModelNameSnapshot}</span>
                              <span className="chip !text-[8px]">{result.status}</span>
                              {result.errorMessage && <span className="text-rose">error</span>}
                            </div>
                            <div className="mt-1 grid grid-cols-4 gap-1 text-fog-2">
                              <span>TP {tp}</span>
                              <span>Part {partial}</span>
                              <span>FP {fp}</span>
                              <span>FN {fn}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Section>
      )}

      {run.criticResults.length > 0 && (
        <Section title="6. Human Validation" description="Article + Critic Finding + Ground Truth; MISSED BY CRITIC подтверждается человеком" className="mb-5">
          <div className="max-h-[900px] space-y-3 overflow-auto">
            {run.criticResults.slice(0, 80).map((result) => {
              const mutation = result.mutation;
              const matchByFinding = new Map(
                result.matches
                  .filter((match) => match.criticFindingId)
                  .map((match) => [match.criticFindingId!, match]),
              );
              const missed = result.matches.filter(
                (match) => match.matchType === "FALSE_NEGATIVE" && match.machineDefectId,
              );
              return (
                <div key={result.id} className="rounded-xl border border-line bg-panel/40 p-3">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="chip !text-[8px]">{mutation.label}</span>
                    <span className="chip !text-[8px]">{result.criticModelNameSnapshot}</span>
                    <span className="chip !text-[8px]">{mutation.topic.title}</span>
                  </div>
                  <div className="mt-2 space-y-2">
                    {result.findings.map((finding) => {
                      const match = matchByFinding.get(finding.id);
                      const defect = match?.machineDefectId
                        ? result.matches.find((item) => item.criticFindingId === finding.id)?.machineDefect
                        : null;
                      return (
                        <div key={finding.id} className="rounded border border-line-soft bg-ink/20 p-2 text-[9px]">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="chip !text-[8px]">{finding.category}</span>
                            <span className="chip !text-[8px]">{finding.severity}</span>
                            <span className="chip !text-[8px]">{match?.matchType ?? "UNMATCHED"}</span>
                          </div>
                          <div className="mt-1 text-fog-2">{finding.title}</div>
                          {finding.evidence && <div className="mt-1 text-fog/60">Evidence: {finding.evidence.slice(0, 400)}</div>}
                          {defect && (
                            <div className="mt-1 rounded bg-amber/10 p-1 text-amber">
                              Ground Truth: {defect.expectedCategory} · {defect.expectedSeverityMin}–{defect.expectedSeverityMax}
                              {defect.injectedText && <div className="mt-0.5 text-[8px]">{defect.injectedText.slice(0, 300)}</div>}
                            </div>
                          )}
                          <ActionForm action={saveBenchmarkHumanValidationAction} submitLabel="Сохранить human validation" className="mt-1">
                            <input type="hidden" name="runId" value={run.id} />
                            <input type="hidden" name="criticResultId" value={result.id} />
                            <input type="hidden" name="criticFindingId" value={finding.id} />
                            {defect && <input type="hidden" name="machineDefectId" value={defect.id} />}
                            <div className="grid grid-cols-3 gap-1">
                              <select name="validation" className="field" defaultValue="CORRECT">
                                <option value="CORRECT">CORRECT</option>
                                <option value="PARTIALLY_CORRECT">PARTIALLY_CORRECT</option>
                                <option value="FALSE_POSITIVE">FALSE_POSITIVE</option>
                                <option value="NOT_SURE">NOT_SURE</option>
                              </select>
                              <select name="usefulness" className="field" defaultValue="USEFUL">
                                <option value="USEFUL">USEFUL</option>
                                <option value="PARTIALLY_USEFUL">PARTIALLY_USEFUL</option>
                                <option value="NOISY">NOISY</option>
                                <option value="NOT_USEFUL">NOT_USEFUL</option>
                              </select>
                              <select name="severity" className="field" defaultValue="CORRECT">
                                <option value="CORRECT">CORRECT</option>
                                <option value="TOO_LOW">TOO_LOW</option>
                                <option value="TOO_HIGH">TOO_HIGH</option>
                                <option value="SHOULD_NOT_EXIST">SHOULD_NOT_EXIST</option>
                              </select>
                            </div>
                            <input name="reason" className="field" placeholder="Причина" />
                          </ActionForm>
                        </div>
                      );
                    })}
                    {missed.map((match) => {
                      const defect = match.machineDefect;
                      if (!defect) return null;
                      return (
                        <div key={match.id} className="rounded border border-rose/20 bg-rose/[0.04] p-2 text-[9px] text-rose">
                          <div className="font-medium">MISSED BY CRITIC · {defect.expectedCategory}</div>
                          <div className="mt-1 text-fog-2">{defect.explanation}</div>
                          <div className="mt-1 text-[8px] text-fog/60">{defect.injectedText?.slice(0, 300)}</div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            <ActionButton
                              action={saveBenchmarkHumanValidationAction}
                              fields={{
                                runId: run.id,
                                criticResultId: result.id,
                                machineDefectId: defect.id,
                                mutationId: mutation.id,
                                validation: "TRUE_MISS",
                                usefulness: "USEFUL",
                                severity: "CORRECT",
                              }}
                              label="TRUE_MISS"
                              variant="danger"
                            />
                            <ActionButton
                              action={saveBenchmarkHumanValidationAction}
                              fields={{
                                runId: run.id,
                                criticResultId: result.id,
                                machineDefectId: defect.id,
                                mutationId: mutation.id,
                                validation: "NOT_A_REAL_PROBLEM",
                                usefulness: "NOT_USEFUL",
                                severity: "SHOULD_NOT_EXIST",
                              }}
                              label="NOT_A_REAL_PROBLEM"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </Section>
      )}

      <Section title="7–8. Model Comparison и Rule Diagnostics" description="Отдельные leaderboard; без общего рейтинга" className="mb-5">
        <div className="mb-3 flex flex-wrap gap-2">
          <ActionButton action={analyzeBenchmarkAction} fields={{ runId: run.id }} label="Рассчитать сравнение" variant="primary" />
          <ActionButton action={exportBenchmarkReportAction} fields={{ runId: run.id }} label="Экспорт отчёта" />
          <ActionButton action={exportBenchmarkReportAction} fields={{ runId: run.id, final: "true" }} label="Финальный отчёт" />
        </div>
        {summary.criticLeaderboard?.length || summary.writerLeaderboard?.length ? (
          <div className="grid gap-4 xl:grid-cols-2">
            <div>
              <div className="mb-1 text-[10px] font-medium text-fog-2">WRITER QUALITY</div>
              <div className="space-y-1">
                {summary.writerLeaderboard?.map((row) => (
                  <div key={String(row.model)} className="rounded border border-line-soft bg-ink/20 p-2 text-[9px] text-fog-2">
                    <div className="flex flex-wrap gap-2">
                      <span className="chip !text-[8px]">{String(row.model)}</span>
                      <span>quality {formatScore(row.overallQuality)}</span>
                      <span>useful {formatScore(row.usefulness)}</span>
                      <span>natural {formatScore(row.naturalness)}</span>
                      <span>water {formatScore(row.water)}</span>
                      <span>avg rank {formatScore(row.averageRank)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1 text-[10px] font-medium text-fog-2">CRITIC PRECISION / RECALL / F1</div>
              <div className="space-y-1">
                {summary.criticLeaderboard?.map((row) => (
                  <div key={String(row.criticName)} className="rounded border border-line-soft bg-ink/20 p-2 text-[9px] text-fog-2">
                    <div className="flex flex-wrap gap-2">
                      <span className="chip !text-[8px]">{String(row.criticName)}</span>
                      <span>P {formatScore(row.precision)}</span>
                      <span>R {formatScore(row.recall)}</span>
                      <span>F1 {formatScore(row.f1)}</span>
                      <span>TP {String(row.tp)} / FP {String(row.fp)} / FN {String(row.fn)}</span>
                      <span className="chip !text-[8px]">{String(row.verdict)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="xl:col-span-2">
              <div className="mb-1 text-[10px] font-medium text-fog-2">Writer × Critic matrix</div>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-line-soft bg-ink/40 p-2 text-[8px] text-fog-2">
                {JSON.stringify(summary.writerCriticMatrix ?? [], null, 2)}
              </pre>
            </div>
            <div className="xl:col-span-2">
              <div className="mb-1 text-[10px] font-medium text-fog-2">Same-model vs cross-model</div>
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-lg border border-line-soft bg-ink/40 p-2 text-[8px] text-fog-2">
                {JSON.stringify(summary.sameCross ?? [], null, 2)}
              </pre>
            </div>
            <div className="xl:col-span-2">
              <div className="mb-1 text-[10px] font-medium text-fog-2">RULE DIAGNOSTICS</div>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-line-soft bg-ink/40 p-2 text-[8px] text-fog-2">
                {JSON.stringify(summary.ruleDiagnostics ?? [], null, 2)}
              </pre>
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-fog">Сравнение ещё не рассчитано. Нужны Human Validation и запуск анализа.</p>
        )}
      </Section>

      <Section title="9. Final Report" description="PASS/WARN/FAIL/UNKNOWN; 0–100 scores только для наблюдения" className="mb-5">
        <div className="flex flex-wrap gap-2">
          <Link href={`/critic/benchmark/${run.id}/report`} className="btn !px-2 !py-1 !text-[11px]">
            Открыть Final Report
          </Link>
          {run.status === "analysis" && (
            <ActionButton
              action={completeBenchmarkAction}
              fields={{ runId: run.id }}
              label="Завершить benchmark"
              variant="primary"
              confirmText="Завершить benchmark и сохранить отчёт? PRODUCTION-настройки не изменяются."
            />
          )}
        </div>
        <p className="mt-2 text-[9px] leading-relaxed text-fog/60">
          Ground Truth хранится отдельно от Critic. Автоматические рекомендации не применяются к правилам.
          Итоговый человеческий review является финальным результатом.
        </p>
      </Section>
    </div>
  );
}
