import { prisma } from "@/lib/db";

export type WorkspaceStepStatus = "done" | "in-progress" | "blocked" | "todo";

export type WorkspaceStep = {
  key: WorkspaceStepKey;
  number: number;
  title: string;
  hint: string;
  status: WorkspaceStepStatus;
  ready: boolean;
  blocking: string[];
  warnings: string[];
  counts: Record<string, number>;
  href: string;
};

export const WORKSPACE_STEP_DEFS = [
  {
    key: "niches",
    title: "Ниши",
    hint: "Откуда берём темы: рынок, аудитория, продукт.",
    href: "/content/workspace",
  },
  {
    key: "directions",
    title: "Направления",
    hint: "Продукт × сегмент × боль × потребность.",
    href: "/directions",
  },
  {
    key: "topics",
    title: "Темы",
    hint: "Тема — не пересказ кластера, а угол под задачу.",
    href: "/topics",
  },
  {
    key: "research",
    title: "Исследование темы",
    hint: "Wordstat, выдача, конкуренты, каннибализация.",
    href: "/topics",
  },
  {
    key: "titles",
    title: "Варианты заголовков",
    hint: "Выберите рабочий заголовок до брифа.",
    href: "/topics",
  },
  {
    key: "brief",
    title: "Content Brief (ТЗ)",
    hint: "ТЗ и вопросы эксперту до черновика.",
    href: "/topics",
  },
  {
    key: "draft",
    title: "Черновик статьи",
    hint: "Первый черновик из утверждённого ТЗ.",
    href: "/articles",
  },
  {
    key: "checks",
    title: "Факт-чек и редактура",
    hint: "Факт-чек, человеческая редактура, критик.",
    href: "/articles",
  },
  {
    key: "final",
    title: "Готовый материал",
    hint: "Утверждён, экспорт в Markdown.",
    href: "/articles",
  },
] as const;

export type WorkspaceStepKey = (typeof WORKSPACE_STEP_DEFS)[number]["key"];

export type WorkspaceSnapshot = {
  steps: WorkspaceStep[];
  doneCount: number;
  totalCount: number;
  progress: number;
  currentStepKey: WorkspaceStepKey | null;
};

