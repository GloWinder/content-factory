import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatRelative, truncate } from "@/lib/format";
import { normalizeEnvironment } from "@/lib/environments";
import { computeWorkspace, WORKSPACE_STEP_DEFS, type WorkspaceStep } from "@/lib/workspace";
import {
  NICHE_STATUS_LABELS,
  NICHE_STATUS_TONES,
  NICHE_SOURCE_LABELS,
  NICHE_TRANSITIONS,
} from "@/lib/niche-status";
import {
  createNicheManualAction,
  findMoreNichesAction,
  findNichesByKeywordsAction,
  mergeNichesAction,
  selectNicheAction,
  transitionNicheAction,
} from "@/actions/niches";
import { ActionButton, ActionForm } from "@/components/action-form";
import { EmptyState, PageHeader, Progress, Section, StatCard } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Workspace" };

const STEP_TONES: Record<string, string> = {
  done: "border-lime/25 bg-lime/[0.06]",
  "in-progress": "border-cyan/25 bg-cyan/[0.06]",
  blocked: "border-amber/25 bg-amber/[0.06]",
  todo: "border-line bg-ink/30",
};

const STEP_DOT: Record<string, string> = {
  done: "bg-lime text-ink",
  "in-progress": "bg-cyan text-ink",
  blocked: "bg-amber text-ink",
  todo: "bg-white/10 text-fog",
};

const STEP_LABEL: Record<string, string> = {
  done: "Готово",
  "in-progress": "В работе",
  blocked: "Заблокировано",
  todo: "Ожидает",
};

