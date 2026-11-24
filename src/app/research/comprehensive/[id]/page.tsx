import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime, formatRelative, truncate } from "@/lib/format";
import {
  BLOCK_CONTINUE_STEP,
  COMPREHENSIVE_BLOCK_BY_KEY,
  COMPREHENSIVE_BLOCK_STATUS_LABELS,
  COMPREHENSIVE_DEPTH_LABELS,
  CONFIDENCE_LABELS,
  EVIDENCE_LEVEL_LABELS,
} from "@/lib/comprehensive-research";
import {
  continueComprehensiveBlockAction,
  pauseComprehensiveAction,
  resumeComprehensiveAction,
  startFixtureResearchWorkerAction,
} from "@/actions/comprehensive-research";
import { evidenceExplanation, resolveResearchDisplayStatus } from "@/lib/research-fixture-worker";
import { ActionButton } from "@/components/action-form";
import { AutoRefresh } from "@/components/auto-refresh";
import { CopyButton } from "@/components/copy-button";
import {
  KeyValue,
  PageHeader,
  Progress,
  Section,
  StatCard,
} from "@/components/ui";

export const dynamic = "force-dynamic";

const EVIDENCE_TONES: Record<string, string> = {
  FOUND: "border-lime/25 bg-lime/10 text-lime",
  INFERRED: "border-cyan/25 bg-cyan/10 text-cyan",
  EXPERT: "border-violet/25 bg-violet/10 text-violet",
  UNKNOWN: "border-amber/25 bg-amber/10 text-amber",
};

const BLOCK_TONES: Record<string, string> = {
  pending: "border-line bg-white/5 text-fog-2",
  running: "border-cyan/25 bg-cyan/10 text-cyan",
  completed: "border-lime/25 bg-lime/10 text-lime",
  truncated: "border-amber/25 bg-amber/10 text-amber",
  failed: "border-rose/25 bg-rose/10 text-rose",
};

