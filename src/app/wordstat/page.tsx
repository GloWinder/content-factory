import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime, formatNumber, formatRelative, truncate } from "@/lib/format";
import {
  WORDSTAT_DEVICE_LABELS,
  WORDSTAT_QUERY_STATUS_LABELS,
  WORDSTAT_RESULT_TYPE_LABELS,
  WORDSTAT_STATUS_LABELS,
} from "@/lib/wordstat-runs";
import { FREQUENCY_TYPE_LABELS } from "@/lib/wordstat-phrases";
import {
  createWordstatRunAction,
  resumeWordstatRunAction,
  stopWordstatRunAction,
  toggleWordstatPhraseAction,
} from "@/actions/wordstat";
import { ActionButton, ActionForm } from "@/components/action-form";
import { AutoRefresh } from "@/components/auto-refresh";
import { CopyButton } from "@/components/copy-button";
import {
  EmptyState,
  KeyValue,
  PageHeader,
  Progress,
  Section,
  StatCard,
} from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Wordstat" };

const RUN_TONES: Record<string, string> = {
  draft: "border-line bg-white/5 text-fog-2",
  running: "border-cyan/25 bg-cyan/10 text-cyan",
  paused: "border-amber/25 bg-amber/10 text-amber",
  waiting_manual: "border-amber/25 bg-amber/10 text-amber",
  stopped: "border-rose/25 bg-rose/10 text-rose",
  completed: "border-lime/25 bg-lime/10 text-lime",
  failed: "border-rose/25 bg-rose/10 text-rose",
};

const QUERY_TONES: Record<string, string> = {
  pending: "border-line bg-white/5 text-fog-2",
  running: "border-cyan/25 bg-cyan/10 text-cyan",
  done: "border-lime/25 bg-lime/10 text-lime",
  failed: "border-rose/25 bg-rose/10 text-rose",
  skipped: "border-amber/25 bg-amber/10 text-amber",
};

function RunStatus({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
        RUN_TONES[status] ?? "border-line bg-white/5 text-fog-2"
      }`}
    >
      <span className="h-1 w-1 rounded-full bg-current opacity-80" />
      {WORDSTAT_STATUS_LABELS[status] ?? status}
    </span>
  );
}

function QueryStatus({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[9px] ${
        QUERY_TONES[status] ?? "border-line bg-white/5 text-fog-2"
      }`}
    >
      {WORDSTAT_QUERY_STATUS_LABELS[status] ?? status}
    </span>
  );
}

