import { TOPIC_FORMAT_LABELS, isTopicFormat } from "@/lib/topic-formats";

type DraftTopic = {
  title: string;
  targetQuery: string | null;
  additionalQueries: string | null;
  intent: string | null;
  segment: string | null;
  angle: string | null;
  gap: string | null;
  competitorSolutions: string | null;
  expertInfo: string | null;
  format: string;
};

type DraftDirection = {
  name: string;
  targetSegment: string | null;
  targetAudience: string | null;
  goal: string | null;
  commercialLink: string | null;
  expertise: string | null;
} | null;

type DraftPain = {
  title: string;
  description: string | null;
  context: string | null;
  consequences: string | null;
  openQuestions: string | null;
  solutionWeaknesses: string | null;
  evidenceLevel: string;
  searchIntent: string | null;
  solutions?: Array<{ title: string; competitor: { name: string } }>;
} | null;

type DraftNeed = {
  title: string;
  description: string | null;
} | null;

type DraftProduct = { name: string } | null;

export type BriefDraft = {
  title: string;
  segment: string;
  readerSituation: string;
  pain: string;
  need: string;
  searchIntent: string;
  expectedResult: string;
  mainQuery: string;
  additionalQueries: string;
  competitorSolutions: string;
  competitorWeaknesses: string;
  informationGap: string;
  uniqueAngle: string;
  metaTitle: string;
  metaDescription: string;
  h1: string;
  outline: string;
  faq: string;
  requiredSources: string;
  expertQuestions: string;
  practicalMaterials: string;
  cta: string;
  imagePlan: string;
  readinessCriteria: string;
  forbiddenClaims: string;
  goal: string;
  targetAudience: string;
  keyPoints: string;
  seoNotes: string;
};

