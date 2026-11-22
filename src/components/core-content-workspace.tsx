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
  demo: boolean;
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
            <button className="btn btn-primary mt-6 min-h-12 px-6 text-base" onClick={() => move("start")}>Создать статью</button>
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