export default async function WordstatPage({
  searchParams,
}: {
  searchParams: Promise<{ run?: string; junk?: string; type?: string }>;
}) {
  const { run: runParam, junk, type } = await searchParams;
  const project = await getDefaultProject();

  const directions = await prisma.direction.findMany({
    where: { projectId: project.id },
    orderBy: [{ priority: "desc" }, { name: "asc" }],
    include: {
      topics: {
        where: { targetQuery: { not: null } },
        select: { targetQuery: true },
      },
    },
  });

  const runs = await prisma.wordstatRun.findMany({
    where: { projectId: project.id },
    orderBy: { createdAt: "desc" },
    take: 30,
    include: { direction: { select: { name: true } } },
  });

  const selected =
    runs.find((run) => run.id === runParam) ?? runs[0] ?? null;
  const resumable =
    runs.find((run) => ["stopped", "paused", "waiting_manual", "failed"].includes(run.status)) ??
    null;

  const [queries, logs, results] = selected
    ? await Promise.all([
        prisma.wordstatQuery.findMany({
          where: { runId: selected.id },
          orderBy: { position: "asc" },
          take: 200,
        }),
        prisma.wordstatLog.findMany({
          where: { runId: selected.id },
          orderBy: { createdAt: "desc" },
          take: 40,
        }),
        prisma.wordstatResult.findMany({
          where: { runId: selected.id },
          orderBy: [{ phrase: "asc" }, { resultType: "asc" }],
          take: 5000,
        }),
      ])
    : [[], [], []];

  type Group = {
    normalized: string;
    phrase: string;
    frequencyType: string;
    operator: string;
    sourceExpression: string;
    frequency: number | null;
    types: Set<string>;
    seeds: Set<string>;
    region: string;
    device: string;
    period: string | null;
    source: string;
    evidencePath: string | null;
    collectedAt: Date;
    isJunk: boolean;
    junkReason: string | null;
    rows: number;
  };

  const grouped = new Map<string, Group>();
  for (const result of results) {
    const key = `${result.normalized}::${result.frequencyType}::${result.operator}`;
    const current = grouped.get(key);
    if (!current) {
      grouped.set(key, {
        normalized: result.normalized,
        phrase: result.phrase,
        frequencyType: result.frequencyType,
        operator: result.operator,
        sourceExpression: result.sourceExpression,
        frequency: result.frequency,
        types: new Set([result.resultType]),
        seeds: new Set([result.seedPhrase]),
        region: result.region,
        device: result.device,
        period: result.period,
        source: result.source,
        evidencePath: result.evidencePath,
        collectedAt: result.collectedAt,
        isJunk: result.isJunk,
        junkReason: result.junkReason,
        rows: 1,
      });
    } else {
      current.rows += 1;
      current.types.add(result.resultType);
      current.seeds.add(result.seedPhrase);
      if ((result.frequency ?? 0) > (current.frequency ?? 0)) {
        current.frequency = result.frequency;
      }
      current.isJunk = current.isJunk && result.isJunk;
      current.junkReason = current.junkReason ?? result.junkReason;
      if (result.evidencePath) current.evidencePath = result.evidencePath;
    }
  }

  const allGroups = [...grouped.values()].sort(
    (a, b) => (b.frequency ?? 0) - (a.frequency ?? 0),
  );
  const junkGroups = allGroups.filter((row) => row.isJunk);
  const activeGroups = allGroups.filter((row) => !row.isJunk);
  const showJunk = junk === "1";
  const filteredGroups = (showJunk ? junkGroups : activeGroups)
    .filter((row) => !type || row.types.has(type))
    .slice(0, 300);

  const isActive = selected
    ? ["running", "waiting_manual", "paused"].includes(selected.status)
    : runs.some((run) => ["running", "waiting_manual", "paused"].includes(run.status));
  const apiConfigured = Boolean(process.env.CONTENT_FACTORY_API_TOKEN?.trim());

  return (
    <div className="animate-fade-up">
      <AutoRefresh enabled={isActive} />
      <PageHeader
        eyebrow="Wordstat"
        title="Исследование спроса через браузер"
        description="Запуск собирает популярные и похожие запросы, частотность, динамику и регионы через установленный browser skill. Wordstat API не используется: только авторизованная сессия, интерфейс, таблицы и CSV."
        actions={
          <>
            <Link href="/research" className="btn">
              Исследования
            </Link>
            <Link href="/brand" className="btn">
              База знаний
            </Link>
          </>
        }
      />

      {!apiConfigured && (
        <div className="mb-5 rounded-xl border border-amber/20 bg-amber/[0.06] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber">
            API для агента не настроен
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-fog-2">
            Интерфейс работает, но агент не сможет забирать запросы. Задайте{" "}
            <span className="font-mono">CONTENT_FACTORY_API_TOKEN</span> в `.env` и перезапустите
            приложение.
          </p>
        </div>
      )}

      {resumable && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan/20 bg-cyan/[0.05] p-4">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan">
              Есть незавершённый запуск
            </div>
            <div className="mt-1 text-[11px] text-fog-2">
              {resumable.name} · {WORDSTAT_STATUS_LABELS[resumable.status]} · обработано{" "}
              {resumable.processedCount} из {resumable.totalCount}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={`/wordstat?run=${resumable.id}`} className="btn !text-[11px]">
              Открыть
            </Link>
            {["stopped", "paused", "waiting_manual", "failed"].includes(resumable.status) && (
              <ActionButton
                action={resumeWordstatRunAction}
                fields={{ runId: resumable.id }}
                label="Продолжить"
                variant="primary"
              />
            )}
          </div>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-3">
        <Section
          title="Новый запуск"
          description="Настройки исследования"
          className="xl:col-span-1"
        >
          <ActionForm action={createWordstatRunAction} submitLabel="Создать запуск">
            <div>
              <label className="label" htmlFor="directionId">
                Тематическое направление
              </label>
              <select id="directionId" name="directionId" className="field" defaultValue="">
                <option value="">Без направления</option>
                {directions.map((direction) => (
                  <option key={direction.id} value={direction.id}>
                    {direction.name} · фраз: {direction.topics.length}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[9px] leading-relaxed text-fog/60">
                Целевые запросы тем выбранного направления добавятся автоматически.
              </p>
            </div>
            <div>
              <label className="label" htmlFor="phrases">
                Исходные фразы
              </label>
              <textarea
                id="phrases"
                name="phrases"
                className="field min-h-24"
                placeholder="По одной фразе в строке, без кавычек и !. Уточнения добавляются автоматически."
              />
              <p className="mt-1 text-[9px] leading-relaxed text-fog/60">
                Широкая семантика собирается без операторов. Кавычки, `!` и `+` в исходных фразах
                запрещены: уточнённые виды выбираются ниже.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label" htmlFor="region">
                  Регион
                </label>
                <input id="region" name="region" className="field" defaultValue="Россия" required />
              </div>
              <div>
                <label className="label" htmlFor="device">
                  Устройство
                </label>
                <select id="device" name="device" className="field" defaultValue="all">
                  {Object.entries(WORDSTAT_DEVICE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex flex-wrap gap-4 rounded-lg border border-line bg-ink/30 p-3">
              <label className="flex items-center gap-2 text-[11px] text-fog-2">
                <input type="checkbox" name="includeDynamics" defaultChecked className="accent-lime" />
                Нужна динамика
              </label>
              <label className="flex items-center gap-2 text-[11px] text-fog-2">
                <input type="checkbox" name="includeRegions" className="accent-lime" />
                Нужны регионы
              </label>
            </div>
            <div className="rounded-lg border border-line bg-ink/30 p-3">
              <div className="mb-2 text-[10px] uppercase tracking-wider text-fog/60">
                Уточнения для топа
              </div>
              <p className="mb-2 text-[9px] leading-relaxed text-fog/70">
                Широкая частотность собирается всегда без операторов. Уточнённые виды проверяются
                только для приоритетных запросов и не смешиваются с широкой.
              </p>
              <label className="flex items-center gap-2 text-[11px] text-fog-2">
                <input
                  type="checkbox"
                  name="collectPhrase"
                  defaultChecked
                  className="accent-lime"
                />
                Фразовая (порядок слов) — <span className="font-mono">{'"..."'}</span>
              </label>
              <label className="mt-1.5 flex items-center gap-2 text-[11px] text-fog-2">
                <input type="checkbox" name="collectWordForms" className="accent-lime" />
                Словоформы — <span className="font-mono">!слово</span>
              </label>
              <label className="mt-1.5 flex items-center gap-2 text-[11px] text-fog-2">
                <input type="checkbox" name="collectExact" className="accent-lime" />
                Точная — <span className="font-mono">{'!"..."'}</span>
              </label>
              <div className="mt-2">
                <label className="label" htmlFor="refineTop">
                  Уточнить топ-N
                </label>
                <input
                  id="refineTop"
                  name="refineTop"
                  type="number"
                  min={0}
                  max={100}
                  defaultValue={10}
                  className="field"
                />
                <p className="mt-1 text-[9px] text-fog/60">
                  0 — не собирать уточнения. Приоритет определяется по широкой частотности.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label" htmlFor="maxPhrases">
                  Максимум фраз
                </label>
                <input
                  id="maxPhrases"
                  name="maxPhrases"
                  type="number"
                  min={1}
                  max={500}
                  defaultValue={50}
                  className="field"
                />
              </div>
              <div>
                <label className="label" htmlFor="delaySeconds">
                  Задержка, сек
                </label>
                <input
                  id="delaySeconds"
                  name="delaySeconds"
                  type="number"
                  min={1}
                  max={60}
                  defaultValue={3}
                  className="field"
                />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="mode">
                Режим браузера
              </label>
              <select id="mode" name="mode" className="field" defaultValue="visible">
                <option value="visible">Видимый браузер</option>
              </select>
              <p className="mt-1 text-[9px] text-fog/60">
                Агент работает в видимом браузере, чтобы оператор мог войти и пройти CAPTCHA.
              </p>
            </div>
            <p className="text-[10px] leading-relaxed text-fog">
              Запуск создаёт очередь фраз. Агент `wordstat-researcher` забирает по одной, сохраняет
              прогресс после каждой фразы и останавливается на авторизации или CAPTCHA.
            </p>
          </ActionForm>
        </Section>

        <div className="space-y-3 xl:col-span-2">
          {runs.length === 0 ? (
            <EmptyState
              title="Запусков Wordstat пока нет"
              description="Создайте первый запуск: выберите направление или добавьте фразы вручную."
            />
          ) : (
            runs.map((run) => {
              const progress = run.totalCount > 0
                ? Math.round((run.processedCount / run.totalCount) * 100)
                : 0;
              return (
                <div
                  key={run.id}
                  className={`panel p-4 ${selected?.id === run.id ? "border-cyan/25" : ""}`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/wordstat?run=${run.id}`}
                          className="text-sm font-medium text-paper hover:text-cyan"
                        >
                          {run.name}
                        </Link>
                        <RunStatus status={run.status} />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[9px] text-fog/60">
                        <span>{run.direction?.name ?? "без направления"}</span>
                        <span>·</span>
                        <span>{run.region}</span>
                        <span>·</span>
                        <span>{WORDSTAT_DEVICE_LABELS[run.device] ?? run.device}</span>
                        <span>·</span>
                        <span>задержка {Math.round(run.delayMs / 1000)} с</span>
                        <span>·</span>
                        <span>{formatRelative(run.createdAt)}</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {["running", "waiting_manual", "paused"].includes(run.status) && (
                        <ActionButton
                          action={stopWordstatRunAction}
                          fields={{ runId: run.id }}
                          label="Остановить"
                          variant="danger"
                          confirmText="Остановить запуск? Текущая фраза вернётся в очередь."
                        />
                      )}
                      {["stopped", "paused", "waiting_manual", "failed"].includes(run.status) && (
                        <ActionButton
                          action={resumeWordstatRunAction}
                          fields={{ runId: run.id }}
                          label="Продолжить"
                          variant="primary"
                        />
                      )}
                      <Link
                        href={`/wordstat?run=${run.id}`}
                        className="btn !px-2.5 !py-1.5 !text-[11px]"
                      >
                        Открыть
                      </Link>
                    </div>
                  </div>

                  <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]">
                    <div>
                      <div className="mb-1 flex items-center justify-between text-[10px] text-fog">
                        <span>
                          Обработано {run.processedCount} из {run.totalCount}
                        </span>
                        <span className="font-mono text-fog-2">{progress}%</span>
                      </div>
                      <Progress value={run.processedCount} max={run.totalCount} />
                    </div>
                    <div className="flex flex-wrap gap-2 text-[10px] text-fog">
                      <span className="chip !text-[9px]">найдено: {formatNumber(run.foundCount)}</span>
                      <span className="chip !text-[9px]">ошибок: {run.errorCount}</span>
                      {run.currentPhrase && (
                        <span className="chip !text-[9px] !border-cyan/25 !bg-cyan/10 !text-cyan">
                          сейчас: {truncate(run.currentPhrase, 40)}
                        </span>
                      )}
                    </div>
                  </div>

                  {run.status === "waiting_manual" && (
                    <div className="mt-3 rounded-lg border border-amber/25 bg-amber/[0.06] p-3 text-[10px] leading-relaxed text-amber">
                      Требуется человек: {run.manualInstruction ?? run.manualReason}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {selected && (
        <>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
            <StatCard label="Всего фраз" value={selected.totalCount} />
            <StatCard label="Обработано" value={selected.processedCount} accent="cyan" />
            <StatCard
              label="Осталось"
              value={Math.max(0, selected.totalCount - selected.processedCount)}
              accent="amber"
            />
            <StatCard label="Найдено" value={formatNumber(selected.foundCount)} accent="lime" />
            <StatCard label="Исключено" value={junkGroups.length} accent="rose" />
            <StatCard label="Ошибок" value={selected.errorCount} accent="violet" />
          </div>

          <div className="mt-5 grid gap-5 xl:grid-cols-3">
            <div className="space-y-5 xl:col-span-2">
              <Section
                title="Результаты"
                description="Уникальные фразы. Исключённые не попадают в найденное и не должны идти в кластеризацию."
                action={
                  <div className="flex flex-wrap gap-1">
                    <Link
                      href={`/wordstat?run=${selected.id}`}
                      className={`chip !text-[9px] ${!showJunk && !type ? "!border-lime/30 !bg-lime/10 !text-lime" : ""}`}
                    >
                      Активные
                    </Link>
                    <Link
                      href={`/wordstat?run=${selected.id}&junk=1`}
                      className={`chip !text-[9px] ${showJunk ? "!border-rose/30 !bg-rose/10 !text-rose" : ""}`}
                    >
                      Исключённые
                    </Link>
                  </div>
                }
              >
                <div className="mb-3 flex flex-wrap gap-1">
                  <Link
                    href={`/wordstat?run=${selected.id}${showJunk ? "&junk=1" : ""}`}
                    className={`chip !text-[9px] ${!type ? "!border-cyan/30 !bg-cyan/10 !text-cyan" : ""}`}
                  >
                    Все типы
                  </Link>
                  {Object.entries(WORDSTAT_RESULT_TYPE_LABELS).map(([value, label]) => (
                    <Link
                      key={value}
                      href={`/wordstat?run=${selected.id}&type=${value}${showJunk ? "&junk=1" : ""}`}
                      className={`chip !text-[9px] ${type === value ? "!border-cyan/30 !bg-cyan/10 !text-cyan" : ""}`}
                    >
                      {label}
                    </Link>
                  ))}
                </div>

                {filteredGroups.length === 0 ? (
                  <EmptyState
                    title={showJunk ? "Исключённых фраз нет" : "Результатов пока нет"}
                    description={
                      showJunk
                        ? "Исключённые фразы появятся здесь."
                        : "Агент сохранит результаты после обработки первой фразы."
                    }
                  />
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Фраза</th>
                          <th>Частота</th>
                          <th>Тип</th>
                          <th>Частотность</th>
                          <th>Регион / устройство</th>
                          <th>Источник</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {filteredGroups.map((row) => (
                          <tr key={`${row.normalized}-${row.frequencyType}-${row.operator}`}>
                            <td className="min-w-[220px]">
                              <div className="text-[11px] text-fog-2">{row.phrase}</div>
                              <div className="mt-0.5 font-mono text-[9px] text-fog/50">
                                seed: {[...row.seeds].join(", ")}
                              </div>
                              {row.sourceExpression && (
                                <div className="mt-0.5 break-all font-mono text-[9px] text-cyan/70">
                                  {row.sourceExpression}
                                </div>
                              )}
                              {row.period && (
                                <div className="text-[9px] text-fog/50">период: {row.period}</div>
                              )}
                            </td>
                            <td className="font-mono text-[11px] text-lime">
                              {formatNumber(row.frequency)}
                            </td>
                            <td>
                              <div className="flex flex-wrap gap-1">
                                {[...row.types].map((item) => (
                                  <span key={item} className="chip !text-[8px]">
                                    {WORDSTAT_RESULT_TYPE_LABELS[item] ?? item}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="text-[10px]">
                              <div className="text-fog-2">
                                {FREQUENCY_TYPE_LABELS[row.frequencyType] ?? row.frequencyType}
                              </div>
                              <div className="font-mono text-[9px] text-amber">
                                {row.operator || "без оператора"}
                              </div>
                            </td>
                            <td className="text-[10px] text-fog">
                              <div>{row.region}</div>
                              <div className="font-mono text-[9px] text-fog/60">
                                {WORDSTAT_DEVICE_LABELS[row.device] ?? row.device}
                              </div>
                            </td>
                            <td className="text-[9px] text-fog/70">
                              <div>{row.source}</div>
                              <div>{formatDateTime(row.collectedAt)}</div>
                              {row.evidencePath && (
                                <div className="max-w-[180px] truncate font-mono text-[8px] text-cyan/70">
                                  {row.evidencePath}
                                </div>
                              )}
                            </td>
                            <td>
                              <ActionButton
                                action={toggleWordstatPhraseAction}
                                fields={{
                                  runId: selected.id,
                                  normalized: row.normalized,
                                  isJunk: row.isJunk ? "0" : "1",
                                  reason: row.isJunk ? "" : "Исключено вручную",
                                }}
                                label={row.isJunk ? "Вернуть" : "Исключить"}
                                variant={row.isJunk ? "default" : "danger"}
                                confirmText={
                                  row.isJunk
                                    ? "Вернуть все вхождения фразы?"
                                    : "Исключить все вхождения фразы из результатов?"
                                }
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {!showJunk && activeGroups.length > 300 && (
                  <p className="mt-2 text-[10px] text-fog">
                    Показаны первые 300 уникальных фраз из {activeGroups.length}.
                  </p>
                )}
              </Section>

              <Section title="Очередь фраз" description="Статусы исходных запросов">
                <div className="table-wrap max-h-[420px] overflow-y-auto">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Исходная фраза</th>
                        <th>Вид</th>
                        <th>Оператор</th>
                        <th>Статус</th>
                        <th>Частота</th>
                        <th>Попыток</th>
                        <th>Ошибка</th>
                      </tr>
                    </thead>
                    <tbody>
                      {queries.map((query) => (
                        <tr key={query.id}>
                          <td className="font-mono text-[9px] text-fog/50">
                            {String(query.position).padStart(2, "0")}
                          </td>
                          <td className="text-[11px] text-fog-2">
                            <div>{query.sourceExpression || query.seedPhrase}</div>
                            {query.kind === "refined" && (
                              <div className="text-[9px] text-amber">уточнение</div>
                            )}
                          </td>
                          <td className="text-[10px] text-fog">
                            {FREQUENCY_TYPE_LABELS[query.frequencyType] ?? query.frequencyType}
                          </td>
                          <td className="font-mono text-[10px] text-amber">
                            {query.operator || "—"}
                          </td>
                          <td>
                            <QueryStatus status={query.status} />
                          </td>
                          <td className="font-mono text-[10px] text-fog">
                            {formatNumber(query.frequency)}
                          </td>
                          <td className="font-mono text-[10px] text-fog">{query.attempts}</td>
                          <td className="max-w-[220px] text-[10px] text-rose">
                            {query.error ? truncate(query.error, 120) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Section>
            </div>

            <div className="space-y-5">
              <Section title="Управление" description="Остановка и продолжение">
                <div className="mb-3 flex flex-wrap gap-2">
                  {["running", "waiting_manual", "paused"].includes(selected.status) && (
                    <ActionButton
                      action={stopWordstatRunAction}
                      fields={{ runId: selected.id }}
                      label="Остановить запуск"
                      variant="danger"
                      confirmText="Остановить запуск? Текущая фраза вернётся в очередь."
                    />
                  )}
                  {["stopped", "paused", "waiting_manual", "failed"].includes(selected.status) && (
                    <ActionButton
                      action={resumeWordstatRunAction}
                      fields={{ runId: selected.id }}
                      label="Продолжить запуск"
                      variant="primary"
                    />
                  )}
                </div>
                {selected.status === "waiting_manual" && (
                  <div className="mb-3 rounded-lg border border-amber/25 bg-amber/[0.06] p-3 text-[10px] leading-relaxed text-amber">
                    <div className="font-semibold uppercase tracking-wider">Нужен человек</div>
                    <p className="mt-1">{selected.manualInstruction}</p>
                    <p className="mt-1 opacity-80">
                      Выполните действие в браузере и нажмите «Продолжить».
                    </p>
                  </div>
                )}
                <KeyValue label="Статус">
                  <RunStatus status={selected.status} />
                </KeyValue>
                <KeyValue label="Текущий запрос">{selected.currentPhrase ?? "—"}</KeyValue>
                <KeyValue label="Регион">{selected.region}</KeyValue>
                <KeyValue label="Устройство">
                  {WORDSTAT_DEVICE_LABELS[selected.device] ?? selected.device}
                </KeyValue>
                <KeyValue label="Динамика">{selected.includeDynamics ? "да" : "нет"}</KeyValue>
                <KeyValue label="Регионы">{selected.includeRegions ? "да" : "нет"}</KeyValue>
                <KeyValue label="Уточнения">
                  {[
                    selected.collectPhrase ? "фразовая" : null,
                    selected.collectWordForms ? "словоформы" : null,
                    selected.collectExact ? "точная" : null,
                  ]
                    .filter(Boolean)
                    .join(", ") || "нет"}
                </KeyValue>
                <KeyValue label="Уточнить топ">{selected.refineTop}</KeyValue>
                <KeyValue label="Задержка">{Math.round(selected.delayMs / 1000)} с</KeyValue>
                <KeyValue label="Старт">{formatDateTime(selected.startedAt)}</KeyValue>
                <KeyValue label="Финиш">{formatDateTime(selected.finishedAt)}</KeyValue>
                <KeyValue label="Heartbeat">{formatDateTime(selected.lastHeartbeatAt)}</KeyValue>
              </Section>

              <Section title="Запуск агентом" description="API для wordstat-researcher">
                <p className="text-[10px] leading-relaxed text-fog">
                  Передайте агенту ID запуска. Он забирает фразы по одной, соблюдает задержку,
                  сохраняет результат после каждой фразы. При входе или CAPTCHA агент ставит запуск
                  на паузу.
                </p>
                <div className="mt-2 rounded-lg border border-line bg-ink/60 p-2.5">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="font-mono text-[9px] uppercase tracking-wider text-fog/50">
                      run id
                    </span>
                    <CopyButton value={selected.id} label="ID" />
                  </div>
                  <div className="font-mono text-[10px] text-cyan">{selected.id}</div>
                </div>
                <div className="mt-2 rounded-lg border border-line bg-ink/60 p-2.5">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="font-mono text-[9px] uppercase tracking-wider text-fog/50">
                      следующий запрос
                    </span>
                    <CopyButton value={`node scripts/wordstat-api.mjs next ${selected.id}`} />
                  </div>
                  <pre className="overflow-x-auto text-[9px] leading-relaxed text-fog-2">
{`node scripts/wordstat-api.mjs state ${selected.id}
node scripts/wordstat-api.mjs next ${selected.id}`}
                  </pre>
                </div>
                <div className="mt-2 rounded-lg border border-line bg-ink/60 p-2.5">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="font-mono text-[9px] uppercase tracking-wider text-fog/50">
                      промпт агенту
                    </span>
                    <CopyButton
                      value={`Запусти исследование Wordstat из Content Factory. runId=${selected.id}. Используй CLI-мост: node scripts/wordstat-api.mjs state ${selected.id}, затем next. Работай по одной фразе, собирай данные через Browser и сохраняй через complete --file. При авторизации или CAPTCHA вызови manual и остановись.`}
                    />
                  </div>
                  <p className="text-[10px] leading-relaxed text-fog-2">
                    Агент: <span className="font-mono text-lime">wordstat-researcher</span>. CLI сам
                    читает токен из `.env`; агенту не нужно его знать. При CAPTCHA или отсутствии
                    входа агент обязан остановиться и запросить человека.
                  </p>
                </div>
              </Section>

              <Section title="Журнал действий" description="Последние события запуска">
                <div className="space-y-2">
                  {logs.map((log) => (
                    <div key={log.id} className="border-b border-line-soft pb-2 last:border-0">
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={`text-[10px] leading-snug ${
                            log.level === "error"
                              ? "text-rose"
                              : log.level === "warn"
                                ? "text-amber"
                                : "text-fog-2"
                          }`}
                        >
                          {log.message}
                        </span>
                        <span className="shrink-0 font-mono text-[8px] text-fog/50">
                          {formatRelative(log.createdAt)}
                        </span>
                      </div>
                      {log.details && (
                        <div className="mt-0.5 truncate font-mono text-[8px] text-fog/40">
                          {log.details}
                        </div>
                      )}
                    </div>
                  ))}
                  {logs.length === 0 && <p className="text-[11px] text-fog">Событий пока нет.</p>}
                </div>
              </Section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