function StepCard({ step }: { step: WorkspaceStep }) {
  return (
    <div className={`rounded-xl border p-3.5 ${STEP_TONES[step.status]}`}>
      <div className="flex items-start gap-3">
        <span
          className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg font-mono text-[11px] font-semibold ${STEP_DOT[step.status]}`}
        >
          {step.number}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-medium text-paper">{step.title}</span>
            <span className="font-mono text-[9px] uppercase tracking-wider text-fog/60">
              {STEP_LABEL[step.status]}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] leading-relaxed text-fog">{step.hint}</p>

          {Object.keys(step.counts).length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {Object.entries(step.counts).map(([key, value]) => (
                <span key={key} className="chip !text-[9px]">
                  {key}: <span className="font-mono text-fog-2">{value}</span>
                </span>
              ))}
            </div>
          )}

          {step.blocking.length > 0 && (
            <div className="mt-2 rounded-lg border border-amber/25 bg-amber/[0.06] p-2">
              <div className="font-mono text-[9px] uppercase tracking-wider text-amber">Блокеры</div>
              <ul className="mt-1 list-inside list-disc space-y-0.5 text-[10px] leading-relaxed text-amber/90">
                {step.blocking.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {step.warnings.length > 0 && (
            <div className="mt-2 rounded-lg border border-line-soft bg-ink/30 p-2">
              <ul className="list-inside list-disc space-y-0.5 text-[10px] leading-relaxed text-fog">
                {step.warnings.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <Link href={step.href} className="chip !text-[10px] !border-lime/30 !bg-lime/10 !text-lime">
              Открыть раздел →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default async function WorkspacePage() {
  const project = await getDefaultProject();
  const environment = normalizeEnvironment(project.environment);
  const workspace = await computeWorkspace(project.id);

  const [niches, products, nicheAudit] = await Promise.all([
    prisma.niche.findMany({
      where: { projectId: project.id },
      include: {
        product: { select: { name: true } },
        duplicateOf: { select: { name: true } },
        mergedInto: { select: { name: true } },
        _count: { select: { directions: true } },
      },
      orderBy: [{ selectedAt: "desc" }, { updatedAt: "desc" }],
    }),
    prisma.product.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.auditLog.findMany({
      where: { projectId: project.id, entityType: "niche" },
      orderBy: { createdAt: "desc" },
      take: 12,
    }),
  ]);

  const activeNiches = niches.filter(
    (niche) => !["ARCHIVED", "REJECTED", "INSUFFICIENT_DATA"].includes(niche.status),
  );
  const selectedNiches = niches.filter((niche) => niche.selectedAt);

  return (
    <div className="animate-fade-up">
      {environment === "TEST" && (
        <div className="mb-5 overflow-hidden rounded-xl border border-amber/30 bg-amber/[0.07]">
          <div className="flex flex-wrap items-center gap-2 border-b border-amber/20 px-4 py-2">
            <span className="rounded bg-amber px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ink">
              DEMO MODE
            </span>
            <span className="font-mono text-[9px] uppercase tracking-wider text-amber/90">
              environment: {environment}
            </span>
          </div>
          <p className="px-4 py-2.5 text-[11px] leading-relaxed text-amber/90">
            Это демо-контур с тестовыми данными. Публикация отключена, CMS не подключён, изображения
            не генерируются, экспертные данные — тестовые. Ничего из этого не выходит наружу.
          </p>
        </div>
      )}

      <PageHeader
        eyebrow="Единый контур"
        title="Workspace"
        description="Сквозной пайплайн контента: ниши → направления → темы → исследование → заголовки → ТЗ → статья → факт-чек → редактура → критик → готовый материал. Управление — только из веба, без терминала."
        actions={
          <>
            <Link href="/directions" className="btn">
              Направления
            </Link>
            <Link href="/topics" className="btn">
              Темы
            </Link>
            <Link href="/articles" className="btn">
              Статьи
            </Link>
          </>
        }
      />

      <div className="mb-6 panel p-4 sm:p-5">
        <div className="mb-2 flex items-end justify-between gap-3">
          <div>
            <div className="font-mono text-[9px] uppercase tracking-[0.2em] text-fog/60">
              Прогресс контура
            </div>
            <div className="mt-1 text-sm font-semibold text-paper">
              {workspace.doneCount} из {workspace.totalCount} шагов
            </div>
          </div>
          <span className="font-mono text-2xl font-semibold text-lime">{workspace.progress}%</span>
        </div>
        <Progress value={workspace.progress} max={100} />
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-9">
          {WORKSPACE_STEP_DEFS.map((def, index) => {
            const step = workspace.steps.find((item) => item.key === def.key);
            const tone =
              step?.status === "done"
                ? "border-lime/25 bg-lime/10 text-lime"
                : step?.status === "in-progress"
                  ? "border-cyan/25 bg-cyan/10 text-cyan"
                  : step?.status === "blocked"
                    ? "border-amber/25 bg-amber/10 text-amber"
                    : "border-line bg-white/5 text-fog/60";
            return (
              <div key={def.key} className={`rounded-lg border px-2 py-1.5 text-center ${tone}`}>
                <div className="font-mono text-[11px] font-semibold">{index + 1}</div>
                <div className="mt-0.5 truncate text-[8px] leading-tight opacity-90">{def.title}</div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Ниш" value={niches.length} hint={`Активных: ${activeNiches.length}`} />
        <StatCard
          label="Ниш выбрано"
          value={selectedNiches.length}
          hint="Помечены как активные"
          accent="cyan"
        />
        <StatCard label="Ниш READY" value={niches.filter((n) => n.status === "READY").length} accent="lime" />
        <StatCard
          label="Гипотез модели"
          value={niches.filter((n) => n.source === "MODEL_HYPOTHESIS").length}
          hint="Без подтверждения спроса"
          accent="violet"
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Section
            title="Шаг 1 · Ниши"
            description="Откуда берём темы. Статусы: DISCOVERED → RESEARCHING → READY / STALE / INSUFFICIENT_DATA. Спрос показывается только там, где подтверждён данными."
            action={
              <ActionButton
                action={findMoreNichesAction}
                fields={{}}
                label="Найти ещё"
                variant="primary"
              />
            }
          >
            <div className="mb-4 grid gap-3 lg:grid-cols-3">
              <div className="rounded-xl border border-line bg-ink/30 p-3">
                <div className="label">Создать вручную</div>
                <ActionForm action={createNicheManualAction} submitLabel="Создать нишу">
                  <input
                    name="name"
                    className="field"
                    placeholder="Название ниши"
                    required
                  />
                  <input name="description" className="field" placeholder="Описание (необязательно)" />
                  <input name="audience" className="field" placeholder="Аудитория (необязательно)" />
                  <input name="region" className="field" placeholder="Регион (напр. Россия)" />
                  <input
                    name="language"
                    className="field"
                    defaultValue="ru-RU"
                    placeholder="Локаль (ru-RU)"
                  />
                  <select name="productId" className="field" defaultValue="">
                    <option value="">Без продукта</option>
                    {products.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name}
                      </option>
                    ))}
                  </select>
                  <textarea
                    name="contentGoal"
                    className="field min-h-14"
                    placeholder="Контентная цель (необязательно)"
                  />
                  <textarea
                    name="seedKeywords"
                    className="field min-h-14"
                    placeholder="Ключевые слова, через запятую или с новой строки"
                  />
                  <p className="text-[9px] leading-relaxed text-fog/60">
                    Источник — USER_CREATED. Спрос не оценивается автоматически и не приравнивается к
                    популярности.
                  </p>
                </ActionForm>
              </div>

              <div className="rounded-xl border border-line bg-ink/30 p-3">
                <div className="label">Найти по ключевым словам</div>
                <ActionForm action={findNichesByKeywordsAction} submitLabel="Найти ниши">
                  <textarea
                    name="keywords"
                    className="field min-h-20"
                    placeholder="ключевые слова, через запятую или с новой строки"
                    required
                  />
                  <input name="region" className="field" placeholder="Регион (напр. Россия)" />
                  <input
                    name="language"
                    className="field"
                    defaultValue="ru-RU"
                    placeholder="Локаль (ru-RU)"
                  />
                  <p className="text-[9px] leading-relaxed text-fog/60">
                    Для каждого слова ищется подтверждение в кластерах проекта (WORDSTAT). Если его
                    нет — источник MODEL_HYPOTHESIS, спрос не придумывается.
                  </p>
                </ActionForm>
              </div>

              <div className="rounded-xl border border-line bg-ink/30 p-3">
                <div className="label">Найти ещё</div>
                <p className="text-[10px] leading-relaxed text-fog">
                  Батч неперезаписывающего обнаружения из реальных данных проекта: кластеры, боли,
                  продукты и конкуренты. Точные дубли пропускаются, семантические помечаются.
                </p>
                <div className="mt-3">
                  <ActionButton
                    action={findMoreNichesAction}
                    fields={{}}
                    label="Запустить батч"
                    variant="primary"
                  />
                </div>
              </div>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Ниша</th>
                    <th>Статус</th>
                    <th>Источник</th>
                    <th>Спрос</th>
                    <th>Направления</th>
                    <th>Действия</th>
                  </tr>
                </thead>
                <tbody>
                  {niches.map((niche) => (
                    <tr key={niche.id}>
                      <td>
                        <div className="text-[12px] font-medium text-fog-2">{niche.name}</div>
                        {niche.product && (
                          <div className="mt-0.5 text-[10px] text-fog/60">Продукт: {niche.product.name}</div>
                        )}
                        {niche.duplicateOf && (
                          <div className="mt-0.5 text-[10px] text-amber/80">
                            Возможный дубль: {niche.duplicateOf.name}
                          </div>
                        )}
                        {niche.mergedInto && (
                          <div className="mt-0.5 text-[10px] text-fog/60">
                            Объединена с: {niche.mergedInto.name}
                          </div>
                        )}
                      </td>
                      <td>
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[9px] font-medium ${NICHE_STATUS_TONES[niche.status] ?? "border-line bg-white/5 text-fog"}`}
                        >
                          {NICHE_STATUS_LABELS[niche.status] ?? niche.status}
                        </span>
                        {niche.selectedAt && (
                          <div className="mt-1 text-[9px] text-lime/80">выбрана</div>
                        )}
                      </td>
                      <td>
                        <span className="text-[10px] text-fog-2">
                          {NICHE_SOURCE_LABELS[niche.source] ?? niche.source}
                        </span>
                        {niche.generationReason && niche.generationReason !== "INITIAL" && (
                          <div className="mt-0.5 font-mono text-[8px] text-fog/50">
                            {niche.generationReason}
                          </div>
                        )}
                      </td>
                      <td>
                        {niche.demandEvidence ? (
                          <span className="text-[10px] leading-relaxed text-lime/80">
                            {truncate(niche.demandEvidence, 72)}
                          </span>
                        ) : (
                          <span className="text-[10px] text-fog/50">не оценивался</span>
                        )}
                      </td>
                      <td className="text-center font-mono text-[11px] text-fog-2">
                        {niche._count.directions}
                      </td>
                      <td>
                        <div className="flex flex-col items-start gap-1">
                          {!niche.selectedAt && niche.status !== "ARCHIVED" && (
                            <ActionButton
                              action={selectNicheAction}
                              fields={{ nicheId: niche.id }}
                              label="Выбрать"
                              variant="ghost"
                            />
                          )}
                          <details className="text-[10px]">
                            <summary className="cursor-pointer text-cyan hover:underline">
                              Статус
                            </summary>
                            <div className="mt-1 flex flex-col gap-1">
                              {NICHE_TRANSITIONS[niche.status as keyof typeof NICHE_TRANSITIONS]?.map(
                                (toStatus) => (
                                  <ActionButton
                                    key={toStatus}
                                    action={transitionNicheAction}
                                    fields={{ nicheId: niche.id, toStatus }}
                                    label={NICHE_STATUS_LABELS[toStatus]}
                                    variant="ghost"
                                  />
                                ),
                              )}
                            </div>
                          </details>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {niches.length === 0 && (
                <div className="p-4">
                  <EmptyState
                    title="Ниш пока нет"
                    description="Создайте нишу вручную, найдите по ключевым словам или запустите батч «Найти ещё»."
                  />
                </div>
              )}
            </div>
          </Section>

          <Section title="Шаги 2–9" description="Состояние остального контура. Управление — в разделах.">
            <div className="grid gap-3 lg:grid-cols-2">
              {workspace.steps
                .filter((step) => step.key !== "niches")
                .map((step) => (
                  <StepCard key={step.key} step={step} />
                ))}
            </div>
          </Section>
        </div>

        <div className="space-y-5">
          <Section title="Объединение ниш" description="Слить дубли или похожие ниши">
            <ActionForm action={mergeNichesAction} submitLabel="Объединить">
              <label className="label" htmlFor="primaryId">
                Основная ниша (останется)
              </label>
              <select id="primaryId" name="primaryId" className="field" defaultValue="" required>
                <option value="" disabled>
                  Выберите нишу
                </option>
                {activeNiches.map((niche) => (
                  <option key={niche.id} value={niche.id}>
                    {niche.name}
                  </option>
                ))}
              </select>
              <label className="label" htmlFor="secondaryId">
                Ниша для объединения (будет архивирована)
              </label>
              <select id="secondaryId" name="secondaryId" className="field" defaultValue="" required>
                <option value="" disabled>
                  Выберите нишу
                </option>
                {activeNiches.map((niche) => (
                  <option key={niche.id} value={niche.id}>
                    {niche.name}
                  </option>
                ))}
              </select>
              <input name="reason" className="field" placeholder="Причина (необязательно)" />
              <p className="text-[9px] leading-relaxed text-fog/60">
                Вторичная ниша получает статус ARCHIVED, её направления перепривязываются к основной.
              </p>
            </ActionForm>
          </Section>

          <Section title="Журнал последних действий" description="Аудит изменений контура">
            <div className="space-y-2">
              {nicheAudit.map((log) => (
                <div key={log.id} className="flex gap-2.5 border-b border-line-soft pb-2 last:border-0">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-lime/70" />
                  <div className="min-w-0">
                    <div className="text-[10px] leading-relaxed text-fog-2">{log.summary}</div>
                    <div className="mt-0.5 font-mono text-[8px] text-fog/50">
                      {log.action} · {formatRelative(log.createdAt)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
