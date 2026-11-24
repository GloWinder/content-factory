"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useActionState } from "react";
import { selectResearchRecommendationAction } from "@/actions/research-decision";
import { getStoredUiMode, UI_MODE_STORAGE_KEY, type UiMode } from "@/lib/ui-mode";
import { researchHumanLabel } from "@/lib/research-decision";

export type ResearchFindingView = {
  id: string;
  title: string;
  evidenceLevel: string;
  dataOrigin: string;
  usefulFor: string | null;
  sourceFindingIds: string[];
};

export type ResearchBlockView = {
  key: string;
  title: string;
  position: number;
  status: string;
  count: number;
  needsCheck: number;
  keyPoints: ResearchFindingView[];
  findings: ResearchFindingView[];
};

export type ResearchRecommendationView = {
  id: string;
  title: string;
  audience: string;
  pain: string;
  need: string;
  reason: string;
  gap: string;
  basisFindingIds: string[];
  format: string;
  channel: string;
  confidence: string;
  unknowns: string[];
  evidenceStatus: string;
};

export type ResearchSummaryView = {
  queries: ResearchFindingView[];
  pains: ResearchFindingView[];
  needs: ResearchFindingView[];
  competitorApproaches: ResearchFindingView[];
  gaps: ResearchFindingView[];
};

export type ResearchResultsProps = {
  researchId: string;
  productService: string;
  targetAudience: string;
  region: string;
  channel: string | null;
  contentGoal: string | null;
  status: string;
  displayState: string;
  dataOrigin: string;
  marketCompleteness: string;
  completedBlocks: number;
  totalBlocks: number;
  findingsCount: number;
  maxResults: number;
  manualInstruction: string | null;
  worker: { currentBlockKey: string | null; workerStartedAt: string | null; lastHeartbeatAt: string | null; lastOperation: string | null; workerError: string | null };
  summary: ResearchSummaryView;
  recommendations: ResearchRecommendationView[];
  blocks: ResearchBlockView[];
  importantFindingIds: string[];
  logs: Array<{ id: string; level: string; message: string; createdAt: string }>;
  technical: { blockLimits: Record<string, number>; hasTruncated: boolean; cliState: string; cliNext: string; agentPrompt: string };
  hasSelectedTopic: boolean;
};

const FILTERS = [
  { id: "ALL", label: "Все", evidence: null },
  { id: "FOUND", label: "Подтверждено", evidence: "FOUND" },
  { id: "INFERRED", label: "Аналитические выводы", evidence: "INFERRED" },
  { id: "EXPERT", label: "Экспертные гипотезы", evidence: "EXPERT" },
  { id: "UNKNOWN", label: "Нужно проверить", evidence: "UNKNOWN" },
] as const;

function formatDate(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("ru-RU");
}

function Basis({ item, findings }: { item: ResearchFindingView; findings: ResearchFindingView[] }) {
  const related = findings.filter((finding) => item.sourceFindingIds.includes(finding.id));
  return (
    <details className="mt-2">
      <summary className="min-h-9 cursor-pointer py-1 text-[11px] text-cyan">Почему такой вывод?</summary>
      <div className="mt-2 space-y-2">
        {related.length === 0 && <p className="text-[11px] text-fog">Основание сохранено в технических подробностях.</p>}
        {related.map((finding) => (
          <div key={finding.id} className="rounded-lg border border-line-soft bg-ink/30 p-2 text-[11px] text-fog-2">
            <div className="font-medium text-paper">{finding.title}</div>
            <div className="mt-1 text-fog">
              {researchHumanLabel(finding.evidenceLevel)} · {finding.dataOrigin === "FIXTURE" ? "демонстрационные данные" : finding.dataOrigin}
            </div>
            {finding.usefulFor && <div className="mt-1 text-lime">Как использовать: {finding.usefulFor}</div>}
          </div>
        ))}
      </div>
    </details>
  );
}

function SelectTopicButton({ researchId, recommendationId }: { researchId: string; recommendationId: string }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(selectResearchRecommendationAction, null);
  useEffect(() => {
    if (state?.ok) router.push("/content/workspace?flow=factory");
  }, [state, router]);
  return (
    <form action={formAction}>
      <input type="hidden" name="researchId" value={researchId} />
      <input type="hidden" name="recommendationId" value={recommendationId} />
      <button className="btn btn-primary min-h-11" type="submit" disabled={pending}>
        {pending ? "Выбираем…" : "Выбрать тему"}
      </button>
      {state && !state.ok && <span className="mt-1 block text-[11px] text-rose">{state.message}</span>}
    </form>
  );
}