function EvidenceBadge({ level }: { level: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9px] font-medium ${
        EVIDENCE_TONES[level] ?? "border-line bg-white/5 text-fog-2"
      }`}
      title={EVIDENCE_LEVEL_LABELS[level] ?? level}
    >
      {level}
    </span>
  );
}

function valueText(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "да" : "нет";
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === "object" ? JSON.stringify(item) : String(item)))
      .join("; ");
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function parsePayload(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export default async function ComprehensiveResearchPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const project = await getDefaultProject();
  const research = await prisma.comprehensiveResearch.findFirst({
    where: { id, projectId: project.id },
    include: {
      blocks: { orderBy: { position: "asc" } },
      findings: { orderBy: { createdAt: "asc" } },
      logs: { orderBy: { createdAt: "desc" }, take: 40 },
    },
  });

  if (!research) notFound();

  const completed = research.blocks.filter((block) => block.status === "completed").length;
  const truncated = research.blocks.filter((block) => block.status === "truncated").length;
  const settled = completed + truncated;
  const findingsByBlock = research.findings.reduce<Record<string, number>>((acc, finding) => {
    acc[finding.blockKey] = (acc[finding.blockKey] ?? 0) + 1;
    return acc;
  }, {});
  const totalRemaining = Math.max(0, research.maxResults - research.findings.length);
  const evidenceCounts = research.findings.reduce<Record<string, number>>((acc, finding) => {
    acc[finding.evidenceLevel] = (acc[finding.evidenceLevel] ?? 0) + 1;
    return acc;
  }, {});

  const display = resolveResearchDisplayStatus({
    status: research.status,
    workerState: research.workerState,
    lastHeartbeatAt: research.lastHeartbeatAt,
  });
  const isActive = ["RUNNING", "WAITING_FOR_MANUAL_ACTION", "QUEUED", "STALLED"].includes(display.state);
  const researchId = research.id;

  return (
    <div className="animate-fade-up">
      <AutoRefresh enabled={isActive} />
      <div className="mb-4">
        <Link href="/research" className="text-[11px] text-fog hover:text-lime">
          ← Все исследования
        </Link>
      </div>

      <PageHeader
        eyebrow="Комплексное исследование"
        title={research.productService}
        description={truncate(
          `${research.targetAudience} · ${research.region} · глубина: ${
            COMPREHENSIVE_DEPTH_LABELS[research.depth] ?? research.depth
          }`,
          280,
        )}
        actions={
          <>
            <span className="chip !text-[9px]">{display.label}</span>
            {["RUNNING", "WAITING_FOR_MANUAL_ACTION"].includes(display.state) && (
              <ActionButton
                action={pauseComprehensiveAction}
                fields={{ researchId, expectedStatus: research.status }}
                label="Пауза"
                confirmText="Поставить исследование на паузу?"
              />
            )}
            {["PAUSED", "WAITING_FOR_MANUAL_ACTION"].includes(display.state) && (
              <ActionButton
                action={resumeComprehensiveAction}
                fields={{ researchId, expectedStatus: research.status }}
                label="Продолжить"
                variant="primary"
              />
            )}
            {display.canStartFixtureWorker && (
              <ActionButton
                action={startFixtureResearchWorkerAction}
                fields={{ researchId }}
                label="Запустить демонстрационное исследование"
                variant="primary"
              />
            )}
          </>
        }
      />

      {display.canStartFixtureWorker && (
        <div className="mb-5 rounded-xl border border-amber/25 bg-amber/[0.06] p-4" role="status">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber">
            {display.state}
          </div>
          <p className="mt-1 text-[12px] leading-relaxed text-fog-2">
            {display.label}. Ни один исполнитель не взял первый блок; статус «Выполняется» не
            показывается. Нажмите «Запустить демонстрационное исследование» — детерминированный
            worker обработает все 7 блоков без сети и моделей.
          </p>
          {research.workerError && (
            <p className="mt-1 font-mono text-[10px] text-rose">Последняя ошибка: {research.workerError}</p>
          )}
        </div>
      )}

      {display.state === "RUNNING" && (
        <div className="mb-5 rounded-xl border border-cyan/25 bg-cyan/[0.06] p-4" role="status">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan">RUNNING</div>
          <div className="mt-2 grid gap-2 text-[11px] text-fog-2 sm:grid-cols-2 lg:grid-cols-4">
            <div>Текущий блок: <span className="text-paper">{research.currentBlockKey ?? "—"}</span></div>
            <div>Начало: <span className="text-paper">{formatDateTime(research.workerStartedAt)}</span></div>
            <div>Heartbeat: <span className="text-paper">{formatRelative(research.lastHeartbeatAt)}</span></div>
            <div>Находок: <span className="text-paper">{research.findings.length} / {research.maxResults}</span></div>
          </div>
          <p className="mt-2 text-[11px] text-cyan">Последняя операция: {research.lastOperation ?? "—"}</p>
        </div>
      )}

      {research.dataOrigin === "FIXTURE" && (
        <div className="mb-5 rounded-xl border border-cyan/25 bg-cyan/[0.06] p-4" role="status">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan">DEMO_ONLY</div>
          <p className="mt-1 text-[12px] leading-relaxed text-fog-2">
            Все 7 демонстрационных блоков обработаны. Реальные Wordstat, поисковая выдача и страницы
            конкурентов не запрашивались. Полнота исследования рынка не оценивалась.
          </p>
        </div>
      )}

      {research.status === "waiting_manual" && (
        <div className="mb-5 rounded-xl border border-amber/25 bg-amber/[0.06] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber">
            Нужен человек
          </div>
          <p className="mt-1 text-[12px] leading-relaxed text-fog-2">
            {research.manualInstruction ?? "Выполните действие в браузере и продолжите."}
          </p>
          <div className="mt-3">
            <ActionButton
              action={resumeComprehensiveAction}
              fields={{ researchId, expectedStatus: research.status }}
              label="Я выполнил действие — продолжить"
              variant="primary"
            />
          </div>
        </div>
      )}

      {research.researchCompleteness === "PARTIAL" && (
        <div className="mb-5 rounded-xl border border-amber/25 bg-amber/[0.06] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber">
            researchCompleteness = PARTIAL
          </div>
          <p className="mt-1 text-[12px] leading-relaxed text-fog-2">
            Один или несколько блоков остановлены по лимиту или агент сообщил, что получены не все
            результаты. Найденные данные сохранены, разные findings не объединялись. Продолжите
            нужный блок кнопкой в его карточке — уже сохранённые находки не будут созданы повторно.
          </p>
        </div>
      )}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Блоки"
          value={`${settled} / ${research.blocks.length}`}
          hint={`${completed} готово · ${truncated} truncated`}
        />
        <StatCard
          label="Находки"
          value={`${research.findings.length} / ${research.maxResults}`}
          accent="cyan"
          hint={`Осталось до общего лимита: ${totalRemaining}`}
        />
        <StatCard
          label="Полнота рынка"
          value={research.dataOrigin === "FIXTURE" ? "DEMO_ONLY" : "NOT_EVALUATED"}
          accent="amber"
          hint="реальные источники не вызывались"
        />
        <StatCard label="FOUND" value={evidenceCounts.FOUND ?? 0} accent="lime" />
        <StatCard label="INFERRED" value={evidenceCounts.INFERRED ?? 0} accent="violet" />
        <StatCard label="EXPERT" value={evidenceCounts.EXPERT ?? 0} accent="amber" />
        <StatCard label="UNKNOWN" value={evidenceCounts.UNKNOWN ?? 0} accent="rose" />
      </div>

      <div className="mb-5 panel p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-fog-2">
            Общий safety-limit находок
          </span>
          <span className="font-mono text-[10px] text-lime">
            {research.findings.length} / {research.maxResults}
          </span>
        </div>
        <Progress value={research.findings.length} max={research.maxResults} />
        <p className="mt-2 text-[10px] leading-relaxed text-fog">
          Жёсткий предел по всему исследованию. Если он исчерпан, блок останавливается и получает
          truncated, а исследование — PARTIAL. Отдельные лимиты блоков показаны ниже.
        </p>
      </div>

      <div className="mb-5 panel p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-fog-2">Обязательные блоки</span>
          <span className="font-mono text-[10px] text-lime">
            {Math.round((settled / Math.max(1, research.blocks.length)) * 100)}%
          </span>
        </div>
        <Progress value={settled} max={research.blocks.length} />
        <div className="mt-3 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
          {research.blocks.map((block) => (
            <a
              key={block.id}
              href={`#block-${block.key}`}
              className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-[10px] ${
                BLOCK_TONES[block.status] ?? BLOCK_TONES.pending
              }`}
            >
              <span className="font-mono text-[9px] opacity-70">{block.position}</span>
              <span className="truncate">{block.title}</span>
              <span className="ml-auto shrink-0 font-mono text-[8px] opacity-70">
                {findingsByBlock[block.key] ?? 0}/{block.maxFindings}
              </span>
              <span className="shrink-0 text-[8px] uppercase tracking-wider opacity-70">
                {COMPREHENSIVE_BLOCK_STATUS_LABELS[block.status] ?? block.status}
              </span>
            </a>
          ))}
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          {research.blocks.map((block) => {
            const definition = COMPREHENSIVE_BLOCK_BY_KEY.get(block.key);
            const findings = research.findings.filter((finding) => finding.blockKey === block.key);
            const blockUsed = findings.length;
            const blockRemaining = Math.max(0, block.maxFindings - blockUsed);
            return (
              <section key={block.id} id={`block-${block.key}`} className="panel p-4 sm:p-5">
                <div className="mb-3 flex flex-wrap items-start justify-between gap-2 border-b border-line-soft pb-3">
                  <div>
                    <div className="font-mono text-[9px] uppercase tracking-[0.18em] text-fog/60">
                      Блок {block.position} из 7
                    </div>
                    <h2 className="mt-1 text-sm font-semibold text-paper">{block.title}</h2>
                    <p className="mt-0.5 max-w-2xl text-[10px] leading-relaxed text-fog">
                      {definition?.purpose}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[9px] text-fog/60">
                      <span>
                        находки: {blockUsed} / {block.maxFindings}
                      </span>
                      <span>осталось: {blockRemaining}</span>
                      {block.continuedCount > 0 && <span>продолжений: {block.continuedCount}</span>}
                      {block.partial && block.status !== "truncated" && (
                        <span className="text-amber">частичные данные</span>
                      )}
                    </div>
                  </div>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[9px] ${
                      BLOCK_TONES[block.status] ?? BLOCK_TONES.pending
                    }`}
                  >
                    {COMPREHENSIVE_BLOCK_STATUS_LABELS[block.status] ?? block.status}
                  </span>
                </div>

                <div className="mb-3">
                  <Progress value={blockUsed} max={block.maxFindings} />
                </div>

                {block.summary && (
                  <p className="mb-3 rounded-lg border border-line-soft bg-ink/30 p-3 text-[11px] leading-relaxed text-fog-2">
                    {block.summary}
                  </p>
                )}

                {block.status === "truncated" && (
                  <div className="mb-3 rounded-lg border border-amber/25 bg-amber/[0.06] p-3">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-amber">
                      truncated · получены не все результаты
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-fog-2">
                      {block.limitReached
                        ? `Достигнут лимит блока или общий safety-limit: сохранено ${blockUsed} находок, максимум блока — ${block.maxFindings}. Лишние находки не объединялись и не записаны.`
                        : "Агент сообщил, что получены не все результаты этого блока. Сохранённые находки остаются в исследовании."}
                    </p>
                    <p className="mt-1 text-[10px] leading-relaxed text-fog">
                      Продолжение увеличит лимит блока на {BLOCK_CONTINUE_STEP}. Уже сохранённые
                      findings не будут созданы повторно — агент должен прислать только новые.
                    </p>
                    <div className="mt-2">
                      <ActionButton
                        action={continueComprehensiveBlockAction}
                        fields={{ researchId, blockKey: block.key }}
                        label="Продолжить исследование этого блока"
                        confirmText={`Продолжить блок «${block.title}»? Лимит будет увеличен на ${BLOCK_CONTINUE_STEP}.`}
                        variant="primary"
                      />
                    </div>
                  </div>
                )}

                {findings.length === 0 ? (
                  <p className="text-[11px] text-fog">
                    {block.status === "completed"
                      ? "Блок завершён без отдельных находок."
                      : block.status === "truncated"
                        ? "Блок остановлен без сохранённых находок: либо лимит уже исчерпан, либо данные не получены."
                        : "Ожидает сбора. Агент получит этот блок после предыдущих."}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {findings.map((finding) => {
                      const payload = parsePayload(finding.payload);
                      const orderedKeys = [
                        ...(definition?.fields.map((field) => field.key) ?? []),
                        ...Object.keys(payload),
                      ].filter((key, index, array) => array.indexOf(key) === index && key in payload);
                      const labelByKey = new Map(
                        definition?.fields.map((field) => [field.key, field.label]) ?? [],
                      );

                      return (
                        <div
                          key={finding.id}
                          className="rounded-lg border border-line-soft bg-ink/30 p-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="text-[12px] font-medium text-paper">{finding.title}</div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <EvidenceBadge level={finding.evidenceLevel} />
                              {finding.dataOrigin === "FIXTURE" && (
                                <span className="rounded-full border border-cyan/25 bg-cyan/10 px-2 py-0.5 font-mono text-[9px] text-cyan">DEMO</span>
                              )}
                            </div>
                          </div>
                          <p className="mt-1 text-[11px] font-medium text-fog-2">
                            Основание: {evidenceExplanation(finding.evidenceLevel, finding.dataOrigin).short}
                          </p>
                          {finding.summary && (
                            <p className="mt-1 text-[11px] leading-relaxed text-fog-2">
                              {finding.summary}
                            </p>
                          )}
                          {finding.usefulFor && (
                            <p className="mt-2 rounded-lg border border-lime/20 bg-lime/[0.05] p-2 text-[11px] leading-relaxed text-lime">
                              Как использовать: {finding.usefulFor}
                            </p>
                          )}
                          <details className="mt-2">
                            <summary className="min-h-8 cursor-pointer py-1 text-[10px] text-fog">Экспертные подробности</summary>
                            <p className="mt-2 text-[10px] leading-relaxed text-fog-2">
                              Подробное объяснение: {evidenceExplanation(finding.evidenceLevel, finding.dataOrigin).detail}
                            </p>
                            <div className="mt-1 font-mono text-[9px] text-fog/60">
                              Evidence Status: {finding.evidenceLevel} · Data Origin: {finding.dataOrigin}
                            </div>
                            {orderedKeys.length > 0 && (
                              <div className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                                {orderedKeys.map((key) => (
                                  <div key={key} className="text-[10px] leading-relaxed">
                                    <span className="text-fog/60">{labelByKey.get(key) ?? key}: </span>
                                    <span className="text-fog-2">{valueText(payload[key])}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                            {finding.confidence && (
                              <div className="mt-1 font-mono text-[9px] text-fog/60">
                                confidence: {CONFIDENCE_LABELS[finding.confidence] ?? finding.confidence}
                              </div>
                            )}
                            {finding.sourceUrl && (
                              <div className="mt-1 truncate font-mono text-[9px] text-cyan/70">
                                {finding.sourceUrl}
                              </div>
                            )}
                          </details>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>

        <div className="space-y-5">
          <Section title="Входные данные" description="Что задал оператор">
            <KeyValue label="Продукт">{research.productService}</KeyValue>
            <KeyValue label="Аудитория">{truncate(research.targetAudience, 220)}</KeyValue>
            <KeyValue label="Регион">{research.region}</KeyValue>
            <KeyValue label="Глубина">
              {COMPREHENSIVE_DEPTH_LABELS[research.depth] ?? research.depth}
            </KeyValue>
            <KeyValue label="Общий safety-limit">
              {research.findings.length} / {research.maxResults}
            </KeyValue>
            <KeyValue label="Осталось всего">{totalRemaining}</KeyValue>
            <KeyValue label="Обработка обязательных блоков">
              {settled} из {research.blocks.length}, {settled === research.blocks.length ? "завершена" : "в работе"}
            </KeyValue>
            <KeyValue label="Полнота исследования рынка">
              не оценивалась · {research.dataOrigin === "FIXTURE" ? "DEMO_ONLY" : "NOT_EVALUATED"} · реальные источники не запрашивались
            </KeyValue>
            <KeyValue label="Создано">{formatDateTime(research.createdAt)}</KeyValue>
            <KeyValue label="Завершено">{formatDateTime(research.completedAt)}</KeyValue>
          </Section>

          <Section title="Лимиты блоков" description="Использовано / настроено">
            {research.blocks.map((block) => (
              <KeyValue key={block.id} label={`${block.position}. ${block.title}`}>
                <span
                  className={
                    block.status === "truncated"
                      ? "text-amber"
                      : block.status === "completed"
                        ? "text-lime"
                        : undefined
                  }
                >
                  {findingsByBlock[block.key] ?? 0} / {block.maxFindings}
                  {block.limitReached ? " · лимит" : ""}
                </span>
              </KeyValue>
            ))}
            <KeyValue label="Всего">
              {research.findings.length} / {research.maxResults}
            </KeyValue>
          </Section>

          <Section title="Исходные запросы" description="Seed-фразы">
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-ink/40 p-2.5 text-[10px] leading-relaxed text-fog-2">
              {research.seedQueries || "Не заданы: агент возьмёт из контекста."}
            </pre>
          </Section>

          <Section title="Конкуренты" description="Известные на старте">
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-ink/40 p-2.5 text-[10px] leading-relaxed text-fog-2">
              {research.competitors || "Не заданы: агент найдёт по выдаче."}
            </pre>
          </Section>

          <details className="rounded-xl border border-line bg-ink/20 p-3">
            <summary className="min-h-10 cursor-pointer py-2 text-[11px] font-semibold uppercase tracking-wider text-fog">
              Экспертные подробности: CLI и промпт агенту
            </summary>
            <Section title="Запуск агентом" description="CLI и API">
            <p className="text-[10px] leading-relaxed text-fog">
              Агент берёт блоки по одному. CLI читает токен из `.env`; блок нельзя завершить вне
              очереди.
            </p>
            <div className="mt-2 rounded-lg border border-line bg-ink/60 p-2.5">
              <div className="mb-1 flex items-center justify-between">
                <span className="font-mono text-[9px] uppercase tracking-wider text-fog/50">
                  research id
                </span>
                <CopyButton value={researchId} label="ID" />
              </div>
              <div className="break-all font-mono text-[10px] text-cyan">{researchId}</div>
            </div>
            <div className="mt-2 rounded-lg border border-line bg-ink/60 p-2.5">
              <div className="mb-1 flex items-center justify-between">
                <span className="font-mono text-[9px] uppercase tracking-wider text-fog/50">
                  следующий блок
                </span>
                <CopyButton value={`node scripts/research-api.mjs next ${researchId}`} />
              </div>
              <pre className="overflow-x-auto text-[9px] leading-relaxed text-fog-2">
{`node scripts/research-api.mjs state ${researchId}
node scripts/research-api.mjs next ${researchId}`}
              </pre>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-fog">
              Промпт агенту: «Пройди комплексное исследование <span className="font-mono">{researchId}</span>.
              Все 7 блоков обязательны. Для каждого вывода укажи FOUND, INFERRED, EXPERT или
              UNKNOWN и источник. Не объединяй разные находки ради лимита: если блок достиг
              лимита, пришли находки как есть — система сохранит поместившееся и поставит
              truncated / PARTIAL. При входе или CAPTCHA вызови manual и остановись».
            </p>
            </Section>
          </details>

          <Section title="Журнал" description="Последние события">
            <div className="space-y-2">
              {research.logs.map((log) => (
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
                </div>
              ))}
              {research.logs.length === 0 && <p className="text-[11px] text-fog">Событий нет.</p>}
            </div>
          </Section>
        </div>
      </div>

      {research.status === "completed" && (
        <div
          className={`mt-5 rounded-xl border p-4 text-[11px] leading-relaxed ${
            research.researchCompleteness === "PARTIAL"
              ? "border-amber/25 bg-amber/[0.06] text-amber"
              : "border-lime/25 bg-lime/[0.06] text-lime"
          }`}
        >
          {research.researchCompleteness === "PARTIAL"
            ? "Все блоки обработаны, но исследование частичное: один или несколько блоков остановлены по лимиту. Сохранённые данные не потеряны, разные findings не объединялись. Продолжите нужные блоки, чтобы добрать результаты."
            : "Все 7 обязательных блоков завершены. Проверьте метки FOUND / INFERRED / EXPERT / UNKNOWN перед использованием выводов в стратегии и брифах."}
        </div>
      )}
    </div>
  );
}
