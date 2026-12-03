import type { BrandProfile, Channel, Project } from "@prisma/client";

export type BrandFieldKey =
  | "siteUrl"
  | "businessDescription"
  | "productsServices"
  | "targetAudience"
  | "decisionMakers"
  | "geography"
  | "clientProblems"
  | "clientNeeds"
  | "advantages"
  | "expertiseAreas"
  | "realCases"
  | "knownCompetitors"
  | "desiredTone"
  | "visualStyle"
  | "forbiddenTopics"
  | "primaryCta"
  | "cmsUsed"
  | "publicationFrequency"
  | "approvalWorkflow";

export type BrandStep = {
  number: number;
  id: string;
  field: BrandFieldKey | "projectName";
  title: string;
  question: string;
  hint: string;
  placeholder: string;
  multiline: boolean;
  important: boolean;
  group: string;
  file: string;
  todoHint: string;
  /** Блок расширения: шаг скрыт, если блок не включён для типа проекта. */
  block?: "commercial" | "expertise" | "education" | "community" | "reputation";
  /** Основной вопрос только для B2B-типов проекта. */
  b2bOnly?: boolean;
};

const GROUP = {
  outline: "Основа контента",
  business: "Основа контента",
  audience: "Аудитория и рынок",
  position: "Что получает читатель",
  content: "Темы, предложения и услуги",
  process: "Публикация и процесс",
  commercial: "Коммерческие цели",
  research: "Исследование аудитории и темы",
} as const;

