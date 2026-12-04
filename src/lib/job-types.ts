export const JOB_TYPES = [
  "wordstat-research",
  "search-research",
  "competitor-research",
  "pain-analysis",
  "need-analysis",
  "solution-analysis",
  "direction-generation",
  "topic-generation",
  "brief-generation",
  "article-generation",
  "fact-check",
  "seo-review",
  "content-critic-review",
  "critic-calibration-generate",
  "human-review",
  "image-generation",
  "cms-draft",
  "cms-publish",
  "content-refresh",
  "notification-event",
] as const;

export type JobType = (typeof JOB_TYPES)[number];

export const JOB_TYPE_LABELS: Record<JobType, string> = {
  "wordstat-research": "Wordstat-исследование",
  "search-research": "Исследование выдачи",
  "competitor-research": "Исследование конкурентов",
  "pain-analysis": "Анализ болей",
  "need-analysis": "Анализ потребностей",
  "solution-analysis": "Анализ решений",
  "direction-generation": "Генерация направлений",
  "topic-generation": "Генерация тем",
  "brief-generation": "Генерация ТЗ",
  "article-generation": "Генерация статьи",
  "fact-check": "Факт-чек",
  "seo-review": "SEO-проверка",
  "content-critic-review": "Content Critic",
  "critic-calibration-generate": "Калибровка Content Critic",
  "human-review": "Человеческая редактура",
  "image-generation": "Генерация изображений",
  "cms-draft": "Черновик CMS",
  "cms-publish": "Публикация CMS",
  "content-refresh": "Обновление контента",
  "notification-event": "Уведомление / решение (Notification & Decision Inbox)",
};

export const JOB_TYPE_HINTS: Record<JobType, string> = {
  "wordstat-research": "Собрать частотность и динамику через Browser.",
  "search-research": "Изучить выдачу по основным запросам.",
  "competitor-research": "Разобрать материалы и решения конкурентов.",
  "pain-analysis": "Подтвердить боли, контекст и последствия.",
  "need-analysis": "Подтвердить потребности и желаемый результат.",
  "solution-analysis": "Сопоставить решения конкурентов с болями.",
  "direction-generation": "Собрать направления из данных исследования.",
  "topic-generation": "Сформировать темы с интентом и форматом.",
  "brief-generation": "Собрать ТЗ и вопросы эксперту.",
  "article-generation": "Подготовить первый черновик из ТЗ.",
  "fact-check": "Проверить утверждения и источники.",
  "seo-review": "Проверить интент, структуру и метаданные.",
  "content-critic-review": "Проверить оригинальность, шаблонность, ценность и преимущество над конкурентами.",
  "critic-calibration-generate": "Сгенерировать синтетические темы, варианты статей и конкурентов для TEST-калибровки.",
  "human-review": "Редактура и решение о готовности.",
  "image-generation": "Спланировать и подготовить визуалы.",
  "cms-draft": "Создать черновик в CMS по slug.",
  "cms-publish": "Опубликовать после подтверждения.",
  "content-refresh": "Обновить опубликованный материал.",
  "notification-event": "Событие Notification & Decision Inbox: решение или уведомление контура планирования.",
};

export function isJobType(value: string): value is JobType {
  return (JOB_TYPES as readonly string[]).includes(value);
}

export function jobTypeLabel(value: string): string {
  return isJobType(value) ? JOB_TYPE_LABELS[value] : value;
}
