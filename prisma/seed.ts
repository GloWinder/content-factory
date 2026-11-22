import { PrismaClient } from "@prisma/client";
import { buildBriefDraft } from "../src/lib/brief-draft";
import { evaluateBriefReadiness } from "../src/lib/brief-readiness";
import { DEFAULT_SETTINGS } from "../src/lib/settings-defaults";

const prisma = new PrismaClient();
const now = new Date();
const daysAgo = (days: number, hours = 0) =>
  new Date(now.getTime() - days * 86_400_000 - hours * 3_600_000);

function articleMarkdown(title: string, lead: string, points: string[]): string {
  return `# ${title}

> ${lead}

## Почему это важно

Операционные решения часто принимаются на планёрке, где данные собираются вручную. Чем больше источников, тем выше риск опоздать с выводом или увидеть неполную картину.

## Что показывает практика

${points.map((point) => `- ${point}`).join("\n")}

## Как подойти системно

1. Зафиксируйте владельца показателя и формулу расчёта.
2. Сверьте данные с первичным источником.
3. Ограничьте дашборд решениями, которые он поддерживает.
4. Назначьте дату пересмотра метрик.

## Ограничения

Материал не заменяет аудит данных и не учитывает отраслевую специфику конкретного предприятия. Перед внедрением проверьте определения KPI и качество источников.

## Вывод

Начинайте с одного процесса и одного решения. Расширять контур стоит после того, как команда доверяет данным и понимает, как действовать при отклонениях.
`;
}