export const BRAND_STEPS: readonly BrandStep[] = [
  {
    number: 1,
    id: "project-name",
    field: "projectName",
    title: "Название проекта",
    question: "Как называется проект?",
    hint: "Рабочее название контент-завода или бренда. Оно попадёт в заголовки файлов и интерфейс.",
    placeholder: "Например: Пульс — операционная аналитика",
    multiline: false,
    important: true,
    group: GROUP.outline,
    file: "01-project.md",
    todoHint: "Укажите название проекта.",
  },
  {
    number: 2,
    id: "site-url",
    field: "siteUrl",
    title: "Адрес сайта",
    question: "Какой у проекта основной сайт?",
    hint: "Полный адрес, если он есть. Если сайта нет — оставьте пусто, поле станет TODO.",
    placeholder: "https://example.com",
    multiline: false,
    important: true,
    group: GROUP.outline,
    file: "01-project.md",
    todoHint: "Укажите основной адрес сайта.",
  },
  {
    number: 3,
    id: "business-description",
    field: "businessDescription",
    title: "Описание бизнеса",
    question: "Чем занимается компания?",
    hint: "Что продаёт, на каком рынке работает, какую задачу решает. Только факты, без догадок.",
    placeholder: "Опишите бизнес так, как он есть. Не придумывайте рынки и цифры.",
    multiline: true,
    important: true,
    group: GROUP.business,
    file: "02-business.md",
    todoHint: "Опишите бизнес: чем занимается компания и на каком рынке работает.",
  },
  {
    number: 4,
    id: "products-services",
    field: "productsServices",
    title: "Темы, предложения и услуги",
    question: "Что вы продаёте или предлагаете?",
    hint: "Перечислите реальные темы, продукты, услуги и форматы работы. Без вымышленных позиций. Для личного блога это необязательный блок.",
    placeholder: "Продукт 1 — что это и для кого. Продукт 2 — ...",
    multiline: true,
    important: true,
    group: GROUP.business,
    block: "commercial",
    file: "03-products-services.md",
    todoHint: "Перечислите продукты и услуги, которые реально продаются.",
  },
  {
    number: 5,
    id: "target-audience",
    field: "targetAudience",
    title: "Целевая аудитория",
    question: "Для кого производим контент?",
    hint: "Сегменты, отрасли, роли, размер бизнеса. Если данных нет — оставьте TODO.",
    placeholder: "Сегмент, роль, отрасль, размер компании.",
    multiline: true,
    important: true,
    group: GROUP.audience,
    file: "04-audience.md",
    todoHint: "Опишите целевую аудиторию: сегменты, отрасли и роли.",
  },
  {
    number: 6,
    id: "decision-makers",
    field: "decisionMakers",
    title: "Лица, принимающие решение",
    question: "Кто принимает решение о покупке и влияет на него?",
    hint: "Роли, а не имена: кто инициирует, кто согласует, кто платит. Не выдумывайте людей.",
    placeholder: "Роль 1 — что решает. Роль 2 — что согласует.",
    multiline: true,
    important: true,
    group: GROUP.audience,
    block: "commercial",
    b2bOnly: true,
    file: "05-decision-makers.md",
    todoHint: "Перечислите роли, которые принимают и согласуют решение.",
  },
  {
    number: 7,
    id: "geography",
    field: "geography",
    title: "География",
    question: "Где работает компания?",
    hint: "Страны, регионы, города или «онлайн без ограничений». Только фактическая география.",
    placeholder: "Россия, Москва и область; или онлайн.",
    multiline: true,
    important: true,
    group: GROUP.audience,
    file: "06-geography.md",
    todoHint: "Укажите реальную географию работы.",
  },
  {
    number: 8,
    id: "client-problems",
    field: "clientProblems",
    title: "Основные проблемы клиентов",
    question: "С какими проблемами приходят читатели?",
    hint: "Боли до покупки и после. Если есть данные исследования — перенесите факты, не домысливайте.",
    placeholder: "Проблема 1. Проблема 2. Что происходит, если её не решать.",
    multiline: true,
    important: true,
    group: GROUP.audience,
    file: "07-problems.md",
    todoHint: "Опишите проблемы читателей, подтверждённые практикой или исследованием.",
  },
  {
    number: 9,
    id: "client-needs",
    field: "clientNeeds",
    title: "Основные потребности клиентов",
    question: "Что клиентам нужно на самом деле?",
    hint: "Результат, который они хотят получить. Отличайте потребность от продукта.",
    placeholder: "Потребность 1 — какой результат нужен. Потребность 2 — ...",
    multiline: true,
    important: true,
    group: GROUP.audience,
    file: "08-needs.md",
    todoHint: "Опишите потребности клиентов и желаемый результат.",
  },
  {
    number: 10,
    id: "advantages",
    field: "advantages",
    title: "Что получает читатель",
    question: "Что читатель получает, читая ваш материал?",
    hint: "Только подтверждаемые выгоды и результаты. Не придумывайте награды, цифры и опыт.",
    placeholder: "Выгода — чем подтверждается. Если подтверждения нет, лучше не писать.",
    multiline: true,
    important: true,
    group: GROUP.position,
    block: "commercial",
    file: "09-advantages.md",
    todoHint: "Перечислите подтверждённые преимущества. Без вымышленных цифр и наград.",
  },
  {
    number: 11,
    id: "expertise-areas",
    field: "expertiseAreas",
    title: "Экспертные направления",
    question: "В каких темах компания действительно разбирается?",
    hint: "Темы, где есть практика и люди, способные дать экспертный ответ.",
    placeholder: "Направление 1 — кто эксперт. Направление 2 — ...",
    multiline: true,
    important: true,
    group: GROUP.position,
    file: "10-expertise.md",
    todoHint: "Перечислите экспертные направления и носителей экспертизы.",
  },
  {
    number: 12,
    id: "real-cases",
    field: "realCases",
    title: "Реальные кейсы",
    question: "Какие реальные кейсы можно упоминать?",
    hint: "Только подтверждённые кейсы: клиент, задача, что сделали, результат. Не создавайте вымышленные.",
    placeholder: "Кейс 1: клиент (если можно назвать), задача, решение, результат. Если кейсов нет — оставьте пусто.",
    multiline: true,
    important: true,
    group: GROUP.position,
    block: "commercial",
    file: "11-cases.md",
    todoHint: "Добавьте реальные кейсы. Если их нет — оставьте TODO, не придумывайте.",
  },
  {
    number: 13,
    id: "known-competitors",
    field: "knownCompetitors",
    title: "Известные конкуренты",
    question: "Кого компания считает конкурентами?",
    hint: "Названия и, если известно, ссылки. Не додумывайте конкурентов «для полноты».",
    placeholder: "Конкурент 1 — ссылка. Конкурент 2 — ссылка.",
    multiline: true,
    important: true,
    group: GROUP.position,
    file: "12-competitors.md",
    todoHint: "Перечислите известных конкурентов со ссылками, если они есть.",
  },
  {
    number: 14,
    id: "desired-tone",
    field: "desiredTone",
    title: "Желаемый стиль текста",
    question: "Как должен звучать текст?",
    hint: "Например: спокойно и доказательно, без канцелярита, с примерами. Это редакционное требование.",
    placeholder: "Тон, обращение, чего избегать.",
    multiline: true,
    important: true,
    group: GROUP.content,
    file: "13-tone-of-voice.md",
    todoHint: "Опишите желаемый тон и стиль текста.",
  },
  {
    number: 15,
    id: "visual-style",
    field: "visualStyle",
    title: "Визуальный стиль",
    question: "Как должны выглядеть иллюстрации и обложки?",
    hint: "Цвета, композиция, референсы, чего избегать. Генерация изображений в MVP отключена.",
    placeholder: "Палитра, тип графики, запреты по визуалу.",
    multiline: true,
    important: true,
    group: GROUP.content,
    file: "14-visual-style.md",
    todoHint: "Опишите визуальный стиль и ограничения.",
  },
  {
    number: 16,
    id: "forbidden-topics",
    field: "forbiddenTopics",
    title: "Запрещённые темы и утверждения",
    question: "Что нельзя писать и утверждать?",
    hint: "Юридические, репутационные и фактические запреты. Например: не обещать гарантированный результат.",
    placeholder: "Запрет 1. Запрет 2. Почему нельзя.",
    multiline: true,
    important: true,
    group: GROUP.content,
    file: "15-restrictions.md",
    todoHint: "Перечислите запрещённые темы, формулировки и утверждения.",
  },
  {
    number: 17,
    id: "primary-cta",
    field: "primaryCta",
    title: "Основное целевое действие",
    question: "Что читатель должен сделать после статьи?",
    hint: "Одно главное действие: заявка, звонок, подписка, скачивание. Без выдуманных акций. Кампании будут реализованы на следующем этапе.",
    placeholder: "Например: оставить заявку на аудит данных.",
    multiline: true,
    important: true,
    group: GROUP.content,
    block: "commercial",
    file: "16-primary-cta.md",
    todoHint: "Укажите основное целевое действие читателя.",
  },
  {
    number: 18,
    id: "cms",
    field: "cmsUsed",
    title: "Используемая CMS",
    question: "Куда публикуются материалы?",
    hint: "CMS, блог-платформа или ручная публикация. Реальная интеграция в MVP отключена.",
    placeholder: "Например: WordPress, Tilda, 1С-Битрикс, публикация вручную.",
    multiline: true,
    important: true,
    group: GROUP.process,
    file: "17-cms.md",
    todoHint: "Укажите CMS или способ публикации.",
  },
  {
    number: 19,
    id: "publication-frequency",
    field: "publicationFrequency",
    title: "Частота публикаций",
    question: "Как часто планируются публикации?",
    hint: "Ритм, который команда реально выдержит. Это план, а не обещание результата.",
    placeholder: "Например: 2 статьи в месяц.",
    multiline: true,
    important: true,
    group: GROUP.process,
    file: "18-publication-frequency.md",
    todoHint: "Укажите реалистичную частоту публикаций.",
  },
  {
    number: 20,
    id: "approval-workflow",
    field: "approvalWorkflow",
    title: "Порядок согласования материалов",
    question: "Кто и как согласует статьи?",
    hint: "Роли на этапах: черновик, факт-чек, SEO, финальное ревью. Без вымышленных сотрудников.",
    placeholder: "Кто пишет → кто проверяет факты → кто утверждает → кто публикует.",
    multiline: true,
    important: true,
    group: GROUP.process,
    file: "19-approval-workflow.md",
    todoHint: "Опишите порядок согласования и роли на каждом этапе.",
  },
] as const;

