# work/ — артефакты агентов

Здесь агенты OpenCode складывают результаты по проектам. Это рабочая зона, а не опубликованный контент.

```
work/<project>/
  context/       проверенный контекст проекта и снимок экспорта
  research/      audience, wordstat, serp, competitors, pain-need, clusters
  research/raw/  CSV, снимки и payload Wordstat по фразам
  strategy/      directions, content-map, topic-queue, topics.json
  briefs/        ТЗ на статьи
  expert/        вопросы и ответы эксперта
  drafts/        черновики статей
  fact-check/    проверка фактов
  seo/           SEO-ревью
  editorial/     редактура и журнал изменений
  visuals/       визуальные планы
  images/        сгенерированные/подобранные изображения и manifest
  publications/  payload для CMS
  analytics/     отчёты по метрикам
```

Правила:

- агент пишет только в свой подкаталог;
- `brand/` и код приложения агенты не редактируют;
- незаполненные данные помечаются `TODO`, а не выдумываются;
- статусы статей меняются только через интерфейс Content Factory;
- публикация без подтверждения `PUBLISH` запрещена.

Карта ролей и прав: `docs/content-agents.md`.
