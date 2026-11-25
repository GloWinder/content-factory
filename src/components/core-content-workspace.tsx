"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, useSyncExternalStore } from "react";
import { createNicheManualAction, findNichesByKeywordsAction, selectNicheAction } from "@/actions/niches";
import { approveResearchAction } from "@/actions/research";
import { createArticleFromTopicAction, createBriefAction, requestTopicResearchAction, transitionTopicAction } from "@/actions/topics";
import { generateTitleVariantsAction, selectTitleVariantAction } from "@/actions/title-variants";
import { approveBriefAction } from "@/actions/briefs";
import {
  mapNicheProvenance,
  resolveWorkspaceNextStep,
  type WorkspaceUxSnapshot,
} from "@/lib/core-content-ux";
import { ActionButton, ActionForm } from "@/components/action-form";
import { getStoredUiMode, UI_MODE_STORAGE_KEY, type UiMode } from "@/lib/ui-mode";
import { setActiveProjectAction } from "@/actions/project";
import {
  addFactoryUserTopicAction,
  compareFactoryVariantsAction,
  confirmFactoryAudienceEvidenceAction,
  createFactoryConceptsAction,
  createFactoryTitlesAction,
  createFactoryVariantsAction,
  materializeFactoryTopicAction,
  rejectFactoryVariantAction,
  reviewFactoryVariantAction,
  runFactoryCompetitorAnalysisAction,
  applyFactoryResearchToOpportunitiesAction,
  selectFactoryConceptAction,
  selectFactoryPrimaryVariantAction,
  selectFactoryTitleAction,
  startFactoryResearchAction,
  startSmartFactoryAction,
  updateFactoryOpportunityAction,
} from "@/actions/smart-content-factory";

type Mode = UiMode;

export type WorkspaceData = {
  snapshot: WorkspaceUxSnapshot;
  niches: Array<{ id: string; name: string; description: string | null; audience: string | null; source: string; status: string; explanation: string | null; demandEvidence: string | null; freshnessEvidence: string | null; selectedAt: Date | null; testRunId: string | null }>;
  topics: Array<{ id: string; title: string; angle: string | null; segment: string | null; complexity: number; status: string; direction: { id: string; name: string; status: string } | null; pain: { title: string } | null; need: { title: string } | null; product: { name: string } | null; testRunId: string | null; articles: Array<{ id: string }> }>;
  research: Array<{ id: string; name: string; topicId: string | null; status: string; approvedAt: Date | null; readiness: { ready: boolean; blockingReasons: string[]; checks: Array<{ label: string; ok: boolean }> } }>;
  titleVariants: Array<{ id: string; topicId: string; title: string; rationale: string | null; status: string; score: number | null }>;
  briefs: Array<{ id: string; topicId: string; title: string | null; outline: string | null; expectedResult: string | null; approvedAt: Date | null; ready: boolean }>;
  articles: Array<{ id: string; topicId: string; title: string; status: string; finalApproved: boolean; markdown: string; criticPassed: boolean; blockingReason?: string; updatedAt: Date; testRunId: string | null }>;
  projectName: string;
  projectId: string;
  projects: Array<{ id: string; name: string }>;
  factoryRuns: Array<{
    id: string;
    channel: string;
    primaryGoal: string;
    generationMode: string;
    targetAudienceOverride: string | null;
    additionalInstructions: string | null;
    opportunities: Array<{
      topicId: string;
      title: string;
      category: string;
      demandStatus: string;
      frequency: number | null;
      confidence: string;
      explanation: string;
      provenance: string;
      unknowns: string[];
      audience?: string | null;
      pain?: string | null;
      need?: string | null;
    }>;
    concepts: Array<{
      id: string;
      title: string;
      angle: string;
      format: string;
      opening: string;
      structure: string[];
      retentionStrategy: string;
      readerPromise: string;
      competitorDifference: string;
      contentGapCovered: string;
      targetCharacters: number | null;
      cta: string;
      provenance: string;
      selected: boolean;
    }>;
    selectedConceptIds: string[];
    selectedTopicId: string | null;
    researchId: string | null;
    status: string;
    variants: Array<{
      id: string; topicId: string; topicTitle: string; status: string;
      briefId: string | null; briefApprovedAt: Date | null; articleId: string | null;
      articleMarkdown: string; actualCharacters: number;
      concept: { id: string; title: string; angle: string; format: string; opening: string; structure: string[]; retentionStrategy: string; readerPromise: string; competitorDifference: string; contentGapCovered: string; targetCharacters: number | null; cta: string; provenance: string };
      titleSnapshot: { id: string; text: string; titleType: string; honesty: string } | null;
      review: { blocking?: boolean; checks?: Array<{ key: string; status: string; detail: string }>; length?: { status: string; targetCharacters: number | null; actualCharacters: number } } | null;
      cost: { status: string; estimatedCost: number | null };
      modelGeneration: {
        stage?: string; status?: string; promptId?: string; promptVersion?: string;
        requestedModel?: string | null; actualModel?: string | null; costStatus?: string;
        usage?: Record<string, number | null>; error?: string | null;
      };
      isPrimary: boolean; rejected: boolean; rejectionReason: string | null;
    }>;
    titles: Array<{ id: string; text: string; titleType: string; honesty: string; evidenceSupport: string; clickbaitRisk: string; unsupportedPromiseRisk: string; explanation: string; appeal: string }>;
    selectedTitle: { id: string; text: string; titleType: string } | null;
    selectedOpportunity: { topicId: string; title: string; provenance: string; demandStatus: string; audience: string; pain: string; need: string } | null;
    comparison: Array<{ id: string; title: string; recommendation: string; strengths: string[] }>;
    cost: { status: string; estimatedCalls: number; estimatedCost: number | null; actualCostStatus: string };
    competitorMap: { observations?: Array<{ title: string; url?: string | null; headings?: string[]; visibleViews?: number | null; provenance?: string }>; inferences?: Array<{ probableFactors: string[]; probableAudience?: string; probablePain?: string; probableNeed?: string; strengths?: string[]; weaknesses?: string[]; unansweredQuestions?: string[] }>; opportunities?: string[]; contentGaps?: string[]; improvementOpportunities?: string[]; originalityRisks?: string[]; limitations?: string[] };
    createdAt: Date;
  }>;
  demo: boolean;
  modelBacked: {
    decision: string;
    blockers: string[];
    notes: string[];
    writerModelName: string | null;
    writerProviderModelId: string | null;
    reviewerModelName: string | null;
    reviewerRequired: boolean;
    routingSource: string | null;
    waitingFor: string | null;
    estimatedInputTokens: number;
    maxOutputTokens: number | null;
    requestedOutputTokens: number;
    maxProviderCalls: number;
    maxRetries: number;
    concurrency: number;
    timeoutSeconds: number;
    budgetConfigured: boolean;
    budgetStatus: string;
    remainingAllowance: Array<{ limitType: string | null; limit: number; projected: number | null; status: string }>;
    pricingStatus: string;
    credentialConfigured: boolean;
  };
};

