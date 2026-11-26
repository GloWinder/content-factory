import type { ComprehensiveFindingInput } from "@/lib/validation";

export const RESEARCH_HEARTBEAT_TIMEOUT_MS = 5 * 60 * 1000;

export type ResearchDisplayState =
  | "QUEUED"
  | "RUNNING"
  | "WAITING_FOR_AGENT"
  | "WAITING_FOR_MANUAL_ACTION"
  | "PAUSED"
  | "FAILED"
  | "STALLED"
  | "COMPLETED";

const LABELS: Record<ResearchDisplayState, string> = {
  QUEUED: "В очереди — ожидает свободного исполнителя",
  RUNNING: "Выполняется — исполнитель обрабатывает блок",
  WAITING_FOR_AGENT: "Автоматический исполнитель не запущен",
  WAITING_FOR_MANUAL_ACTION: "Требуется действие пользователя",
  PAUSED: "Поставлено на паузу",
  FAILED: "Исполнитель завершился с ошибкой",
  STALLED: "Heartbeat отсутствует — исполнитель не отвечает",
  COMPLETED: "Завершено — все обязательные блоки обработаны",
};

export function isHeartbeatStale(
  lastHeartbeatAt: Date | null,
  now: Date,
  timeoutMs = RESEARCH_HEARTBEAT_TIMEOUT_MS,
) {
  if (!lastHeartbeatAt) return true;
  return now.getTime() - lastHeartbeatAt.getTime() > timeoutMs;
}

export function resolveResearchDisplayStatus(input: {
  status: string;
  workerState: string;
  lastHeartbeatAt: Date | null;
  now?: Date;
  heartbeatTimeoutMs?: number;
}): { state: ResearchDisplayState; label: string; canStartFixtureWorker: boolean } {
  const now = input.now ?? new Date();
  let state: ResearchDisplayState;
  switch (input.status) {
    case "completed": state = "COMPLETED"; break;
    case "waiting_manual": state = "WAITING_FOR_MANUAL_ACTION"; break;
    case "paused": state = "PAUSED"; break;
    case "failed": state = "FAILED"; break;
    case "stalled": state = "STALLED"; break;
    case "queued": state = "QUEUED"; break;
    case "waiting_for_agent": state = "WAITING_FOR_AGENT"; break;
    case "running":
      state = input.workerState !== "RUNNING" || isHeartbeatStale(input.lastHeartbeatAt, now, input.heartbeatTimeoutMs)
        ? "STALLED"
        : "RUNNING";
      break;
    default: state = "WAITING_FOR_AGENT";
  }
  if (input.status === "running" && input.workerState !== "RUNNING" && !input.lastHeartbeatAt) {
    state = "WAITING_FOR_AGENT";
  }
  return {
    state,
    label: LABELS[state],
    canStartFixtureWorker: ["QUEUED", "WAITING_FOR_AGENT", "STALLED", "FAILED"].includes(state),
  };
}

export type FixtureContext = {
  productService: string;
  targetAudience: string;
  region: string;
  channel?: string | null;
  contentGoal?: string | null;
  seedQueries?: string | null;
  competitors?: string | null;
};

export type FixtureFinding = ComprehensiveFindingInput & {
  dataOrigin: "FIXTURE";
  usefulFor: string;
};

export function resolveResearchAudience(input: {
  manualOverride?: string | null;
  researchAudience?: string | null;
  projectAudience?: string | null;
}) {
  return (input.manualOverride || input.researchAudience || input.projectAudience || "Аудитория проекта уточняется").trim();
}

export function marketCompletenessFor(dataOrigin: string) {
  return dataOrigin === "FIXTURE" ? "DEMO_ONLY" : "NOT_EVALUATED";
}