async function main() {
  console.log("Очистка демо-данных…");
  await prisma.statusHistory.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.setting.deleteMany();
  await prisma.publication.deleteMany();
  await prisma.imageAsset.deleteMany();
  await prisma.claim.deleteMany();
  await prisma.source.deleteMany();
  await prisma.articleVersion.deleteMany();
  await prisma.article.deleteMany();
  await prisma.expertAnswer.deleteMany();
  await prisma.brief.deleteMany();
  await prisma.topic.deleteMany();
  await prisma.directionCluster.deleteMany();
  await prisma.direction.deleteMany();
  await prisma.contentGap.deleteMany();
  await prisma.competitorSolution.deleteMany();
  await prisma.audienceNeed.deleteMany();
  await prisma.painKeyword.deleteMany();
  await prisma.painPoint.deleteMany();
  await prisma.keyword.deleteMany();
  await prisma.keywordCluster.deleteMany();
  await prisma.seedQuery.deleteMany();
  await prisma.researchRun.deleteMany();
  await prisma.competitor.deleteMany();
  await prisma.product.deleteMany();
  await prisma.audience.deleteMany();
  await prisma.job.deleteMany();
  await prisma.brandVersion.deleteMany();
  await prisma.brandProfile.deleteMany();
  await prisma.channel.deleteMany();
  await prisma.wordstatLog.deleteMany();
  await prisma.wordstatResult.deleteMany();
  await prisma.wordstatQuery.deleteMany();
  await prisma.wordstatRun.deleteMany();
  await prisma.comprehensiveLog.deleteMany();
  await prisma.comprehensiveFinding.deleteMany();
  await prisma.comprehensiveBlock.deleteMany();
  await prisma.comprehensiveResearch.deleteMany();
  await prisma.project.deleteMany();

  console.log("Создание проекта…");
  await prisma.project.create({
    data: {
      id: "proj_pulse",
      name: "Пульс — операционная аналитика",
      slug: "pulse",
      description:
        "Демо-контент-завод для B2B-платформы операционной аналитики на производстве.",
      mission:
        "Помогать производственным командам принимать решения по данным, а не по интуиции.",
      siteUrl: "https://example.com/pulse",
      defaultLocale: "ru-RU",
      createdAt: daysAgo(120),
    },
  });

  await prisma.brandProfile.create({
    data: {
      projectId: "proj_pulse",
      siteUrl: "https://example.com/pulse",
      businessDescription:
        "Демо-проект: B2B-платформа операционной аналитики для производственных компаний.",
      productsServices:
        "Пульс.Мониторинг — экран операционных показателей.\nПульс.Планёрка — ритуал разбора отклонений.\nВнедрение и миграция отчётности — проектными командами.",
      targetAudience:
        "Операционные директора, руководители проектных офисов, аналитики и BI-специалисты.",
      completedSteps: "[]",
    },
  });

  await prisma.channel.createMany({
    data: [
      {
        id: "ch_blog",
        projectId: "proj_pulse",
        name: "Блог на сайте",
        type: "blog",
        platform: "Собственный сайт",
        audience: "Операционные директора",
        description: "Основной канал: длинные статьи с расчётами и чек-листами.",
        status: "active",
        priority: 5,
      },
      {
        id: "ch_telegram",
        projectId: "proj_pulse",
        name: "Telegram «Пульс операций»",
        type: "telegram",
        platform: "Telegram",
        audience: "Руководители производства",
        description: "Короткие разборы кейсов и анонсы статей.",
        status: "planned",
        priority: 4,
      },
      {
        id: "ch_vc",
        projectId: "proj_pulse",
        name: "Группа ВКонтакте",
        type: "social_group",
        platform: "ВКонтакте",
        audience: "Аналитики и BI-специалисты",
        description: "Переупаковка статей для сообщества.",
        status: "planned",
        priority: 3,
      },
    ],
  });

  await prisma.audience.createMany({
    data: [
      {
        id: "aud_ops",
        projectId: "proj_pulse",
        name: "Операционные директора",
        segment: "Производство, 500–5000 сотрудников",
        description: "Отвечают за выполнение плана, себестоимость и ритмичность производства.",
      },
      {
        id: "aud_pmo",
        projectId: "proj_pulse",
        name: "Руководители проектных офисов",
        segment: "Средний и крупный бизнес",
        description: "Следят за сроками, ресурсами и прозрачностью статусов.",
      },
      {
        id: "aud_analyst",
        projectId: "proj_pulse",
        name: "Аналитики и BI-специалисты",
        segment: "Data/BI команды",
        description: "Строят отчётность, поддерживают качество данных и внедряют BI.",
      },
    ],
  });

  await prisma.product.createMany({
    data: [
      {
        id: "prod_monitor",
        projectId: "proj_pulse",
        name: "Пульс.Мониторинг",
        description: "Единый экран операционных показателей производства.",
        valueProp: "Отклонения видны до планёрки, а не после неё.",
        url: "https://example.com/pulse/monitoring",
      },
      {
        id: "prod_forecast",
        projectId: "proj_pulse",
        name: "Пульс.Прогноз",
        description: "Прогноз отклонений по историческим данным.",
        valueProp: "Раннее предупреждение о рисках выполнения плана.",
        url: "https://example.com/pulse/forecast",
      },
      {
        id: "prod_reports",
        projectId: "proj_pulse",
        name: "Пульс.Отчёты",
        description: "Конструктор управленческих отчётов без ручной сборки.",
        valueProp: "Отчёт к планёрке собирается за минуты.",
        url: "https://example.com/pulse/reports",
      },
    ],
  });

  await prisma.competitor.createMany({
    data: [
      {
        id: "comp_orientir",
        projectId: "proj_pulse",
        name: "Ориентир BI",
        url: "https://example.com/competitors/orientir",
        description: "Российская BI-платформа с готовыми отраслевыми дашбордами.",
        strengths: "Сильный маркетинг, библиотека шаблонов, партнёрская сеть.",
        weaknesses: "Мало материалов про операционные решения и миграцию legacy-отчётов.",
      },
      {
        id: "comp_otchetprom",
        projectId: "proj_pulse",
        name: "ОтчётПром",
        url: "https://example.com/competitors/otchetprom",
        description: "Инструмент для регламентированной отчётности производств.",
        strengths: "Быстрый старт, знакомый интерфейс, шаблоны планёрок.",
        weaknesses: "Слабая аналитика прогнозирования и качество обучающих материалов.",
      },
      {
        id: "comp_dataflow",
        projectId: "proj_pulse",
        name: "DataFlow",
        url: "https://example.com/competitors/dataflow",
        description: "Облачный ETL и BI для среднего бизнеса.",
        strengths: "Гибкие интеграции, сильная документация для аналитиков.",
        weaknesses: "Высокий порог входа для операционных директоров.",
      },
    ],
  });

  console.log("Создание исследований…");
  await prisma.researchRun.createMany({
    data: [
      {
        id: "run_demand",
        projectId: "proj_pulse",
        name: "Спрос на операционную аналитику — ноябрь 2026",
        goal: "Собрать семантику по операционной эффективности и внедрению BI.",
        region: "Россия",
        status: "completed",
        source: "wordstat-browser",
        startedAt: daysAgo(9),
        completedAt: daysAgo(7),
        notes:
          "Данные собраны через браузерный skill. CSV выгружен вручную после авторизации в Wordstat.",
      },
      {
        id: "run_gaps",
        projectId: "proj_pulse",
        name: "Контент-ниши для производственного ПО",
        goal: "Найти темы, где конкуренты отвечают поверхностно.",
        region: "Россия",
        status: "running",
        source: "wordstat-browser",
        startedAt: daysAgo(2),
        notes: "Ожидает завершения обхода Wordstat в авторизованной сессии.",
      },
    ],
  });

  await prisma.seedQuery.createMany({
    data: [
      { id: "seed_1", researchRunId: "run_demand", query: "операционная аналитика", region: "Россия", status: "imported", resultCount: 4100, importedAt: daysAgo(8) },
      { id: "seed_2", researchRunId: "run_demand", query: "дашборд для руководителя", region: "Россия", status: "imported", resultCount: 2600, importedAt: daysAgo(8) },
      { id: "seed_3", researchRunId: "run_demand", query: "внедрение bi", region: "Россия", status: "imported", resultCount: 5300, importedAt: daysAgo(8) },
      { id: "seed_4", researchRunId: "run_demand", query: "kpi производства", region: "Россия", status: "imported", resultCount: 1800, importedAt: daysAgo(8) },
      { id: "seed_5", researchRunId: "run_gaps", query: "миграция отчетов", region: "Россия", status: "planned" },
      { id: "seed_6", researchRunId: "run_gaps", query: "качество данных bi", region: "Россия", status: "planned" },
    ],
  });

  await prisma.keywordCluster.createMany({
    data: [
      { id: "cl_ops", projectId: "proj_pulse", researchRunId: "run_demand", name: "Операционная эффективность", intent: "commercial", description: "Запросы про KPI, планёрки и отклонения." },
      { id: "cl_impl", projectId: "proj_pulse", researchRunId: "run_demand", name: "Внедрение и миграция", intent: "commercial", description: "Запросы про запуск BI и перенос отчётов." },
      { id: "cl_bi", projectId: "proj_pulse", researchRunId: "run_demand", name: "BI и отчётность", intent: "informational", description: "Запросы про инструменты и качество данных." },
    ],
  });

  await prisma.keyword.createMany({
    data: [
      { id: "kw_1", projectId: "proj_pulse", researchRunId: "run_demand", clusterId: "cl_ops", phrase: "операционная аналитика", normalized: "операционная аналитика", frequency: 4100, broadFrequency: 12800, region: "Россия", intent: "commercial", difficulty: 42, priority: 5, status: "imported" },
      { id: "kw_2", projectId: "proj_pulse", researchRunId: "run_demand", clusterId: "cl_ops", phrase: "kpi производства", normalized: "kpi производства", frequency: 1800, broadFrequency: 6200, region: "Россия", intent: "informational", difficulty: 31, priority: 5, status: "imported" },
      { id: "kw_3", projectId: "proj_pulse", researchRunId: "run_demand", clusterId: "cl_ops", phrase: "дашборд для руководителя", normalized: "дашборд для руководителя", frequency: 2600, broadFrequency: 8900, region: "Россия", intent: "commercial", difficulty: 38, priority: 4, status: "imported" },
      { id: "kw_4", projectId: "proj_pulse", researchRunId: "run_demand", clusterId: "cl_ops", phrase: "отклонения производства", normalized: "отклонения производства", frequency: 940, broadFrequency: 3100, region: "Россия", intent: "informational", difficulty: 24, priority: 4, status: "imported" },
      { id: "kw_5", projectId: "proj_pulse", researchRunId: "run_demand", clusterId: "cl_impl", phrase: "внедрение bi", normalized: "внедрение bi", frequency: 5300, broadFrequency: 16700, region: "Россия", intent: "commercial", difficulty: 54, priority: 5, status: "imported" },
      { id: "kw_6", projectId: "proj_pulse", researchRunId: "run_demand", clusterId: "cl_impl", phrase: "миграция отчетов", normalized: "миграция отчетов", frequency: 720, broadFrequency: 2400, region: "Россия", intent: "commercial", difficulty: 22, priority: 4, status: "imported" },
      { id: "kw_7", projectId: "proj_pulse", researchRunId: "run_demand", clusterId: "cl_impl", phrase: "bi для производства", normalized: "bi для производства", frequency: 3100, broadFrequency: 9900, region: "Россия", intent: "commercial", difficulty: 46, priority: 5, status: "imported" },
      { id: "kw_8", projectId: "proj_pulse", researchRunId: "run_demand", clusterId: "cl_bi", phrase: "качество данных bi", normalized: "качество данных bi", frequency: 1500, broadFrequency: 4800, region: "Россия", intent: "informational", difficulty: 28, priority: 4, status: "imported" },
      { id: "kw_9", projectId: "proj_pulse", researchRunId: "run_demand", clusterId: "cl_bi", phrase: "управленческая отчетность", normalized: "управленческая отчетность", frequency: 3800, broadFrequency: 11200, region: "Россия", intent: "commercial", difficulty: 41, priority: 5, status: "imported" },
      { id: "kw_10", projectId: "proj_pulse", researchRunId: "run_demand", clusterId: "cl_bi", phrase: "автоматизация отчетов", normalized: "автоматизация отчетов", frequency: 2900, broadFrequency: 8700, region: "Россия", intent: "commercial", difficulty: 36, priority: 4, status: "imported" },
      { id: "kw_11", projectId: "proj_pulse", researchRunId: "run_demand", clusterId: "cl_ops", phrase: "планерка руководителя", normalized: "планерка руководителя", frequency: 680, broadFrequency: 2100, region: "Россия", intent: "informational", difficulty: 19, priority: 3, status: "imported" },
      { id: "kw_12", projectId: "proj_pulse", researchRunId: "run_demand", clusterId: "cl_impl", phrase: "сколько стоит внедрение bi", normalized: "сколько стоит внедрение bi", frequency: 1100, broadFrequency: 3600, region: "Россия", intent: "commercial", difficulty: 33, priority: 4, status: "imported" },
    ],
  });

  await prisma.painPoint.createMany({
    data: [
      { id: "pain_1", projectId: "proj_pulse", audienceId: "aud_ops", researchRunId: "run_demand", productId: "prod_monitor", title: "Данные разбросаны по Excel и трём системам", description: "Перед планёркой приходится вручную сверять несколько выгрузок.", segment: "Операционные директора", context: "Перед планёркой", cause: "Нет единого источника данных", consequences: "Ручная сверка и задержка решения", searchIntent: "informational", expertise: "Аудит источников и справочников", possibleMaterial: "Единый контур операционных данных", possibleOffer: "Пульс.Мониторинг", openQuestions: "Сколько источников нужно объединить в первую очередь?", solutionStrengths: "Готовые коннекторы и шаблоны", solutionWeaknesses: "Требует чистых справочников", evidenceLevel: "FOUND", severity: 5, priority: 5, frequency: 1200, status: "confirmed" },
      { id: "pain_2", projectId: "proj_pulse", audienceId: "aud_ops", researchRunId: "run_demand", productId: "prod_reports", title: "Отчёты собираются вручную к планёрке", description: "Аналитик тратит 4–6 часов в неделю на повторяющуюся сборку.", segment: "Операционные директора", context: "Еженедельная планёрка", cause: "Нет автоматической сборки отчёта", consequences: "Потеря времени и ошибки в цифрах", searchIntent: "commercial", expertise: "Автоматизация управленческой отчётности", possibleMaterial: "Дашборд для планёрки", possibleOffer: "Пульс.Отчёты", openQuestions: "Какие отчёты повторяются каждую неделю?", solutionStrengths: "Быстрый запуск на готовых шаблонах", solutionWeaknesses: "Ограниченная кастомизация", evidenceLevel: "FOUND", severity: 4, priority: 5, frequency: 940, status: "confirmed" },
      { id: "pain_3", projectId: "proj_pulse", audienceId: "aud_pmo", researchRunId: "run_demand", title: "Нет единого определения KPI", description: "Разные подразделения считают показатели по-разному.", segment: "Руководители проектных офисов", context: "Согласование показателей", cause: "Разные формулы и владельцы метрик", consequences: "Споры на планёрках и недоверие к данным", searchIntent: "informational", expertise: "Матрица «решение → показатель → источник»", possibleMaterial: "Как выбрать KPI для операционного директора", possibleOffer: "Пульс.Планёрка", openQuestions: "Кто утверждает формулы KPI?", solutionStrengths: "Методика и шаблоны", solutionWeaknesses: "Не решает проблему владельцев данных", evidenceLevel: "FOUND", severity: 4, priority: 4, frequency: 680, status: "confirmed" },
      { id: "pain_4", projectId: "proj_pulse", audienceId: "aud_analyst", researchRunId: "run_demand", title: "BI-внедрение растягивается на месяцы", description: "Пилот застревает на согласовании источников и справочников.", segment: "Аналитики и BI-специалисты", context: "Пилот BI", cause: "Нет владельца данных и плана миграции", consequences: "Бюджет расходуется, результата нет", searchIntent: "commercial", expertise: "Поэтапное внедрение и миграция", possibleMaterial: "Внедрение BI на производстве: этапы и сроки", possibleOffer: "Внедрение и миграция", openQuestions: "Что считать завершением пилота?", solutionStrengths: "Гибкая настройка", solutionWeaknesses: "Долгое согласование и высокая стоимость", evidenceLevel: "INFERRED", severity: 5, priority: 5, frequency: 1100, status: "confirmed" },
      { id: "pain_5", projectId: "proj_pulse", audienceId: "aud_ops", researchRunId: "run_demand", productId: "prod_forecast", title: "Руководитель видит отклонения слишком поздно", description: "Сигнал приходит после закрытия периода, когда влиять уже сложно.", segment: "Операционные директора", context: "Закрытие периода", cause: "Нет раннего сигнала по отклонениям", consequences: "Решения принимаются постфактум", searchIntent: "informational", expertise: "Прогноз отклонений и ранние сигналы", possibleMaterial: "Прогноз отклонений: где чаще всего ошибаются", possibleOffer: "Пульс.Прогноз", openQuestions: "Какой горизонт прогноза нужен?", solutionStrengths: "Автоматические алерты", solutionWeaknesses: "Качество зависит от исторических данных", evidenceLevel: "INFERRED", severity: 5, priority: 4, frequency: 860, status: "confirmed" },
    ],
  });

  await prisma.painKeyword.createMany({
    data: [
      { painId: "pain_1", keywordId: "kw_1" },
      { painId: "pain_1", keywordId: "kw_10" },
      { painId: "pain_2", keywordId: "kw_10" },
      { painId: "pain_2", keywordId: "kw_9" },
      { painId: "pain_3", keywordId: "kw_2" },
      { painId: "pain_4", keywordId: "kw_5" },
      { painId: "pain_4", keywordId: "kw_12" },
      { painId: "pain_5", keywordId: "kw_4" },
      { painId: "pain_5", keywordId: "kw_11" },
    ],
  });

  await prisma.audienceNeed.createMany({
    data: [
      { id: "need_1", projectId: "proj_pulse", audienceId: "aud_ops", researchRunId: "run_demand", title: "Быстро видеть отклонения по ключевым KPI", priority: 5, status: "confirmed" },
      { id: "need_2", projectId: "proj_pulse", audienceId: "aud_ops", researchRunId: "run_demand", title: "Получать отчёт без ручной сборки", priority: 5, status: "confirmed" },
      { id: "need_3", projectId: "proj_pulse", audienceId: "aud_analyst", researchRunId: "run_demand", title: "Понимать, каким данным можно доверять", priority: 4, status: "confirmed" },
      { id: "need_4", projectId: "proj_pulse", audienceId: "aud_pmo", researchRunId: "run_demand", title: "Перенести legacy-отчёты без остановки бизнеса", priority: 4, status: "in_progress" },
    ],
  });

  await prisma.competitorSolution.createMany({
    data: [
      { id: "sol_1", projectId: "proj_pulse", competitorId: "comp_orientir", painPointId: "pain_2", researchRunId: "run_demand", title: "Готовые дашборды по производству", description: "Библиотека шаблонов для планёрок и мониторинга.", url: "https://example.com/competitors/orientir/dashboards", format: "guide", effectiveness: 4 },
      { id: "sol_2", projectId: "proj_pulse", competitorId: "comp_otchetprom", painPointId: "pain_1", researchRunId: "run_demand", title: "Шаблоны отчётов для планёрок", description: "Пошаговые инструкции по сборке управленческой отчётности.", url: "https://example.com/competitors/otchetprom/reports", format: "article", effectiveness: 3 },
      { id: "sol_3", projectId: "proj_pulse", competitorId: "comp_dataflow", painPointId: "pain_4", researchRunId: "run_demand", title: "Облачный ETL + BI", description: "Техническая документация по интеграциям и миграции.", url: "https://example.com/competitors/dataflow/etl", format: "docs", effectiveness: 4 },
    ],
  });

  await prisma.contentGap.createMany({
    data: [
      { id: "gap_1", projectId: "proj_pulse", researchRunId: "run_demand", keywordId: "kw_2", competitorId: "comp_orientir", title: "Нет контента про выбор KPI для операционного директора", description: "Конкуренты дают списки метрик без привязки к решениям.", opportunity: "Гайд с матрицей «решение → показатель → источник».", priority: 5, status: "open" },
      { id: "gap_2", projectId: "proj_pulse", researchRunId: "run_demand", keywordId: "kw_5", competitorId: "comp_otchetprom", title: "Мало сравнений внедрения BI на производстве", description: "Нет честных сроков и разбора причин задержек.", opportunity: "Разбор трёх сценариев внедрения с этапами и рисками.", priority: 4, status: "in_progress" },
      { id: "gap_3", projectId: "proj_pulse", researchRunId: "run_demand", keywordId: "kw_6", competitorId: "comp_dataflow", title: "Почти нет материалов про миграцию legacy-отчётов", description: "Тема сложная, конкуренты ограничиваются общими словами.", opportunity: "Чек-лист миграции и план отката.", priority: 4, status: "open" },
      { id: "gap_4", projectId: "proj_pulse", researchRunId: "run_demand", keywordId: "kw_8", competitorId: null, title: "Нет разбора ошибок прогнозирования", description: "Запросы про прогнозы растут, а качественного контента мало.", opportunity: "Статья «5 ошибок в прогнозе отклонений».", priority: 3, status: "open" },
    ],
  });

  console.log("Создание ниш и направлений…");
  await prisma.niche.createMany({
    data: [
      {
        id: "niche_ops",
        projectId: "proj_pulse",
        name: "Операционная эффективность производства",
        slug: "operacionnaya-effektivnost",
        description: "Ежедневные решения руководителя: KPI, планёрки, отклонения и владельцы метрик.",
        audience: "Операционные директора",
        region: "Россия",
        language: "ru-RU",
        productId: "prod_monitor",
        contentGoal: "Показать, как данные сокращают время реакции на отклонения.",
        seedKeywords: "операционная аналитика\nkpi производства\nотклонения производства",
        status: "READY",
        source: "WORDSTAT",
        demandEvidence: "Частотность ведущего запроса «операционная аналитика»: 4100 (Wordstat)",
        freshnessEvidence: "Динамика +10% за 12 месяцев",
        score: 5,
        explanation: "Подтверждённый спрос по кластеру «Операционная эффективность».",
        generationReason: "SEED",
        selectedAt: daysAgo(14),
      },
      {
        id: "niche_impl",
        projectId: "proj_pulse",
        name: "Внедрение BI и миграция отчётов",
        slug: "vnedrenie-bi-i-migraciya",
        description: "Запуск BI, перенос legacy-отчётов и работа с сопротивлением команды.",
        audience: "Руководители проектных офисов и BI-команды",
        region: "Россия",
        language: "ru-RU",
        productId: "prod_reports",
        contentGoal: "Снять страх долгого и дорогого внедрения.",
        seedKeywords: "внедрение bi\nмиграция отчетов\nbi для производства",
        status: "READY",
        source: "WORDSTAT",
        demandEvidence: "Частотность ведущего запроса «внедрение bi»: 5300 (Wordstat)",
        freshnessEvidence: "Динамика +15% за 12 месяцев",
        score: 5,
        explanation: "Подтверждённый спрос по кластеру «Внедрение и миграция».",
        generationReason: "SEED",
        selectedAt: daysAgo(13),
      },
      {
        id: "niche_exec",
        projectId: "proj_pulse",
        name: "Аналитика для руководителя",
        slug: "analitika-dlya-rukovoditelya",
        description: "Как читать данные и принимать решения без иллюзий.",
        audience: "Операционные директора",
        region: "Россия",
        language: "ru-RU",
        productId: "prod_reports",
        contentGoal: "Сформировать доверие к управленческой отчётности.",
        seedKeywords: "управленческая отчетность\nдашборд для руководителя",
        status: "RESEARCHING",
        source: "WORDSTAT",
        demandEvidence: "Частотность «управленческая отчетность»: 3800 (Wordstat)",
        score: 4,
        explanation: "Спрос подтверждён, уточняется угол под руководителя.",
        generationReason: "SEED",
      },
      {
        id: "niche_industry",
        projectId: "proj_pulse",
        name: "Отраслевая аналитика пищевого производства",
        slug: "otraslevaya-analitika-pishcheprom",
        description: "Специфика смен, партий и сроков годности в отраслевых сценариях.",
        audience: "Отраслевые руководители",
        region: "Россия",
        language: "ru-RU",
        productId: "prod_forecast",
        contentGoal: "Показать применимость подхода в пищевом производстве.",
        seedKeywords: "bi пищевое производство\nаналитика производства",
        status: "DISCOVERED",
        source: "PRODUCT",
        explanation: "Ниша привязана к продукту «Пульс.Прогноз». Спрос по контентным запросам уточняется.",
        generationReason: "SEED",
      },
      {
        id: "niche_data_quality",
        projectId: "proj_pulse",
        name: "Качество данных в BI",
        slug: "kachestvo-dannyh-bi",
        description: "Как проверять данные перед запуском дашборда.",
        audience: "Аналитики и BI-специалисты",
        region: "Россия",
        language: "ru-RU",
        productId: "prod_monitor",
        seedKeywords: "качество данных bi\nпроверка данных",
        status: "INSUFFICIENT_DATA",
        source: "MODEL_HYPOTHESIS",
        explanation: "Гипотеза модели: подтверждения устойчивого спроса в данных проекта пока недостаточно.",
        generationReason: "SEED",
      },
    ],
  });

  await prisma.direction.createMany({
    data: [
      { id: "dir_ops", projectId: "proj_pulse", nicheId: "niche_ops", productId: "prod_monitor", mainPainId: "pain_5", mainNeedId: "need_1", name: "Операционная эффективность", slug: "operational-efficiency", description: "KPI, планёрки, отклонения и ежедневные решения руководителя.", targetAudience: "Операционные директора", targetSegment: "Операционные директора", funnelStage: "decision", goal: "Показать, как данные сокращают время реакции.", commercialLink: "Пульс.Мониторинг — основной продукт для ежедневных решений.", expertise: "KPI, планёрки, отклонения, владельцы метрик.", formats: "Гайд, разбор, чек-лист, кейс.", recommendedMaterials: 5, evidence: "Wordstat: KPI и отклонения; 5 подтверждённых болей; решения конкурентов.", assumptions: "Спрос на ежедневные решения выше, чем на годовые отчёты.", priority: 5, status: "approved", approvedAt: daysAgo(18), approvedBy: "local-user" },
      { id: "dir_impl", projectId: "proj_pulse", nicheId: "niche_impl", productId: "prod_reports", mainPainId: "pain_4", mainNeedId: "need_4", name: "Внедрение и миграция", slug: "implementation-migration", description: "Запуск BI, перенос отчётов и работа с сопротивлением.", targetAudience: "Руководители проектных офисов и BI-команды", targetSegment: "Руководители проектных офисов и BI-команды", funnelStage: "consideration", goal: "Снять страх долгого и дорогого внедрения.", commercialLink: "Внедрение и миграция — проектный оффер.", expertise: "Поэтапное внедрение, миграция legacy-отчётов.", formats: "Гайд, чек-лист, разбор сроков.", recommendedMaterials: 4, evidence: "Wordstat: внедрение BI и миграция; 2 боли; 2 решения конкурентов.", assumptions: "Клиенты готовы к пилоту при понятном плане и точке отката.", priority: 5, status: "approved", approvedAt: daysAgo(17), approvedBy: "local-user" },
      { id: "dir_exec", projectId: "proj_pulse", nicheId: "niche_exec", productId: "prod_reports", mainPainId: "pain_3", mainNeedId: "need_1", name: "Аналитика для руководителя", slug: "executive-analytics", description: "Как читать данные и принимать решения без иллюзий.", targetAudience: "Операционные директора", targetSegment: "Операционные директора", funnelStage: "awareness", goal: "Сформировать доверие к управленческой отчётности.", commercialLink: "Пульс.Планёрка — вход в регулярную работу с данными.", expertise: "Матрица «решение → показатель → источник».", formats: "Статья, шаблон, чек-лист.", recommendedMaterials: 3, evidence: "Wordstat: KPI производства; боль о разных определениях KPI; решения конкурентов.", assumptions: "Руководителю нужен не список метрик, а связка с решением.", priority: 4, status: "approved", approvedAt: daysAgo(16), approvedBy: "local-user" },
      { id: "dir_industry", projectId: "proj_pulse", nicheId: "niche_industry", productId: "prod_forecast", mainPainId: "pain_5", mainNeedId: "need_2", name: "Отраслевые сценарии", slug: "industry-scenarios", description: "Практика в пищевом производстве, машиностроении и логистике.", targetAudience: "Отраслевые руководители", targetSegment: "Отраслевые руководители", funnelStage: "decision", goal: "Показать применимость подхода в конкретной отрасли.", commercialLink: "Пульс.Прогноз для отраслевых сценариев.", expertise: "Отраслевые данные, смены, партии, прогноз.", formats: "Кейс, разбор, интервью.", recommendedMaterials: 3, evidence: "Wordstat: BI для производства; отраслевые боли; кейсы.", assumptions: "Отраслевой контекст повышает доверие к материалу.", priority: 3, status: "approved", approvedAt: daysAgo(15), approvedBy: "local-user" },
    ],
  });

  await prisma.directionCluster.createMany({
    data: [
      { directionId: "dir_ops", clusterId: "cl_ops" },
      { directionId: "dir_ops", clusterId: "cl_bi" },
      { directionId: "dir_impl", clusterId: "cl_impl" },
      { directionId: "dir_exec", clusterId: "cl_ops" },
      { directionId: "dir_industry", clusterId: "cl_impl" },
    ],
  });

  await prisma.topic.createMany({
    data: [
      {
        id: "topic_kpi", projectId: "proj_pulse", directionId: "dir_exec", channelId: "ch_blog",
        keywordClusterId: "cl_bi", painId: "pain_3", needId: "need_1", productId: "prod_reports",
        title: "Как выбрать KPI для операционного директора", slug: "kak-vybrat-kpi",
        angle: "Матрица «решение → показатель → источник» и антипаттерны.",
        targetQuery: "kpi производства",
        additionalQueries: "как определить kpi\nkpi для руководителя\nметрики производства",
        frequency: 1800, dynamics: "+12% за 12 месяцев", region: "Россия",
        segment: "Операционные директора",
        competitorSolutions: "Ориентир: готовые KPI-шаблоны; ОтчётПром: отраслевые метрики",
        gap: "Нет связи KPI с решением и владельцем метрики",
        format: "checklist",
        expertInfo: "Матрица «решение → показатель → источник», опыт планёрок",
        complexity: 3,
        cannibalizationNote: "Основной запрос свободен",
        existingMaterialNote: "Статья про дашборд — про экраны, не про выбор KPI",
        serpSummary: "Общие статьи про KPI и инструменты; мало примеров для операционного директора",
        intent: "informational", priority: 5, status: "approved",
      },
      {
        id: "topic_dashboard", projectId: "proj_pulse", directionId: "dir_ops", channelId: "ch_blog",
        keywordClusterId: "cl_ops", painId: "pain_2", needId: "need_2", productId: "prod_monitor",
        title: "Дашборд для планёрки: 7 экранов, которые реально используют", slug: "dashboard-dlya-planerki",
        angle: "Не про красоту, а про решения и владельцев метрик.",
        targetQuery: "дашборд для руководителя",
        additionalQueries: "дашборд для планёрки\nэкран руководителя\nотчет для планёрки",
        frequency: 2400, dynamics: "+8% за 12 месяцев", region: "Россия",
        segment: "Операционные директора",
        competitorSolutions: "Ориентир: конструктор дашбордов; DataFlow: BI-платформа",
        gap: "Нет ответа, какие экраны реально используются на планёрке",
        format: "article",
        expertInfo: "Семь экранов и владельцы метрик",
        complexity: 3,
        cannibalizationNote: "Основной запрос свободен",
        existingMaterialNote: "Пересечения с другими темами нет",
        serpSummary: "Подборки дашбордов и обзоры BI без привязки к решениям",
        intent: "commercial", priority: 5, status: "approved",
      },
      {
        id: "topic_bi_impl", projectId: "proj_pulse", directionId: "dir_impl", channelId: "ch_blog",
        keywordClusterId: "cl_impl", painId: "pain_4", needId: "need_4", productId: "prod_reports",
        title: "Внедрение BI на производстве: этапы и сроки", slug: "vnedrenie-bi-na-proizvodstve",
        angle: "Честный разбор сроков и причин задержек.",
        targetQuery: "внедрение bi",
        additionalQueries: "этапы внедрения bi\nсроки внедрения bi\nпилот bi",
        frequency: 1600, dynamics: "+15% за 12 месяцев", region: "Россия",
        segment: "Руководители проектных офисов",
        competitorSolutions: "DataFlow: внедрение под ключ; ОтчётПром: отраслевой шаблон",
        gap: "Мало честных сроков и точек отката",
        format: "instruction",
        expertInfo: "Поэтапное внедрение и миграция legacy-отчётов",
        complexity: 4,
        cannibalizationNote: "Свободно; миграция — отдельная тема",
        existingMaterialNote: "Тема миграции пересекается частично, угол другой",
        serpSummary: "Коммерческие страницы интеграторов без деталей процесса",
        intent: "commercial", priority: 5, status: "briefed",
      },
      {
        id: "topic_migration", projectId: "proj_pulse", directionId: "dir_impl", channelId: "ch_telegram",
        keywordClusterId: "cl_impl", painId: "pain_4", needId: "need_4", productId: "prod_reports",
        title: "Миграция legacy-отчётов без остановки бизнеса", slug: "migraciya-legacy-otchetov",
        angle: "План переноса, проверка сверки и точка отката.",
        targetQuery: "миграция отчетов",
        additionalQueries: "перенос отчетов\nмиграция bi\nlegacy отчеты",
        frequency: 720, dynamics: "стабильно", region: "Россия",
        segment: "Аналитики и BI-специалисты",
        competitorSolutions: "DataFlow: миграция данных",
        gap: "Нет плана переноса без остановки бизнеса",
        format: "checklist",
        expertInfo: "План переноса, сверка и точка отката",
        complexity: 3,
        cannibalizationNote: "Отдельный запрос, не пересекается с внедрением BI",
        existingMaterialNote: "Пересекается с внедрением BI по боли, но не по запросу",
        serpSummary: "Технические статьи про миграцию без бизнес-контекста",
        intent: "commercial", priority: 4, status: "idea",
      },
      {
        id: "topic_forecast", projectId: "proj_pulse", directionId: "dir_ops", channelId: "ch_telegram",
        keywordClusterId: "cl_ops", painId: "pain_5", needId: "need_1", productId: "prod_forecast",
        title: "Прогноз отклонений: где чаще всего ошибаются", slug: "prognoz-otkloneniy-oshibki",
        angle: "Пять ошибок и как их заметить до запуска.",
        targetQuery: "отклонения производства",
        additionalQueries: "прогноз отклонений\nранние сигналы производства\nотклонения kpi",
        frequency: 540, dynamics: "+5% за 12 месяцев", region: "Россия",
        segment: "Операционные директора",
        competitorSolutions: "Пульс.Прогноз: автоматические алерты",
        gap: "Мало про качество исторических данных и порог сигнала",
        format: "research",
        expertInfo: "Прогноз отклонений и ранние сигналы",
        complexity: 4,
        cannibalizationNote: "Свободно",
        existingMaterialNote: "Нет материалов с этим запросом",
        serpSummary: "Статьи про BI-алерты без разбора ошибок прогноза",
        intent: "informational", priority: 4, status: "idea",
      },
      {
        id: "topic_industry", projectId: "proj_pulse", directionId: "dir_industry", channelId: "ch_blog",
        keywordClusterId: "cl_bi", painId: "pain_1", needId: "need_2", productId: "prod_forecast",
        title: "Операционная аналитика в пищевом производстве", slug: "operacionnaya-analitika-pishcheprom",
        angle: "Специфика смен, партий и сроков годности.",
        targetQuery: "bi для производства",
        additionalQueries: "bi пищевое производство\nаналитика производства\nотчеты для производства",
        frequency: 900, dynamics: "+10% за 12 месяцев", region: "Россия",
        segment: "Отраслевые руководители",
        competitorSolutions: "ОтчётПром: отраслевые шаблоны",
        gap: "Нет специфики смен, партий и сроков годности",
        format: "case",
        expertInfo: "Отраслевые данные, смены, партии, прогноз",
        complexity: 4,
        cannibalizationNote: "Свободно",
        existingMaterialNote: "Отраслевых материалов нет",
        serpSummary: "Общие материалы про BI в производстве",
        intent: "commercial", priority: 3, status: "idea",
      },
      {
        id: "topic_cost", projectId: "proj_pulse", directionId: "dir_ops", channelId: "ch_telegram",
        keywordClusterId: "cl_ops", painId: "pain_2", needId: "need_2", productId: "prod_reports",
        title: "Сколько стоит собрать управленческую отчётность вручную", slug: "skolko-stoit-ruchnaya-otchetnost",
        angle: "Расчёт часов, ошибок и цены задержки решения.",
        targetQuery: "управленческая отчетность",
        additionalQueries: "ручная отчетность\nзатраты на отчетность\nсколько стоит отчет",
        frequency: 480, dynamics: "+7% за 12 месяцев", region: "Россия",
        segment: "Операционные директора",
        competitorSolutions: "Ориентир: автоматизация отчётов",
        gap: "Нет расчёта стоимости задержки решения",
        format: "calculator",
        expertInfo: "Расчёт часов, ошибок и цены задержки",
        complexity: 2,
        cannibalizationNote: "Пересекается с дашбордом по теме, но запрос другой",
        existingMaterialNote: "Дашборд — про экраны; здесь расчёт затрат",
        serpSummary: "Статьи про пользу автоматизации без цифр",
        intent: "commercial", priority: 4, status: "approved",
      },
      {
        id: "topic_data_quality", projectId: "proj_pulse", directionId: "dir_impl", channelId: "ch_vc",
        keywordClusterId: "cl_bi", painId: "pain_1", needId: "need_3", productId: "prod_monitor",
        title: "Как проверить качество данных перед запуском дашборда", slug: "kachestvo-dannyh-pered-dashbordom",
        angle: "Чек-лист из 12 проверок и владельцы данных.",
        targetQuery: "качество данных bi",
        additionalQueries: "проверка данных bi\nсправочники bi\nкачество данных",
        frequency: 610, dynamics: "+9% за 12 месяцев", region: "Россия",
        segment: "Аналитики и BI-специалисты",
        competitorSolutions: "DataFlow: профилирование данных",
        gap: "Нет чек-листа перед запуском дашборда",
        format: "checklist",
        expertInfo: "12 проверок и владельцы данных",
        complexity: 2,
        cannibalizationNote: "Свободно",
        existingMaterialNote: "Нет материалов с этим запросом",
        serpSummary: "Технические статьи про качество данных без чек-листа",
        intent: "informational", priority: 4, status: "approved",
      },
    ],
  });

  const topicScores: Record<
    string,
    {
      scoreDemand: number;
      scorePain: number;
      scoreNeed: number;
      scoreProduct: number;
      scoreExpertise: number;
      scoreCompetitorWeakness: number;
      scoreGap: number;
      scoreCommercial: number;
      scoreUniqueness: number;
    }
  > = {
    topic_kpi: {
      scoreDemand: 4,
      scorePain: 4,
      scoreNeed: 4,
      scoreProduct: 4,
      scoreExpertise: 4,
      scoreCompetitorWeakness: 3,
      scoreGap: 4,
      scoreCommercial: 3,
      scoreUniqueness: 4,
    },
    topic_dashboard: {
      scoreDemand: 4,
      scorePain: 4,
      scoreNeed: 4,
      scoreProduct: 5,
      scoreExpertise: 4,
      scoreCompetitorWeakness: 3,
      scoreGap: 4,
      scoreCommercial: 4,
      scoreUniqueness: 4,
    },
    topic_bi_impl: {
      scoreDemand: 4,
      scorePain: 5,
      scoreNeed: 4,
      scoreProduct: 4,
      scoreExpertise: 5,
      scoreCompetitorWeakness: 4,
      scoreGap: 4,
      scoreCommercial: 5,
      scoreUniqueness: 4,
    },
    topic_migration: {
      scoreDemand: 3,
      scorePain: 4,
      scoreNeed: 4,
      scoreProduct: 4,
      scoreExpertise: 4,
      scoreCompetitorWeakness: 3,
      scoreGap: 4,
      scoreCommercial: 4,
      scoreUniqueness: 3,
    },
    topic_forecast: {
      scoreDemand: 3,
      scorePain: 5,
      scoreNeed: 4,
      scoreProduct: 5,
      scoreExpertise: 4,
      scoreCompetitorWeakness: 3,
      scoreGap: 4,
      scoreCommercial: 4,
      scoreUniqueness: 4,
    },
    topic_industry: {
      scoreDemand: 3,
      scorePain: 4,
      scoreNeed: 3,
      scoreProduct: 4,
      scoreExpertise: 4,
      scoreCompetitorWeakness: 3,
      scoreGap: 4,
      scoreCommercial: 4,
      scoreUniqueness: 5,
    },
    topic_cost: {
      scoreDemand: 2,
      scorePain: 4,
      scoreNeed: 4,
      scoreProduct: 4,
      scoreExpertise: 3,
      scoreCompetitorWeakness: 3,
      scoreGap: 4,
      scoreCommercial: 4,
      scoreUniqueness: 5,
    },
    topic_data_quality: {
      scoreDemand: 3,
      scorePain: 4,
      scoreNeed: 4,
      scoreProduct: 4,
      scoreExpertise: 4,
      scoreCompetitorWeakness: 4,
      scoreGap: 3,
      scoreCommercial: 3,
      scoreUniqueness: 3,
    },
  };

  for (const [topicId, scores] of Object.entries(topicScores)) {
    await prisma.topic.update({ where: { id: topicId }, data: scores });
  }

  await prisma.painPoint.update({
    where: { id: "pain_1" },
    data: { needId: "need_2", directionId: "dir_ops", topicId: "topic_dashboard" },
  });
  await prisma.painPoint.update({
    where: { id: "pain_2" },
    data: { needId: "need_2", directionId: "dir_ops", topicId: "topic_dashboard" },
  });
  await prisma.painPoint.update({
    where: { id: "pain_3" },
    data: { needId: "need_1", directionId: "dir_exec", topicId: "topic_kpi" },
  });
  await prisma.painPoint.update({
    where: { id: "pain_4" },
    data: { needId: "need_4", directionId: "dir_impl", topicId: "topic_bi_impl" },
  });
  await prisma.painPoint.update({
    where: { id: "pain_5" },
    data: { needId: "need_1", directionId: "dir_ops", topicId: "topic_forecast" },
  });

  await prisma.brief.createMany({
    data: [
      { id: "brief_kpi", projectId: "proj_pulse", topicId: "topic_kpi", goal: "Дать руководителю рабочую матрицу выбора KPI.", targetAudience: "Операционные директора", outline: "1. Проблема зоопарка метрик\n2. Матрица решений\n3. Формулы и владельцы\n4. Антипаттерны\n5. Чек-лист", keyPoints: "KPI должен поддерживать решение; у каждого показателя есть владелец и формула.", seoNotes: "Целевой запрос: kpi производства. Вхождение в H1 и первый абзац.", expertQuestions: "Какие KPI чаще всего спорят на планёрках? Где ломается расчёт?", status: "approved" },
      { id: "brief_dashboard", projectId: "proj_pulse", topicId: "topic_dashboard", goal: "Показать состав дашборда, который используют ежедневно.", targetAudience: "Операционные директора и аналитики", outline: "1. Что решает планёрка\n2. Семь экранов\n3. Владельцы данных\n4. Ритуал обновления\n5. Ошибки", keyPoints: "Экран без решения — лишний. Ограничьте дашборд семью сценариями.", seoNotes: "Запрос: дашборд для руководителя.", expertQuestions: "Какие экраны реально открывают каждый день?", status: "draft" },
      { id: "brief_bi", projectId: "proj_pulse", topicId: "topic_bi_impl", goal: "Снять неопределённость по срокам внедрения BI.", targetAudience: "Руководители проектных офисов", outline: "1. Подготовка\n2. Пилот\n3. Интеграции\n4. Обучение\n5. Масштабирование", keyPoints: "Срок зависит от качества справочников и готовности владельцев данных.", seoNotes: "Запрос: внедрение bi. Нужны этапы и чек-лист.", expertQuestions: "Что чаще всего задерживает пилот? Когда проект стоит остановить?", status: "approved" },
    ],
  });

  await prisma.expertAnswer.createMany({
    data: [
      { id: "exp_1", briefId: "brief_kpi", question: "Какие KPI чаще всего спорят на планёрках?", answer: "Себестоимость и производительность: у подразделений разные базы расчёта. Нужен единый справочник и явная формула.", expertName: "Ирина Волкова, операционный директор", status: "answered" },
      { id: "exp_2", briefId: "brief_kpi", question: "Где ломается расчёт?", answer: "На стыке справочников и ручных корректировок. Если корректировка не видна в источнике, показатель теряет доверие.", expertName: "Ирина Волкова, операционный директор", status: "answered" },
      { id: "exp_3", briefId: "brief_bi", question: "Что чаще всего задерживает пилот?", answer: "Согласование доступа к источникам и отсутствие владельца данных. Технологии редко бывают главным блокером.", expertName: "Павел Крылов, руководитель BI", status: "answered" },
      { id: "exp_4", briefId: "brief_bi", question: "Когда проект стоит остановить?", answer: "Если нет владельца данных и команда не готова менять процесс. Иначе дашборд останется красивой картинкой.", expertName: "Павел Крылов, руководитель BI", status: "answered" },
    ],
  });

  console.log("Создание статей…");
  const articles = [
    {
      id: "art_published",
      topicId: "topic_dashboard",
      briefId: "brief_dashboard",
      title: "Дашборд для планёрки: 7 экранов, которые реально используют",
      slug: "dashboard-dlya-planerki",
      status: "published",
      publishedAt: daysAgo(5),
      lead: "Дашборд нужен не для отчёта, а для решения. Семь экранов, которые выдерживают ежедневную планёрку.",
      points: [
        "План и факт по ключевым показателям — с владельцем и формулой.",
        "Отклонения с приоритетом, а не полный список метрик.",
        "Динамика за 13 недель, чтобы отделить шум от тренда.",
        "Блокеры производства и ответственные за снятие.",
      ],
    },
    {
      id: "art_human",
      topicId: "topic_kpi",
      briefId: "brief_kpi",
      title: "Как выбрать KPI для операционного директора",
      slug: "kak-vybrat-kpi",
      status: "human-review",
      lead: "Матрица «решение → показатель → источник» помогает убрать метрики, которые не влияют на действия.",
      points: [
        "Начинайте с решений, а не со списка показателей.",
        "У каждого KPI должен быть владелец и формула.",
        "Проверяйте показатель на управляемость и стоимость сбора.",
      ],
    },
    {
      id: "art_draft",
      topicId: "topic_bi_impl",
      briefId: "brief_bi",
      title: "Внедрение BI на производстве: этапы и сроки",
      slug: "vnedrenie-bi-na-proizvodstve",
      status: "draft",
      lead: "Пилот BI редко срывается из-за технологий. Чаще — из-за данных и ответственности.",
      points: [
        "Подготовка занимает больше времени, чем настройка дашбордов.",
        "Пилот ограничьте одним процессом и одним владельцем.",
        "План масштабирования фиксируйте до старта.",
      ],
    },
    {
      id: "art_fact",
      topicId: "topic_forecast",
      title: "Прогноз отклонений: где чаще всего ошибаются",
      slug: "prognoz-otkloneniy-oshibki",
      status: "fact-check",
      lead: "Пять ошибок, из-за которых прогноз выглядит убедительно, но не помогает решению.",
      points: [
        "Смешивание причин и следствий в исторических данных.",
        "Игнорирование сезонности и простоев.",
        "Отсутствие порога, при котором прогноз меняет действие.",
      ],
    },
    {
      id: "art_approved",
      topicId: "topic_cost",
      title: "Сколько стоит собрать управленческую отчётность вручную",
      slug: "skolko-stoit-ruchnaya-otchetnost",
      status: "approved",
      lead: "Часы аналитика — только верхняя часть счёта. Ниже — цена задержки и ошибок.",
      points: [
        "Считайте не только время сборки, но и время сверки.",
        "Ошибка в отчёте имеет цену: повторная планёрка, неверное решение.",
        "Автоматизация окупается на повторяемых отчётах.",
      ],
    },
    {
      id: "art_update",
      topicId: "topic_industry",
      title: "Операционная аналитика в пищевом производстве",
      slug: "operacionnaya-analitika-pishcheprom",
      status: "needs-update",
      lead: "Смены, партии и сроки годности задают особые требования к данным.",
      points: [
        "Партионный учёт и прослеживаемость — базовые требования.",
        "Показатели смены важнее месячных агрегатов.",
        "Сезонность сырья влияет на интерпретацию отклонений.",
      ],
    },
    {
      id: "art_cms",
      topicId: "topic_data_quality",
      title: "Как проверить качество данных перед запуском дашборда",
      slug: "kachestvo-dannyh-pered-dashbordom",
      status: "cms-draft",
      lead: "Двенадцать проверок, которые дешевле сделать до запуска, чем после первой планёрки.",
      points: [
        "Сверьте контрольные суммы с первичным источником.",
        "Проверьте полноту периодов и дубли.",
        "Зафиксируйте владельца каждой таблицы.",
      ],
    },
    {
      id: "art_seo",
      topicId: "topic_migration",
      title: "Миграция legacy-отчётов: чек-лист",
      slug: "migraciya-legacy-otchetov",
      status: "seo-review",
      lead: "Перенос отчётов без остановки бизнеса требует плана сверки и точки отката.",
      points: [
        "Составьте реестр отчётов и их потребителей.",
        "Сверяйте старый и новый расчёт параллельно.",
        "Определите момент, когда старый контур можно отключить.",
      ],
    },
    {
      id: "art_images",
      topicId: null,
      title: "Прогноз спроса на производстве: 5 ошибок",
      slug: "prognoz-sprosa-5-oshibok",
      status: "images",
      lead: "Ошибки прогноза чаще связаны с процессом, а не с моделью.",
      points: [
        "Нет владельца прогноза и регламента пересмотра.",
        "Модель не учитывает ограничения производства.",
        "Прогноз не связан с решением о закупке.",
      ],
    },
    {
      id: "art_expert",
      topicId: null,
      title: "Сколько стоит ручная отчётность: разбор по часам",
      slug: "stoimost-ruchnoy-otchetnosti",
      status: "waiting-expert",
      lead: "Считаем полную стоимость: сборка, сверка, исправления и задержка решения.",
      points: [
        "Учитывайте время нескольких участников.",
        "Оценивайте стоимость ошибки.",
        "Сравнивайте сценарии автоматизации.",
      ],
    },
    {
      id: "art_idea",
      topicId: null,
      title: "BI для небольших производств: с чего начать",
      slug: "bi-dlya-nebolshih-proizvodstv",
      status: "idea",
      lead: "Минимальный контур аналитики для завода без большой BI-команды.",
      points: [
        "Один процесс, один владелец, один отчёт.",
        "Готовые интеграции вместо кастомного ETL.",
        "Проверка данных до покупки лицензий.",
      ],
    },
    {
      id: "art_scheduled",
      topicId: null,
      title: "KPI планёрки: что оставить, а что убрать",
      slug: "kpi-planerki-chto-ostavit",
      status: "scheduled",
      lead: "Практическое правило: если показатель не меняет действие, он не нужен на экране.",
      points: [
        "Оставьте показатели с владельцем и решением.",
        "Уберите дубли и производные без действия.",
        "Пересматривайте состав раз в квартал.",
      ],
    },
    {
      id: "art_archived",
      topicId: null,
      title: "Старый гид по управленческой отчётности",
      slug: "staryy-gid-po-otchetnosti",
      status: "archived",
      lead: "Материал заменён новым гидом и снят с публикации.",
      points: [
        "Устаревшие определения KPI.",
        "Ссылки на снятые с поддержки инструменты.",
        "Заменён статьёй «Как выбрать KPI».",
      ],
    },
  ];

  const channelByTopic: Record<string, string> = {
    topic_kpi: "ch_blog",
    topic_dashboard: "ch_blog",
    topic_bi_impl: "ch_blog",
    topic_migration: "ch_telegram",
    topic_forecast: "ch_telegram",
    topic_industry: "ch_blog",
    topic_cost: "ch_telegram",
    topic_data_quality: "ch_vc",
  };

  for (const article of articles) {
    await prisma.article.create({
      data: {
        id: article.id,
        projectId: "proj_pulse",
        topicId: article.topicId,
        briefId: article.briefId ?? null,
        channelId: article.topicId ? channelByTopic[article.topicId] ?? null : "ch_blog",
        title: article.title,
        slug: article.slug,
        excerpt: article.lead,
        markdown: articleMarkdown(article.title, article.lead, article.points),
        status: article.status,
        author: "Редакция Пульса",
        editor: "Анна Северова",
        seoTitle: `${article.title} — Пульс`,
        seoDescription: article.lead.slice(0, 160),
        readingTime: 6,
        publishedAt: article.publishedAt ?? null,
        createdAt: daysAgo(20),
      },
    });
    await prisma.articleVersion.create({
      data: {
        id: `ver_${article.id}_1`,
        articleId: article.id,
        version: 1,
        title: article.title,
        markdown: articleMarkdown(article.title, article.lead, article.points),
        status: article.status,
        changeNote: "Демо-версия",
        createdAt: daysAgo(10),
      },
    });
  }

  for (const article of ["art_published", "art_human", "art_cms"]) {
    const current = articles.find((item) => item.id === article);
    if (!current) continue;
    await prisma.articleVersion.create({
      data: {
        id: `ver_${article}_2`,
        articleId: article,
        version: 2,
        title: current.title,
        markdown: articleMarkdown(current.title, current.lead, current.points),
        status: current.status,
        changeNote: "Уточнены формулировки и добавлены ограничения",
        createdAt: daysAgo(3),
      },
    });
  }

  const statusPaths: Record<string, string[]> = {
    art_published: ["idea", "approved-topic", "brief", "draft", "fact-check", "seo-review", "human-review", "images", "approved", "cms-draft", "published"],
    art_human: ["idea", "approved-topic", "brief", "waiting-expert", "draft", "fact-check", "seo-review", "human-review"],
    art_draft: ["idea", "approved-topic", "brief", "waiting-expert", "draft"],
    art_fact: ["idea", "approved-topic", "draft", "fact-check"],
    art_approved: ["idea", "approved-topic", "brief", "draft", "fact-check", "seo-review", "human-review", "approved"],
    art_update: ["idea", "approved-topic", "draft", "fact-check", "seo-review", "human-review", "approved", "published", "needs-update"],
    art_cms: ["idea", "approved-topic", "brief", "draft", "fact-check", "seo-review", "human-review", "images", "approved", "cms-draft"],
    art_seo: ["idea", "approved-topic", "draft", "fact-check", "seo-review"],
    art_images: ["idea", "approved-topic", "draft", "fact-check", "seo-review", "human-review", "images"],
    art_expert: ["idea", "approved-topic", "brief", "waiting-expert"],
    art_idea: ["idea"],
    art_scheduled: ["idea", "approved-topic", "draft", "fact-check", "seo-review", "human-review", "approved", "cms-draft", "scheduled"],
    art_archived: ["idea", "approved-topic", "draft", "published", "archived"],
  };

  const historyRows = Object.entries(statusPaths).flatMap(([articleId, path]) =>
    path.map((status, index) => ({
      id: `hist_${articleId}_${index}`,
      projectId: "proj_pulse",
      entityType: "article",
      entityId: articleId,
      fromStatus: index === 0 ? null : path[index - 1],
      toStatus: status,
      note: index === 0 ? "Статья создана" : null,
      actor: "local-user",
      createdAt: daysAgo(30 - index * 2),
    })),
  );
  await prisma.statusHistory.createMany({ data: historyRows });

  await prisma.source.createMany({
    data: [
      { id: "src_1", projectId: "proj_pulse", articleId: "art_published", title: "Практика операционных планёрок: наблюдения консультантов", url: "https://example.com/sources/planning-practice", publisher: "Ops Research", accessedAt: daysAgo(12), type: "research", credibility: 4, notes: "Демо-источник." },
      { id: "src_2", projectId: "proj_pulse", articleId: "art_human", title: "KPI в производственных компаниях: обзор подходов", url: "https://example.com/sources/kpi-review", publisher: "Manufacturing Insight", accessedAt: daysAgo(11), type: "analytics", credibility: 4 },
      { id: "src_3", projectId: "proj_pulse", articleId: "art_cms", title: "Data quality checklist for BI teams", url: "https://example.com/sources/data-quality", publisher: "Data Council", accessedAt: daysAgo(8), type: "guide", credibility: 5 },
      { id: "src_4", projectId: "proj_pulse", articleId: "art_fact", title: "Forecast error analysis in operations", url: "https://example.com/sources/forecast-errors", publisher: "Operations Journal", accessedAt: daysAgo(6), type: "research", credibility: 3 },
      { id: "src_5", projectId: "proj_pulse", articleId: "art_update", title: "Пищевое производство: требования к прослеживаемости", url: "https://example.com/sources/food-traceability", publisher: "Industry Review", accessedAt: daysAgo(5), type: "regulation", credibility: 4 },
    ],
  });

  await prisma.claim.createMany({
    data: [
      { id: "claim_1", projectId: "proj_pulse", articleId: "art_published", sourceId: "src_1", text: "Семь экранов закрывают большинство ежедневных решений на планёрке.", status: "supported", confidence: 4, notes: "Требует проверки на выборке предприятий." },
      { id: "claim_2", projectId: "proj_pulse", articleId: "art_human", sourceId: "src_2", text: "У каждого KPI должен быть владелец и формула расчёта.", status: "supported", confidence: 5 },
      { id: "claim_3", projectId: "proj_pulse", articleId: "art_cms", sourceId: "src_3", text: "Сверка контрольных сумм снижает риск ошибок после запуска дашборда.", status: "supported", confidence: 4 },
      { id: "claim_4", projectId: "proj_pulse", articleId: "art_fact", sourceId: "src_4", text: "Игнорирование сезонности — одна из частых причин ошибок прогноза.", status: "unverified", confidence: 3 },
      { id: "claim_5", projectId: "proj_pulse", articleId: "art_update", sourceId: "src_5", text: "Прослеживаемость партий критична для пищевого производства.", status: "supported", confidence: 5 },
    ],
  });

  await prisma.imageAsset.createMany({
    data: [
      { id: "img_1", projectId: "proj_pulse", articleId: "art_published", title: "Обложка: дашборд планёрки", purpose: "cover", imageType: "cover", format: "webp", placement: "Обложка статьи", aspectRatio: "16:9", generationAllowed: false, useRealScreenshot: true, screenshotReason: "На обложке нужен реальный интерфейс дашборда, а не генерация.", prompt: "Минималистичный производственный дашборд, тёмный интерфейс, без текста", negativePrompt: "текст, логотипы, поддельные данные", alt: "Схема дашборда для планёрки", caption: "Дашборд для планёрки", status: "ready", provider: "manual", filePath: "/images/demo/dashboard-cover.svg", width: 1600, height: 900 },
      { id: "img_2", projectId: "proj_pulse", articleId: "art_human", title: "Иллюстрация: матрица KPI", purpose: "comparison", imageType: "comparison", format: "webp", placement: "После раздела с KPI", aspectRatio: "16:9", generationAllowed: true, useRealScreenshot: false, prompt: "Матрица решений и показателей, редакционная инфографика", negativePrompt: "текст, логотипы, вымышленные цифры", alt: "Матрица выбора KPI", caption: "Матрица «решение → показатель»", status: "prompt_ready", provider: "manual" },
      { id: "img_3", projectId: "proj_pulse", articleId: "art_cms", title: "Схема: 12 проверок данных", purpose: "scheme", imageType: "scheme", format: "webp", placement: "После чек-листа", aspectRatio: "4:3", generationAllowed: true, useRealScreenshot: false, prompt: "Чек-лист качества данных, строгая инфографика", negativePrompt: "текст, логотипы, поддельные скриншоты", alt: "Чек-лист качества данных", caption: "12 проверок данных", status: "planned", provider: "manual" },
      { id: "img_4", projectId: "proj_pulse", articleId: null, title: "Обложка направления «Внедрение»", purpose: "decorative", imageType: "decorative", format: "webp", placement: "Обложка направления", aspectRatio: "1:1", generationAllowed: true, useRealScreenshot: false, prompt: "Абстрактная схема интеграции систем", negativePrompt: "текст, логотипы, вымышленные графики", alt: "Схема интеграции", status: "planned", provider: "manual" },
    ],
  });

  await prisma.publication.createMany({
    data: [
      { id: "pub_1", projectId: "proj_pulse", articleId: "art_cms", channel: "cms", mode: "draft", status: "draft", confirmationNote: "Черновик создан автоматически при переходе в cms-draft." },
      { id: "pub_2", projectId: "proj_pulse", articleId: "art_published", channel: "cms", mode: "publish", status: "published", publishedAt: daysAgo(5), confirmedBy: "local-user", confirmedAt: daysAgo(6), confirmationNote: "Демо-запись: внешняя публикация не выполнялась." },
      { id: "pub_3", projectId: "proj_pulse", articleId: "art_approved", channel: "cms", mode: "publish", status: "pending_confirmation", confirmationNote: "Запрошена публикация: требуется отдельное подтверждение." },
    ],
  });

  await prisma.job.createMany({
    data: [
      { id: "job_1", projectId: "proj_pulse", type: "wordstat-research", status: "queued", title: "Собрать семантику по миграции отчётов", payload: JSON.stringify({ runId: "run_gaps", queries: ["миграция отчетов", "качество данных bi"], region: "Россия" }), progress: 0, currentStage: "Ожидает запуска", relatedType: "researchRun", relatedId: "run_gaps", maxAttempts: 3, createdAt: daysAgo(1) },
      { id: "job_2", projectId: "proj_pulse", type: "brief-generation", status: "completed", title: "Собрать ТЗ по KPI", result: "ТЗ создано и прошло проверку готовности.", progress: 100, currentStage: "Готово", attempts: 1, startedAt: daysAgo(4), finishedAt: daysAgo(4), relatedType: "topic", relatedId: "topic_kpi", maxAttempts: 3, createdAt: daysAgo(4) },
      { id: "job_3", projectId: "proj_pulse", type: "cms-publish", status: "waiting-user", title: "Публикация статьи про KPI", waitingFor: "Требуется проверить CMS по slug и подтвердить публикацию.", progress: 20, currentStage: "Ожидание подтверждения", attempts: 1, relatedType: "publication", relatedId: "pub_3", dedupeKey: "cms-publish:pub_3", maxAttempts: 3, createdAt: daysAgo(3) },
      { id: "job_4", projectId: "proj_pulse", type: "image-generation", status: "waiting-user", title: "Сгенерировать обложку для статьи о KPI", progress: 0, currentStage: "Ожидание настройки провайдера", waitingFor: "Не задан секретный ключ провайдера изображений в .env.", relatedType: "imageAsset", relatedId: "img_2", maxAttempts: 3, createdAt: daysAgo(3) },
      { id: "job_5", projectId: "proj_pulse", type: "seo-review", status: "failed", title: "SEO-ревью статьи о миграции", error: "MISSING_META", result: "Не заполнено SEO-описание.", progress: 60, currentStage: "Проверка метаданных", attempts: 2, finishedAt: daysAgo(2), maxAttempts: 3, createdAt: daysAgo(2) },
      { id: "job_6", projectId: "proj_pulse", type: "content-refresh", status: "completed", title: "Обновить статью о дашборде", result: "Материал проверен, обновление не требуется.", progress: 100, currentStage: "Готово", attempts: 1, startedAt: daysAgo(1), finishedAt: daysAgo(1), relatedType: "article", relatedId: "art_published", maxAttempts: 3, createdAt: daysAgo(1) },
    ],
  });

  await prisma.jobLog.createMany({
    data: [
      { jobId: "job_1", level: "info", message: "Задание поставлено в очередь", createdAt: daysAgo(1) },
      { jobId: "job_2", level: "info", message: "ТЗ создано из темы", createdAt: daysAgo(4) },
      { jobId: "job_2", level: "info", message: "Проверка готовности пройдена", createdAt: daysAgo(4) },
      { jobId: "job_3", level: "warn", message: "Публикация не запускается без подтверждения", createdAt: daysAgo(3) },
      { jobId: "job_4", level: "warn", message: "Провайдер изображений не настроен", createdAt: daysAgo(3) },
      { jobId: "job_5", level: "error", message: "Не заполнено SEO-описание", createdAt: daysAgo(2) },
      { jobId: "job_6", level: "info", message: "Проверка завершена, обновление не требуется", createdAt: daysAgo(1) },
    ],
  });

  await prisma.auditLog.createMany({
    data: [
      { id: "audit_1", projectId: "proj_pulse", action: "project.seed", entityType: "project", entityId: "proj_pulse", summary: "Загружены демо-данные Content Factory", createdAt: daysAgo(30) },
      { id: "audit_2", projectId: "proj_pulse", action: "research.import", entityType: "researchRun", entityId: "run_demand", summary: "Импортировано 12 ключевых фраз из CSV Wordstat", createdAt: daysAgo(8) },
      { id: "audit_3", projectId: "proj_pulse", action: "article.transition", entityType: "article", entityId: "art_published", summary: "Статья «Дашборд для планёрки» опубликована", createdAt: daysAgo(5) },
      { id: "audit_4", projectId: "proj_pulse", action: "publication.create", entityType: "publication", entityId: "pub_1", summary: "Создан CMS-draft статьи о качестве данных", createdAt: daysAgo(4) },
      { id: "audit_5", projectId: "proj_pulse", action: "job.blocked", entityType: "job", entityId: "job_3", summary: "Публикация заблокирована: внешний CMS не подключён", createdAt: daysAgo(3) },
      { id: "audit_6", projectId: "proj_pulse", action: "image.create", entityType: "imageAsset", entityId: "img_1", summary: "Добавлен вручную подготовленный ассет обложки", createdAt: daysAgo(3) },
      { id: "audit_7", projectId: "proj_pulse", action: "topic.transition", entityType: "topic", entityId: "topic_bi_impl", summary: "Тема «Внедрение BI» переведена в briefed", createdAt: daysAgo(2) },
      { id: "audit_8", projectId: "proj_pulse", action: "job.create", entityType: "job", entityId: "job_1", summary: "Создано задание на сбор семантики через Wordstat", createdAt: daysAgo(1) },
    ],
  });

  const seededBriefs = await prisma.brief.findMany({
    include: {
      expertAnswers: true,
      topic: {
        include: {
          direction: true,
          pain: { include: { solutions: { include: { competitor: { select: { name: true } } } } } },
          need: true,
          product: { select: { name: true } },
        },
      },
    },
  });

  for (const brief of seededBriefs) {
    const draft = buildBriefDraft({
      topic: brief.topic,
      direction: brief.topic.direction,
      pain: brief.topic.pain,
      need: brief.topic.need,
      product: brief.topic.product,
    });
    const expertQuestions = brief.expertAnswers.length
      ? brief.expertAnswers.map((answer) => answer.question).join("\n")
      : brief.expertQuestions?.trim() || draft.expertQuestions;
    const related = await prisma.topic.findMany({
      where: {
        projectId: "proj_pulse",
        id: { not: brief.topicId },
        status: { not: "archived" },
        OR: [
          ...(brief.topic.directionId ? [{ directionId: brief.topic.directionId }] : []),
          ...(brief.topic.painId ? [{ painId: brief.topic.painId }] : []),
        ],
      },
      select: { id: true, title: true, articles: { select: { id: true }, take: 1 } },
      take: 4,
    });
    const internalLinks = related.length
      ? related
          .map((topic) =>
            topic.articles[0]
              ? `«${topic.title}» — /topics/${topic.id}; статья: /articles/${topic.articles[0].id}`
              : `«${topic.title}» — /topics/${topic.id}`,
          )
          .join("\n")
      : "TODO: добавить внутренние ссылки после проверки соседних материалов.";
    const readiness = evaluateBriefReadiness({
      direction: brief.topic.direction,
      topic: brief.topic,
      pain: brief.topic.pain,
      need: brief.topic.need,
      brief: { expertQuestions, expertAnswers: brief.expertAnswers },
    });

    await prisma.brief.update({
      where: { id: brief.id },
      data: {
        ...draft,
        expertQuestions,
        internalLinks,
        status: readiness.status,
        readinessJson: JSON.stringify(readiness.checks),
        readyAt: readiness.ok ? daysAgo(12) : null,
      },
    });

    if (brief.topic.status === "approved") {
      await prisma.topic.update({ where: { id: brief.topicId }, data: { status: "briefed" } });
    }
  }

  await prisma.setting.createMany({
    data: DEFAULT_SETTINGS.map((setting) => ({
      projectId: "proj_pulse",
      key: setting.key,
      value: setting.value,
      isSecret: false,
    })),
  });

  try {
    const { regenerateBrand } = await import("../src/lib/brand-service");
    const bundle = await regenerateBrand("proj_pulse", "Демо-данные");
    console.log(`База знаний: v${bundle.version}, каталог ${bundle.directory}`);
  } catch (error) {
    console.warn("Markdown базы знаний не собран:", error instanceof Error ? error.message : error);
  }

  console.log("Демо-данные созданы.");
  console.log(
    `Проект: proj_pulse, статей: ${articles.length}, ключевых фраз: 12, тем: 8, направлений: 4.`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