function SummarySection({ title, items, findings }: { title: string; items: ResearchFindingView[]; findings: ResearchFindingView[] }) {
  if (items.length === 0) return null;
  return (
    <section className="rounded-xl border border-line-soft bg-ink/20 p-4">
      <h3 className="text-sm font-semibold text-paper">{title}</h3>
      <ul className="mt-2 space-y-2">
        {items.map((item) => (
          <li key={item.id} className="rounded-lg border border-line-soft bg-ink/30 p-3">
            <div className="text-[12px] font-medium text-paper">{item.title}</div>
            <div className="mt-1 text-[10px] text-fog">
              {researchHumanLabel(item.evidenceLevel)} · {item.dataOrigin === "FIXTURE" ? "демонстрационные данные" : item.dataOrigin}
            </div>
            <Basis item={item} findings={findings} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ResearchResultsExperience(props: ResearchResultsProps) {
  const mode = useSyncExternalStore(
    (onStoreChange) => {
      window.addEventListener("core-content-ui-mode-change", onStoreChange);
      return () => window.removeEventListener("core-content-ui-mode-change", onStoreChange);
    },
    () => getStoredUiMode(window.localStorage.getItem(UI_MODE_STORAGE_KEY)),
    () => "SIMPLE" as UiMode,
  );
  const [filter, setFilter] = useState<string>("ALL");
  const [importantOnly, setImportantOnly] = useState(false);
  const allFindings = useMemo(() => props.blocks.flatMap((block) => block.findings), [props.blocks]);

  const filtered = (findings: ResearchFindingView[]) => findings.filter((finding) => {
    const byEvidence = filter === "ALL" || finding.evidenceLevel === filter;
    const byImportant = !importantOnly || props.importantFindingIds.includes(finding.id);
    return byEvidence && byImportant;
  });

  const primaryLabel = props.hasSelectedTopic
    ? "Подготовить варианты заголовков и статей"
    : props.recommendations.length > 0
      ? "Выбрать тему и подготовить заголовки"
      : "Перейти к выбору темы";

  const isSimple = mode === "SIMPLE";

  return (
    <div className="animate-fade-up space-y-6">
      <header className="rounded-xl border border-line bg-ink/20 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="label">Комплексное исследование</p>
            <h1 className="mt-2 text-2xl font-semibold text-paper">Исследование завершено</h1>
            <dl className="mt-4 grid gap-2 text-sm text-fog-2 sm:grid-cols-2 lg:grid-cols-4">
              <div><dt className="text-[11px] uppercase tracking-wider text-fog/60">Тема</dt><dd className="mt-1 text-paper">{props.productService}</dd></div>
              <div><dt className="text-[11px] uppercase tracking-wider text-fog/60">Аудитория</dt><dd className="mt-1 text-paper">{props.targetAudience}</dd></div>
              <div><dt className="text-[11px] uppercase tracking-wider text-fog/60">Регион</dt><dd className="mt-1 text-paper">{props.region}</dd></div>
              {props.channel && <div><dt className="text-[11px] uppercase tracking-wider text-fog/60">Канал</dt><dd className="mt-1 text-paper">{props.channel}</dd></div>}
              {props.contentGoal && <div><dt className="text-[11px] uppercase tracking-wider text-fog/60">Цель</dt><dd className="mt-1 text-paper">{props.contentGoal}</dd></div>}
            </dl>
          </div>
          <div className="rounded-xl border border-lime/25 bg-lime/[0.06] px-4 py-3 text-sm text-lime">
            Все {props.totalBlocks} блоков обработаны
          </div>
        </div>
        {props.dataOrigin === "FIXTURE" && (
          <p className="mt-4 rounded-lg border border-cyan/25 bg-cyan/[0.06] p-3 text-sm text-cyan">
            Демонстрационные данные. Реальные Wordstat, поисковая выдача и страницы конкурентов не запрашивались.
          </p>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Link className="btn btn-primary min-h-12 px-6" href="/content/workspace?flow=factory">{primaryLabel}</Link>
          <Link className="btn min-h-11" href="/content/workspace?flow=ideas">Предложить свою тему</Link>
        </div>
      </header>

      {props.status === "waiting_manual" && props.manualInstruction && (
        <div className="rounded-xl border border-amber/30 bg-amber/[0.06] p-5" role="status">
          <h2 className="text-lg font-semibold text-amber">Требуется действие</h2>
          <p className="mt-2 text-sm text-fog-2">{props.manualInstruction}</p>
          <p className="mt-1 text-xs text-fog">Продолжите исследование, чтобы worker вернулся к незавершённому блоку.</p>
        </div>
      )}

      {["running", "queued", "stalled"].includes(props.displayState.toLowerCase()) && (
        <div className="rounded-xl border border-cyan/25 bg-cyan/[0.06] p-5" role="status">
          <h2 className="text-lg font-semibold text-cyan">Исследование выполняется</h2>
          <p className="mt-2 text-sm text-fog-2">
            Текущий этап: {props.worker.currentBlockKey ?? "подготовка"} · {props.completedBlocks} из {props.totalBlocks} блоков завершено.
          </p>
          <p className="mt-1 text-xs text-fog">Последняя операция: {props.worker.lastOperation ?? "—"} · heartbeat: {formatDate(props.worker.lastHeartbeatAt)}</p>
          <p className="mt-2 text-xs text-fog">Поставьте работу на паузу на странице исследования, если нужно остановить worker.</p>
        </div>
      )}

      <section aria-labelledby="minute-heading">
        <h2 id="minute-heading" className="text-xl font-semibold text-paper">Главное за минуту</h2>
        <p className="mt-1 text-sm text-fog">Краткое резюме собрано из находок исследования; каждую формулировку можно проверить.</p>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <SummarySection title="Что ищет аудитория" items={props.summary.queries} findings={allFindings} />
          <SummarySection title="Основные проблемы" items={props.summary.pains} findings={allFindings} />
          <SummarySection title="Что хочет получить аудитория" items={props.summary.needs} findings={allFindings} />
          <SummarySection title="Что делают конкуренты" items={props.summary.competitorApproaches} findings={allFindings} />
          <SummarySection title="Чего не хватает" items={props.summary.gaps} findings={allFindings} />
        </div>
      </section>

      <section aria-labelledby="topics-heading">
        <h2 id="topics-heading" className="text-xl font-semibold text-paper">Рекомендуемые темы</h2>
        <p className="mt-1 text-sm text-fog">Темы выбраны на основе болей, потребностей и пробелов из этого исследования.</p>
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {props.recommendations.map((topic) => (
            <article key={topic.id} className="rounded-xl border border-line bg-ink/20 p-4">
              <h3 className="text-base font-semibold text-paper">{topic.title}</h3>
              <dl className="mt-3 space-y-2 text-[12px] text-fog-2">
                <div><dt className="text-fog/60">Для кого</dt><dd className="text-paper">{topic.audience}</dd></div>
                <div><dt className="text-fog/60">Боль</dt><dd>{topic.pain}</dd></div>
                <div><dt className="text-fog/60">Потребность</dt><dd>{topic.need}</dd></div>
                <div><dt className="text-fog/60">Content Gap</dt><dd>{topic.gap}</dd></div>
                <div><dt className="text-fog/60">Формат</dt><dd>{topic.format} · {topic.channel}</dd></div>
                <div><dt className="text-fog/60">Confidence</dt><dd>{topic.confidence} · {researchHumanLabel(topic.evidenceStatus)}</dd></div>
              </dl>
              <details className="mt-3">
                <summary className="min-h-9 cursor-pointer py-1 text-[11px] text-cyan">Почему рекомендована</summary>
                <p className="mt-2 text-[12px] leading-relaxed text-fog-2">{topic.reason}</p>
                <p className="mt-1 text-[11px] text-amber">Неизвестное: {topic.unknowns.join("; ")}</p>
              </details>
              <details className="mt-1">
                <summary className="min-h-9 cursor-pointer py-1 text-[11px] text-cyan">Посмотреть основания</summary>
                <div className="mt-2 space-y-1 text-[11px] text-fog-2">
                  {topic.basisFindingIds.map((id) => {
                    const finding = allFindings.find((item) => item.id === id);
                    return finding ? <div key={id}>{finding.title} · {researchHumanLabel(finding.evidenceLevel)}</div> : null;
                  })}
                </div>
              </details>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <SelectTopicButton researchId={props.researchId} recommendationId={topic.id} />
                <Link className="btn min-h-11" href="/content/workspace?flow=factory">Изменить</Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="blocks-heading">
        <h2 id="blocks-heading" className="text-xl font-semibold text-paper">Обоснование по блокам</h2>
        <p className="mt-1 text-sm text-fog">Семь обязательных блоков свернуты. Раскройте нужный, чтобы увидеть находки.</p>
        {!isSimple && (
          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Фильтр находок">
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={filter === item.id}
                onClick={() => setFilter(item.id)}
                className={`btn min-h-10 ${filter === item.id ? "btn-primary" : ""}`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={importantOnly}
              onClick={() => setImportantOnly(!importantOnly)}
              className={`btn min-h-10 ${importantOnly ? "btn-primary" : ""}`}
            >
              Показать только важное
            </button>
          </div>
        )}
        <div className="mt-4 space-y-3">
          {props.blocks.map((block) => {
            const shown = filtered(block.findings);
            return (
              <details key={block.key} className="rounded-xl border border-line bg-ink/20 p-4">
                <summary className="min-h-11 cursor-pointer py-2">
                  <span className="font-medium text-paper">{block.position}. {block.title}</span>
                  <span className="ml-2 text-xs text-fog">{block.count} находок · {block.needsCheck} требуют проверки · {block.status === "completed" ? "готово" : block.status}</span>
                </summary>
                <div className="mt-3 text-[12px] text-fog-2">
                  {block.keyPoints.length > 0 ? block.keyPoints.slice(0, 3).map((point) => (
                    <p key={point.id} className="mt-1">• {point.title} — {researchHumanLabel(point.evidenceLevel)}</p>
                  )) : <p className="text-fog">Ключевых пунктов пока нет.</p>}
                </div>
                <details className="mt-3">
                  <summary className="min-h-10 cursor-pointer py-2 text-[11px] text-cyan">Показать все находки блока</summary>
                  <div className="mt-3 space-y-2">
                    {shown.length === 0 && <p className="text-[12px] text-fog">Нет находок по выбранному фильтру.</p>}
                    {shown.map((finding) => (
                      <div key={finding.id} className="rounded-lg border border-line-soft bg-ink/30 p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-paper">{finding.title}</span>
                          <span className="chip">{researchHumanLabel(finding.evidenceLevel)}</span>
                          {finding.dataOrigin === "FIXTURE" && <span className="chip">DEMO</span>}
                        </div>
                        <p className="mt-1 text-[11px] text-fog">{researchHumanLabel(finding.evidenceLevel)} · {finding.dataOrigin === "FIXTURE" ? "демонстрационные данные" : finding.dataOrigin}</p>
                        {finding.usefulFor && <p className="mt-1 text-[11px] text-lime">Как использовать: {finding.usefulFor}</p>}
                        {!isSimple && <p className="mt-1 font-mono text-[9px] text-fog/60">id={finding.id}</p>}
                      </div>
                    ))}
                  </div>
                </details>
              </details>
            );
          })}
        </div>
      </section>

      <details className="rounded-xl border border-line bg-ink/20 p-5">
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-paper">Методика и технические подробности</summary>
        <div className="mt-4 space-y-4 text-[12px] text-fog-2">
          <div>
            <h3 className="font-semibold text-paper">Обработка обязательных блоков</h3>
            <p className="mt-1">{props.completedBlocks} из {props.totalBlocks}, завершена. Safety-limit: {props.findingsCount} / {props.maxResults}.</p>
            <p className="mt-1">Лимиты блоков: {Object.entries(props.technical.blockLimits).map(([key, value]) => `${key}=${value}`).join(", ")}.</p>
            <p className="mt-1">Есть усечённые блоки: {props.technical.hasTruncated ? "да" : "нет"} · researchCompleteness={props.marketCompleteness === "DEMO_ONLY" ? "DEMO_ONLY" : "NOT_EVALUATED"}.</p>
          </div>
          <div>
            <h3 className="font-semibold text-paper">Worker</h3>
            <p className="mt-1">Состояние: {props.displayState} · текущий блок: {props.worker.currentBlockKey ?? "—"} · начало: {formatDate(props.worker.workerStartedAt)} · heartbeat: {formatDate(props.worker.lastHeartbeatAt)}.</p>
            {props.worker.workerError && <p className="mt-1 text-rose">Ошибка: {props.worker.workerError}</p>}
          </div>
          <div>
            <h3 className="font-semibold text-paper">CLI и промпт агенту</h3>
            <pre className="mt-2 overflow-x-auto rounded-lg border border-line bg-ink/60 p-3 font-mono text-[10px] text-fog-2">{props.technical.cliState}</pre>
            <pre className="mt-2 overflow-x-auto rounded-lg border border-line bg-ink/60 p-3 font-mono text-[10px] text-fog-2">{props.technical.cliNext}</pre>
            <p className="mt-2">{props.technical.agentPrompt}</p>
          </div>
          <div>
            <h3 className="font-semibold text-paper">Журнал</h3>
            <ul className="mt-2 space-y-1">
              {props.logs.map((log) => <li key={log.id} className="text-[11px]">{formatDate(log.createdAt)} · {log.level} · {log.message}</li>)}
            </ul>
          </div>
        </div>
      </details>
    </div>
  );
}