export function evidenceExplanation(evidenceLevel: string, dataOrigin: string) {
  const marketCompleteness = marketCompletenessFor(dataOrigin);
  if (dataOrigin === "FIXTURE") {
    switch (evidenceLevel) {
      case "FOUND":
        return {
          short: "Тестовый пример. Реальный источник не запрашивался.",
          detail: "Демонстрационный пример подтверждённой находки. Реальный источник не запрашивался.",
          marketCompleteness,
        };
      case "INFERRED":
        return {
          short: "Демонстрационный аналитический вывод.",
          detail: "Демонстрационный аналитический вывод. Реальный источник не запрашивался.",
          marketCompleteness,
        };
      case "EXPERT":
        return {
          short: "Демонстрационная экспертная гипотеза.",
          detail: "Демонстрационная экспертная гипотеза. Она не подтверждена внешним источником.",
          marketCompleteness,
        };
      case "UNKNOWN":
        return {
          short: "Данных недостаточно. Требуется проверка.",
          detail: "Демонстрационный вопрос, по которому данных недостаточно. Требуется проверка по реальным источникам.",
          marketCompleteness,
        };
    }
  }
  if (evidenceLevel === "EXPERT") {
    const short = dataOrigin === "USER_INPUT"
      ? "Экспертное утверждение пользователя."
      : dataOrigin === "SAVED_PROJECT_DATA"
        ? "Экспертное знание проекта."
        : dataOrigin === "MANUAL"
          ? "Экспертное утверждение, добавленное вручную."
          : "Экспертное утверждение.";
    return { short, detail: short, marketCompleteness };
  }
  const realLabels: Record<string, string> = {
    FOUND: "FOUND — найдено в источнике",
    INFERRED: "INFERRED — аналитический вывод",
    EXPERT: "EXPERT — экспертное утверждение",
    UNKNOWN: "UNKNOWN — данных недостаточно",
  };
  const short = realLabels[evidenceLevel] ?? evidenceLevel;
  return { short, detail: short, marketCompleteness };
}

const GENERIC_PLACEHOLDERS = new Set([
  "Частотный запрос аудитории", "Похожий запрос", "Сезонный запрос", "Данные не собраны",
  "Повторяющийся заголовок в выдаче", "Пробел в сниппете", "Возможный интент", "Позиция неизвестна",
  "Заголовок конкурента", "Повторяющийся раздел", "Экспертное наблюдение", "Просмотры неизвестны",
  "Узнаваемая боль", "Прямое свидетельство", "Возможная причина", "Доказательств недостаточно",
  "Потребность в ясном ответе", "Потребность в примере", "Приоритет не проверен",
  "Решение конкурента", "Слабое место решения", "Экспертная гипотеза", "Результат неизвестен",
  "Не раскрытый практический шаг", "Отсутствующий пример", "Короткий ответ на вопрос", "Пробел требует проверки",
]);

export function isGenericFixtureTitle(title: string) {
  return GENERIC_PLACEHOLDERS.has(title.trim());
}

type FixtureSeed = { title: string; evidence: "FOUND" | "INFERRED" | "EXPERT" | "UNKNOWN"; usefulFor: string };