export async function computeWorkspace(projectId: string): Promise<WorkspaceSnapshot> {
  const [niches, directions, topics, briefs, articles, titleVariants, selectedTitlesData, briefApprovals] = await Promise.all([
    prisma.niche.findMany({
      where: { projectId },
      select: { status: true, selectedAt: true },
    }),
    prisma.direction.findMany({
      where: { projectId },
      select: { status: true },
    }),
    prisma.topic.findMany({
      where: { projectId, status: { not: "archived" } },
      select: {
        status: true,
        targetQuery: true,
        frequency: true,
        serpSummary: true,
      },
    }),
    prisma.brief.findMany({
      where: { projectId },
      select: { status: true, approvedAt: true },
    }),
    prisma.article.findMany({
      where: { projectId },
      select: { status: true, workflowJson: true, markdown: true },
    }),
    prisma.titleVariant.findMany({
      where: { projectId },
      select: { status: true },
    }),
    prisma.titleVariant.findMany({
      where: { projectId, status: "SELECTED" },
      select: { id: true },
    }),
    prisma.brief.findMany({
      where: { projectId, approvedAt: { not: null } },
      select: { id: true },
    }),
  ]);

  const count = (statuses: { status: string }[], predicate: (status: string) => boolean) =>
    statuses.filter((item) => predicate(item.status)).length;

  const activeNiches = niches.filter((niche) => !["ARCHIVED", "REJECTED", "INSUFFICIENT_DATA"].includes(niche.status));
  const readyNiches = count(niches, (status) => status === "READY");
  const approvedDirections = count(directions, (status) => status === "approved");
  const draftDirections = count(directions, (status) => status === "draft");
  const approvedTopics = count(topics, (status) => status === "approved" || status === "briefed" || status === "in_progress" || status === "published");
  const researchedTopics = topics.filter((topic) => topic.targetQuery && (topic.frequency !== null || topic.serpSummary));
  const selectedTitles = selectedTitlesData.length;
  const approvedBriefs = briefApprovals.length;
  const readyBriefs = count(briefs, (status) => status === "ready" || status === "approved");
  const anyBrief = briefs.length;
  const draftedArticles = count(articles, (status) => ["draft", "fact-check", "seo-review", "content-critic", "human-review", "images"].includes(status));
  const checkedArticles = count(articles, (status) => ["human-review", "images", "approved", "cms-draft", "scheduled", "published"].includes(status));
  const approvedArticles = count(articles, (status) => ["approved", "cms-draft", "scheduled", "published"].includes(status));

  // Контур статьи: считаем по workflowJson (coreMvp), без LLM.
  let factChecked = 0;
  let editedAccepted = 0;
  let criticPassed = 0;
  for (const article of articles) {
    if (!article.workflowJson) continue;
    let core: { factCheck?: { blockingCount: number }; humanEditing?: { status: string }; finalApproval?: unknown } | undefined;
    try {
      const parsed = JSON.parse(article.workflowJson) as { coreMvp?: typeof core };
      core = parsed.coreMvp;
    } catch {
      continue;
    }
    if (!core) continue;
    if (core.factCheck && core.factCheck.blockingCount === 0) factChecked += 1;
    if (core.humanEditing?.status === "ACCEPTED") editedAccepted += 1;
    if (core.finalApproval) criticPassed += 1;
  }

  const steps: WorkspaceStep[] = [];

  const pushStep = (
    key: WorkspaceStepKey,
    done: boolean,
    ready: boolean,
    blocking: string[],
    warnings: string[],
    counts: Record<string, number>,
  ) => {
    const def = WORKSPACE_STEP_DEFS.find((step) => step.key === key)!;
    let status: WorkspaceStepStatus;
    if (done) status = "done";
    else if (ready) status = "in-progress";
    else if (blocking.length > 0) status = "blocked";
    else status = "todo";
    steps.push({
      key,
      number: defsIndex(key) + 1,
      title: def.title,
      hint: def.hint,
      status,
      ready,
      blocking,
      warnings,
      counts,
      href: def.href,
    });
  };

  // 1. Ниши
  pushStep(
    "niches",
    activeNiches.length > 0,
    true,
    [],
    activeNiches.length === 0 ? ["Ниш ещё нет — создайте вручную или найдите по данным."] : [],
    { total: niches.length, ready: readyNiches },
  );

  // 2. Направления
  pushStep(
    "directions",
    approvedDirections > 0,
    activeNiches.length > 0 || draftDirections > 0 || approvedDirections > 0,
    [],
    activeNiches.length === 0 ? ["Ниша не выбрана. Направление можно создать и без ниши, но связь с нишей рекомендована."] : [],
    { total: directions.length, approved: approvedDirections, draft: draftDirections },
  );

  // 3. Темы
  pushStep(
    "topics",
    approvedTopics > 0,
    approvedDirections > 0,
    approvedDirections === 0 ? ["Нет утверждённого направления — темы создавать нельзя."] : [],
    [],
    { total: topics.length, approved: approvedTopics },
  );

  // 4. Исследование темы
  pushStep(
    "research",
    researchedTopics.length > 0,
    approvedTopics > 0,
    approvedTopics === 0 ? ["Сначала утвердите тему."] : [],
    approvedTopics > 0 && researchedTopics.length < approvedTopics
      ? ["Не все утверждённые темы исследованы: заполните запрос, частотность или выдачу."]
      : [],
    { total: topics.length, researched: researchedTopics.length },
  );

  // 5. Варианты заголовков
  pushStep(
    "titles",
    selectedTitles > 0,
    approvedTopics > 0,
    approvedTopics === 0 ? ["Сначала утвердите тему."] : [],
    approvedTopics > 0 && selectedTitles === 0 ? ["Заголовок ещё не выбран."] : [],
    { selected: selectedTitles, total: titleVariants.length },
  );

  // 6. ТЗ
  pushStep(
    "brief",
    approvedBriefs > 0,
    approvedTopics > 0,
    approvedTopics === 0 ? ["ТЗ создаётся только из утверждённой темы."] : [],
    approvedBriefs === 0 && anyBrief > 0
      ? ["ТЗ есть, но не утверждено человеком — черновик не собрать."]
      : readyBriefs > 0 && approvedBriefs === 0
        ? ["Готовые ТЗ ждут утверждения."]
        : [],
    { total: briefs.length, ready: readyBriefs, approved: approvedBriefs },
  );

  // 7. Черновик
  pushStep(
    "draft",
    draftedArticles > 0 || approvedArticles > 0,
    approvedBriefs > 0,
    approvedBriefs === 0 ? ["Сначала нужно утверждённое ТЗ."] : [],
    [],
    { total: articles.length, draft: draftedArticles },
  );

  // 8. Проверки
  pushStep(
    "checks",
    factChecked > 0 && editedAccepted > 0,
    draftedArticles > 0,
    draftedArticles === 0 && approvedArticles === 0 ? ["Сначала создайте черновик."] : [],
    draftedArticles > 0 && factChecked === 0
      ? ["Черновики не прошли факт-чек."]
      : editedAccepted === 0 && draftedArticles > 0
        ? ["Редактура ещё не принята ни на одной статье."]
        : [],
    {
      inReview: draftedArticles,
      factChecked,
      editedAccepted,
      checked: checkedArticles,
    },
  );

  // 9. Готовый материал
  pushStep(
    "final",
    approvedArticles > 0,
    draftedArticles > 0,
    [],
    approvedArticles === 0 && draftedArticles > 0 ? ["Ни одна статья ещё не утверждена."] : [],
    { approved: approvedArticles, pipelineApproved: criticPassed },
  );

  const doneCount = steps.filter((step) => step.status === "done").length;
  const currentStepKey =
    steps.find((step) => step.status === "in-progress" || step.status === "blocked" || step.status === "todo")?.key ?? null;

  return {
    steps,
    doneCount,
    totalCount: WORKSPACE_STEP_DEFS.length,
    progress: Math.round((doneCount / WORKSPACE_STEP_DEFS.length) * 100),
    currentStepKey,
  };
}

function defsIndex(key: string): number {
  return WORKSPACE_STEP_DEFS.findIndex((step) => step.key === key);
}
