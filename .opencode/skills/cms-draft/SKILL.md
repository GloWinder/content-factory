---
name: cms-draft
description: Готовит черновик публикации для CMS — текст, метаданные, изображения, канал и payload — без публикации и без имитации вызова CMS
---

## 1. Назначение

Собрать полный draft-пакет для CMS: то, что можно безопасно отправить в черновики. Публикация в открытый доступ не выполняется.

Skill используется техническим сервисом `publisher` (`SYSTEM_SERVICE`, `modelRequired=false`). Агент готовит payload; CMS-мутацию выполняет код приложения после Publication Readiness.

## 2. Условия применения

- Статья в статусе `approved`.
- Финальный текст, SEO и изображения готовы.
- Известны канал и CMS.
- Пользователь разрешил подготовить draft.

## 3. Обязательные входные данные

- `project` — slug проекта.
- `editorial/<article-slug>.md` или финальный текст.
- `seo/<article-slug>.md`.
- `visuals/<article-slug>.md`, `images/<article-slug>/manifest.json`.
- `brand/<project>/16-primary-cta.md`, `17-cms.md`, `20-channels.md`.
- Статус статьи из экспорта Content Factory.

## 4. Используемые инструменты

- `read`, `glob`, `grep` — материалы.
- `edit` — только `work/<project>/publications/`.
- `shell`, `webfetch` и CMS API — не использовать. Payload готовит агент, CMS-мутацию выполняет код приложения.
- Публикация — не в этом skill; это `cms-publishing`.

## 5. Точный порядок работы

1. Проверь статус `approved` и наличие всех материалов.
2. Собери title, slug, excerpt, markdown.
3. Добавь SEO: title, description, canonical.
4. Приложи изображения: роль, путь, alt.
5. Проверь CTA и канал.
6. Убедись, что режим — `draft`.
7. Сформируй payload для CMS без секретов.
8. Проверь, что нет незаполненных обязательных полей.
9. Сохрани JSON и Markdown.
10. Остановись перед отправкой в CMS.

## 6. Формат результата

Файл: `work/<project>/publications/<article-slug>.draft.json`

```json
{
  "project": "pulse",
  "article": "article-slug",
  "channel": "blog",
  "cms": "wordpress",
  "mode": "draft",
  "status": "prepared",
  "title": "...",
  "slug": "...",
  "excerpt": "...",
  "markdown": "...",
  "seo": {
    "title": "...",
    "description": "...",
    "canonical": "..."
  },
  "images": [
    { "role": "cover", "filePath": "...", "alt": "..." }
  ],
  "cta": "...",
  "scheduledAt": null,
  "externalCall": {
    "performed": false,
    "reason": "Draft only"
  }
}
```

Файл: `work/<project>/publications/<article-slug>.draft.md` — чек-лист готовности и что осталось.

## 7. Критерии качества

- Режим только `draft`.
- Все обязательные поля заполнены.
- Текст совпадает с финальной версией.
- SEO и изображения приложены.
- Канал существует в базе знаний.
- Внешний вызов не заявлен как выполненный.

## 8. Запрещённые действия

- Публиковать или отправлять в CMS.
- Ставить режим `publish`.
- Имитировать успешный вызов CMS.
- Менять текст статьи.
- Включать секреты и токены.
- Использовать несуществующий канал.
- Редактировать файлы вне `work/<project>/publications/`.

## 9. Контрольная точка для человека

Остановись, если:

- статус не `approved`;
- нет изображений или SEO;
- CMS не указана;
- канал не подтверждён;
- payload готов — нужно разрешение на отправку в черновики.

Сообщи: «Draft-пакет готов. Подтвердите отправку в CMS как черновик».

## 10. Каталог сохранения результата

`work/<project>/publications/`