const RECIPE_SCENARIO: Record<string, FixtureSeed[]> = {
  wordstat: [
    { title: "что приготовить из того что есть в холодильнике", evidence: "FOUND", usefulFor: "Использовать как основную формулировку запроса и заголовок статьи." },
    { title: "быстрый ужин из простых продуктов", evidence: "FOUND", usefulFor: "Показать, что блюдо готовится без покупок и сложных ингредиентов." },
    { title: "что приготовить из остатков курицы", evidence: "INFERRED", usefulFor: "Добавить раздел о повторном использовании остатков." },
    { title: "рецепт из продуктов которые есть дома", evidence: "FOUND", usefulFor: "Сформулировать обещание статьи через доступные продукты." },
  ],
  serp: [
    { title: "Подборки быстрых рецептов", evidence: "FOUND", usefulFor: "Сравнить формат подборки с форматом пошагового выбора рецепта." },
    { title: "Рецепты по конкретным ингредиентам", evidence: "FOUND", usefulFor: "Показать, как пользователь ищет блюдо по наличным продуктам." },
    { title: "Списки блюд «за 20 минут»", evidence: "INFERRED", usefulFor: "Учесть ограничение времени в заголовке и структуре." },
    { title: "Статьи об использовании остатков", evidence: "FOUND", usefulFor: "Выявить повторяющуюся боль и сделать её углом материала." },
    { title: "Калькуляторы рецептов по имеющимся продуктам", evidence: "INFERRED", usefulFor: "Предложить практический интерактивный блок в статье." },
  ],
  competitors: [
    { title: "Сайт с рецептами по одному ингредиенту", evidence: "INFERRED", usefulFor: "Показать сильную сторону: простой вход; слабую — нет замен." },
    { title: "Сервис подбора рецепта по списку продуктов", evidence: "INFERRED", usefulFor: "Сравнить с подходом Factory и найти отсутствующие ограничения по времени." },
    { title: "Статья-подборка быстрых ужинов", evidence: "INFERRED", usefulFor: "Отметить слабую сторону: нет выбора по числу порций." },
    { title: "Блог об использовании остатков еды", evidence: "INFERRED", usefulFor: "Использовать тему остатков как самостоятельный угол." },
  ],
  pains: [
    { title: "Нет времени идти в магазин", evidence: "EXPERT", usefulFor: "Предлагать рецепты из доступных продуктов с приготовлением до 30 минут." },
    { title: "Продукты остаются и портятся", evidence: "EXPERT", usefulFor: "Добавить блок об остатке срока хранения и безопасном использовании." },
    { title: "Сложно придумать блюдо из случайного набора продуктов", evidence: "EXPERT", usefulFor: "Дать алгоритм: ингредиент → замена → способ приготовления." },
    { title: "Семья устала от одинаковых блюд", evidence: "INFERRED", usefulFor: "Включить варианты замены и разные быстрые форматы." },
    { title: "Нет одного ингредиента из выбранного рецепта", evidence: "EXPERT", usefulFor: "Добавить таблицу замен ингредиентов." },
    { title: "Нужно быстро приготовить ужин после работы", evidence: "EXPERT", usefulFor: "Структурировать статью по времени: 15, 20 и 30 минут." },
  ],
  needs: [
    { title: "Получить рецепт по имеющимся продуктам", evidence: "EXPERT", usefulFor: "Сделать первый экран статьи про вход по ингредиентам." },
    { title: "Уложиться в 20–30 минут", evidence: "EXPERT", usefulFor: "Указать время в заголовке и у каждого рецепта." },
    { title: "Найти замену отсутствующему ингредиенту", evidence: "EXPERT", usefulFor: "Добавить отдельную таблицу замен." },
    { title: "Использовать продукты до истечения срока", evidence: "INFERRED", usefulFor: "Объяснить, какие остатки использовать небезопасно." },
    { title: "Выбрать блюдо по сложности и времени", evidence: "INFERRED", usefulFor: "Добавить критерии выбора вместо одной подборки." },
    { title: "Получить понятную пошаговую инструкцию", evidence: "EXPERT", usefulFor: "Каждый рецепт писать как последовательность проверяемых шагов." },
  ],
  solutions: [
    { title: "Случайный набор продуктов → подбор рецепта по ингредиентам", evidence: "INFERRED", usefulFor: "Что работает: быстрый вход. Не хватает: учёта времени и порций. Неизвестно: реальная точность подбора. Factory может добавить выбор времени и замены." },
    { title: "Мало времени → подборки блюд до 20–30 минут", evidence: "INFERRED", usefulFor: "Что работает: понятное обещание. Не хватает: ограниченного времени и замен. Неизвестно: реальное время приготовления. Factory может показать шаги по минутам." },
    { title: "Отсутствует ингредиент → таблица замен", evidence: "EXPERT", usefulFor: "Что работает: снимает барьер. Не хватает: ограничений по вкусу. Неизвестно: полнота таблицы. Factory может добавить 2–3 замены на ингредиент." },
    { title: "Остатки портятся → рецепты повторного использования", evidence: "INFERRED", usefulFor: "Что работает: уменьшает отходы. Не хватает: безопасности. Неизвестно: сроки хранения. Factory может явно отметить небезопасные остатки." },
  ],
  gaps: [
    { title: "Конкуренты требуют слишком точный набор продуктов", evidence: "INFERRED", usefulFor: "Сделать пробел основным углом: рецепт из того, что уже есть." },
    { title: "Редко предлагают несколько замен ингредиента", evidence: "INFERRED", usefulFor: "Добавить таблицу замен в каждый рецепт." },
    { title: "Не учитывают количество порций", evidence: "INFERRED", usefulFor: "Показать расчёт на 1, 2 и 4 порции." },
    { title: "Не учитывают оставшееся время хранения", evidence: "INFERRED", usefulFor: "Добавить пометку о сроках и безопасности." },
    { title: "Не объясняют, какие остатки использовать небезопасно", evidence: "UNKNOWN", usefulFor: "Вынести предупреждение в отдельный блок статьи." },
    { title: "Не позволяют выбрать время и сложность блюда", evidence: "INFERRED", usefulFor: "Добавить фильтр по времени и сложности." },
    { title: "Дают подборку, но не помогают выбрать один рецепт", evidence: "INFERRED", usefulFor: "Закрыть пробел сценарием выбора по наличным продуктам." },
  ],
};