function clip(value: string, max: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

function lines(values: Array<string | null | undefined>): string {
  return values.map((value) => value?.trim()).filter(Boolean).join("\n");
}

function splitQuestions(value: string | null | undefined): string[] {
  return (value ?? "")
    .split(/\n|;\s*/)
    .map((item) => item.replace(/^[-*\d.\s]+/, "").trim())
    .filter(Boolean);
}

function buildOutline(topic: DraftTopic, pain: DraftPain, need: DraftNeed): string {
  const format = isTopicFormat(topic.format) ? topic.format : "article";
  const labels = TOPIC_FORMAT_LABELS;
  const common = [
    "6. FAQ",
    "7. Что делать дальше",
  ];

  const byFormat: Record<string, string[]> = {
    instruction: [
      "1. Когда нужна эта инструкция",
      "2. Что подготовить",
      "   2.1. Данные и доступы",
      "   2.2. Участники и роли",
      "3. Пошаговый план",
      "   3.1. Первый этап",
      "   3.2. Второй этап",
      "   3.3. Проверка результата",
      "4. Типичные ошибки",
      "5. Чек-лист выполнения",
    ],
    comparison: [
      "1. По какому решению сравниваем варианты",
      "2. Критерии сравнения",
      "3. Варианты и их отличия",
      "   3.1. Вариант A",
      "   3.2. Вариант B",
      "4. Сводная таблица",
      "5. Кому какой вариант подходит",
    ],
    checklist: [
      "1. Зачем проверять",
      "2. Чек-лист",
      "   2.1. Данные",
      "   2.2. Процесс",
      "   2.3. Результат",
      "3. Как читать результат",
      "4. Что делать с найденными проблемами",
      "5. Повторная проверка",
    ],
    template: [
      "1. Что это за шаблон",
      "2. Когда использовать",
      "3. Поля и правила заполнения",
      "4. Пример заполнения",
      "5. Типичные ошибки",
    ],
    case: [
      "1. Контекст и исходная ситуация",
      "2. Задача",
      "3. Что сделали",
      "   3.1. Этапы",
      "   3.2. Роли и данные",
      "4. Результат",
      "5. Выводы и ограничения",
    ],
    faq: [
      "1. Короткие ответы на частые вопросы",
      "   1.1. Данные и процесс",
      "   1.2. Сроки и результат",
      "   1.3. Ошибки",
      "2. Когда нужен эксперт",
      "3. Что делать дальше",
    ],
    research: [
      "1. Исследовательский вопрос",
      "2. Метод и данные",
      "3. Что показали данные",
      "4. Выводы",
      "5. Ограничения и что проверить",
    ],
    review: [
      "1. Что обозреваем",
      "2. Критерии обзора",
      "3. Обзор вариантов",
      "4. Сравнение",
      "5. Выводы",
    ],
    calculator: [
      "1. Что считаем",
      "2. Допущения",
      "3. Формула расчёта",
      "4. Пример",
      "5. Как снизить затраты",
    ],
    landing: [
      "1. Ситуация и боль",
      "2. Решение",
      "3. Как это работает",
      "4. Доказательства и ограничения",
      "5. Кому подходит",
      "6. CTA",
    ],
    article: [
      "1. Ситуация читателя",
      "2. Почему проблема возникает",
      "   2.1. Причины",
      "   2.2. Последствия",
      "3. Подход к решению",
      "   3.1. Что сделать сначала",
      "   3.2. Как проверить результат",
      "4. Практика и примеры",
      "5. Типичные ошибки",
    ],
  };

  const body = byFormat[format] ?? byFormat.article;
  const context = [
    `Формат: ${labels[format] ?? format}.`,
    pain ? `Боль: ${pain.title}.` : null,
    need ? `Потребность: ${need.title}.` : null,
    topic.angle ? `Угол: ${topic.angle}.` : null,
  ]
    .filter(Boolean)
    .join(" ");
  return [context, "", ...body, ...common].join("\n");
}

function buildFaq(topic: DraftTopic, pain: DraftPain): string {
  const questions = splitQuestions(pain?.openQuestions);
  const standard = [
    "С чего начать, если проблема уже возникла?",
    "Какие данные нужны для проверки?",
    "Как понять, что решение сработало?",
    "Какие ошибки встречаются чаще всего?",
  ];
  const unique = [...new Set([...questions, ...standard])].slice(0, 6);
  return unique
    .map((question, index) => `${index + 1}. ${question}\n   TODO: ответить после экспертной проверки.`)
    .join("\n");
}

function buildExpertQuestions(topic: DraftTopic, pain: DraftPain): string {
  const fromPain = splitQuestions(pain?.openQuestions);
  const questions = [
    ...fromPain,
    `Какие цифры и факты вы можете подтвердить по теме «${topic.title}»?`,
    "Какой практический результат читатель может получить без дополнительных условий?",
    "Какие утверждения нельзя публиковать без дополнительной проверки?",
  ];
  if (pain?.evidenceLevel === "INFERRED") {
    questions.unshift(`Подтверждается ли гипотеза: ${pain.title}?`);
  }
  return [...new Set(questions)].slice(0, 6).join("\n");
}

function buildPracticalMaterials(topic: DraftTopic): string {
  const format = isTopicFormat(topic.format) ? topic.format : "article";
  const byFormat: Record<string, string> = {
    instruction: "Пошаговый план и чек-лист выполнения.",
    comparison: "Таблица сравнения и критерии выбора.",
    checklist: "Готовый чек-лист с отметками и пояснениями.",
    template: "Шаблон для скачивания или копирования.",
    case: "Схема кейса: исходная ситуация, действия, результат.",
    faq: "Подборка коротких ответов и ссылок на источники.",
    research: "Таблица данных и описание методологии.",
    review: "Сводная таблица обзора и критерии оценки.",
    calculator: "Расчётная модель с понятными допущениями.",
    landing: "Структура оффера и блок доказательств.",
    article: "Практический пример и список действий.",
  };
  const base = byFormat[format] ?? byFormat.article;
  return topic.expertInfo ? `${base}\nЭкспертная опора: ${topic.expertInfo}` : base;
}

function buildImagePlan(topic: DraftTopic, pain: DraftPain): string {
  return lines([
    "1. Обложка: визуализируют ситуацию читателя, без ложных цифр.",
    pain?.title ? `2. Схема: путь от проблемы «${pain.title}» к результату.` : null,
    "3. Практический блок: скриншот, таблица или пример из материала.",
    topic.format === "calculator" ? "4. Иллюстрация расчёта с подписанными допущениями." : null,
    "5. Не использовать чужие логотипы и стоковые графики без прав.",
  ]);
}

export function buildBriefDraft(input: {
  topic: DraftTopic;
  direction: DraftDirection;
  pain: DraftPain;
  need: DraftNeed;
  product: DraftProduct;
}): BriefDraft {
  const { topic, direction, pain, need, product } = input;
  const format = isTopicFormat(topic.format) ? topic.format : "article";
  const segment =
    topic.segment ??
    direction?.targetSegment ??
    direction?.targetAudience ??
    "TODO: указать сегмент аудитории";
  const searchIntent = topic.intent ?? pain?.searchIntent ?? "TODO: определить интент";
  const mainQuery = topic.targetQuery ?? "TODO: указать основной запрос";
  const expectedResult = need
    ? `Закрыть потребность: ${need.title}`
    : direction?.goal ?? "TODO: сформулировать ожидаемый результат";
  const readerSituation =
    pain?.context ?? pain?.description ?? "TODO: описать ситуацию читателя";
  const painText = pain
    ? [pain.title, pain.description].filter(Boolean).join(". ")
    : "TODO: указать боль";
  const needText = need
    ? [need.title, need.description].filter(Boolean).join(". ")
    : "TODO: указать потребность";
  const competitorSolutions =
    topic.competitorSolutions ??
    (pain?.solutions?.length
      ? pain.solutions
          .map((solution) => `${solution.competitor.name}: ${solution.title}`)
          .join("; ")
      : null) ??
    (pain?.solutionWeaknesses ? `Недостатки решений: ${pain.solutionWeaknesses}` : null) ??
    "TODO: изучить решения конкурентов";
  const informationGap = topic.gap ?? pain?.openQuestions ?? "TODO: определить пробел";
  const uniqueAngle = topic.angle ?? "TODO: определить уникальный угол";
  const metaTitle = clip(
    `${topic.title}${topic.targetQuery ? `: ${topic.targetQuery}` : ""}`,
    60,
  );
  const metaDescription = clip(
    topic.angle ??
      pain?.description ??
      need?.title ??
      `Разбор темы «${topic.title}»: ситуация, подход и практические шаги.`,
    160,
  );
  const cta = product
    ? `Попробовать «${product.name}»${direction?.commercialLink ? `: ${direction.commercialLink}` : ""}`
    : direction?.commercialLink ?? "TODO: согласовать CTA с продуктом";

  return {
    title: `ТЗ: ${topic.title}`,
    segment,
    readerSituation,
    pain: painText,
    need: needText,
    searchIntent,
    expectedResult,
    mainQuery,
    additionalQueries: topic.additionalQueries ?? "",
    competitorSolutions,
    competitorWeaknesses: pain?.solutionWeaknesses ?? "TODO: зафиксировать недостатки решений",
    informationGap,
    uniqueAngle,
    metaTitle,
    metaDescription,
    h1: topic.title,
    outline: buildOutline(topic, pain, need),
    faq: buildFaq(topic, pain),
    requiredSources: lines([
      `Wordstat: частотность и динамика по запросу «${mainQuery}».`,
      `SERP: выдача по запросу «${mainQuery}» и дополнительные запросы.`,
      `Конкуренты: ${competitorSolutions}.`,
      topic.expertInfo
        ? `Экспертиза компании: ${topic.expertInfo}.`
        : direction?.expertise
          ? `Экспертиза компании: ${direction.expertise}.`
          : null,
      "Экспертные ответы: см. обязательные вопросы ниже.",
      "Внутренние данные и документы проекта: только проверенные источники.",
    ]),
    expertQuestions: buildExpertQuestions(topic, pain),
    practicalMaterials: buildPracticalMaterials(topic),
    cta,
    imagePlan: buildImagePlan(topic, pain),
    readinessCriteria: lines([
      "Все обязательные разделы ТЗ заполнены.",
      "Основной и дополнительные запросы проверены по Wordstat.",
      "Выдача и решения конкурентов изучены, источники зафиксированы.",
      "Получены ответы на все обязательные вопросы эксперта.",
      "Title, description и H1 не обещают непроверенного результата.",
      "H2–H3 покрывают боль, потребность и уникальный угол.",
      "FAQ отвечает на вопросы из ТЗ.",
      "Внутренние ссылки и CTA проверены.",
      "План иллюстраций согласован.",
      "В тексте нет запрещённых утверждений.",
    ]),
    forbiddenClaims: lines([
      "Не утверждать «№1», «лучший», «гарантированный топ» без источника.",
      "Не выдумывать цифры, кейсы, отзывы, сроки и результаты.",
      "Не приписывать конкурентам утверждения без ссылки.",
      "Не обещать результат, который не подтверждён продуктом или экспертом.",
      "Не использовать абсолютные формулировки без доказательства.",
    ]),
    goal: expectedResult,
    targetAudience: segment,
    keyPoints: uniqueAngle,
    seoNotes: `Основной запрос: ${mainQuery}. Интент: ${searchIntent}. Формат: ${TOPIC_FORMAT_LABELS[format] ?? format}.`,
  };
}
