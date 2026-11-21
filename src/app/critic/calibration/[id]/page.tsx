import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import {
  addCalibrationTopicsAction,
  analyzeCalibrationAction,
  bulkCategoryCalibrationFindingsAction,
  bulkLowNoiseCalibrationFindingsAction,
  cancelCalibrationAction,
  completeCalibrationAction,
  decideCalibrationRecommendationAction,
  exportCalibrationMarkdownAction,
  generateCalibrationAction,
  reopenCalibrationAction,
  replaceCalibrationTopicAction,
  saveCalibrationArticleEvaluationAction,
  saveCalibrationFindingEvaluationAction,
  selectRecommendedTopicsAction,
  setPreferredCalibrationVariantAction,
  updateCalibrationTopicAction,
} from "@/actions/calibration";
import { ActionButton, ActionForm } from "@/components/action-form";
import { AutoRefresh } from "@/components/auto-refresh";
import { PageHeader, Progress, Section, StatCard } from "@/components/ui";
import {
  CALIBRATION_ARTICLE_TYPES,
  CALIBRATION_ARTICLE_TYPE_LABELS,
  CALIBRATION_DECISION_LABELS,
  CALIBRATION_FINDING_EVALUATION_LABELS,
  CALIBRATION_SEVERITY_LABELS,
  CALIBRATION_SIMPLIFIED_LABELS,
  CALIBRATION_STAGE_LABELS,
  CALIBRATION_STATUS_LABELS,
  CALIBRATION_USEFULNESS_LABELS,
  calibrationStageIndex,
} from "@/lib/calibration-types";

export const dynamic = "force-dynamic";

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function humanFormDefaults(evaluation: {
  overallQuality: number;
  originality: number;
  templateStyleRisk: number;
  expertContribution: number;
  practicalValue: number;
  competitorAdvantage: number;
  publishDecision: string;
  confidence: string;
  simplifiedVerdict: string | null;
  usefulSections: string | null;
  weakSections: string | null;
  comments: string | null;
} | null) {
  return {
    overallQuality: evaluation?.overallQuality ?? 50,
    originality: evaluation?.originality ?? 50,
    templateStyleRisk: evaluation?.templateStyleRisk ?? 50,
    expertContribution: evaluation?.expertContribution ?? 50,
    practicalValue: evaluation?.practicalValue ?? 50,
    competitorAdvantage: evaluation?.competitorAdvantage ?? 50,
    publishDecision: evaluation?.publishDecision ?? "REVISE",
    confidence: evaluation?.confidence ?? "medium",
    simplifiedVerdict: evaluation?.simplifiedVerdict ?? "",
    usefulSections: evaluation?.usefulSections ?? "",
    weakSections: evaluation?.weakSections ?? "",
    comments: evaluation?.comments ?? "",
  };
}