function recipeScenario(context?: FixtureContext | null) {
  if (!context) return false;
  return /рецепт|приготовить|холодильник|ужин|product/i.test(context.productService);
}

function genericSeeds(blockKey: string, context: FixtureContext): FixtureSeed[] {
  const product = context.productService.slice(0, 90);
  const audience = context.targetAudience;
  const region = context.region;
  const seeds: FixtureSeed[] = [
    { title: `Как выбрать подход к теме «${product}»`, evidence: "INFERRED", usefulFor: `Сформулировать угол для аудитории «${audience}».` },
    { title: `Что важно аудитории «${audience}» в регионе ${region}`, evidence: "EXPERT", usefulFor: "Использовать как боль и потребность в Brief." },
    { title: `Как практически раскрыть тему «${product}»`, evidence: "INFERRED", usefulFor: "Построить структуру статьи из практических шагов." },
    { title: "Реальные данные по запросу не собраны", evidence: "UNKNOWN", usefulFor: "Не выдавать гипотезу за подтверждённый спрос." },
  ];
  return seeds.map((item, index) => blockKey === "pains" || blockKey === "needs"
    ? { ...item, evidence: (index === 3 ? "UNKNOWN" : "EXPERT") as FixtureSeed["evidence"] }
    : item);
}

export function fixtureFindingsForBlock(
  blockKey: string,
  blockLimit: number,
  remainingTotal: number,
  context?: FixtureContext | null,
): FixtureFinding[] {
  const knownBlockKeys = ["wordstat", "serp", "competitors", "pains", "needs", "solutions", "gaps"];
  if (!knownBlockKeys.includes(blockKey)) return [];
  const fallback: FixtureSeed[] = [
    { title: "Частотный запрос аудитории", evidence: "FOUND", usefulFor: "Проверить структуру данных без реального источника." },
    { title: "Похожий запрос", evidence: "EXPERT", usefulFor: "Проверить структуру данных без реального источника." },
    { title: "Возможный интент", evidence: "INFERRED", usefulFor: "Проверить структуру данных без реального источника." },
    { title: "Данные не собраны", evidence: "UNKNOWN", usefulFor: "Показать отсутствие реальных данных." },
  ];
  const seeds = recipeScenario(context)
    ? RECIPE_SCENARIO[blockKey]
    : context ? genericSeeds(blockKey, context) : fallback;
  if (!seeds) return [];
  const limit = Math.max(0, Math.min(blockLimit, remainingTotal));
  return seeds.slice(0, limit).map((seed) => ({
    title: seed.title,
    summary: "Пример по заданной теме; внешние источники не вызывались.",
    category: blockKey,
    evidenceLevel: seed.evidence,
    sourceUrl: undefined,
    payload: { dataOrigin: "FIXTURE", audience: context?.targetAudience ?? null, region: context?.region ?? null },
    dataOrigin: "FIXTURE" as const,
    usefulFor: seed.usefulFor,
  }));
}