export const BRAND_STEP_BY_ID = new Map(BRAND_STEPS.map((step) => [step.id, step]));
export const BRAND_STEP_BY_FIELD = new Map(BRAND_STEPS.map((step) => [step.field, step]));

export const BRAND_FIELD_KEYS: readonly BrandFieldKey[] = BRAND_STEPS.map(
  (step) => step.field,
).filter((field): field is BrandFieldKey => field !== "projectName");

export type BrandProfileData = Partial<Record<BrandFieldKey, string | null>>;

export function readProfileValue(
  profile: BrandProfileData | null | undefined,
  key: BrandFieldKey,
): string {
  return (profile?.[key] ?? "").trim();
}

export function isFilled(value: string | null | undefined): boolean {
  return Boolean(value && value.trim());
}

export function missingFields(profile: BrandProfileData | null | undefined): BrandStep[] {
  return BRAND_STEPS.filter((step) => {
    if (step.field === "projectName") return false;
    return !isFilled(profile?.[step.field] ?? null);
  });
}

export function completedStepIds(profile: BrandProfileData | null | undefined): string[] {
  return BRAND_STEPS.filter((step) => {
    if (step.field === "projectName") return false;
    return isFilled(profile?.[step.field] ?? null);
  }).map((step) => step.id);
}

