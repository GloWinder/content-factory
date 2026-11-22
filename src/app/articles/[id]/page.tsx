import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime, formatRelative, truncate } from "@/lib/format";
import { diffLines, diffSummary } from "@/lib/diff";
import { countWords } from "@/lib/markdown";
import { ARTICLE_STATUS_META, BRIEF_STATUS_META, nextArticleStatuses } from "@/lib/statuses";
import type { ArticleWorkflowStep } from "@/lib/article-draft";
import { getArticleReadiness } from "@/lib/readiness-service";
import { getCriticSettings } from "@/lib/critic-settings";
import { buildCriticInput } from "@/lib/content-critic-service";
import { runCriticAction } from "@/actions/critic";
import { CriticReportView } from "@/components/critic-report-view";
import {
  addArticleCommentAction,
  approveArticleAction,
  autosaveArticleAction,
  resolveArticleCommentAction,
  restoreArticleVersionAction,
  returnArticleAction,
  saveArticleAction,
  transitionArticleAction,
} from "@/actions/articles";
import { ActionButton, ActionForm } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { MarkdownEditor } from "@/components/markdown-editor";
import { PageHeader, Section, StatusBadge, EmptyState, KeyValue } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ArticleDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ compare?: string; to?: string; highlightStart?: string; highlightEnd?: string }>;
}) {
  const { id } = await params;
  const { compare, to, highlightStart, highlightEnd } = await searchParams;
  const project = await getDefaultProject();
  const article = await prisma.article.findFirst({
    where: { id, projectId: project.id },
    include: {
      topic: { select: { id: true, title: true } },
      channel: { select: { name: true, type: true } },
      brief: { select: { id: true, status: true } },
      versions: { orderBy: { version: "desc" }, take: 50 },
      sources: { orderBy: { createdAt: "asc" } },
      claims: { include: { source: { select: { title: true, url: true } } }, orderBy: { createdAt: "asc" } },
      images: { orderBy: { createdAt: "asc" } },
      publications: { orderBy: { createdAt: "desc" } },
      comments: { orderBy: { createdAt: "desc" } },
      criticReports: {
        orderBy: { createdAt: "desc" },
        take: 12,
        include: {
          sections: true,
          findings: true,
        },
      },
    },
  });

  if (!article) notFound();

  const readiness = await getArticleReadiness(article.id, project.id);
  const criticSettings = await getCriticSettings(project.id);
  const latestCritic =
    article.criticReports.find((report) => report.mode === "full-review") ??
    article.criticReports[0] ??
    null;
  const currentCriticInput = await buildCriticInput(article.id, project.id, "full-review");
  const criticOutdated =
    Boolean(latestCritic && currentCriticInput) &&
    latestCritic?.inputFingerprint !== currentCriticInput?.fingerprint;

  const history = await prisma.statusHistory.findMany({
    where: { projectId: project.id, entityType: "article", entityId: article.id },
    orderBy: { createdAt: "asc" },
  });

  const nextStatuses = nextArticleStatuses(article.status).map((status) => ({
    value: status,
    label: ARTICLE_STATUS_META[status].label,
  }));

  let workflowSteps: ArticleWorkflowStep[] = [];
  let workflowWarnings: string[] = [];
  if (article.workflowJson) {
    try {
      const parsed = JSON.parse(article.workflowJson) as {
        steps?: ArticleWorkflowStep[];
        warnings?: string[];
      };
      workflowSteps = parsed.steps ?? [];
      workflowWarnings = parsed.warnings ?? [];
    } catch {
      workflowSteps = [];
    }
  }

  const fromVersion = compare
    ? article.versions.find((version) => String(version.version) === compare)
    : undefined;
  const toVersion = to
    ? article.versions.find((version) => String(version.version) === to)
    : article.versions[0];
  const diff =
    fromVersion && toVersion && fromVersion.id !== toVersion.id
      ? diffLines(fromVersion.markdown, toVersion.markdown)
      : null;
  const diffStats = diff ? diffSummary(diff) : null;
  const openComments = article.comments.filter((comment) => comment.status === "open").length;

  const defaultWorkflow: ArticleWorkflowStep[] = [
    {
      key: "knowledge-base",
      label: "База знаний прочитана",
      ok: Boolean(article.brief),
      detail: article.brief ? "ТЗ связано с базой знаний проекта." : "Нужно прочитать базу знаний.",
    },
    {
      key: "brief",
      label: "ТЗ прочитано",
      ok: Boolean(article.brief),
      detail: article.brief ? "Статья создана из ТЗ." : "Нужно прочитать ТЗ.",
    },
    {
      key: "expert",
      label: "Экспертные ответы прочитаны",
      ok: Boolean(article.brief),
      detail: article.brief ? "ТЗ содержит экспертные ответы." : "Нужны экспертные ответы.",
    },
    {
      key: "sources",
      label: "Источники проверены",
      ok: article.sources.length > 0,
      detail: article.sources.length > 0 ? `Источников: ${article.sources.length}.` : "Источники не добавлены.",
    },
    {
      key: "direct-answer",
      label: "Прямой ответ сформулирован",
      ok: Boolean(article.markdown.trim()),
      detail: article.markdown.trim() ? "Текст статьи заполнен." : "Сформулировать прямой ответ.",
    },
    {
      key: "draft",
      label: "Первый черновик подготовлен",
      ok: Boolean(article.markdown.trim()),
      detail: article.markdown.trim() ? "Черновик сохранён." : "Создать первый черновик.",
    },
    {
      key: "claims",
      label: "Утверждения проверены",
      ok: article.claims.length > 0 && article.claims.every((claim) => claim.status === "supported"),
      detail: article.claims.length > 0 ? `Утверждений: ${article.claims.length}.` : "Утверждения не проверены.",
    },
    {
      key: "seo",
      label: "SEO проверено",
      ok: Boolean(article.seoTitle && article.seoDescription),
      detail: article.seoTitle && article.seoDescription ? "Метаданные заполнены." : "Проверить SEO.",
    },
    {
      key: "critic",
      label: "Content Critic пройден",
      ok: Boolean(
        latestCritic &&
          latestCritic.status === "completed" &&
          latestCritic.overallVerdict === "PUBLISH" &&
          !criticOutdated,
      ),
      detail: latestCritic
        ? `Статус: ${latestCritic.status}, verdict: ${latestCritic.overallVerdict ?? "—"}, completeness: ${latestCritic.completeness}${criticOutdated ? ", отчёт устарел" : ""}.`
        : "Отчёт Content Critic отсутствует (NOT_CHECKED).",
    },
    {
      key: "human",
      label: "Человеческая редактура",
      ok: ["human-review", "images", "approved", "cms-draft", "scheduled", "published", "needs-update"].includes(article.status),
      detail: "Редактура пройдена или ожидается.",
    },
    {
      key: "final",
      label: "Итоговая версия",
      ok: ["approved", "cms-draft", "scheduled", "published", "needs-update"].includes(article.status),
      detail: "Статья утверждена или опубликована.",
    },
  ];
  const steps = workflowSteps.length > 0 ? workflowSteps : defaultWorkflow;

  return (
    <div className="animate-fade-up">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link href="/articles" className="text-[11px] text-fog hover:text-lime">
          ← Все статьи
        </Link>
        {article.topic && (
          <Link href={`/topics/${article.topic.id}`} className="text-[11px] text-cyan hover:underline">
            Тема: {truncate(article.topic.title, 48)}
          </Link>
        )}
      </div>

      <PageHeader
        eyebrow="Статья"
        title={article.title}
        description={article.excerpt ?? "Лид не заполнен."}
        actions={
          <>
            <StatusBadge status={article.status} />
            <span className="chip !text-[9px]">{article.readingTime ?? 1} мин</span>
            <span className="chip !text-[9px]">{countWords(article.markdown)} слов</span>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <a href="#article-text" className="chip !text-[10px] !border-lime/30 !bg-lime/10 !text-lime">
          Текст
        </a>
        <a href="#critic" className="chip !text-[10px]">
          Критик
          {latestCritic && (
            <span className="ml-1 font-mono text-[8px]">
              {latestCritic.overallVerdict ?? latestCritic.status}
            </span>
          )}
        </a>
        <Link href={`/critic?article=${article.id}`} className="chip !text-[10px]">
          Все проверки
        </Link>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Section id="article-text" title="Редактор Markdown" description="Сохранение создаёт новую версию">
            <MarkdownEditor
              action={saveArticleAction}
              autosaveAction={autosaveArticleAction}
              highlightStart={highlightStart ? Number(highlightStart) : undefined}
              highlightEnd={highlightEnd ? Number(highlightEnd) : undefined}
              article={{
                id: article.id,
                title: article.title,
                markdown: article.markdown,
                excerpt: article.excerpt,
                seoTitle: article.seoTitle,
                seoDescription: article.seoDescription,
                author: article.author,
                editor: article.editor,
                readingTime: article.readingTime,
              }}
              nextStatuses={nextStatuses}
            />
          </Section>

          <Section title="Маршрут статьи" description="Десять шагов от базы знаний до итоговой версии">
            <div className="grid gap-2 sm:grid-cols-2">
              {steps.map((step, index) => (
                <div
                  key={step.key}
                  className={`rounded-lg border p-2.5 ${
                    step.ok
                      ? "border-lime/20 bg-lime/[0.04]"
                      : "border-line-soft bg-ink/30"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <span className={`font-mono text-[9px] ${step.ok ? "text-lime" : "text-fog/50"}`}>
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <div>
                      <div className={`text-[10px] ${step.ok ? "text-lime" : "text-fog-2"}`}>
                        {step.label}
                      </div>
                      <p className="mt-0.5 text-[9px] leading-relaxed text-fog/60">{step.detail}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {workflowWarnings.length > 0 && (
              <div className="mt-3 rounded-lg border border-amber/25 bg-amber/[0.06] p-3">
                <div className="text-[10px] font-medium text-amber">Замечания первого черновика</div>
                <ul className="mt-1 list-inside list-disc space-y-0.5 text-[10px] leading-relaxed text-amber/90">
                  {workflowWarnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}
          </Section>

          <div className="grid gap-5 lg:grid-cols-2">
            <Section title="Источники" description="Проверяемые материалы">
              <div className="space-y-2">
                {article.sources.map((source) => (
                  <div key={source.id} className="rounded-lg border border-line-soft bg-ink/30 p-2.5">
                    <div className="text-[11px] font-medium text-fog-2">{source.title}</div>
                    <div className="mt-0.5 truncate font-mono text-[9px] text-cyan/80">
                      {source.url}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-[9px] text-fog/60">
                      <span>{source.publisher ?? "источник"}</span>
                      <span>·</span>
                      <span>credibility {source.credibility}/5</span>
                      <span>·</span>
                      <span>{source.type}</span>
                    </div>
                  </div>
                ))}
                {article.sources.length === 0 && (
                  <p className="text-[11px] text-fog">Источники не добавлены.</p>
                )}
              </div>
            </Section>

            <Section title="Утверждения" description="Факт-чек и уверенность">
              <div className="space-y-2">
                {article.claims.map((claim) => (
                  <div key={claim.id} className="rounded-lg border border-line-soft bg-ink/30 p-2.5">
                    <div className="text-[11px] leading-relaxed text-fog-2">{claim.text}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span
                        className={`chip !text-[9px] ${
                          claim.status === "supported"
                            ? "!border-lime/25 !bg-lime/10 !text-lime"
                            : claim.status === "unverified"
                              ? "!border-amber/25 !bg-amber/10 !text-amber"
                              : ""
                        }`}
                      >
                        {claim.status}
                      </span>
                      {claim.confidence && (
                        <span className="font-mono text-[9px] text-fog/60">
                          confidence {claim.confidence}/5
                        </span>
                      )}
                    </div>
                  </div>
                ))}
                {article.claims.length === 0 && (
                  <p className="text-[11px] text-fog">Утверждения не добавлены.</p>
                )}
              </div>
            </Section>
          </div>

          <Section title="Комментарии" description={`Открытых: ${openComments}`}>
            <div className="space-y-2">
              {article.comments.map((comment) => (
                <div key={comment.id} className="rounded-lg border border-line-soft bg-ink/30 p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-medium text-fog-2">{comment.author}</span>
                      <span className="font-mono text-[9px] text-fog/50">
                        {formatDateTime(comment.createdAt)}
                      </span>
                    </div>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[9px] ${
                        comment.status === "open"
                          ? "border-amber/25 bg-amber/10 text-amber"
                          : "border-lime/25 bg-lime/10 text-lime"
                      }`}
                    >
                      {comment.status === "open" ? "открыт" : "закрыт"}
                    </span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-fog-2">
                    {comment.body}
                  </p>
                  {comment.status === "open" && (
                    <div className="mt-2">
                      <ActionButton
                        action={resolveArticleCommentAction}
                        fields={{ commentId: comment.id }}
                        label="Закрыть комментарий"
                      />
                    </div>
                  )}
                </div>
              ))}
              {article.comments.length === 0 && (
                <p className="text-[11px] text-fog">Комментариев пока нет.</p>
              )}
            </div>
            <div className="mt-3 border-t border-line-soft pt-3">
              <ActionForm action={addArticleCommentAction} submitLabel="Добавить комментарий">
                <input type="hidden" name="articleId" value={article.id} />
                <textarea
                  name="body"
                  className="field min-h-16"
                  placeholder="Замечание или вопрос к статье"
                  aria-label="Текст комментария"
                  required
                />
                <input
                  name="author"
                  className="field"
                  placeholder="Автор комментария"
                  aria-label="Автор комментария"
                />
              </ActionForm>
            </div>
          </Section>

          <Section title="История статусов" description="Каждый переход записан">
            <div className="grid gap-2 sm:grid-cols-2">
              {history.map((entry) => (
                <div key={entry.id} className="flex gap-2 rounded-lg border border-line-soft bg-ink/30 p-2">
                  <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-lime/70" />
                  <div className="min-w-0">
                    <div className="text-[10px] text-fog-2">
                      {entry.fromStatus ? `${entry.fromStatus} → ` : ""}
                      {entry.toStatus}
                    </div>
                    <div className="font-mono text-[9px] text-fog/50">
                      {formatDateTime(entry.createdAt)}
                    </div>
                  </div>
                </div>
              ))}
              {history.length === 0 && <p className="text-[11px] text-fog">История пуста.</p>}
            </div>
          </Section>
        </div>

        <div className="space-y-5">
          <Section title="Переход статуса" description="Только разрешённые переходы">
            {nextStatuses.length > 0 ? (
              <ActionForm action={transitionArticleAction} submitLabel="Перевести">
                <input type="hidden" name="articleId" value={article.id} />
                <input type="hidden" name="expectedStatus" value={article.status} />
                <div>
                  <label className="label" htmlFor="toStatus">
                    Новый статус
                  </label>
                  <select id="toStatus" name="toStatus" className="field" defaultValue={nextStatuses[0].value}>
                    {nextStatuses.map((status) => (
                      <option key={status.value} value={status.value}>
                        {status.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="note">
                    Комментарий
                  </label>
                  <textarea id="note" name="note" className="field min-h-14" />
                </div>
              </ActionForm>
            ) : (
              <p className="text-[11px] text-fog">
                Для текущего статуса нет доступных переходов.
              </p>
            )}
            <div className="mt-3 border-t border-line-soft pt-3">
              <div className="label">Текущий статус</div>
              <div className="flex items-center gap-2">
                <StatusBadge status={article.status} />
                <span className="text-[10px] text-fog">
                  {ARTICLE_STATUS_META[article.status as keyof typeof ARTICLE_STATUS_META]?.description}
                </span>
              </div>
            </div>
          </Section>

          <Section title="Readiness" description="Готовность статьи и productionReady">
            {readiness ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`chip !text-[9px] ${
                      readiness.readiness.ok
                        ? "!border-lime/30 !bg-lime/10 !text-lime"
                        : "!border-amber/30 !bg-amber/10 !text-amber"
                    }`}
                  >
                    {readiness.readiness.ok ? "READY" : "NOT READY"}
                  </span>
                  <span
                    className={`chip !text-[9px] ${
                      readiness.readiness.productionReady
                        ? "!border-lime/30 !bg-lime/10 !text-lime"
                        : "!border-rose/30 !bg-rose/10 !text-rose"
                    }`}
                  >
                    productionReady: {readiness.readiness.productionReady ? "true" : "false"}
                  </span>
                  <span className="font-mono text-[9px] text-fog/60">
                    env: {readiness.environment}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {readiness.readiness.checks
                    .filter((check) => !check.key.startsWith("critic-"))
                    .map((check) => (
                    <div key={check.key} className="flex items-start gap-2 text-[10px]">
                      <span className={check.ok ? "text-lime" : "text-amber"}>
                        {check.ok ? "✓" : "•"}
                      </span>
                      <div>
                        <div className="text-fog-2">
                          {check.label}
                          {check.productionOnly ? (
                            <span className="ml-1 font-mono text-[8px] text-fog/50">production</span>
                          ) : null}
                        </div>
                        <div className="text-fog/60">{check.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-3 border-t border-line-soft pt-2">
                  <div className="font-mono text-[9px] uppercase tracking-wider text-violet">
                    Critic Readiness
                  </div>
                  <div className="mt-1 space-y-1.5">
                    {readiness.readiness.checks
                      .filter((check) => check.key.startsWith("critic-"))
                      .map((check) => (
                        <div key={check.key} className="flex items-start gap-2 text-[10px]">
                          <span className={check.ok ? "text-lime" : "text-amber"}>
                            {check.ok ? "✓" : "•"}
                          </span>
                          <div>
                            <div className="text-fog-2">{check.label}</div>
                            <div className="text-fog/60">{check.detail}</div>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-fog">Readiness пока не рассчитан.</p>
            )}
          </Section>

          <Section title="Утверждение" description="Итоговая версия и возврат на доработку">
            {["human-review", "images"].includes(article.status) ? (
              <ActionForm action={approveArticleAction} submitLabel="Утвердить статью" variant="primary">
                <input type="hidden" name="articleId" value={article.id} />
                <input type="hidden" name="expectedStatus" value={article.status} />
                <input
                  name="note"
                  className="field"
                  placeholder="Комментарий к итоговой версии"
                />
                {openComments > 0 && (
                  <p className="text-[10px] text-amber">
                    Перед утверждением закройте открытые комментарии: {openComments}.
                  </p>
                )}
              </ActionForm>
            ) : (
              <p className="text-[11px] text-fog">
                Утверждение доступно на этапе «Человеческая редактура» или «Изображения».
              </p>
            )}
            {!["published", "archived"].includes(article.status) && (
              <div className="mt-3 border-t border-line-soft pt-3">
                <ActionForm action={returnArticleAction} submitLabel="Вернуть на доработку">
                  <input type="hidden" name="articleId" value={article.id} />
                  <input type="hidden" name="expectedStatus" value={article.status} />
                  <textarea
                    name="reason"
                    className="field min-h-14"
                    placeholder="Что исправить?"
                    aria-label="Причина возврата статьи на доработку"
                    required
                  />
                </ActionForm>
              </div>
            )}
          </Section>

          <Section title="Метаданные" description="Паспорт статьи">
            <KeyValue label="Slug">{article.slug}</KeyValue>
            <KeyValue label="Канал">{article.channel?.name ?? "Не задан"}</KeyValue>
            <KeyValue label="Автор">{article.author ?? "—"}</KeyValue>
            <KeyValue label="Редактор">{article.editor ?? "—"}</KeyValue>
            <KeyValue label="Язык">{article.language}</KeyValue>
            <KeyValue label="Создана">{formatDateTime(article.createdAt)}</KeyValue>
            <KeyValue label="Обновлена">{formatDateTime(article.updatedAt)}</KeyValue>
            <KeyValue label="Автосохранение">{formatDateTime(article.autosavedAt)}</KeyValue>
            <KeyValue label="Опубликована">{formatDateTime(article.publishedAt)}</KeyValue>
            <KeyValue label="ТЗ">{article.brief ? (BRIEF_STATUS_META[article.brief.status as keyof typeof BRIEF_STATUS_META]?.label ?? article.brief.status) : "—"}</KeyValue>
            {article.testRunId && (
              <KeyValue label="testRunId">
                <span className="font-mono text-amber">{article.testRunId}</span>
              </KeyValue>
            )}
          </Section>

          <Section title="Версии" description={`${article.versions.length} последних версий`} id="versions">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <a
                href={`/api/articles/${article.id}/markdown`}
                download={`${article.slug}.md`}
                className="btn !px-2.5 !py-1.5 !text-[11px]"
              >
                Скачать Markdown (.md)
              </a>
              <CopyButton value={article.markdown} label="Скопировать Markdown" />
            </div>

            <form method="get" className="mb-3 rounded-lg border border-line-soft bg-ink/30 p-2.5">
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="compare">
                    Было
                  </label>
                  <select id="compare" name="compare" className="field" defaultValue={compare ?? ""}>
                    <option value="">Выберите версию</option>
                    {article.versions.map((version) => (
                      <option key={version.id} value={version.version}>
                        v{version.version} · {version.changeNote ?? "без комментария"}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="to">
                    Стало
                  </label>
                  <select id="to" name="to" className="field" defaultValue={to ?? article.versions[0]?.version ?? ""}>
                    <option value="">Текущая</option>
                    {article.versions.map((version) => (
                      <option key={version.id} value={version.version}>
                        v{version.version} · {version.changeNote ?? "без комментария"}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button type="submit" className="btn mt-2 !px-2.5 !py-1.5 !text-[11px]">
                Сравнить версии
              </button>
            </form>

            {diff && diffStats && fromVersion && toVersion && (
              <div className="mb-3 rounded-lg border border-line bg-ink/40">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2 text-[10px]">
                  <span className="text-fog-2">
                    v{fromVersion.version} → v{toVersion.version}
                  </span>
                  <span className="font-mono text-[9px] text-fog/60">
                    +{diffStats.added} / −{diffStats.removed}
                  </span>
                </div>
                <div className="max-h-80 overflow-auto p-2 font-mono text-[10px] leading-relaxed">
                  {diff.map((line, index) => (
                    <div
                      key={`${index}-${line.type}`}
                      className={
                        line.type === "add"
                          ? "bg-lime/10 text-lime"
                          : line.type === "remove"
                            ? "bg-rose/10 text-rose"
                            : "text-fog/50"
                      }
                    >
                      <span className="inline-block w-4 select-none">
                        {line.type === "add" ? "+" : line.type === "remove" ? "−" : " "}
                      </span>
                      {line.text || " "}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              {article.versions.map((version) => (
                <div key={version.id} className="rounded-lg border border-line-soft bg-ink/30 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] text-lime">v{version.version}</span>
                    <span className="text-[9px] text-fog/60">{formatRelative(version.createdAt)}</span>
                  </div>
                  <div className="mt-1 text-[10px] text-fog-2">{version.changeNote ?? "Без комментария"}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[9px] text-fog/50">
                    <span>{countWords(version.markdown)} слов</span>
                    <span>·</span>
                    <span>{version.status}</span>
                    {!["published", "archived"].includes(article.status) &&
                      version.id !== article.versions[0]?.id && (
                        <span className="ml-auto">
                          <ActionButton
                            action={restoreArticleVersionAction}
                            fields={{ versionId: version.id }}
                            label="Восстановить"
                            variant="ghost"
                            confirmText={`Восстановить статью из версии v${version.version}? Текущий текст будет сохранён как новая версия.`}
                          />
                        </span>
                      )}
                  </div>
                </div>
              ))}
              {article.versions.length === 0 && <p className="text-[11px] text-fog">Версий нет.</p>}
            </div>
          </Section>

          <Section title="Публикации" description="Draft по умолчанию">
            <div className="space-y-2">
              {article.publications.map((publication) => (
                <div key={publication.id} className="rounded-lg border border-line-soft bg-ink/30 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[9px] uppercase tracking-wider text-fog/60">
                      {publication.channel} · {publication.mode}
                    </span>
                    <StatusBadge status={publication.status} kind="publication" />
                  </div>
                  <div className="mt-1 text-[10px] text-fog">
                    {publication.confirmationNote ?? "Без комментария"}
                  </div>
                </div>
              ))}
              {article.publications.length === 0 && (
                <EmptyState
                  title="Публикаций нет"
                  description="Создайте draft в разделе «Публикации»."
                />
              )}
            </div>
            <Link href="/publications" className="mt-3 inline-block text-[11px] text-lime hover:underline">
              Управлять публикациями →
            </Link>
          </Section>

          <Section title="Изображения" description="Генерация отключена">
            <div className="space-y-2">
              {article.images.map((image) => (
                <div key={image.id} className="rounded-lg border border-line-soft bg-ink/30 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-fog-2">{image.title}</span>
                    <StatusBadge status={image.status} kind="image" />
                  </div>
                  {image.alt && <div className="mt-1 text-[10px] text-fog">{image.alt}</div>}
                </div>
              ))}
              {article.images.length === 0 && <p className="text-[11px] text-fog">Изображений нет.</p>}
            </div>
            <Link href="/images" className="mt-3 inline-block text-[11px] text-lime hover:underline">
              План изображений →
            </Link>
          </Section>
        </div>
      </div>

      <Section
        id="critic"
        title="Критик"
        description="Оригинальность, шаблонность, добавленная ценность и сравнение с конкурентами"
        className="mt-5"
      >
        <div className="mb-3 flex flex-wrap items-start gap-2">
          <ActionButton
            action={runCriticAction}
            fields={{ articleId: article.id, mode: "full-review" }}
            label="Запустить полную проверку"
            variant="primary"
          />
          <ActionButton
            action={runCriticAction}
            fields={{ articleId: article.id, mode: "originality" }}
            label="Проверить оригинальность"
          />
          <ActionButton
            action={runCriticAction}
            fields={{ articleId: article.id, mode: "ai-style" }}
            label="Проверить шаблонность"
          />
          <ActionButton
            action={runCriticAction}
            fields={{ articleId: article.id, mode: "added-value" }}
            label="Проверить ценность"
          />
          <ActionButton
            action={runCriticAction}
            fields={{ articleId: article.id, mode: "competitor-challenge" }}
            label="Сравнить с конкурентами"
          />
          <ActionButton
            action={runCriticAction}
            fields={{ articleId: article.id, mode: "full-review", force: "true" }}
            label="Перепроверить"
          />
          <ActionButton
            action={runCriticAction}
            fields={{ articleId: article.id, mode: "competitor-challenge", force: "true" }}
            label="Почему эта статья лучше конкурентов?"
            variant="primary"
          />
        </div>
        <p className="mb-3 text-[9px] leading-relaxed text-fog/60">
          Показатели — внутренние эвристики. Они не гарантируют поисковые позиции, не доказывают
          авторство текста и не заменяют юридическую проверку плагиата. Content Critic не публикует
          статью и не меняет CMS.
        </p>

        {latestCritic ? (
          <CriticReportView
            report={latestCritic}
            currentVersionId={currentCriticInput?.articleVersionId}
            currentFingerprint={currentCriticInput?.fingerprint}
            autoFixEnabled={criticSettings.autoFixEnabled}
          />
        ) : (
          <div className="rounded-xl border border-amber/20 bg-amber/[0.04] p-4">
            <div className="text-[11px] font-medium text-amber">NOT_CHECKED</div>
            <p className="mt-1 text-[11px] leading-relaxed text-fog-2">
              Для этой статьи ещё нет отчёта Content Critic. Это не ошибка: старые статьи могут
              существовать без проверки. Запустите full-review перед production-публикацией.
            </p>
          </div>
        )}

        {article.criticReports.length > 0 && (
          <div className="mt-4 border-t border-line-soft pt-3">
            <div className="mb-2 font-mono text-[9px] uppercase tracking-wider text-fog/50">
              История проверок
            </div>
            <div className="space-y-1.5">
              {article.criticReports.map((report) => {
                const critical = report.findings.filter(
                  (finding) => finding.severity === "CRITICAL" && finding.status === "OPEN",
                ).length;
                const high = report.findings.filter(
                  (finding) => finding.severity === "HIGH" && finding.status === "OPEN",
                ).length;
                const version = article.versions.find(
                  (item) => item.id === report.articleVersionId,
                )?.version;
                return (
                  <div
                    key={report.id}
                    className="flex flex-wrap items-center gap-2 rounded-lg border border-line-soft bg-ink/20 p-2 text-[10px]"
                  >
                    <span className="font-mono text-fog/60">report v{report.reportVersion}</span>
                    <span className="font-mono text-fog/60">article v{version ?? "—"}</span>
                    <span className="chip !text-[8px]">{report.mode}</span>
                    <span className="chip !text-[8px]">{report.status}</span>
                    <span className="chip !text-[8px]">{report.completeness}</span>
                    {report.overallVerdict && (
                      <span className="chip !text-[8px]">{report.overallVerdict}</span>
                    )}
                    {critical > 0 && <span className="text-rose">CRITICAL {critical}</span>}
                    {high > 0 && <span className="text-rose">HIGH {high}</span>}
                    <span className="font-mono text-fog/40">
                      {formatRelative(report.createdAt)}
                    </span>
                    <Link
                      href={`/critic?report=${report.id}`}
                      className="ml-auto text-cyan hover:underline"
                    >
                      Открыть отчёт
                    </Link>
                  </div>
                );
              })}
            </div>
            <p className="mt-2 text-[9px] leading-relaxed text-fog/50">
              Предыдущие отчёты не удаляются. При новой проверке они остаются в истории и получают
              статус superseded, если версия статьи изменилась.
            </p>
          </div>
        )}
      </Section>
    </div>
  );
}