export default async function CalibrationRunPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ findings?: string }>;
}) {
  const { id } = await params;
  const findingsFilter = (await searchParams)?.findings ?? "all";
  const project = await getDefaultProject();
  const run = await prisma.calibrationRun.findFirst({
    where: { id, projectId: project.id },
    include: {
      topics: {
        orderBy: { createdAt: "asc" },
        include: {
          articles: {
            orderBy: { anonymousLabel: "asc" },
            include: {
              evaluations: true,
              article: { select: { id: true, title: true, markdown: true, status: true } },
            },
          },
        },
      },
      recommendations: true,
    },
  });
  if (!run) notFound();

  const articleIds = run.topics.flatMap((topic) => topic.articles.map((article) => article.articleId));
  const reports = await prisma.contentCriticReport.findMany({
    where: { projectId: project.id, articleId: { in: articleIds } },
    include: { sections: true, findings: true },
    orderBy: { createdAt: "desc" },
  });
  const reportById = new Map(reports.map((report) => [report.id, report]));
  const allArticles = run.topics.flatMap((topic) =>
    topic.articles.map((article) => ({ ...article, topic })),
  );
  const selectedTopics = run.topics.filter((topic) => topic.selectionStatus === "selected");
  const evaluatedArticles = allArticles.filter((article) => article.evaluations.length > 0);
  const allFindings = allArticles.flatMap((article) => {
    const report = article.criticReportId ? reportById.get(article.criticReportId) : null;
    return report?.findings.map((finding) => ({ ...finding, article })) ?? [];
  });
  const findingEvaluations = await prisma.humanFindingEvaluation.findMany({
    where: { calibrationRunId: run.id },
  });
  const evaluatedFindingIds = new Set(findingEvaluations.map((item) => item.criticFindingId));
  const high = allFindings.filter((finding) => ["HIGH", "CRITICAL"].includes(finding.severity));
  const medium = allFindings.filter((finding) => finding.severity === "MEDIUM");
  const low = allFindings.filter((finding) => finding.severity === "LOW");
  const highEvaluated = high.filter((finding) => evaluatedFindingIds.has(finding.id)).length;
  const mediumEvaluated = medium.filter((finding) => evaluatedFindingIds.has(finding.id)).length;
  const lowEvaluated = low.filter((finding) => evaluatedFindingIds.has(finding.id)).length;
  const visibleFindings = allFindings.filter((finding) =>
    evaluatedArticles.some((article) => article.id === finding.article.id),
  );
  const filteredFindings = visibleFindings.filter((finding) => {
    if (findingsFilter === "high") return ["HIGH", "CRITICAL"].includes(finding.severity);
    if (findingsFilter === "unrated") return !evaluatedFindingIds.has(finding.id);
    if (findingsFilter === "info") return finding.severity === "INFO";
    return true;
  });
  const findingCategories = [...new Set(visibleFindings.map((finding) => finding.category))].sort();
  const summary = parseJson<Record<string, unknown>>(run.summary, {});
  const stage =
    run.status === "waiting-user" && run.recommendations.length > 0
      ? 6
      : calibrationStageIndex(run.status);
  const active = ["generating", "critic-running", "analyzing"].includes(run.status);

  return (
    <div className="animate-fade-up">
      <AutoRefresh enabled={active} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Link href="/critic/calibration" className="text-[11px] text-fog hover:text-lime">← Калибровки</Link>
        <Link href={`/critic/calibration/${run.id}/report`} className="text-[11px] text-cyan hover:underline">Отчёт</Link>
      </div>
      <PageHeader
        eyebrow="Content Critic Calibration"
        title={run.name}
        description={run.description ?? "Синтетический TEST-стенд для калибровки правил."}
        actions={
          <>
            <span className="chip !text-[9px]">{CALIBRATION_STATUS_LABELS[run.status as keyof typeof CALIBRATION_STATUS_LABELS] ?? run.status}</span>
            <span className="chip !text-[9px]">env: {project.environment}</span>
            <span className="chip !text-[9px] !text-amber">testRunId: {run.testRunId}</span>
            {["draft", "topic-selection", "waiting-user", "failed"].includes(run.status) && (
              <ActionButton
                action={cancelCalibrationAction}
                fields={{ runId: run.id, expectedStatus: run.status }}
                label="Отменить прогон"
                variant="danger"
                confirmText="Отменить калибровочный прогон? Данные сохранятся до очистки TestRun."
              />
            )}
          </>
        }
      />

      <div className="mb-5 panel p-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-fog-2">Прогресс калибровки</span>
          <span className="font-mono text-[10px] text-lime">{CALIBRATION_STAGE_LABELS[stage]}</span>
        </div>
        <Progress value={stage} max={7} />
        <div className="mt-2 grid gap-1 text-[9px] text-fog/60 sm:grid-cols-4 lg:grid-cols-8">
          {CALIBRATION_STAGE_LABELS.map((label, index) => (
            <span key={label} className={index <= stage ? "text-lime" : ""}>{index + 1}. {label}</span>
          ))}
        </div>
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Тем выбрано" value={`${selectedTopics.length} / ${run.topics.length}`} />
        <StatCard label="Статей" value={allArticles.length} accent="cyan" />
        <StatCard label="Оценено статей" value={`${evaluatedArticles.length} / ${allArticles.length}`} accent="violet" />
        <StatCard label="Findings оценено" value={`${evaluatedFindingIds.size} / ${allFindings.length}`} accent="amber" />
      </div>

      {run.status === "topic-selection" && (
        <Section title="1–2. Темы" description="Выберите 3–5 тем, при необходимости отредактируйте и подтвердите" className="mb-5">
          <div className="mb-3 rounded-lg border border-amber/20 bg-amber/[0.04] p-3 text-[10px] leading-relaxed text-amber">
            Активный шаг: <strong>CALIBRATION_TOPIC_SELECTION</strong>. Генерация статей не начнётся,
            пока вы не подтвердите выбранные темы. Можно уменьшить объём теста.
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            {run.topics.map((topic) => {
              const modes = parseJson<string[]>(topic.criticModes, []);
              return (
                <div key={topic.id} className="rounded-xl border border-line bg-panel/60 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-[9px] uppercase tracking-wider text-fog/50">
                        {topic.articleType} · {CALIBRATION_ARTICLE_TYPE_LABELS[topic.articleType as keyof typeof CALIBRATION_ARTICLE_TYPE_LABELS] ?? topic.articleType} · {topic.sourceType}
                      </div>
                      <div className="mt-1 text-[12px] font-medium text-paper">{topic.title}</div>
                    </div>
                    <span className="chip !text-[8px]">{topic.selectionStatus}</span>
                  </div>
                  <div className="mt-2 grid gap-1 text-[10px] leading-relaxed text-fog-2 sm:grid-cols-2">
                    <div>Аудитория: {topic.audience ?? "—"}</div>
                    <div>Интент: {topic.searchIntent ?? "—"}</div>
                    <div>Боль: {topic.painPoint ?? "—"}</div>
                    <div>Потребность: {topic.audienceNeed ?? "—"}</div>
                    <div>Сложность: {topic.difficulty}</div>
                    <div>Режимы: {modes.join(", ") || "—"}</div>
                  </div>
                  <p className="mt-2 text-[10px] leading-relaxed text-fog">{topic.whyUseful}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <ActionButton
                      action={updateCalibrationTopicAction}
                      fields={{ runId: run.id, topicId: topic.id, expectedStatus: run.status, selectionStatus: "selected" }}
                      label="Выбрать"
                      variant="primary"
                    />
                    <ActionButton
                      action={updateCalibrationTopicAction}
                      fields={{ runId: run.id, topicId: topic.id, expectedStatus: run.status, selectionStatus: "rejected" }}
                      label="Отклонить"
                      variant="danger"
                    />
                    <ActionButton
                      action={replaceCalibrationTopicAction}
                      fields={{ runId: run.id, topicId: topic.id, expectedStatus: run.status }}
                      label="Заменить"
                      confirmText="Заменить тему альтернативной? Выбор темы будет сброшен."
                    />
                  </div>
                  <details className="mt-2 border-t border-line-soft pt-2">
                    <summary className="cursor-pointer text-[10px] text-cyan hover:underline">Редактировать тему</summary>
                    <ActionForm action={updateCalibrationTopicAction} submitLabel="Сохранить тему" className="mt-2">
                      <input type="hidden" name="runId" value={run.id} />
                      <input type="hidden" name="topicId" value={topic.id} />
                      <input type="hidden" name="expectedStatus" value={run.status} />
                      <input name="title" className="field" defaultValue={topic.title} required />
                      <select name="articleType" className="field" defaultValue={topic.articleType}>
                        {CALIBRATION_ARTICLE_TYPES.map((type) => (
                          <option key={type} value={type}>{CALIBRATION_ARTICLE_TYPE_LABELS[type]}</option>
                        ))}
                      </select>
                      <select name="selectionStatus" className="field" defaultValue={topic.selectionStatus}>
                        <option value="selected">Выбрана</option>
                        <option value="rejected">Отклонена</option>
                        <option value="proposed">Предложена</option>
                      </select>
                      <input name="selectionReason" className="field" placeholder="Причина изменения" defaultValue={topic.selectionReason ?? ""} />
                    </ActionForm>
                  </details>
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
            <ActionButton
              action={selectRecommendedTopicsAction}
              fields={{ runId: run.id, expectedStatus: run.status }}
              label="Выбрать все рекомендуемые"
            />
            <ActionButton
              action={addCalibrationTopicsAction}
              fields={{ runId: run.id, expectedStatus: run.status, count: "3" }}
              label="Предложить ещё 3"
            />
            <ActionButton
              action={generateCalibrationAction}
              fields={{ runId: run.id, expectedStatus: run.status }}
              label={`Подтвердить темы и сгенерировать (${selectedTopics.length})`}
              variant="primary"
              confirmText="Сгенерировать варианты статей и запустить Content Critic? CMS draft и публикация не создаются."
            />
            <span className="text-[10px] text-fog">
              Выбрано {selectedTopics.length}; лимит {run.topicsSelected}. После подтверждения изменить темы нельзя.
            </span>
          </div>
        </Section>
      )}

      {["generating", "critic-running", "analyzing"].includes(run.status) && (
        <div className="mb-5 rounded-xl border border-cyan/25 bg-cyan/[0.04] p-4 text-[11px] text-cyan">
          Идёт {CALIBRATION_STATUS_LABELS[run.status as keyof typeof CALIBRATION_STATUS_LABELS]}. Страница
          обновляется автоматически. Уже созданные статьи сохраняются при ошибке одного варианта.
        </div>
      )}

      {run.status === "failed" && (
        <div className="mb-5 rounded-xl border border-rose/30 bg-rose/[0.05] p-4 text-[11px] text-rose">
          <div className="mb-1 font-medium">Генерация остановлена с ошибкой</div>
          <p className="mb-3 whitespace-pre-wrap leading-relaxed text-rose/80">
            {run.errorMessage ?? "Причина не сохранена. Проверьте журнал и повторите генерацию."}
          </p>
          <ActionButton
            action={reopenCalibrationAction}
            fields={{ runId: run.id }}
            label="Вернуться к выбору тем"
            variant="primary"
            confirmText="Вернуть прогон к выбору тем? Уже созданные статьи сохранятся."
          />
        </div>
      )}

      {allArticles.length > 0 && (
        <Section title="3–5. Статьи и blind review" description="До оценки скрыты variantType, expectedProfile, Critic scores и findings" className="mb-5">
          <div className="mb-3 flex flex-wrap gap-2 text-[10px]">
            {run.topics.some((topic) => topic.articles.length > 1) && (
              <Link
                href={`/critic/calibration/${run.id}/compare`}
                className="text-cyan hover:underline"
              >
                Сравнить два варианта рядом
              </Link>
            )}
            <span className="text-fog/60">Оценено статей: {evaluatedArticles.length} / {allArticles.length}</span>
          </div>
          {run.topics.filter((topic) => topic.articles.length > 0).map((topic) => {
            const topicArticles = topic.articles;
            const topicEvaluated = topicArticles.filter((article) => article.evaluations.length > 0).length;
            return (
              <div key={topic.id} className="mb-4 rounded-xl border border-line bg-panel/40 p-3">
                <div className="mb-2 flex flex-wrap items-start justify-between gap-2 border-b border-line-soft pb-2">
                  <div>
                    <div className="text-[12px] font-medium text-paper">{topic.title}</div>
                    <div className="mt-0.5 font-mono text-[9px] text-fog/60">
                      {topic.articleType} · оценено {topicEvaluated} / {topicArticles.length}
                    </div>
                  </div>
                  {topic.preferredVariantId && <span className="chip !text-[8px] !text-lime">лучший выбран</span>}
                  {topic.rejectedAll && <span className="chip !text-[8px] !text-rose">ни один не подошёл</span>}
                </div>
                <div className="space-y-3">
                  {topicArticles.map((calibrationArticle) => {
                    const evaluation = calibrationArticle.evaluations[0] ?? null;
                    const report = calibrationArticle.criticReportId ? reportById.get(calibrationArticle.criticReportId) : null;
                    const expected = parseJson<Record<string, unknown>>(calibrationArticle.expectedProfile, {});
                    const defaults = humanFormDefaults(evaluation);
                    return (
                      <div key={calibrationArticle.id} id={`article-${calibrationArticle.id}`} className="rounded-xl border border-line-soft bg-ink/20 p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="text-[11px] font-medium text-paper">{calibrationArticle.anonymousLabel}</div>
                            <div className="mt-0.5 font-mono text-[9px] text-fog/60">
                              {calibrationArticle.article.status} · {calibrationArticle.article.markdown.length} символов
                            </div>
                          </div>
                          {evaluation ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="chip !text-[8px]">{calibrationArticle.variantType}</span>
                              <span className="chip !text-[8px]">{evaluation.publishDecision}</span>
                              {report && <Link href={`/critic?report=${report.id}`} className="text-[10px] text-cyan hover:underline">Critic report</Link>}
                            </div>
                          ) : (
                            <span className="chip !text-[8px] !text-amber">blind · оцените до раскрытия</span>
                          )}
                          <Link
                            href={`/critic/calibration/${run.id}/article/${calibrationArticle.id}`}
                            className="text-[10px] text-cyan hover:underline"
                          >
                            Читать отдельно
                          </Link>
                        </div>
                        <details className="mt-2" open={!evaluation}>
                          <summary className="cursor-pointer text-[10px] text-cyan hover:underline">Полный текст статьи</summary>
                          <pre className="mt-2 max-h-[520px] overflow-auto whitespace-pre-wrap rounded-lg border border-line-soft bg-black/20 p-3 font-sans text-[12px] leading-relaxed text-fog-2">
                            {calibrationArticle.article.markdown}
                          </pre>
                        </details>

                        {evaluation && (
                          <div className="mt-2 rounded-lg border border-line-soft bg-panel/30 p-2 text-[10px]">
                            <div className="text-[9px] leading-relaxed text-fog/70 break-all">
                              Expected: {JSON.stringify(expected)}
                            </div>
                            <div className="mt-2 grid gap-2 sm:grid-cols-3">
                              <div>Variant: {calibrationArticle.variantType}</div>
                              <div>Human quality: {evaluation.overallQuality}</div>
                              <div>Report verdict: {report?.overallVerdict ?? "—"}</div>
                              <div>Findings: {report?.findings.length ?? 0}</div>
                              <div>Confidence: {evaluation.confidence}</div>
                            </div>
                          </div>
                        )}

                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {(["GOOD", "MEDIUM", "WEAK", "UNSURE"] as const).map((simplified) => {
                            const map = {
                              GOOD: { overallQuality: 80, originality: 78, templateStyleRisk: 22, expertContribution: 70, practicalValue: 82, competitorAdvantage: 65, publishDecision: "PUBLISH", confidence: "medium" },
                              MEDIUM: { overallQuality: 55, originality: 50, templateStyleRisk: 50, expertContribution: 45, practicalValue: 55, competitorAdvantage: 45, publishDecision: "REVISE", confidence: "medium" },
                              WEAK: { overallQuality: 22, originality: 20, templateStyleRisk: 82, expertContribution: 10, practicalValue: 20, competitorAdvantage: 18, publishDecision: "DO_NOT_PUBLISH", confidence: "low" },
                              UNSURE: { overallQuality: 50, originality: 50, templateStyleRisk: 50, expertContribution: 50, practicalValue: 50, competitorAdvantage: 50, publishDecision: "RESEARCH_MORE", confidence: "low" },
                            }[simplified];
                            return (
                              <ActionButton
                                key={simplified}
                                action={saveCalibrationArticleEvaluationAction}
                                fields={{
                                  runId: run.id,
                                  calibrationArticleId: calibrationArticle.id,
                                  simplifiedVerdict: simplified,
                                  ...Object.fromEntries(
                                    Object.entries(map).map(([key, value]) => [key, String(value)]),
                                  ),
                                  comments: `Упрощённая оценка: ${CALIBRATION_SIMPLIFIED_LABELS[simplified]}`,
                                }}
                                label={CALIBRATION_SIMPLIFIED_LABELS[simplified]}
                                variant={simplified === "GOOD" ? "primary" : "default"}
                              />
                            );
                          })}
                        </div>

                        <details className="mt-2">
                          <summary className="cursor-pointer text-[10px] text-cyan hover:underline">
                            {evaluation ? "Пересмотреть детальную оценку" : "Детальная оценка"}
                          </summary>
                          <ActionForm action={saveCalibrationArticleEvaluationAction} submitLabel="Сохранить и открыть следующий" className="mt-2">
                            <input type="hidden" name="runId" value={run.id} />
                            <input type="hidden" name="calibrationArticleId" value={calibrationArticle.id} />
                            <input type="hidden" name="reviewer" value="local-user" />
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                              {[
                                ["overallQuality", "Общее качество", "больше лучше"],
                                ["originality", "Оригинальность", "больше лучше"],
                                ["templateStyleRisk", "Шаблонность", "больше хуже"],
                                ["expertContribution", "Экспертный вклад", "больше лучше"],
                                ["practicalValue", "Практическая польза", "больше лучше"],
                                ["competitorAdvantage", "Преимущество", "больше лучше"],
                              ].map(([name, label, hint]) => (
                                <label key={name} className="block text-[9px] text-fog">
                                  {label} <span className="text-fog/50">({hint})</span>
                                  <input name={name} type="number" min={0} max={100} className="field mt-1" defaultValue={defaults[name as keyof typeof defaults]} />
                                </label>
                              ))}
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <label className="block text-[9px] text-fog">
                                Вердикт
                                <select name="publishDecision" className="field mt-1" defaultValue={defaults.publishDecision}>
                                  {Object.entries(CALIBRATION_DECISION_LABELS).map(([value, label]) => (
                                    <option key={value} value={value}>{label}</option>
                                  ))}
                                </select>
                              </label>
                              <label className="block text-[9px] text-fog">
                                Уверенность
                                <select name="confidence" className="field mt-1" defaultValue={defaults.confidence}>
                                  <option value="low">низкая</option>
                                  <option value="medium">средняя</option>
                                  <option value="high">высокая</option>
                                </select>
                              </label>
                            </div>
                            <input name="usefulSections" className="field" placeholder="Что понравилось / полезные разделы" defaultValue={defaults.usefulSections} />
                            <input name="weakSections" className="field" placeholder="Что шаблонно / что исправить" defaultValue={defaults.weakSections} />
                            <textarea name="comments" className="field min-h-14" placeholder="Комментарий" defaultValue={defaults.comments} />
                          </ActionForm>
                        </details>
                      </div>
                    );
                  })}
                </div>

                <details className="mt-3 border-t border-line-soft pt-2">
                  <summary className="cursor-pointer text-[10px] text-cyan hover:underline">Выбрать лучший и второй вариант</summary>
                  <ActionForm action={setPreferredCalibrationVariantAction} submitLabel="Сохранить выбор" className="mt-2">
                    <input type="hidden" name="runId" value={run.id} />
                    <input type="hidden" name="calibrationTopicId" value={topic.id} />
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="block text-[9px] text-fog">
                        Лучший вариант
                        <select name="preferredVariantId" className="field mt-1" defaultValue={topic.preferredVariantId ?? ""}>
                          <option value="">—</option>
                          {topicArticles.map((article) => (
                            <option key={article.id} value={article.id}>{article.anonymousLabel}</option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-[9px] text-fog">
                        Второй по качеству
                        <select name="secondBestVariantId" className="field mt-1" defaultValue={topic.secondBestVariantId ?? ""}>
                          <option value="">—</option>
                          {topicArticles.map((article) => (
                            <option key={article.id} value={article.id}>{article.anonymousLabel}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label className="flex items-center gap-2 text-[10px] text-fog-2">
                      <input type="checkbox" name="rejectedAll" defaultChecked={topic.rejectedAll} />
                      Ни один вариант не подходит
                    </label>
                    <input name="selectionReason" className="field" placeholder="Комментарий к выбору" defaultValue={topic.selectionReason ?? ""} />
                  </ActionForm>
                </details>
              </div>
            );
          })}
        </Section>
      )}

      {evaluatedArticles.length > 0 && (
        <Section title="6. Оценка findings" description="HIGH/CRITICAL оцениваются полностью; MEDIUM ≥50%, LOW ≥20%" className="mb-5">
          <div className="mb-2 flex flex-wrap gap-2 text-[10px] text-fog">
            <span>HIGH/CRITICAL: {highEvaluated}/{high.length}</span>
            <span>MEDIUM: {mediumEvaluated}/{medium.length}</span>
            <span>LOW: {lowEvaluated}/{low.length}</span>
            <span>Всего оценено: {evaluatedFindingIds.size}/{allFindings.length}</span>
          </div>
          <div className="mb-2 flex flex-wrap gap-1.5">
            <ActionButton
              action={bulkLowNoiseCalibrationFindingsAction}
              fields={{ runId: run.id }}
              label="Все LOW → шум"
              variant="danger"
              confirmText="Отметить все LOW findings как шум? Действие требует подтверждения."
            />
            <span className="text-[9px] text-fog/60">INFO не обязательны для завершения.</span>
          </div>
          <div className="mb-2 flex flex-wrap gap-1.5 text-[9px]">
            {[
              ["all", "Все"],
              ["high", "Только HIGH/CRITICAL"],
              ["unrated", "Без оценки"],
              ["info", "INFO"],
            ].map(([value, label]) => (
              <Link
                key={value}
                href={`/critic/calibration/${run.id}?findings=${value}`}
                className={`chip !text-[8px] ${findingsFilter === value ? "!text-lime" : "text-fog"}`}
              >
                {label}
              </Link>
            ))}
          </div>
          <details className="mb-2 rounded-lg border border-line-soft bg-panel/30 p-2">
            <summary className="cursor-pointer text-[10px] text-cyan hover:underline">
              Пакетная оценка по категории
            </summary>
            <ActionForm action={bulkCategoryCalibrationFindingsAction} submitLabel="Применить к категории" className="mt-2">
              <input type="hidden" name="runId" value={run.id} />
              <select name="category" className="field" defaultValue={findingCategories[0] ?? ""} required>
                {findingCategories.map((category) => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </select>
              <select name="evaluation" className="field" defaultValue="TRUE_POSITIVE">
                {Object.entries(CALIBRATION_FINDING_EVALUATION_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
              <select name="severityAssessment" className="field" defaultValue="CORRECT">
                {Object.entries(CALIBRATION_SEVERITY_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
              <select name="usefulness" className="field" defaultValue="USEFUL">
                {Object.entries(CALIBRATION_USEFULNESS_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
              <input name="reason" className="field" placeholder="Причина пакетной оценки" />
            </ActionForm>
            <p className="mt-1 text-[9px] text-fog/60">
              Применяется только к findings уже оценённых статей. Действие требует подтверждения и журналируется.
            </p>
          </details>
          <div className="space-y-2">
            {filteredFindings.map((finding) => {
              const evaluation = findingEvaluations.find((item) => item.criticFindingId === finding.id);
              return (
                <div key={finding.id} className="rounded-lg border border-line-soft bg-ink/20 p-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="chip !text-[8px]">{finding.severity}</span>
                        <span className="chip !text-[8px]">{finding.category}</span>
                        <span className="chip !text-[8px]">{finding.article.anonymousLabel}</span>
                        {evaluation && <span className="chip !text-[8px] !text-lime">{evaluation.evaluation} · {evaluation.usefulness}</span>}
                      </div>
                      <div className="mt-1 text-[11px] text-paper">{finding.title}</div>
                    </div>
                  </div>
                  <p className="mt-1 text-[10px] leading-relaxed text-fog-2">{finding.description}</p>
                  {finding.articleExcerpt && <p className="mt-1 rounded border border-line-soft bg-black/20 p-2 text-[9px] text-fog-2">{finding.articleExcerpt.slice(0, 500)}</p>}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <ActionButton action={saveCalibrationFindingEvaluationAction} fields={{ runId: run.id, criticFindingId: finding.id, evaluation: "TRUE_POSITIVE", severityAssessment: "CORRECT", usefulness: "USEFUL" }} label="Полезно" variant="primary" />
                    <ActionButton action={saveCalibrationFindingEvaluationAction} fields={{ runId: run.id, criticFindingId: finding.id, evaluation: "PARTIALLY_CORRECT", severityAssessment: "CORRECT", usefulness: "PARTIALLY_USEFUL" }} label="Частично" />
                    <ActionButton action={saveCalibrationFindingEvaluationAction} fields={{ runId: run.id, criticFindingId: finding.id, evaluation: "FALSE_POSITIVE", severityAssessment: "SHOULD_NOT_EXIST", usefulness: "NOISY" }} label="Шум" variant="danger" />
                    <ActionButton action={saveCalibrationFindingEvaluationAction} fields={{ runId: run.id, criticFindingId: finding.id, evaluation: "NOT_SURE", severityAssessment: "CORRECT", usefulness: "NOT_USEFUL" }} label="Не уверен" />
                  </div>
                  <details className="mt-2">
                    <summary className="cursor-pointer text-[9px] text-cyan hover:underline">Детальная оценка finding</summary>
                    <ActionForm action={saveCalibrationFindingEvaluationAction} submitLabel="Сохранить оценку" className="mt-2">
                      <input type="hidden" name="runId" value={run.id} />
                      <input type="hidden" name="criticFindingId" value={finding.id} />
                      <div className="grid gap-2 sm:grid-cols-3">
                        <select name="evaluation" className="field" defaultValue={evaluation?.evaluation ?? "TRUE_POSITIVE"}>
                          {Object.entries(CALIBRATION_FINDING_EVALUATION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                        <select name="severityAssessment" className="field" defaultValue={evaluation?.severityAssessment ?? "CORRECT"}>
                          {Object.entries(CALIBRATION_SEVERITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                        <select name="usefulness" className="field" defaultValue={evaluation?.usefulness ?? "USEFUL"}>
                          {Object.entries(CALIBRATION_USEFULNESS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </div>
                      <input name="reason" className="field" placeholder="Причина" defaultValue={evaluation?.reason ?? ""} />
                      <input name="suggestedSeverity" className="field" placeholder="Предлагаемая severity" defaultValue={evaluation?.suggestedSeverity ?? ""} />
                      <div className="flex flex-wrap gap-2 text-[10px] text-fog-2">
                        <label className="flex items-center gap-1"><input type="checkbox" name="keepRule" defaultChecked={evaluation?.keepRule ?? true} /> сохранить правило</label>
                        <label className="flex items-center gap-1"><input type="checkbox" name="changeRule" defaultChecked={evaluation?.changeRule ?? false} /> изменить</label>
                        <label className="flex items-center gap-1"><input type="checkbox" name="disableRule" defaultChecked={evaluation?.disableRule ?? false} /> отключить</label>
                        <label className="flex items-center gap-1"><input type="checkbox" name="articleTypeDependent" defaultChecked={evaluation?.articleTypeDependent ?? false} /> зависит от типа</label>
                      </div>
                    </ActionForm>
                  </details>
                </div>
              );
            })}
          </div>
        </Section>
      )}

      <Section title="7–8. Анализ и рекомендации" description="Рекомендации только PROPOSED; PRODUCTION не меняется" className="mb-5">
        <div className="mb-3 flex flex-wrap gap-2">
          <ActionButton action={analyzeCalibrationAction} fields={{ runId: run.id }} label="Рассчитать метрики" variant="primary" />
          <ActionButton action={exportCalibrationMarkdownAction} fields={{ runId: run.id }} label="Экспорт Markdown" />
          {run.recommendations.length > 0 ? (
            <ActionButton action={completeCalibrationAction} fields={{ runId: run.id }} label="Завершить калибровку" confirmText="Завершить прогон? Проверяется минимальный объём ручной разметки." />
          ) : (
            <span className="text-[10px] text-fog">Сначала рассчитайте метрики и рекомендации.</span>
          )}
          <Link href={`/critic/calibration/${run.id}/report`} className="btn !px-2 !py-1 !text-[11px]">Открыть отчёт</Link>
        </div>
        {Object.keys(summary).length > 0 ? (
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border border-line-soft bg-ink/40 p-3 text-[9px] text-fog-2">
            {JSON.stringify(summary, null, 2)}
          </pre>
        ) : (
          <p className="text-[11px] text-fog">Метрики ещё не рассчитаны. Сначала оцените статьи и findings.</p>
        )}
        {run.recommendations.length > 0 && (
          <div className="mt-3 space-y-2">
            {run.recommendations.map((recommendation) => (
              <div key={recommendation.id} className="rounded-lg border border-line-soft bg-ink/20 p-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="chip !text-[8px]">{recommendation.recommendationType}</span>
                  <span className="chip !text-[8px]">{recommendation.status}</span>
                  <span className="font-mono text-[9px] text-fog/60">{recommendation.targetRule}</span>
                </div>
                <p className="mt-1 text-[10px] leading-relaxed text-fog-2">{recommendation.rationale}</p>
                <div className="mt-1 font-mono text-[9px] text-fog/60">
                  {recommendation.currentValue} → {recommendation.suggestedValue} · evidence {recommendation.evidenceCount} · {recommendation.confidence}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <ActionButton action={decideCalibrationRecommendationAction} fields={{ runId: run.id, recommendationId: recommendation.id, decision: "ACCEPTED" }} label="Принять как предложение" variant="primary" />
                  <ActionButton action={decideCalibrationRecommendationAction} fields={{ runId: run.id, recommendationId: recommendation.id, decision: "REJECTED" }} label="Отклонить" variant="danger" />
                  <ActionButton action={decideCalibrationRecommendationAction} fields={{ runId: run.id, recommendationId: recommendation.id, decision: "APPLIED_TO_TEST" }} label="Зафиксировать для TEST" />
                  <ActionButton action={decideCalibrationRecommendationAction} fields={{ runId: run.id, recommendationId: recommendation.id, decision: "APPLIED_TO_STAGING" }} label="Зафиксировать для STAGING" />
                </div>
              </div>
            ))}
            <p className="text-[9px] leading-relaxed text-fog/60">
              APPLIED_TO_TEST и APPLIED_TO_STAGING фиксируют решение в истории прогона, но не меняют действующие настройки автоматически. Кнопка применения к PRODUCTION отсутствует.
            </p>
          </div>
        )}
      </Section>
    </div>
  );
}