function valueOrTodo(value: string | null | undefined, step: BrandStep): string {
  if (isFilled(value)) return value!.trim();
  return `> **TODO:** ${step.todoHint}\n>\n> Поле не заполнено. Не придумывайте данные: укажите факты в мастере \`/setup\` или в разделе «Бренд».`;
}

function header(step: BrandStep, projectName: string): string {
  const status = "—";
  return `<!-- generated by Content Factory. Не редактируйте вручную: изменения перезапишутся. -->
# ${String(step.number).padStart(2, "0")}. ${step.title}

- Проект: ${projectName}
- Поле: \`${step.field}\`
- Источник: мастер настройки проекта
- Статус: ${status}
`;
}

export function renderBrandFile(
  step: BrandStep,
  project: Pick<Project, "name" | "slug" | "description" | "mission" | "siteUrl" | "defaultLocale">,
  profile: BrandProfileData | null | undefined,
): string {
  if (step.field === "projectName") {
    const description = isFilled(project.description)
      ? project.description!.trim()
      : "> **TODO:** добавьте краткое описание проекта в карточке проекта.";
    return `<!-- generated by Content Factory. Не редактируйте вручную: изменения перезапишутся. -->
# 01. Проект

- Название: ${project.name}
- Slug: \`${project.slug}\`
- Локаль: ${project.defaultLocale}
- Сайт: ${isFilled(project.siteUrl) ? project.siteUrl : "TODO: адрес сайта не указан"}

## Описание

${description}

## Миссия

${isFilled(project.mission) ? project.mission!.trim() : "> **TODO:** миссия не сформулирована."}
`;
  }

  const value = profile?.[step.field] ?? null;
  const status = isFilled(value) ? "заполнено" : "TODO";
  const body = header(step, project.name).replace("Статус: —", `Статус: ${status}`);

  return `${body}
## Вопрос

${step.question}

## Ответ

${valueOrTodo(value, step)}
`;
}

export type ChannelData = Pick<
  Channel,
  "name" | "type" | "url" | "platform" | "description" | "audience" | "status" | "priority"
>;

export function channelTypeLabel(type: string): string {
  const labels: Record<string, string> = {
    site: "Сайт / блог",
    blog: "Блог",
    social_group: "Группа в соцсети",
    telegram: "Telegram",
    vk: "ВКонтакте",
    dzen: "Дзен",
    youtube: "YouTube",
    other: "Другое",
  };
  return labels[type] ?? type;
}

export function renderChannelsFile(projectName: string, channels: ChannelData[]): string {
  const body =
    channels.length === 0
      ? `> **TODO:** добавьте каналы публикации: сайт, блог, группу в соцсети или канал в мессенджере.
>
> Не придумывайте площадки: укажите только те, где проект действительно планирует публиковаться.`
      : channels
          .map(
            (channel, index) => `## ${index + 1}. ${channel.name}

- Тип: ${channelTypeLabel(channel.type)}
- Платформа: ${channel.platform ?? "—"}
- Ссылка: ${channel.url ?? "TODO: ссылка не указана"}
- Аудитория канала: ${channel.audience ?? "TODO: аудитория не указана"}
- Статус: ${channel.status}
- Приоритет: P${channel.priority}

${channel.description?.trim() || "> **TODO:** описание канала не заполнено."}`,
          )
          .join("\n\n");

  return `<!-- generated by Content Factory. -->
# 20. Каналы публикации

- Проект: ${projectName}
- Каналов: ${channels.length}

Каналы — это сайты, блоги, группы в соцсетях и каналы в мессенджерах, куда публикуются статьи проекта.

${body}
`;
}