const MODE_LABELS: Record<Mode, string> = { SIMPLE: "Простой", MANAGED: "Управляемый", EXPERT: "Экспертный" };

export function CoreContentWorkspace({ data }: { data: WorkspaceData }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [whyId, setWhyId] = useState<string | null>(null);
  const [showMoreTitles, setShowMoreTitles] = useState(false);
  const mode = useSyncExternalStore(
    (onStoreChange) => {
      window.addEventListener("core-content-ui-mode-change", onStoreChange);
      return () => window.removeEventListener("core-content-ui-mode-change", onStoreChange);
    },
    () => getStoredUiMode(window.localStorage.getItem(UI_MODE_STORAGE_KEY)),
    () => "SIMPLE",
  );

  const presentation = useMemo(() => resolveWorkspaceNextStep(data.snapshot), [data.snapshot]);
  const state = searchParams.get("flow") ?? "home";
  const selectedTopicId = searchParams.get("topic") ?? "";
  const selectedTopic = data.topics.find((topic) => topic.id === selectedTopicId) ?? data.topics.find((topic) => topic.status !== "archived");
  const selectedResearch = data.research.find((item) => item.topicId === selectedTopic?.id);
  const titles = data.titleVariants.filter((item) => item.topicId === selectedTopic?.id && !["REJECTED", "ARCHIVED"].includes(item.status));
  const selectedTitle = titles.find((item) => item.status === "SELECTED");
  const brief = data.briefs.find((item) => item.topicId === selectedTopic?.id);
  const article = data.articles.find((item) => item.topicId === selectedTopic?.id);
  const activeNiche = data.niches.find((item) => item.selectedAt) ?? data.niches[0];
  const back = () => router.push(pathname);
  const move = (next: string, topicId?: string) => {
    const params = new URLSearchParams();
    if (next !== "home") params.set("flow", next);
    if (topicId) params.set("topic", topicId);
    router.push(params.size ? `${pathname}?${params.toString()}` : pathname);
  };
  const setModePreference = (next: Mode) => {
    window.localStorage.setItem(UI_MODE_STORAGE_KEY, next);
    window.dispatchEvent(new Event("core-content-ui-mode-change"));
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:py-10">
      {data.demo && (
        <div role="status" className="mb-6 rounded-xl border border-amber/35 bg-amber/10 px-4 py-3 text-sm text-amber">
          <strong>Демонстрационный режим.</strong> Используются тестовые данные. Реальные Wordstat, поиск и модели не вызывались.
        </div>
      )}

      <header className="mb-7 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-fog">{data.projectName} · С контролем</p>
          <p className="mt-1 text-xs text-fog/75">Система готовит следующий результат, а вы принимаете важные решения.</p>
          <form action={setActiveProjectAction} className="mt-3 flex flex-wrap items-center gap-2">
            <label htmlFor="factory-project" className="text-xs text-fog">Проект</label>
            <select id="factory-project" name="projectId" defaultValue={data.projectId} className="field min-h-10 w-auto" aria-label="Выбрать проект">
              {data.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
            <input type="hidden" name="redirectTo" value="/content/workspace" />
            <button className="btn min-h-10" type="submit">Открыть проект</button>
          </form>
        </div>
        <label className="flex items-center gap-2 text-sm text-fog">
          <span>Вид</span>
          <select aria-label="Режим интерфейса" className="field min-h-11 w-auto" value={mode} onChange={(event) => setModePreference(event.target.value as Mode)}>
            {Object.entries(MODE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </header>

      <WorkflowProgress stages={presentation.stages} />

      {state === "home" && (
        <div className="mt-7 space-y-5">
          {data.articles.filter((item) => !item.finalApproved).slice(0, 1).map((item) => (
            <section key={item.id} className="panel border-cyan/30 p-5" aria-labelledby="continue-title">
              <p className="label">Продолжить работу</p>
              <h2 id="continue-title" className="mt-2 text-xl font-semibold text-paper">{item.title}</h2>
              <p className="mt-1 text-sm text-fog">Текущий этап: {item.criticPassed ? "Нужна ваша проверка" : item.status === "draft" ? "Статья" : "Проверка"}</p>
              <Link className="btn btn-primary mt-4 min-h-11" href={`/articles/${item.id}`}>Продолжить</Link>
            </section>
          ))}
          <section className="panel p-6 sm:p-8" aria-labelledby="create-title">
            <p className="label">Основной сценарий</p>
            <h1 id="create-title" className="mt-2 text-3xl font-semibold text-paper">Что вы хотите сделать?</h1>
            <p className="mt-3 max-w-2xl text-base leading-relaxed text-fog">Выберите тему или укажите свою. Система проведёт исследование, подготовит план, создаст черновик и поможет проверить статью.</p>
            <button className="btn btn-primary mt-6 min-h-12 px-6 text-base" onClick={() => move("factory")}>Найти востребованные темы</button>
            <button className="btn mt-6 ml-2 min-h-12 px-4 text-base" onClick={() => move("start")}>Создать статью по текущему процессу</button>
            <details className="mt-5">
              <summary className="min-h-11 cursor-pointer py-2 text-sm text-cyan">Другие способы начать</summary>
              <div className="mt-2 flex flex-wrap gap-3">
                <button className="btn min-h-11" onClick={() => move("ideas")}>Выбрать тему самостоятельно</button>
                <Link className="btn min-h-11" href="/articles">Создать материал вручную</Link>
              </div>
            </details>
          </section>
          <details>
            <summary className="min-h-11 cursor-pointer py-3 text-sm text-fog">Другие действия и диагностика</summary>
            <div className="grid gap-2 sm:grid-cols-2">
              <Link className="btn min-h-11" href="/directions">Открыть подробности направлений</Link>
              <Link className="btn min-h-11" href="/topics">Открыть все темы</Link>
              <Link className="btn min-h-11" href="/research">Открыть исследования</Link>
              <Link className="btn min-h-11" href="/articles">Открыть все статьи</Link>
            </div>
          </details>
        </div>
      )}

      {state === "factory" && <FactoryStart data={data} />}

      {state === "start" && (
        <section className="panel mt-7 p-5 sm:p-7" aria-labelledby="start-title">
          <button className="mb-4 min-h-11 text-sm text-cyan" onClick={back}>← Назад</button>
          <h1 id="start-title" className="text-2xl font-semibold text-paper">О чём будем писать?</h1>
          <p className="mt-2 text-sm text-fog">Проект: {data.projectName}{activeNiche ? ` · выбранная идея: ${activeNiche.name}` : ""}</p>
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <button className="rounded-xl border border-cyan/30 p-5 text-left hover:bg-white/5 focus-visible:outline focus-visible:outline-2" onClick={() => move("ideas")}>
              <span className="block text-lg font-medium text-paper">Возможности проекта</span><span className="mt-1 block text-sm text-fog">Идеи на основе имеющихся данных и тем.</span>
            </button>
            <div className="rounded-xl border border-line p-5"><h2 className="text-lg font-medium text-paper">Найти по ключевым словам</h2>
              <ActionForm action={findNichesByKeywordsAction} submitLabel="Найти идеи" className="mt-3"><label className="sr-only" htmlFor="quick-keywords">Ключевые слова</label><input id="quick-keywords" name="keywords" className="field min-h-11" placeholder="Например: аналитика продаж" required /></ActionForm>
            </div>
            <div className="rounded-xl border border-line p-5"><h2 className="text-lg font-medium text-paper">Указать свою тему</h2>
              <ActionForm action={createNicheManualAction} submitLabel="Продолжить с этой темой" className="mt-3"><label className="sr-only" htmlFor="quick-topic">Ниша или тема</label><input id="quick-topic" name="name" className="field min-h-11" placeholder="Ниша или тема статьи" required /><input type="hidden" name="region" value="Россия" /><input type="hidden" name="language" value="ru-RU" /></ActionForm>
            </div>
            <div className="rounded-xl border border-line p-5"><h2 className="text-lg font-medium text-paper">Продолжить материал</h2>
              {data.articles.filter((item) => !item.finalApproved).length ? data.articles.filter((item) => !item.finalApproved).map((item) => <Link className="mt-3 block min-h-11 text-cyan" key={item.id} href={`/articles/${item.id}`}>{item.title} →</Link>) : <p className="mt-2 text-sm text-fog">Незавершённых статей пока нет.</p>}
            </div>
          </div>
          <details className="mt-5"><summary className="min-h-11 cursor-pointer py-2 text-sm text-fog">Уточнить поиск</summary><p className="text-sm text-fog">Подробные региональные и языковые параметры доступны в экспертном разделе.</p><Link className="mt-2 inline-block min-h-11 text-cyan" href="/content/workspace">Дополнительные настройки</Link></details>
        </section>
      )}

      {state === "ideas" && (
        <section className="mt-7" aria-labelledby="ideas-title">
          <button className="mb-4 min-h-11 text-sm text-cyan" onClick={back}>← Назад</button>
          <h1 id="ideas-title" className="text-2xl font-semibold text-paper">Идеи на основе вашего проекта</h1>
          <p className="mt-2 text-sm text-fog">Предложение на основе проекта — не подтверждение поискового спроса. Неизвестные данные отмечены отдельно.</p>
          {data.niches.length === 0 ? <div className="panel mt-5 p-6"><h2 className="text-lg font-medium text-paper">Пока нет идей</h2><p className="mt-2 text-sm text-fog">Укажите тему или поищите по ключевым словам — система покажет происхождение результата.</p><button className="btn btn-primary mt-4 min-h-11" onClick={() => move("start")}>Указать тему</button></div> : <div className="mt-5 grid gap-4 md:grid-cols-2">
            {data.niches.filter((niche) => !["ARCHIVED", "REJECTED"].includes(niche.status)).map((niche) => <article className="panel p-5" key={niche.id}>
              <h2 className="text-lg font-semibold text-paper">{niche.name}</h2><p className="mt-2 text-sm text-fog">{niche.audience || "Аудитория уточняется"}</p>
              <p className="mt-3 text-sm text-fog">Почему предложено: {niche.explanation || niche.description || "Эта идея связана с данными проекта; причина уточняется при исследовании."}</p>
              <div className="mt-4 flex flex-wrap gap-2"><span className="chip">{mapNicheProvenance(niche.source).label}</span><span className="chip">{niche.testRunId || data.demo ? "Тестовый пример" : niche.demandEvidence ? "Данные требуют проверки" : "Гипотеза · спрос не проверен"}</span></div>
              {!niche.demandEvidence && <p className="mt-2 text-sm text-amber">Поисковый спрос: нет данных</p>}
              {mode === "EXPERT" && <details className="mt-3"><summary className="min-h-11 cursor-pointer text-sm text-fog">Технические подробности</summary><p className="font-mono text-xs text-fog">source={niche.source} · id={niche.id}</p></details>}
              <div className="mt-4 flex flex-wrap items-center gap-3"><ActionButton action={selectNicheAction} fields={{ nicheId: niche.id }} label="Выбрать идею" variant="primary" className="[&_button]:!min-h-11 [&_button]:!px-4 [&_button]:!text-sm" /><button aria-expanded={whyId === niche.id} className="min-h-11 text-sm text-cyan" onClick={() => setWhyId(whyId === niche.id ? null : niche.id)}>Почему предложено?</button></div>
              {whyId === niche.id && <div className="mt-4 rounded-lg border border-line p-4" role="region" aria-label={`Почему предложено: ${niche.name}`}><h3 className="font-medium text-paper">Что известно</h3><p className="mt-2 text-sm text-fog">Использовано: {mapNicheProvenance(niche.source).label}. Подтверждено: {niche.demandEvidence || "пока нет независимых данных о спросе"}. Предполагается: связь с аудиторией/продуктом проекта. Неизвестно: актуальный поисковый спрос.</p><p className="mt-2 text-sm text-fog">Следующий шаг: выбрать тему статьи и проверить доступные данные.</p><Link className="mt-2 inline-block min-h-11 text-cyan" href="/research">Открыть подробности</Link></div>}
            </article>)}
          </div>}
          {data.topics.length > 0 && <div className="mt-8"><h2 className="text-xl font-semibold text-paper">Выберите тему статьи</h2><div className="mt-4 grid gap-3">{data.topics.slice(0, 3).map((topic) => <article key={topic.id} className="panel p-5"><h3 className="text-lg font-medium text-paper">{topic.title}</h3><p className="mt-1 text-sm text-fog">Для кого: {topic.segment || topic.direction?.name || "аудитория уточняется"}</p><p className="mt-1 text-sm text-fog">Проблема: {topic.pain?.title || topic.angle || "будет уточнена при подготовке"}</p><p className="mt-2 text-sm text-amber">Спрос подтверждается только фактическими данными исследования.</p><button className="btn btn-primary mt-3 min-h-11" onClick={() => move("topic", topic.id)}>Выбрать тему</button></article>)}</div></div>}
        </section>
      )}

      {state === "topic" && selectedTopic && <section className="panel mt-7 p-6"><button className="mb-4 min-h-11 text-sm text-cyan" onClick={() => move("ideas")}>← К темам</button><h1 className="text-2xl font-semibold text-paper">{selectedTopic.title}</h1><p className="mt-3 text-sm text-fog">{selectedTopic.angle || "Подготовим исследование, план и черновик, сохраняя обязательные проверки."}</p><p className="mt-3 text-sm text-fog">Направление: {selectedTopic.direction?.name || activeNiche?.name || "уточняется"}</p>{selectedTopic.direction?.status !== "approved" && selectedTopic.direction && <p className="mt-3 text-sm text-amber">Направление ещё требует утверждения. <Link className="underline" href="/directions">Открыть подробности</Link></p>}{selectedTopic.status === "idea" ? <ActionButton action={transitionTopicAction} fields={{ topicId: selectedTopic.id, toStatus: "approved", expectedStatus: "idea" }} label="Утвердить тему и продолжить" variant="primary" /> : selectedTopic.direction?.status === "approved" ? <ActionButton action={requestTopicResearchAction} fields={{ topicId: selectedTopic.id }} label="Начать исследование темы" variant="primary" /> : <Link className="btn btn-primary mt-5 min-h-11" href={`/topics/${selectedTopic.id}`}>Подготовить тему</Link>}</section>}

      {state === "prepare" && selectedTopic && <section className="panel mt-7 p-6" aria-labelledby="prepare-title"><button className="mb-4 min-h-11 text-sm text-cyan" onClick={() => move("topic", selectedTopic.id)}>← К теме</button><h1 id="prepare-title" className="text-2xl font-semibold text-paper">Подготовка: {selectedTopic.title}</h1>
        {!selectedResearch ? <div className="mt-4 rounded-xl border border-cyan/25 p-5"><p className="text-sm text-fog">Исследование для этой темы ещё не связано или ещё выполняется. Проверьте состояние задания в подробностях темы.</p><Link className="btn btn-primary mt-4 min-h-11" href={`/topics/${selectedTopic.id}`}>Проверить исследование темы</Link></div> : <div className="mt-4 rounded-xl border border-line p-5"><h2 className="text-lg font-medium text-paper">Исследование</h2><p className="mt-2 text-sm text-fog">{selectedResearch.readiness.ready ? "Проверки готовности пройдены." : "Исследование ещё нельзя утвердить."}</p>{!selectedResearch.approvedAt ? <><ul className="mt-3 space-y-1 text-sm text-fog">{selectedResearch.readiness.checks.filter((check) => !check.ok).map((check) => <li key={check.label}>• {check.label}</li>)}</ul>{selectedResearch.readiness.ready ? <ActionButton action={approveResearchAction} fields={{ researchRunId: selectedResearch.id }} label="Утвердить исследование и продолжить" variant="primary" className="[&_button]:!min-h-11 [&_button]:!px-4 [&_button]:!text-sm" /> : <Link className="btn btn-primary mt-4 min-h-11" href={`/research/${selectedResearch.id}`}>Исправить исследование</Link>}</> : <p className="mt-2 text-sm text-lime">Исследование утверждено человеком.</p>}</div>}
        {selectedResearch?.approvedAt && <div className="mt-5 rounded-xl border border-line p-5"><h2 className="text-lg font-medium text-paper">Название и план статьи</h2>{titles.length === 0 ? <ActionButton action={generateTitleVariantsAction} fields={{ topicId: selectedTopic.id }} label="Подготовить варианты заголовка" variant="primary" className="[&_button]:!min-h-11 [&_button]:!px-4 [&_button]:!text-sm" /> : <><div className="mt-3 grid gap-2">{(showMoreTitles ? titles : titles.slice(0, 3)).map((item) => <div className="rounded-lg border border-line p-3" key={item.id}><p className="font-medium text-paper">{item.title}</p>{item.rationale && <p className="mt-1 text-sm text-fog">{item.rationale}</p>}<ActionButton action={selectTitleVariantAction} fields={{ variantId: item.id }} label={item.status === "SELECTED" ? "Выбран" : "Выбрать заголовок"} variant={item.status === "SELECTED" ? "default" : "primary"} className="[&_button]:!min-h-11 [&_button]:!px-4 [&_button]:!text-sm" /></div>)}</div>{titles.length > 3 && <button className="mt-2 min-h-11 text-sm text-cyan" onClick={() => setShowMoreTitles(!showMoreTitles)}>{showMoreTitles ? "Скрыть" : "Показать ещё"}</button>}</>}
          {selectedTitle && !brief && <div className="mt-5 rounded-lg bg-white/5 p-4"><h3 className="font-semibold text-paper">{selectedTitle.title}</h3><p className="mt-2 text-sm text-fog">Подготовить план статьи из выбранного заголовка.</p><ActionButton action={createBriefAction} fields={{ topicId: selectedTopic.id }} label="Подготовить план статьи" variant="primary" className="mt-3 [&_button]:!min-h-11 [&_button]:!px-4 [&_button]:!text-sm" /></div>}
          {selectedTitle && brief && <div className="mt-5 rounded-lg bg-white/5 p-4"><h3 className="font-semibold text-paper">{selectedTitle.title}</h3><h4 className="mt-3 font-medium text-paper">Что будет в статье</h4><p className="mt-1 text-sm text-fog">{brief.expectedResult || "Ожидаемый ответ читателю описан в полном плане."}</p><pre className="mt-3 whitespace-pre-wrap text-sm text-fog">{brief.outline || "Структура уточняется в полном плане."}</pre>{brief.approvedAt ? <p className="mt-3 text-sm text-lime">План утверждён. <ActionButton action={createArticleFromTopicAction} fields={{ topicId: selectedTopic.id }} label="Создать черновик" variant="primary" className="[&_button]:!min-h-11 [&_button]:!px-4 [&_button]:!text-sm" /></p> : <><p className="mt-3 text-sm text-fog">Проверьте и утвердите план. Это отдельная обязательная контрольная точка.</p>{brief.ready ? <ActionButton action={approveBriefAction} fields={{ briefId: brief.id }} label="Утвердить план и написать статью" variant="primary" className="[&_button]:!min-h-11 [&_button]:!px-4 [&_button]:!text-sm" /> : <Link className="btn btn-primary mt-3 min-h-11" href={`/briefs/${brief.id}`}>Исправить план статьи</Link>}</>}</div>}
        </div>}
      </section>}

      {state === "article" && article && <section className="panel mt-7 p-6"><button className="mb-4 min-h-11 text-sm text-cyan" onClick={() => move("prepare", article.topicId)}>← К подготовке</button><h1 className="text-2xl font-semibold text-paper">{article.title}</h1><p className="mt-2 text-sm text-fog">{article.finalApproved ? "Готово — статья принята." : article.criticPassed ? "Проверки пройдены. Откройте страницу принятия: там система повторно проверит все обязательные условия." : "Статья подготовлена; проверки ещё не завершены."}</p><article className="prose prose-invert mt-6 max-w-none whitespace-pre-wrap text-sm text-fog-2">{article.markdown}</article><div className="mt-6">{article.finalApproved ? <a className="btn btn-primary min-h-11" href={`/api/articles/${article.id}/markdown`}>Скачать Markdown</a> : <Link className="btn btn-primary min-h-11" href={`/articles/${article.id}`}>{article.criticPassed ? "Открыть финальную проверку" : "Проверить и улучшить"}</Link>}</div><details className="mt-5"><summary className="min-h-11 cursor-pointer py-2 text-sm text-fog">Другие действия</summary><div className="mt-2 flex flex-wrap gap-2"><Link className="btn min-h-11" href={`/articles/${article.id}`}>Редактировать и открыть версии</Link><Link className="btn min-h-11" href={`/articles/${article.id}`}>Перегенерировать или переделать раздел</Link><Link className="btn min-h-11" href="/settings/models">Модель и настройки</Link></div></details></section>}

      {mode !== "SIMPLE" && <details className="mt-6 rounded-xl border border-line p-4"><summary className="min-h-11 cursor-pointer py-2 text-sm text-fog">Источники и утверждения</summary><div className="mt-3 flex gap-3"><Link className="min-h-11 text-cyan" href="/research">Источники и исследования</Link><Link className="min-h-11 text-cyan" href="/articles">Материалы и версии</Link></div>{mode === "EXPERT" && <p className="mt-2 font-mono text-xs text-fog">Automation presentation: {presentation.automationPresentationState} · Final Approval: MANUAL · Publication: disabled</p>}</details>}
    </main>
  );
}

function WorkflowProgress({ stages }: { stages: Array<{ key: string; label: string; complete: boolean; current: boolean }> }) {
  return <nav aria-label="Этапы создания статьи" className="rounded-xl border border-line bg-ink/30 p-4"><ol className="grid grid-cols-5 gap-2">{stages.map((stage, index) => <li key={stage.key} aria-current={stage.current ? "step" : undefined} className={`rounded-lg border p-2 text-center text-xs ${stage.current ? "border-cyan/40 bg-cyan/10 text-cyan" : stage.complete ? "border-lime/30 bg-lime/5 text-lime" : "border-line text-fog/70"}`}><span className="block font-semibold">{index + 1}. {stage.label}</span><span className="sr-only">{stage.complete ? "Завершено" : stage.current ? "Текущий этап" : "Ожидает"}</span></li>)}</ol></nav>;
}

function FactoryStart({ data }: { data: WorkspaceData }) {
  const [requestedGenerationMode, setRequestedGenerationMode] = useState("FIXTURE");
  const modelBlocked = data.modelBacked.decision !== "ALLOW";
  return <div className="mt-7 space-y-6">
    <section className="panel p-5 sm:p-7" aria-labelledby="factory-start-title">
      <h1 id="factory-start-title" className="text-2xl font-semibold text-paper">Найдём темы для вашего проекта</h1>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-fog">Проверим уже собранные данные проекта и Wordstat. Если подтверждений нет, покажем идеи и неизвестное отдельно — без выдуманного спроса. Поисковая выдача и страницы конкурентов автоматически в этом шаге не загружаются.</p>
      <ActionForm
        action={startSmartFactoryAction}
        submitLabel="Найти востребованные темы"
        className="mt-5 grid gap-4 md:grid-cols-2"
        resetOnSuccess
        disabled={requestedGenerationMode === "MODEL_BACKED" && data.modelBacked.decision !== "ALLOW"}
      >
        <input type="hidden" name="projectId" value={data.projectId} />
        <label className="text-sm text-fog">Площадка
          <select className="field mt-1 min-h-11 w-full" name="channel" defaultValue="DZEN">
            <option value="DZEN">Дзен · цель около 3700 знаков</option>
            <option value="OWN_WEBSITE">Собственный сайт · длина по задаче</option>
          </select>
        </label>
        <label className="text-sm text-fog">Режим генерации
          <select
            className="field mt-1 min-h-11 w-full"
            name="generationMode"
            value={requestedGenerationMode}
            onChange={(event) => setRequestedGenerationMode(event.target.value)}
          >
            <option value="FIXTURE">FIXTURE · без вызовов моделей</option>
            <option value="MODEL_BACKED">MODEL_BACKED · opt-in, требует настроенную модель</option>
          </select>
          <span className="mt-1 block text-xs text-fog/75">Без opt-in и настроенной модели запуск останется безопасным: сетевых вызовов не будет.</span>
        </label>
        <label className="text-sm text-fog">Цель материала
          <select className="field mt-1 min-h-11 w-full" name="primaryGoal" defaultValue="PRACTICAL_SOLUTION">
            <option value="ATTRACT_AUDIENCE">Привлечь новую аудиторию</option>
            <option value="SEARCH_TRAFFIC">Получить поисковый трафик</option>
            <option value="ENGAGEMENT">Заинтересовать читателя</option>
            <option value="READ_THROUGH">Повысить дочитывание</option>
            <option value="READING_TIME">Повысить время чтения</option>
            <option value="EXPLAIN_TOPIC">Объяснить сложную тему</option>
            <option value="PRACTICAL_SOLUTION">Дать практическое решение</option>
            <option value="INTRODUCE_PRODUCT">Познакомить с продуктом/услугой</option>
            <option value="SOFT_CONVERSION">Мягко подвести к предложению</option>
            <option value="LINK_CLICKS">Получить переходы по ссылке</option>
            <option value="EXPERT_MATERIAL">Подготовить экспертный материал</option>
            <option value="TRUST">Сформировать доверие</option>
            <option value="CUSTOM">Другая цель</option>
          </select>
        </label>
        <label className="text-sm text-fog">Регион
          <input className="field mt-1 min-h-11 w-full" name="region" defaultValue="Россия" maxLength={120} required />
        </label>
        <label className="text-sm text-fog">Язык
          <input className="field mt-1 min-h-11 w-full" name="language" defaultValue="ru-RU" maxLength={20} required />
        </label>
        <label className="text-sm text-fog md:col-span-2">Аудитория для этого материала
          <input className="field mt-1 min-h-11 w-full" name="targetAudienceOverride" placeholder="Например: женщины 30–55 лет" maxLength={1000} />
          <span className="mt-1 block text-xs text-fog/75">Уточнение действует только для этого запуска и не изменяет данные проекта.</span>
        </label>
        <label className="text-sm text-fog md:col-span-2">Дополнительные условия
          <textarea className="field mt-1 min-h-24 w-full" name="additionalInstructions" placeholder="Стиль, ограничения, нужный формат, запрещённые обещания…" maxLength={4000} />
        </label>
        <label className="text-sm text-fog md:col-span-2">Желаемое действие читателя (необязательно)
          <input className="field mt-1 min-h-11 w-full" name="targetAction" placeholder="Например: попробовать один шаг из инструкции" maxLength={500} />
        </label>
      </ActionForm>
      {requestedGenerationMode === "MODEL_BACKED" && <section className="panel mt-4 p-4" aria-label="Ограничения MODEL_BACKED">
        <h2 className="text-sm font-semibold text-paper">Модель и ограничения запуска</h2>
        <p className="mt-2 text-xs text-fog">Writer: {data.modelBacked.writerModelName ?? "не настроена"} · модель провайдера: {data.modelBacked.writerProviderModelId ?? "UNKNOWN"} · Reviewer: {data.modelBacked.reviewerModelName ?? (data.modelBacked.reviewerRequired ? "требуется" : "не требуется")} · actual model пока неизвестна.</p>
        <p className="mt-1 text-xs text-fog">Максимум provider calls: {data.modelBacked.maxProviderCalls} · input estimate: {data.modelBacked.estimatedInputTokens} · output cap: {data.modelBacked.maxOutputTokens ?? data.modelBacked.requestedOutputTokens} · retries: {data.modelBacked.maxRetries} · concurrency: {data.modelBacked.concurrency} · timeout: {data.modelBacked.timeoutSeconds}s · publication: disabled.</p>
        <p className="mt-1 text-xs text-fog">Бюджет: {data.modelBacked.budgetConfigured ? `configured (${data.modelBacked.budgetStatus})` : "missing"} · pricing: {data.modelBacked.pricingStatus} · monetary cost: UNKNOWN.</p>
        {data.modelBacked.remainingAllowance.map((item) => <p key={String(item.limitType)} className="mt-1 font-mono text-[10px] text-fog/70">{item.limitType}: {String(item.projected ?? "UNKNOWN")} / {item.limit} · {item.status}</p>)}
        {data.modelBacked.blockers.length > 0 && <ul className="mt-2 space-y-1 text-[11px] text-amber">{data.modelBacked.blockers.map((item) => <li key={item}>• {item}</li>)}</ul>}
        {data.modelBacked.notes.map((item) => <p key={item} className="mt-1 text-[11px] text-fog">ℹ {item}</p>)}
      </section>}
    </section>
    {data.factoryRuns.map((run) => {
      const selected = run.selectedOpportunity;
      return <section className="space-y-5" key={run.id} aria-label="Завод контента">
        <div className="panel p-5">
          <h2 className="text-xl font-semibold text-paper">Возможности тем · {run.channel === "DZEN" ? "Дзен · около 3700 знаков (редакционная норма)" : "Собственный сайт · длина по задаче"}</h2>
          <p className="mt-1 text-xs text-fog">Цель: {run.primaryGoal} · режим: {run.generationMode} · создано {run.createdAt.toLocaleString("ru-RU")} · стоимость: {run.cost.status}</p>
          {run.targetAudienceOverride && <p className="mt-2 text-sm text-fog">Аудитория этого запуска: {run.targetAudienceOverride}</p>}
          <div className="mt-4 grid gap-3 md:grid-cols-2">{run.opportunities.map((item) => <article className="rounded-xl border border-line p-4" key={item.topicId}>
            <h3 className="font-semibold text-paper">{item.title}</h3>
            <p className="mt-2 text-sm text-fog">{item.explanation}</p>
            <div className="mt-3 flex flex-wrap gap-2"><span className="chip">{item.category === "TOP" ? "Подтверждённый спрос" : item.category === "PROJECT_IDEA" ? "Идея на основе проекта" : item.category === "USER_CREATED" ? "Ваша тема" : "Тема для исследования"}</span><span className="chip">Спрос: {item.demandStatus === "CONFIRMED" ? `подтверждён · ${item.frequency}` : item.demandStatus === "PARTIAL" ? "частичное подтверждение" : "нет достаточных данных"}</span><span className="chip">Источник: {item.provenance}</span></div>
            {item.demandStatus !== "CONFIRMED" && <p className="mt-2 text-sm text-amber">Востребованность ещё не проверена.</p>}
            {item.unknowns.length > 0 && <p className="mt-2 text-xs text-fog">Нужно уточнить: {item.unknowns.join("; ")}</p>}
            {selected?.topicId === item.topicId ? <p className="mt-4 text-sm text-lime">Тема выбрана и связана с запуском.</p> : <details className="mt-3">
              <summary className="min-h-10 cursor-pointer py-2 text-sm text-cyan">Уточнить формулировку и контекст</summary>
              <ActionForm action={updateFactoryOpportunityAction} submitLabel="Сохранить уточнение" className="mt-2">
                <input type="hidden" name="runId" value={run.id} /><input type="hidden" name="topicId" value={item.topicId} />
                <label className="block text-xs text-fog">Название<input className="field mt-1 min-h-10 w-full" name="title" defaultValue={item.title} /></label>
                <label className="block text-xs text-fog">Аудитория<input className="field mt-1 min-h-10 w-full" name="audience" defaultValue={item.audience ?? ""} /></label>
                <label className="block text-xs text-fog">Боль<input className="field mt-1 min-h-10 w-full" name="pain" defaultValue={item.pain ?? ""} /></label>
                <label className="block text-xs text-fog">Потребность<input className="field mt-1 min-h-10 w-full" name="need" defaultValue={item.need ?? ""} /></label>
              </ActionForm>
            </details>}
            {selected?.topicId !== item.topicId && <ActionButton action={materializeFactoryTopicAction} fields={{ runId: run.id, topicId: item.topicId }} label="Выбрать эту тему" variant="primary" className="mt-4" />}
          </article>)}</div>
          {run.opportunities.length === 0 && <p className="mt-3 text-sm text-fog">Пока нет тем. Добавьте собственную тему ниже.</p>}
          <details className="mt-5"><summary className="min-h-11 cursor-pointer py-2 text-sm text-cyan">Предложить свою тему</summary>
            <ActionForm action={addFactoryUserTopicAction} submitLabel="Добавить тему" className="mt-3">
              <input type="hidden" name="runId" value={run.id} />
              <label className="block text-sm text-fog">Название темы<input className="field mt-1 min-h-11 w-full" name="title" required minLength={3} /></label>
              <label className="mt-2 block text-sm text-fog">Описание<textarea className="field mt-1 min-h-20 w-full" name="description" /></label>
              <label className="mt-2 block text-sm text-fog">Аудитория<input className="field mt-1 min-h-11 w-full" name="audience" /></label>
              <label className="mt-2 block text-sm text-fog">Боль<input className="field mt-1 min-h-11 w-full" name="pain" /></label>
              <label className="mt-2 block text-sm text-fog">Потребность<input className="field mt-1 min-h-11 w-full" name="need" /></label>
              <label className="mt-2 block text-sm text-fog">Дополнительные инструкции<textarea className="field mt-1 min-h-20 w-full" name="instructions" /></label>
              <p className="mt-2 text-sm text-amber">Востребованность ещё не проверена: пользовательская тема не выдаётся за подтверждённый спрос.</p>
            </ActionForm>
          </details>
        </div>

        {selected && <div className="panel p-5" aria-label="Анализ конкурентов">
          <h2 className="text-xl font-semibold text-paper">Анализ конкурентов</h2>
          <p className="mt-1 text-sm text-fog">Наблюдения отделены от гипотез. Недоступные метрики отмечены UNKNOWN, а не нулём.</p>
          <ActionButton action={runFactoryCompetitorAnalysisAction} fields={{ runId: run.id }} label="Обновить анализ конкурентов" className="mt-4" />
          <h3 className="mt-5 font-medium text-paper">Наблюдения — OBSERVATION</h3>
          {run.competitorMap?.observations?.length ? <ul className="mt-2 space-y-2">{run.competitorMap.observations.map((observation, index) => <li key={`${observation.title}-${index}`} className="rounded-lg border border-line p-3 text-sm text-fog">Наблюдение: {observation.title} · URL: {observation.url ?? "UNKNOWN"} · заголовки: {observation.headings?.length ? observation.headings.join(", ") : "UNKNOWN"} · просмотры: {observation.visibleViews == null ? "UNKNOWN" : observation.visibleViews} · provenance: {observation.provenance ?? "OBSERVATION"}</li>)}</ul> : <p className="mt-2 text-sm text-fog">Материалы собраны: 0. Фактические заголовки, просмотры и позиции неизвестны.</p>}
          <h3 className="mt-5 font-medium text-paper">Гипотезы — INFERENCE, требуют подтверждения</h3>
          <ul className="mt-2 space-y-2">{run.competitorMap?.inferences?.map((inference, index) => <li key={index} className="rounded-lg border border-amber/25 bg-amber/5 p-3 text-sm text-fog">Возможный фактор: {inference.probableFactors.join(" ")} · вероятная аудитория: {inference.probableAudience ?? "UNKNOWN"} · сильные стороны: {inference.strengths?.join("; ") ?? "UNKNOWN"} · unanswered questions: {inference.unansweredQuestions?.join("; ") ?? "UNKNOWN"}</li>)}</ul>
          <h3 className="mt-5 font-medium text-paper">Content Gaps и улучшения</h3>
          <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-fog">{(run.competitorMap?.contentGaps ?? run.competitorMap?.opportunities ?? []).map((gap) => <li key={gap}>Пробел: {gap}</li>)}</ul>
          <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-fog">{(run.competitorMap?.improvementOpportunities ?? run.competitorMap?.opportunities ?? []).map((item) => <li key={item}>Улучшение: {item}</li>)}</ul>
          <p className="mt-2 text-xs text-amber">Originality Risk: {(run.competitorMap?.originalityRisks ?? []).join(" ") || "UNKNOWN"}</p>
        </div>}

        {selected && <div className="panel p-5" aria-label="Исследование Factory">
          <h2 className="text-xl font-semibold text-paper">Исследование по теме</h2>
          <p className="mt-1 text-sm text-fog">Детерминированное демонстрационное исследование: семь блоков без сети и моделей. Аудитория «{run.targetAudienceOverride || selected.audience || "аудитория проекта"}» сохраняется во всех этапах.</p>
          {!run.researchId ? <ActionButton action={startFactoryResearchAction} fields={{ runId: run.id }} label="Запустить исследование Factory" variant="primary" className="mt-4" /> : <div className="mt-4 flex flex-wrap gap-2">
            <Link className="btn min-h-10" href={`/research/comprehensive/${run.researchId}`}>Открыть результат исследования</Link>
            <ActionButton action={applyFactoryResearchToOpportunitiesAction} fields={{ runId: run.id }} label="Использовать находки в возможностях тем" />
          </div>}
        </div>}

        {selected && <div className="panel p-5" aria-label="Честные заголовки">
          <h2 className="text-xl font-semibold text-paper">Яркие честные заголовки</h2>
          <p className="mt-1 text-sm text-fog">Яркость не равна обману. После черновика обещание проверяется повторно.</p>
          {run.titles.length === 0 ? <ActionButton action={createFactoryTitlesAction} fields={{ runId: run.id }} label="Подготовить заголовки" variant="primary" className="mt-4" disabled={run.generationMode === "MODEL_BACKED" && modelBlocked} /> : <div className="mt-4 grid gap-3 md:grid-cols-2">{run.titles.map((title) => <article key={title.id} className={`rounded-xl border p-4 ${run.selectedTitle?.id === title.id ? "border-lime/45 bg-lime/5" : "border-line"}`}>
            <h3 className="font-semibold text-paper">{title.text}</h3>
            <p className="mt-2 text-xs text-cyan">Тип: {title.titleType} · Appeal: {title.appeal} · Honesty: {title.honesty} · Clickbait: {title.clickbaitRisk} · Обещание: {title.unsupportedPromiseRisk}</p>
            <p className="mt-2 text-sm text-fog">{title.explanation}</p>
            <p className="mt-1 text-xs text-amber">Доказательная поддержка: {title.evidenceSupport === "UNVERIFIED" ? "не проверена" : title.evidenceSupport}</p>
            <ActionButton action={selectFactoryTitleAction} fields={{ runId: run.id, titleId: title.id }} label={run.selectedTitle?.id === title.id ? "Выбран" : "Выбрать заголовок"} variant={run.selectedTitle?.id === title.id ? "default" : "primary"} className="mt-3" />
          </article>)}</div>}
          {selected && !data.topics.some((topic) => topic.id === selected.topicId) && <p className="mt-3 text-sm text-fog">Тема связана с запуском; при необходимости откройте подробности через «Открыть подробности».</p>}
        </div>}

        {run.titles.length > 0 && <div className="panel p-5" aria-label="Концепции статьи">
          <h2 className="text-xl font-semibold text-paper">Концепции статьи</h2>
          <p className="mt-1 text-sm text-fog">Выберите от одной до трёх содержательно разных концепций. Цель Дзена — около 3700 знаков как редакционная норма, не лимит площадки.</p>
          {run.concepts.length === 0 ? <ActionButton action={createFactoryConceptsAction} fields={{ runId: run.id, topicId: selected?.topicId ?? "" }} label="Подготовить 4 разные концепции" variant="primary" className="mt-4" disabled={run.generationMode === "MODEL_BACKED" && modelBlocked} /> : <div className="mt-4 grid gap-4 lg:grid-cols-2">{run.concepts.map((concept) => <article key={concept.id} className={`rounded-xl border p-4 ${run.selectedConceptIds.includes(concept.id) ? "border-lime/45 bg-lime/5" : "border-line"}`}>
            <div className="flex items-start justify-between gap-3"><h3 className="font-semibold text-paper">{concept.title}</h3><span className="chip">{concept.format}</span></div>
            <p className="mt-2 text-sm text-cyan">Угол: {concept.angle}</p>
            <p className="mt-2 text-sm text-fog">Обещание: {concept.readerPromise} · Открытие: {concept.opening}</p>
            <p className="mt-2 text-sm text-fog">Удержание: {concept.retentionStrategy}</p>
            <p className="mt-2 text-sm text-amber">Пробел: {concept.contentGapCovered} · Отличие: {concept.competitorDifference}</p>
            <p className="mt-2 text-xs text-fog/75">Цель: {concept.targetCharacters ? `${concept.targetCharacters} знаков, EMPIRICAL_EDITORIAL_STANDARD` : "по задаче и интенту"} · {concept.provenance}</p>
            <ActionButton action={selectFactoryConceptAction} fields={{ runId: run.id, conceptId: concept.id }} label={run.selectedConceptIds.includes(concept.id) ? "Убрать из сравнения" : "Выбрать для сравнения"} variant={run.selectedConceptIds.includes(concept.id) ? "ghost" : "default"} className="mt-4" />
          </article>)}</div>}
          {run.selectedConceptIds.length > 0 && run.variants.length === 0 && <div className="mt-5 rounded-xl border border-line p-4">
            {(() => {
              const materialized = data.topics.find((topic) => topic.id === run.selectedTopicId);
              const needsEvidence = !materialized?.pain || !materialized?.need;
              return needsEvidence ? <div>
                <p className="text-sm text-amber">Подтвердите боль и потребность — это обязательная доказательная база ТЗ каждого варианта.</p>
                <ActionForm action={confirmFactoryAudienceEvidenceAction} submitLabel="Подтвердить боль и потребность" className="mt-3">
                  <input type="hidden" name="runId" value={run.id} />
                  <label className="block text-xs text-fog">Боль<input className="field mt-1 min-h-10 w-full" name="pain" defaultValue={selected?.pain || materialized?.pain?.title || ""} required /></label>
                  <label className="mt-2 block text-xs text-fog">Потребность<input className="field mt-1 min-h-10 w-full" name="need" defaultValue={selected?.need || materialized?.need?.title || ""} required /></label>
                </ActionForm>
              </div> : null;
            })()}
            <ActionButton action={createFactoryVariantsAction} fields={{ runId: run.id }} label={`Создать ${run.selectedConceptIds.length} независимых вариантов`} variant="primary" className="mt-3" disabled={run.generationMode === "MODEL_BACKED" && modelBlocked} />
          </div>}
        </div>}

        {run.variants.length > 0 && <div className="panel p-5" aria-label="Варианты статей">
          <h2 className="text-xl font-semibold text-paper">Независимые варианты статей</h2>
          <p className="mt-1 text-sm text-fog">Каждый вариант имеет отдельный Brief, заголовок, черновик и версию. Отклонённые варианты сохраняются.</p>
          <div className="mt-4 space-y-4">{run.variants.map((variant) => <article key={variant.id} className={`rounded-xl border p-4 ${variant.isPrimary ? "border-lime/45 bg-lime/5" : "border-line"}`}>
            <h3 className="font-semibold text-paper">{variant.concept.title} {variant.isPrimary && <span className="ml-2 chip">основной</span>} {variant.rejected && <span className="ml-2 chip">отклонён</span>}</h3>
            <p className="mt-2 text-sm text-fog">Угол: {variant.concept.angle} · Формат: {variant.concept.format} · Удержание: {variant.concept.retentionStrategy}</p>
            <p className="mt-2 text-xs text-fog">Заголовок варианта: {variant.titleSnapshot?.text ?? variant.topicTitle} · Brief: {variant.briefApprovedAt ? "утверждён вручную" : "ожидает утверждения"} · стоимость: {variant.cost.status}</p>
            {run.generationMode === "MODEL_BACKED" && Object.keys(variant.modelGeneration).length > 0 && <details className="mt-2 text-xs text-fog">
              <summary className="min-h-9 cursor-pointer py-2 text-cyan">Модель и стоимость</summary>
              <p className="mt-1">Этап: {variant.modelGeneration.stage ?? "—"} · статус: {variant.modelGeneration.status ?? "—"} · prompt: {variant.modelGeneration.promptId ?? "—"}@{variant.modelGeneration.promptVersion ?? "—"}</p>
              <p className="mt-1">Запрошена: {variant.modelGeneration.requestedModel ?? "UNKNOWN"} · фактическая: {variant.modelGeneration.actualModel ?? "UNKNOWN"} · cost: {variant.modelGeneration.costStatus ?? "UNKNOWN"}</p>
              {variant.modelGeneration.error && <p className="mt-1 text-amber">Ошибка: {variant.modelGeneration.error}</p>}
            </details>}
            {!variant.briefApprovedAt && <div className="mt-3 flex flex-wrap gap-2">
              <ActionForm action={confirmFactoryAudienceEvidenceAction} submitLabel="Подтвердить боль и потребность" className="flex-1">
                <input type="hidden" name="runId" value={run.id} />
                <label className="block text-xs text-fog">Боль<input className="field mt-1 min-h-10 w-full" name="pain" defaultValue={selected?.pain || ""} required /></label>
                <label className="mt-2 block text-xs text-fog">Потребность<input className="field mt-1 min-h-10 w-full" name="need" defaultValue={selected?.need || ""} required /></label>
              </ActionForm>
              {variant.briefId && <ActionButton action={approveBriefAction} fields={{ briefId: variant.briefId }} label="Утвердить ТЗ" variant="primary" className="self-end" />}
              {variant.briefId && <Link className="btn self-end" href={`/briefs/${variant.briefId}`}>Изменить ТЗ</Link>}
            </div>}
            {variant.briefApprovedAt && !variant.articleId && <ActionButton action={createArticleFromTopicAction} fields={{ topicId: variant.topicId }} label="Создать черновик статьи" variant="primary" className="mt-3" disabled={run.generationMode === "MODEL_BACKED" && modelBlocked} />}
            {variant.articleId && <div className="mt-3 space-y-2">
              <p className="text-sm text-fog">Черновик создан: {variant.actualCharacters} знаков. Проверка: {variant.review?.blocking === false ? "блокирующих причин нет" : variant.review ? "есть блокирующие причины" : "не выполнялась"} · длина: {variant.review?.length?.status ?? "не оценена"}</p>
              <div className="flex flex-wrap gap-2">
                <ActionButton action={reviewFactoryVariantAction} fields={{ runId: run.id, variantId: variant.id }} label="Пройти проверки варианта" />
                <ActionButton action={selectFactoryPrimaryVariantAction} fields={{ runId: run.id, variantId: variant.id }} label="Выбрать основным" variant={variant.isPrimary ? "default" : "primary"} />
                <ActionForm action={rejectFactoryVariantAction} submitLabel="Отклонить" className="w-full">
                  <input type="hidden" name="runId" value={run.id} /><input type="hidden" name="variantId" value={variant.id} />
                  <input className="field min-h-10 w-full" name="reason" placeholder="Причина отклонения" required minLength={3} />
                </ActionForm>
                <a className="btn min-h-10" href={`/api/factory/variants/${variant.id}/markdown`}>Скачать Markdown</a>
                <Link className="btn min-h-10" href={`/articles/${variant.articleId}`}>Открыть статью и версии</Link>
              </div>
              {variant.review?.checks?.map((check) => <p key={check.key} className="text-xs text-fog">{check.key}: {check.status} — {check.detail}</p>)}
            </div>}
          </article>)}</div>
          {run.variants.length > 1 && <ActionButton action={compareFactoryVariantsAction} fields={{ runId: run.id }} label="Сравнить варианты" className="mt-5" />}
        </div>}

        {run.comparison.length > 0 && <div className="panel p-5" aria-label="Сравнение вариантов">
          <h2 className="text-xl font-semibold text-paper">Сравнение вариантов</h2>
          <div className="mt-4 space-y-3">{run.comparison.map((item) => <article key={item.id} className="rounded-xl border border-line p-4"><h3 className="font-semibold text-paper">{item.title}</h3><p className="mt-2 text-sm text-fog">{item.recommendation}</p></article>)}</div>
          <p className="mt-3 text-sm text-fog">Рекомендации объяснены фактическими различиями; решение остаётся за вами. Публикация не выполняется.</p>
        </div>}
      </section>;
    })}
  </div>;
}
