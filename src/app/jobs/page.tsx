import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime, formatRelative, truncate } from "@/lib/format";
import { JOB_STATUSES, JOB_STATUS_META } from "@/lib/statuses";
import { JOB_TYPES, JOB_TYPE_LABELS, jobTypeLabel } from "@/lib/job-types";
import { recoverInterruptedJobs } from "@/lib/jobs/queue";
import { DANGEROUS_JOB_TYPES } from "@/lib/jobs/keys";
import {
  addJobLogAction,
  cancelJobAction,
  completeJobAction,
  confirmDangerousResumeAction,
  createJobAction,
  failJobAction,
  pauseJobAction,
  resumeJobAction,
  retryJobAction,
  startJobAction,
  updateJobProgressAction,
  waitJobAction,
} from "@/actions/jobs";
import { ActionButton, ActionForm } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { PageHeader, Section, StatusBadge, StatCard, EmptyState } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Фоновые задания" };

function relatedHref(type: string | null, id: string | null): string | null {
  if (!type || !id) return null;
  const map: Record<string, string> = {
    article: `/articles/${id}`,
    topic: `/topics/${id}`,
    direction: `/directions`,
    brief: `/briefs/${id}`,
    publication: `/publications`,
    image: `/images`,
    imageAsset: `/images`,
    researchRun: `/research/${id}`,
  };
  return map[type] ?? null;
}

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { status } = await searchParams;
  const project = await getDefaultProject();
  await recoverInterruptedJobs(project.id);

  const jobs = await prisma.job.findMany({
    where: {
      projectId: project.id,
      ...(status && JOB_STATUSES.includes(status as (typeof JOB_STATUSES)[number])
        ? { status }
        : {}),
    },
    include: { logs: { orderBy: { createdAt: "desc" }, take: 20 } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const counts = new Map(JOB_STATUSES.map((item) => [item, 0]));
  const allJobs = await prisma.job.findMany({
    where: { projectId: project.id },
    select: { status: true, type: true },
  });
  for (const job of allJobs) {
    counts.set(job.status as (typeof JOB_STATUSES)[number], (counts.get(job.status as (typeof JOB_STATUSES)[number]) ?? 0) + 1);
  }

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Фоновые задания"
        title="Очередь локальных заданий"
        description="Задания хранятся в SQLite, переживают перезапуск и восстанавливаются после сбоя. Опасные CMS-действия не перезапускаются автоматически, если результат неизвестен."
        actions={<a href="/api/health" className="btn">Healthcheck</a>}
      />

      <div className="mb-5 grid gap-2 sm:grid-cols-2 xl:grid-cols-7">
        {JOB_STATUSES.map((item) => (
          <StatCard
            key={item}
            label={JOB_STATUS_META[item].label}
            value={counts.get(item) ?? 0}
            accent={
              item === "completed"
                ? "lime"
                : item === "failed"
                  ? "rose"
                  : item === "waiting-user"
                    ? "amber"
                    : item === "running"
                      ? "cyan"
                      : "violet"
            }
          />
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        <Link
          href="/jobs"
          className={`chip !text-[10px] ${!status ? "!border-lime/30 !bg-lime/10 !text-lime" : ""}`}
        >
          Все
        </Link>
        {JOB_STATUSES.map((item) => (
          <Link
            key={item}
            href={`/jobs?status=${item}`}
            className={`chip !text-[10px] ${status === item ? "!border-lime/30 !bg-lime/10 !text-lime" : ""}`}
          >
            {JOB_STATUS_META[item].label}
          </Link>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Section title="Новое задание" description="Постановка в очередь" className="xl:col-span-1">
          <ActionForm action={createJobAction} submitLabel="Поставить в очередь">
            <div>
              <label className="label" htmlFor="type">
                Тип
              </label>
              <select id="type" name="type" className="field" defaultValue="wordstat-research">
                {JOB_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {JOB_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[9px] leading-relaxed text-fog/60">
                Тип определяет обработчик, ограничения и способ проверки результата.
              </p>
            </div>
            <div>
              <label className="label" htmlFor="title">
                Название
              </label>
              <input id="title" name="title" className="field" required />
            </div>
            <div>
              <label className="label" htmlFor="payload">
                Входные данные (JSON / текст)
              </label>
              <textarea
                id="payload"
                name="payload"
                className="field min-h-24 font-mono !text-[11px]"
                placeholder='{"articleId":"...","publicationId":"...","slug":"..."}'
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label" htmlFor="relatedType">
                  Связанный объект
                </label>
                <select id="relatedType" name="relatedType" className="field" defaultValue="">
                  <option value="">Нет</option>
                  <option value="article">Статья</option>
                  <option value="topic">Тема</option>
                  <option value="brief">ТЗ</option>
                  <option value="publication">Публикация</option>
                  <option value="imageAsset">Изображение</option>
                </select>
              </div>
              <div>
                <label className="label" htmlFor="relatedId">
                  ID объекта
                </label>
                <input id="relatedId" name="relatedId" className="field" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label" htmlFor="dedupeKey">
                  Ключ идемпотентности
                </label>
                <input id="dedupeKey" name="dedupeKey" className="field font-mono !text-[10px]" />
              </div>
              <div>
                <label className="label" htmlFor="maxAttempts">
                  Макс. попыток
                </label>
                <input
                  id="maxAttempts"
                  name="maxAttempts"
                  type="number"
                  min={1}
                  max={10}
                  defaultValue={3}
                  className="field"
                />
              </div>
            </div>
            <p className="text-[10px] leading-relaxed text-fog">
              Для CMS-заданий ключ автоматически строится по publicationId / articleId / slug.
              Опасные действия требуют проверки перед повтором.
            </p>
          </ActionForm>

          <div className="mt-5 rounded-lg border border-line bg-ink/30 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-mono text-[9px] uppercase tracking-wider text-fog/50">
                API для агента
              </span>
              <CopyButton
                value={`curl "http://localhost:3000/api/jobs/next?claim=1&worker=opencode" -H "Authorization: Bearer $CONTENT_FACTORY_API_TOKEN"`}
              />
            </div>
            <pre className="overflow-x-auto text-[9px] leading-relaxed text-fog-2">
{`# забрать и сразу взять в работу
curl "http://localhost:3000/api/jobs/next?claim=1&worker=opencode" \\
  -H "Authorization: Bearer $CONTENT_FACTORY_API_TOKEN"

# прогресс и журнал
curl -X POST http://localhost:3000/api/jobs/<id> \\
  -H "Authorization: Bearer $CONTENT_FACTORY_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"action":"progress","progress":50,"currentStage":"Сбор данных"}'

# завершить
curl -X POST http://localhost:3000/api/jobs/<id> \\
  -H "Authorization: Bearer $CONTENT_FACTORY_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"action":"complete","result":"Готово"}'`}
            </pre>
          </div>
        </Section>

        <div className="space-y-3 xl:col-span-2">
          {jobs.map((job) => {
            const href = relatedHref(job.relatedType, job.relatedId);
            return (
              <div key={job.id} className="panel p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-paper">{job.title}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[9px] text-fog/60">
                      <span className="text-cyan/80">{job.type}</span>
                      <span>·</span>
                      <span>{jobTypeLabel(job.type)}</span>
                      <span>·</span>
                      <span>попыток {job.attempts}/{job.maxAttempts}</span>
                      <span>·</span>
                      <span>{formatRelative(job.createdAt)}</span>
                    </div>
                  </div>
                  <StatusBadge status={job.status} kind="job" />
                </div>

                <div className="mt-3">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                    <span className="text-fog-2">{job.currentStage ?? "Этап не задан"}</span>
                    <span className="font-mono text-fog/60">{job.progress}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
                    <div
                      className={`h-full rounded-full ${
                        job.status === "failed"
                          ? "bg-rose/70"
                          : job.status === "completed"
                            ? "bg-lime/70"
                            : "bg-cyan/60"
                      }`}
                      style={{ width: `${job.progress}%` }}
                    />
                  </div>
                  {job.waitingFor && (
                    <p className="mt-2 rounded-lg border border-amber/20 bg-amber/[0.06] p-2 text-[10px] text-amber">
                      Ждёт пользователя: {job.waitingFor}
                    </p>
                  )}
                </div>

                {(job.startedAt || job.finishedAt || job.relatedType) && (
                  <div className="mt-2 flex flex-wrap gap-2 text-[9px] text-fog/60">
                    {job.startedAt && <span>start {formatDateTime(job.startedAt)}</span>}
                    {job.finishedAt && <span>finish {formatDateTime(job.finishedAt)}</span>}
                    {job.relatedType && (
                      <span>
                        объект: {job.relatedType} / {job.relatedId ?? "—"}
                      </span>
                    )}
                    {href && (
                      <Link
                        href={href}
                        className="inline-flex min-h-6 items-center text-cyan hover:underline"
                      >
                        открыть объект
                      </Link>
                    )}
                    {job.dedupeKey && (
                      <span className="font-mono text-fog/40">key: {job.dedupeKey}</span>
                    )}
                  </div>
                )}

                {job.payload && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-[10px] text-fog hover:text-fog-2">
                      Входные данные
                    </summary>
                    <pre className="mt-1 max-h-32 overflow-auto rounded-lg border border-line-soft bg-ink/50 p-2 text-[9px] leading-relaxed text-fog-2">
                      {job.payload}
                    </pre>
                  </details>
                )}

                {job.result && (
                  <p className="mt-2 rounded-lg border border-lime/20 bg-lime/[0.04] p-2 text-[10px] leading-relaxed text-fog-2">
                    {truncate(job.result, 700)}
                  </p>
                )}
                {job.error && (
                  <p className="mt-2 rounded-lg border border-rose/20 bg-rose/[0.06] p-2 font-mono text-[9px] text-rose">
                    {truncate(job.error, 700)}
                  </p>
                )}

                {job.logs.length > 0 && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-[10px] text-fog hover:text-fog-2">
                      Журнал ({job.logs.length})
                    </summary>
                    <div className="mt-1 space-y-1">
                      {job.logs.map((log) => (
                        <div
                          key={log.id}
                          className={`rounded border border-line-soft bg-ink/40 px-2 py-1 text-[9px] ${
                            log.level === "error"
                              ? "text-rose"
                              : log.level === "warn"
                                ? "text-amber"
                                : "text-fog-2"
                          }`}
                        >
                          <span className="font-mono text-fog/40">
                            {formatDateTime(log.createdAt)} · {log.level}
                          </span>{" "}
                          {log.message}
                        </div>
                      ))}
                    </div>
                  </details>
                )}

                <div className="mt-3 flex flex-wrap items-start gap-2 border-t border-line-soft pt-3">
                  {["queued", "waiting-user"].includes(job.status) &&
                    !(DANGEROUS_JOB_TYPES.has(job.type) && job.status === "waiting-user") && (
                      <ActionButton
                        action={startJobAction}
                        fields={{ jobId: job.id, expectedStatus: job.status }}
                        label="Взять в работу"
                        variant="primary"
                      />
                    )}
                  {DANGEROUS_JOB_TYPES.has(job.type) && job.status === "waiting-user" && (
                    <details className="w-full rounded-lg border border-amber/25 bg-amber/[0.06] p-2">
                      <summary className="cursor-pointer text-[10px] text-amber hover:underline">
                        Подтвердить проверку результата
                      </summary>
                      <p className="mt-1 text-[9px] leading-relaxed text-amber/90">
                        Сначала проверьте CMS по slug/внешнему ID. Если записи нет или результат
                        известен, введите фразу:
                      </p>
                      <pre className="mt-1 whitespace-pre-wrap text-[9px] text-amber">
                        ПРОВЕРЕНО: {job.dedupeKey ?? job.id}
                      </pre>
                      <ActionForm
                        action={confirmDangerousResumeAction}
                        submitLabel="Вернуть в очередь после проверки"
                        className="mt-2"
                      >
                        <input type="hidden" name="jobId" value={job.id} />
                        <input type="hidden" name="expectedStatus" value={job.status} />
                        <input
                          name="confirmation"
                          className="field font-mono !text-[10px]"
                          placeholder={`ПРОВЕРЕНО: ${job.dedupeKey ?? job.id}`}
                          aria-label="Подтверждение проверки результата опасного задания"
                          required
                        />
                      </ActionForm>
                    </details>
                  )}
                  {["queued", "running", "waiting-user"].includes(job.status) && (
                    <ActionButton action={pauseJobAction} fields={{ jobId: job.id, expectedStatus: job.status }} label="Пауза" />
                  )}
                  {job.status === "paused" && (
                    <ActionButton
                      action={resumeJobAction}
                      fields={{ jobId: job.id, expectedStatus: job.status }}
                      label="Продолжить"
                      variant="primary"
                    />
                  )}
                  {["failed", "waiting-user"].includes(job.status) &&
                    !(DANGEROUS_JOB_TYPES.has(job.type) && job.status === "waiting-user") && (
                      <ActionButton action={retryJobAction} fields={{ jobId: job.id, expectedStatus: job.status }} label="Повторить" />
                    )}
                  {["running", "waiting-user"].includes(job.status) && (
                    <ActionButton
                      action={completeJobAction}
                      fields={{ jobId: job.id, expectedStatus: job.status, result: "Завершено вручную" }}
                      label="Завершить"
                      variant="primary"
                    />
                  )}
                  {!["completed", "cancelled"].includes(job.status) && (
                    <ActionButton
                      action={cancelJobAction}
                      fields={{ jobId: job.id, expectedStatus: job.status }}
                      label="Отменить"
                      variant="danger"
                      confirmText="Отменить задание?"
                    />
                  )}
                </div>

                <div className="mt-2 grid gap-2 lg:grid-cols-2">
                  {["running", "waiting-user"].includes(job.status) && (
                    <details className="rounded-lg border border-line-soft bg-ink/20 p-2">
                      <summary className="cursor-pointer text-[10px] text-cyan hover:underline">
                        Обновить прогресс
                      </summary>
                      <ActionForm action={updateJobProgressAction} submitLabel="Сохранить прогресс" className="mt-2">
                        <input type="hidden" name="jobId" value={job.id} />
                        <input type="hidden" name="expectedStatus" value={job.status} />
                        <input
                          name="progress"
                          type="number"
                          min={0}
                          max={100}
                          defaultValue={job.progress}
                          aria-label="Прогресс задания, проценты"
                          className="field"
                          required
                        />
                        <input
                          name="currentStage"
                          className="field"
                          defaultValue={job.currentStage ?? ""}
                          placeholder="Текущий этап"
                          aria-label="Текущий этап задания"
                        />
                        <input
                          name="message"
                          className="field"
                          placeholder="Сообщение в журнал"
                          aria-label="Сообщение в журнал задания"
                        />
                      </ActionForm>
                    </details>
                  )}

                  {["running", "waiting-user", "paused"].includes(job.status) && (
                    <details className="rounded-lg border border-line-soft bg-ink/20 p-2">
                      <summary className="cursor-pointer text-[10px] text-amber hover:underline">
                        Ждёт пользователя
                      </summary>
                      <ActionForm action={waitJobAction} submitLabel="Перевести в ожидание" className="mt-2">
                        <input type="hidden" name="jobId" value={job.id} />
                        <input type="hidden" name="expectedStatus" value={job.status} />
                        <textarea
                          name="reason"
                          className="field min-h-12"
                          placeholder="Что нужно от пользователя"
                          aria-label="Причина ожидания пользователя"
                          required
                        />
                      </ActionForm>
                    </details>
                  )}

                  {!["completed", "cancelled"].includes(job.status) && (
                    <details className="rounded-lg border border-line-soft bg-ink/20 p-2">
                      <summary className="cursor-pointer text-[10px] text-rose hover:underline">
                        Ошибка
                      </summary>
                      <ActionForm action={failJobAction} submitLabel="Пометить failed" className="mt-2">
                        <input type="hidden" name="jobId" value={job.id} />
                        <input type="hidden" name="expectedStatus" value={job.status} />
                        <textarea
                          name="error"
                          className="field min-h-12"
                          placeholder="Текст ошибки"
                          aria-label="Текст ошибки задания"
                          required
                        />
                      </ActionForm>
                    </details>
                  )}

                  <details className="rounded-lg border border-line-soft bg-ink/20 p-2">
                    <summary className="cursor-pointer text-[10px] text-cyan hover:underline">
                      Добавить журнал
                    </summary>
                    <ActionForm action={addJobLogAction} submitLabel="Добавить" className="mt-2">
                      <input type="hidden" name="jobId" value={job.id} />
                      <select name="level" className="field" defaultValue="info" aria-label="Уровень записи журнала">
                        <option value="debug">debug</option>
                        <option value="info">info</option>
                        <option value="warn">warn</option>
                        <option value="error">error</option>
                      </select>
                      <textarea
                        name="message"
                        className="field min-h-12"
                        aria-label="Сообщение журнала задания"
                        required
                      />
                      <input
                        name="data"
                        className="field font-mono !text-[10px]"
                        placeholder="JSON data"
                        aria-label="Данные записи журнала в JSON"
                      />
                    </ActionForm>
                  </details>
                </div>

                <div className="mt-2 font-mono text-[9px] text-fog/40">{job.id}</div>
              </div>
            );
          })}
          {jobs.length === 0 && (
            <EmptyState
              title="Заданий пока нет"
              description="Создайте задание или запустите исследование."
            />
          )}
        </div>
      </div>
    </div>
  );
}