export type MarketSummary = {
  topKeywords: { phrase: string; frequency: number | null; cluster: string | null }[];
  pains: { title: string; severity: number; description: string | null }[];
  needs: { title: string; priority: number }[];
  competitors: {
    name: string;
    strengths: string | null;
    weaknesses: string | null;
    solutions: string[];
  }[];
  improvements: { title: string; opportunity: string | null; priority: number }[];
  runs: { name: string; status: string; region: string; keywords: number }[];
};

export function renderMarketFile(projectName: string, market: MarketSummary): string {
  const todo = (text: string) => `> **TODO:** ${text}`;
  const keywords =
    market.topKeywords.length === 0
      ? todo("нет импортированных ключевых фраз. Запустите исследование Wordstat.")
      : market.topKeywords
          .map(
            (item, index) =>
              `${index + 1}. ${item.phrase} — ${item.frequency ?? "частота не указана"}${
                item.cluster ? ` (${item.cluster})` : ""
              }`,
          )
          .join("\n");

  const pains =
    market.pains.length === 0
      ? todo("боли не зафиксированы. Добавьте их в исследовании рынка.")
      : market.pains
          .map(
            (pain) =>
              `- ${pain.title} — важность ${pain.severity}/5${
                pain.description ? `: ${pain.description}` : ""
              }`,
          )
          .join("\n");

  const competitors =
    market.competitors.length === 0
      ? todo("конкуренты не зафиксированы. Добавьте их в мастере или исследовании.")
      : market.competitors
          .map(
            (competitor) => `### ${competitor.name}

- Сильные стороны: ${competitor.strengths ?? "TODO: не указаны"}
- Слабые стороны: ${competitor.weaknesses ?? "TODO: не указаны"}
- Как решает боли: ${
              competitor.solutions.length > 0
                ? competitor.solutions.join("; ")
                : "TODO: решения не зафиксированы"
            }`,
          )
          .join("\n\n");

  const improvements =
    market.improvements.length === 0
      ? todo("возможности улучшения не зафиксированы. Добавьте контент-гэпы.")
      : market.improvements
          .map(
            (gap) =>
              `- ${gap.title} (P${gap.priority}): ${gap.opportunity ?? "TODO: возможность не описана"}`,
          )
          .join("\n");

  return `<!-- generated by Content Factory. Данные из исследований проекта. -->
# 21. Исследование рынка

- Проект: ${projectName}
- Исследований: ${market.runs.length}

## Запуски исследований

${
  market.runs.length === 0
    ? todo("исследований ещё не было.")
    : market.runs
        .map((run) => `- ${run.name} — ${run.status}, ${run.region}, фраз: ${run.keywords}`)
        .join("\n")
}

## Топовые темы и запросы

${keywords}

## Боли аудитории

${pains}

## Потребности

${
  market.needs.length === 0
    ? todo("потребности не зафиксированы.")
    : market.needs.map((need) => `- ${need.title} (P${need.priority})`).join("\n")
}

## Конкуренты и их решения

${competitors}

## Что можно улучшить у конкурентов

${improvements}
`;
}

export function buildBrandBundle(files: Record<string, string>): string {
  return Object.entries(files)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, content]) => `\n\n<!-- ===== ${name} ===== -->\n\n${content}`)
    .join("");
}

export function brandStatus(profile: BrandProfile | null | undefined): {
  filled: number;
  total: number;
  percent: number;
  missing: BrandStep[];
} {
  const total = BRAND_FIELD_KEYS.length;
  const missing = missingFields(profile);
  const filled = total - missing.length;
  return { filled, total, percent: Math.round((filled / total) * 100), missing };
}
