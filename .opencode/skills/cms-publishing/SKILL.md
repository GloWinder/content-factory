---
name: cms-publishing
description: Проверяет готовность публикации и формирует handoff для CMS. Технический сервис publisher, modelRequired=false. CMS-мутацию выполняет код приложения после Publication Readiness
---

## 1. Назначение

Подготовить безопасный handoff публикации: проверить readiness, подтверждение `PUBLISH` и обязательные поля. Skill **не выполняет** сетевую CMS-мутацию.

Publisher — `SYSTEM_SERVICE` с `modelRequired=false`. CMS-мутацию выполняет код приложения через CMS-адаптер.

## 2. Условия применения

- Есть approved-статья и prepared draft payload.
- Пользователь явно инициировал публикацию.
- Publication Readiness пройден.
- Для `publish` есть точная фраза `PUBLISH` и включённое разрешение.

## 3. Обязательные входные данные

- `project` — slug проекта.
- `publications/<article-slug>.draft.json`.
- Статус статьи и readiness.
- CMS и канал.
- Подтверждение `PUBLISH`, если режим publish.
- Флаг `publish.real_enabled`.

## 4. Используемые инструменты

- `read`, `glob`, `grep` — чтение статьи, payload и настроек.
- `edit` — только `work/<project>/publications/`.
- `shell`, browser и прямой CMS API — **не использовать**.

## 5. Порядок работы

1. Проверь статус статьи и Publication Readiness.
2. Проверь prepared draft payload и обязательные поля.
3. Проверь `publish.real_enabled`. Если `false` — верни `blocked`, не вызывай CMS.
4. Проверь подтверждение: фраза `PUBLISH`, кто и когда подтвердил.
5. Если не хватает метаданных, разрешён только отдельный taskType `PUBLICATION_METADATA_PREPARATION` через код; иначе `TODO`.
6. Сформируй handoff-файл и статус `prepared` или `blocked`.
7. Не выполняй сетевой вызов. Передай управление коду приложения.
8. Код приложения выполняет CMS-мутацию, сохраняет внешний ID, URL и ответ.
9. При ошибке код фиксирует `failed`; агент не повторяет мутацию скрытно.
10. Сохрани receipt и ограничения.

## 6. Формат результата

Файл: `work/<project>/publications/<article-slug>.publish.json`

```json
{
  "project": "pulse",
  "article": "article-slug",
  "mode": "publish",
  "role": "SYSTEM_SERVICE",
  "modelRequired": false,
  "status": "blocked",
  "readiness": {
    "passed": false,
    "blockers": ["PUBLISH confirmation is missing"]
  },
  "confirmation": {
    "phrase": "PUBLISH",
    "confirmedBy": null,
    "confirmedAt": null
  },
  "publishEnabled": false,
  "externalCall": {
    "performed": false,
    "reason": "CMS mutation is executed by application code"
  },
  "externalId": null,
  "externalUrl": null
}
```

Файл: `work/<project>/publications/<article-slug>.receipt.md` — что проверено, что не выполнено, что ожидает человека.

## 7. Критерии качества

- Readiness проверен, а не обойдён.
- Подтверждение `PUBLISH` проверено.
- Сетевой вызов не выполнен агентом.
- Внешние ID и URL заполняет только код приложения.
- Ошибки и ограничения не скрыты.
- Метаданные не выдуманы.

## 8. Запрещённые действия

- Публиковать без `PUBLISH`.
- Публиковать при `publish.real_enabled=false`.
- Обходить Publication Readiness.
- Выполнять CMS API, browser или shell.
- Повторять мутацию скрытно.
- Менять статью, статус или `PreferenceProfile`.
- Читать `.env`, CMS-токены и Application Password.
- Придумывать метаданные.

## 9. Контрольная точка для человека

Обязательная остановка:

- readiness не пройден;
- нет `PUBLISH`;
- реальная публикация отключена;
- метаданные отсутствуют и отдельный LLM-вызов не разрешён;
- после ошибки неизвестен результат CMS.

Сообщи: «Публикация заблокирована: …».
