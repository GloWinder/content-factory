import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime, formatNumber, truncate } from "@/lib/format";
import { RESEARCH_STATUS_META, RESEARCH_TRANSITIONS } from "@/lib/statuses";
import { addSeedQueryAction, approveResearchAction, approveResearchWithDeviationsAction, revokeResearchApprovalAction, transitionResearchAction } from "@/actions/research";
import { evaluateResearchReadiness } from "@/lib/research-readiness";
import { ActionButton, ActionForm } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { PageHeader, Section, StatusBadge, StatCard, EmptyState, Priority, KeyValue } from "@/components/ui";
import { wordstatUrl } from "@/lib/wordstat";

export const dynamic = "force-dynamic";

export default async function ResearchDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const project = await getDefaultProject();
  const run = await prisma.researchRun.findFirst({
    where: { id, projectId: project.id },
    include: {
      seedQueries: { orderBy: { createdAt: "asc" } },
      clusters: {
        include: { _count: { select: { keywords: true } } },
        orderBy: { createdAt: "asc" },
      },
      keywords: {
        include: { cluster: { select: { name: true } } },
        orderBy: [{ frequency: "desc" }, { phrase: "asc" }],
      },
      painPoints: { orderBy: { severity: "desc" } },
      needs: { orderBy: { priority: "desc" } },
      gaps: { include: { competitor: { select: { name: true } }, keyword: { select: { phrase: true } } } },
    },
  });

  if (!run) notFound();

  const statusHistory = await prisma.statusHistory.findMany({
    where: { projectId: project.id, entityType: "researchRun", entityId: id },
    orderBy: { createdAt: "asc" },
  });

  const transitions = RESEARCH_TRANSITIONS[run.status as keyof typeof RESEARCH_TRANSITIONS] ?? [];

  const readiness = await evaluateResearchReadiness({ projectId: project.id, researchId: run.id });
  const approved = run.approvedAt !== null;

  return (
    <div className="animate-fade-up">
      <div className="mb-4">
        <Link href="/research" className="text-[11px] text-fog hover:text-lime">
          ← Все исследования
        </Link>
      </div>

      <PageHeader
        eyebrow="Исследование"
        title={run.name}
        description={run.goal ?? "Цель не указана."}
        actions={
          <>
            <a
              href={wordstatUrl(run.seedQueries[0]?.query ?? "операционная аналитика", run.region)}
              target="_blank"
              rel="noreferrer"
              className="btn"
            >
              Wordstat ↗
            </a>
            <span className="chip">
              <StatusBadge status={run.status} kind="research" />
            </span>
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Ключевые фразы" value={formatNumber(run.keywords.length)} />
        <StatCard label="Кластеры" value={run.clusters.length} accent="cyan" />
        <StatCard label="Seed-запросы" value={run.seedQueries.length} accent="violet" />
        <StatCard label="Боли" value={run.painPoints.length} accent="amber" />
        <StatCard label="Контент-гэпы" value={run.gaps.length} accent="rose" />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="min-w-0 space-y-5 xl:col-span-2">
          <Section title="Seed-запросы" description="Что OpenCode вводит в Wordstat">
            <div className="mb-3 grid gap-2 sm:grid-cols-2">
              {run.seedQueries.map((seed) => (
                <div
                  key={seed.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-line-soft bg-ink/30 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[11px] text-fog-2">{seed.query}</div>
                    <div className="font-mono text-[9px] text-fog/50">
                      {seed.region} · {seed.status}
                      {seed.resultCount ? ` · ${formatNumber(seed.resultCount)}` : ""}
                    </div>
                  </div>
                  <a
                    href={wordstatUrl(seed.query, seed.region)}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 text-[10px] text-cyan hover:underline"
                  >
                    Открыть
                  </a>
                </div>
              ))}
              {run.seedQueries.length === 0 && (
                <p className="text-[11px] text-fog">Добавьте первый seed-запрос.</p>
              )}
            </div>
            <ActionForm action={addSeedQueryAction} submitLabel="Добавить seed-запрос">
              <input type="hidden" name="researchRunId" value={run.id} />
              <div className="grid gap-2 sm:grid-cols-[1fr_140px]">
                <input
                  name="query"
                  className="field"
                  placeholder="Например: дашборд для директора"
                  required
                />
                <input name="region" defaultValue={run.region} className="field" />
              </div>
            </ActionForm>
          </Section>

          <Section
            title="Ключевые фразы"
            description="Импортированные данные Wordstat. Частотность — из таблицы, не из API."
          >
            {run.keywords.length === 0 ? (
              <EmptyState
                title="Ключевых фраз пока нет"
                description="Импортируйте CSV через локальный API или добавьте данные вручную после сбора."
              />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Фраза</th>
                      <th>Частота</th>
                      <th>Кластер</th>
                      <th>Интент</th>
                      <th>Приоритет</th>
                    </tr>
                  </thead>
                  <tbody>
                    {run.keywords.map((keyword) => (
                      <tr key={keyword.id}>
                        <td className="max-w-[280px] break-words text-fog-2">{keyword.phrase}</td>
                        <td className="font-mono text-[11px]">{formatNumber(keyword.frequency)}</td>
                        <td className="text-[11px] text-fog">{keyword.cluster?.name ?? "—"}</td>
                        <td className="text-[11px] text-fog">{keyword.intent ?? "—"}</td>
                        <td>
                          <Priority value={keyword.priority} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <Section title="Боли и потребности" description="Что болит у аудитории">
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <div className="mb-2 text-[10px] uppercase tracking-wider text-fog/60">Боли</div>
                <div className="space-y-2">
                  {run.painPoints.map((pain) => (
                    <div key={pain.id} className="rounded-lg border border-line-soft bg-ink/30 p-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[11px] text-fog-2">{pain.title}</span>
                        <span className="font-mono text-[9px] text-rose">S{pain.severity}</span>
                      </div>
                      {pain.description && (
                        <p className="mt-1 text-[10px] leading-relaxed text-fog">{pain.description}</p>
                      )}
                    </div>
                  ))}
                  {run.painPoints.length === 0 && <p className="text-[11px] text-fog">Нет данных.</p>}
                </div>
              </div>
              <div>
                <div className="mb-2 text-[10px] uppercase tracking-wider text-fog/60">
                  Потребности
                </div>
                <div className="space-y-2">
                  {run.needs.map((need) => (
                    <div key={need.id} className="rounded-lg border border-line-soft bg-ink/30 p-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[11px] text-fog-2">{need.title}</span>
                        <Priority value={need.priority} />
                      </div>
                    </div>
                  ))}
                  {run.needs.length === 0 && <p className="text-[11px] text-fog">Нет данных.</p>}
                </div>
              </div>
            </div>
          </Section>

          <Section title="Контент-гэпы" description="Где конкуренты отвечают поверхностно">
            <div className="space-y-2">
              {run.gaps.map((gap) => (
                <div key={gap.id} className="rounded-lg border border-line-soft bg-ink/30 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[12px] font-medium text-paper">{gap.title}</div>
                      <div className="mt-1 text-[10px] text-fog">
                        {gap.keyword?.phrase ? `Запрос: ${gap.keyword.phrase}` : "Без запроса"}
                        {gap.competitor?.name ? ` · ${gap.competitor.name}` : ""}
                      </div>
                    </div>
                    <Priority value={gap.priority} />
                  </div>
                  {gap.opportunity && (
                    <p className="mt-2 text-[10px] leading-relaxed text-lime/80">
                      Возможность: {gap.opportunity}
                    </p>
                  )}
                </div>
              ))}
              {run.gaps.length === 0 && <p className="text-[11px] text-fog">Гэпы не найдены.</p>}
            </div>
          </Section>
        </div>

        <div className="min-w-0 space-y-5">
          <Section title="Статус и переходы" description="История хранится в журнале">
            <div className="mb-3 flex flex-wrap gap-2">
              {transitions.map((toStatus) => (
                <ActionButton
                  key={toStatus}
                  action={transitionResearchAction}
                  fields={{ runId: run.id, toStatus }}
                  label={RESEARCH_STATUS_META[toStatus].label}
                  variant={toStatus === "completed" ? "primary" : "default"}
                />
              ))}
              {transitions.length === 0 && <span className="text-[11px] text-fog">Нет доступных переходов.</span>}
            </div>
            <KeyValue label="Регион">{run.region}</KeyValue>
            <KeyValue label="Источник">{run.source}</KeyValue>
            <KeyValue label="Начато">{formatDateTime(run.startedAt)}</KeyValue>
            <KeyValue label="Завершено">{formatDateTime(run.completedAt)}</KeyValue>
            <KeyValue label="Обновлено">{formatDateTime(run.updatedAt)}</KeyValue>
          </Section>

          <Section title="Утверждение" description="Только человек утверждает исследование">
            {approved ? (
              <div className="space-y-2">
                <div className="rounded-lg border border-lime/25 bg-lime/[0.06] p-3">
                  <div className="text-[10px] text-lime">
                    Утверждено {formatDateTime(run.approvedAt)} · {run.approvedBy ?? "local-user"}
                  </div>
                  {run.approvalFingerprint && (
                    <div className="mt-1 break-all font-mono text-[9px] text-fog/50">
                      fingerprint: {run.approvalFingerprint}
                    </div>
                  )}
                </div>
                {!readiness.ready && (
                  <div className="rounded-lg border border-amber/25 bg-amber/[0.06] p-2.5 text-[10px] leading-relaxed text-amber">
                    Данные изменились после утверждения. Проверьте готовность и утвердите повторно.
                  </div>
                )}
                <ActionForm
                  action={revokeResearchApprovalAction}
                  submitLabel="Снять утверждение"
                  variant="default"
                >
                  <input type="hidden" name="researchRunId" value={run.id} />
                  <input name="reason" className="field" placeholder="Причина снятия (необязательно)" />
                </ActionForm>
              </div>
            ) : readiness.ready ? (
              <ActionForm
                action={approveResearchAction}
                submitLabel="Утвердить исследование"
                variant="primary"
              >
                <input type="hidden" name="researchRunId" value={run.id} />
                <input name="note" className="field" placeholder="Комментарий (необязательно)" />
                <p className="text-[9px] leading-relaxed text-fog/60">
                  Готовность подтверждена по {readiness.checks.length} проверкам. Утверждение
                  фиксируется в журнале аудита вместе со снимком готовности.
                </p>
              </ActionForm>
            ) : (
              <div className="space-y-3">
                <div className="rounded-lg border border-amber/25 bg-amber/[0.06] p-3">
                  <div className="font-mono text-[9px] uppercase tracking-wider text-amber">
                    Предупреждение: обычное утверждение недоступно
                  </div>
                  <p className="mt-1 text-[10px] leading-relaxed text-amber/90">
                    Готовность не подтверждена. Это не запрет: можно продолжить и утвердить
                    с замечаниями, указав причину. Последствия вероятностные: решения по
                    аудитории, темам и каналам будут менее надёжны.
                  </p>
                  <ul className="mt-1 list-inside list-disc space-y-0.5 text-[10px] leading-relaxed text-amber/90">
                    {[...readiness.blockingReasons, ...readiness.requiredNextActions].map(
                      (item, index) => (
                        <li key={`${item}-${index}`}>{item}</li>
                      ),
                    )}
                  </ul>
                </div>
                <div className="space-y-1.5">
                  {readiness.checks.map((check) => (
                    <div
                      key={check.key}
                      className="flex items-start gap-2 rounded-lg border border-line-soft bg-ink/30 p-2"
                    >
                      <span className={check.ok ? "text-lime" : "text-rose"}>
                        {check.ok ? "✓" : "✗"}
                      </span>
                      <div>
                        <div className="text-[10px] text-fog-2">{check.label}</div>
                        <p className="text-[9px] leading-relaxed text-fog/60">{check.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
                {readiness.missingData.length > 0 && (
                  <div className="rounded-lg border border-line-soft bg-ink/30 p-2">
                    <div className="label">Нет данных (UNKNOWN, не придумываем)</div>
                    <ul className="list-inside list-disc space-y-0.5 text-[10px] text-fog">
                      {readiness.missingData.map((item, index) => (
                        <li key={`${item}-${index}`}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="rounded-lg border border-line-soft bg-ink/30 p-2.5">
                  <div className="label">Варианты</div>
                  <ol className="list-inside list-decimal space-y-0.5 text-[10px] leading-relaxed text-fog">
                    <li>Дозаполнить данные и утвердить обычным путём.</li>
                    <li>Утвердить с замечаниями ниже — с обязательной причиной принятия риска.</li>
                    <li>Подождать обновления исследования.</li>
                  </ol>
                </div>
                <ActionForm
                  action={approveResearchWithDeviationsAction}
                  submitLabel="Утвердить с замечаниями"
                  variant="default"
                >
                  <input type="hidden" name="researchRunId" value={run.id} />
                  <input
                    name="reason"
                    className="field"
                    placeholder="Причина: почему продолжаете без полных данных (обязательно)"
                  />
                  <input name="note" className="field" placeholder="Комментарий (необязательно)" />
                  <p className="text-[9px] leading-relaxed text-fog/60">
                    Причина сохраняется в журнале аудита вместе со снимком готовности
                    и списком непроверенных данных. Обновите исследование, когда данные появятся.
                  </p>
                </ActionForm>
              </div>
            )}
          </Section>

          <Section title="Кластеры" description="Группы запросов">
            <div className="space-y-2">
              {run.clusters.map((cluster) => (
                <div key={cluster.id} className="rounded-lg border border-line-soft bg-ink/30 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-paper">{cluster.name}</span>
                    <span className="font-mono text-[9px] text-fog/60">
                      {cluster._count.keywords} фраз
                    </span>
                  </div>
                  {cluster.description && (
                    <p className="mt-1 text-[10px] leading-relaxed text-fog">{cluster.description}</p>
                  )}
                </div>
              ))}
              {run.clusters.length === 0 && <p className="text-[11px] text-fog">Кластеров нет.</p>}
            </div>
          </Section>

          <Section title="Импорт для этого исследования" description="Скопируйте в OpenCode">
            <div className="rounded-lg border border-line bg-ink/60 p-2.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono text-[9px] uppercase tracking-wider text-fog/50">
                  run id
                </span>
                <CopyButton value={run.id} label="ID" />
              </div>
              <pre className="overflow-x-auto text-[9px] leading-relaxed text-fog-2">
{`curl -X POST http://localhost:3000/api/research/import \\
  -H "Authorization: Bearer $CONTENT_FACTORY_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{
    "researchRunId": "${run.id}",
    "region": "${run.region}",
    "queries": [
      {"phrase": "...", "frequency": 0, "cluster": "..."}
    ]
  }'`}
              </pre>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-fog">
              API принимает только нормализованные строки. Сырой CSV и снимки страницы остаются в
              рабочей папке OpenCode, если вы явно не решите их сохранить.
            </p>
          </Section>

          <Section title="История статусов" description="Переходы исследования">
            <div className="space-y-2">
              {statusHistory.map((entry) => (
                <div key={entry.id} className="flex gap-2 text-[10px]">
                  <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-lime/70" />
                  <div>
                    <div className="text-fog-2">
                      {entry.fromStatus ? `${entry.fromStatus} → ` : ""}
                      {entry.toStatus}
                    </div>
                    <div className="font-mono text-[9px] text-fog/50">
                      {formatDateTime(entry.createdAt)}
                    </div>
                  </div>
                </div>
              ))}
              {statusHistory.length === 0 && <p className="text-[11px] text-fog">История пуста.</p>}
            </div>
          </Section>

          {run.notes && (
            <Section title="Заметки" description="Контекст исследования">
              <p className="text-[11px] leading-relaxed text-fog-2">{truncate(run.notes, 1200)}</p>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
