# Platform Capabilities

Дата: 2026-11-21
Статус: proposed versioned reference.
Verification: official limits are **not** confirmed in this phase.

## 1. Принцип

`PlatformCapabilities` — версионированный справочник возможностей и ограничений площадок. Он не является маркетинговой документацией и не заменяет официальные правила площадки.

Правила:

- `HARD_LIMIT` ставится только при официальном `sourceUrl` и `verifiedAt`;
- без подтверждения `value = null`, `kind = UNKNOWN`;
- `RECOMMENDED_RANGE` — рекомендация, не блокирующее ограничение;
- `INTERNAL_POLICY` — правило Content Factory;
- числа из эксперимента Qwen не используются;
- UI показывает `UNKNOWN`, не подставляет предположение.

## 2. Схема записи

| Поле | Смысл |
|---|---|
| `platform` | `WORDPRESS`, `DZEN`, `VK`, `OK` |
| `format` | `ARTICLE`, `POST`, `LINK_POST`, `MEDIATOPIC` |
| `capability` | машинный ключ, например `max_body_chars` |
| `value` | число/строка/boolean/null |
| `valueType` | `NUMBER`, `STRING`, `BOOLEAN`, `JSON`, `NULL` |
| `kind` | `HARD_LIMIT`, `RECOMMENDED_RANGE`, `INTERNAL_POLICY`, `UNKNOWN` |
| `sourceUrl` | официальный источник или null |
| `verifiedAt` | дата проверки или null |
| `confidence` | `HIGH`, `MEDIUM`, `LOW`, `UNKNOWN` |
| `notes` | контекст, ограничение, причина unknown |
| `version` | версия справочника |
| `testRunId` | null для global reference |

## 3. Capability keys

Минимальный набор:

- `supported_format`;
- `supported_transport`;
- `max_title_chars`;
- `max_body_chars`;
- `max_excerpt_chars`;
- `max_hashtags`;
- `max_images`;
- `image_required`;
- `supports_draft`;
- `supports_schedule`;
- `supports_unpublish`;
- `supports_update`;
- `supports_api`;
- `supports_browser_assisted`;
- `supports_export`;
- `requires_attribution`;
- `requires_manual_confirmation`.

Для неизвестных числовых лимитов использовать `value = null`, `kind = UNKNOWN`.

Обязательное ограничение площадки (`HARD_LIMIT`) и рекомендуемая длина/структура (`RECOMMENDED_RANGE`) — **отдельные записи**. Нельзя хранить рекомендацию как hard limit и нельзя выводить рекомендацию из обязательного ограничения без источника.

## 4. Platform / format / transport matrix

| Platform | Format | API | BROWSER_ASSISTED | EXPORT | MOCK | Статус |
|---|---|---|---|---|---|---|
| WORDPRESS | ARTICLE | да | нет | нет | да | API path существующий; limits UNKNOWN |
| DZEN | ARTICLE | нет | да | да | да | официальный API не предполагается |
| DZEN | POST | нет | да | да | да | официальный API не предполагается |
| VK | POST | capability | нет | да | да | API только при подтверждённой интеграции |
| VK | ARTICLE / LINK_POST | capability | нет | да | да | только если интеграция поддерживает |
| OK | MEDIATOPIC | capability | нет | да | да | official widget/API только при подтверждении |

`capability` означает, что путь не объявляется доступным до проверки.

## 5. Seed records

Ниже — предлагаемые seed records. Это **не** подтверждённые платформенные лимиты.

| platform | format | capability | value | valueType | kind | sourceUrl | verifiedAt | confidence | notes |
|---|---|---|---|---|---|---|---|---|---|
| WORDPRESS | ARTICLE | supported_format | true | BOOLEAN | INTERNAL_POLICY | null | null | HIGH | продуктовая поддержка |
| WORDPRESS | ARTICLE | supported_transport:API | true | BOOLEAN | INTERNAL_POLICY | null | null | HIGH | существующий adapter |
| WORDPRESS | ARTICLE | supported_transport:MOCK | true | BOOLEAN | INTERNAL_POLICY | null | null | HIGH | mock |
| WORDPRESS | ARTICLE | max_title_chars | null | NULL | UNKNOWN | null | null | UNKNOWN | требует официальной проверки |
| WORDPRESS | ARTICLE | max_body_chars | null | NULL | UNKNOWN | null | null | UNKNOWN | требует официальной проверки |
| DZEN | ARTICLE | supported_format | true | BOOLEAN | INTERNAL_POLICY | null | null | HIGH | продуктовая поддержка |
| DZEN | ARTICLE | supported_transport:EXPORT | true | BOOLEAN | INTERNAL_POLICY | null | null | HIGH | export package |
| DZEN | ARTICLE | supported_transport:BROWSER_ASSISTED | true | BOOLEAN | INTERNAL_POLICY | null | null | HIGH | human-in-the-loop |
| DZEN | ARTICLE | max_body_chars | null | NULL | UNKNOWN | null | null | UNKNOWN | официальный лимит не подтверждён |
| DZEN | POST | supported_format | true | BOOLEAN | INTERNAL_POLICY | null | null | HIGH | продуктовая поддержка |
| DZEN | POST | max_body_chars | null | NULL | UNKNOWN | null | null | UNKNOWN | официальный лимит не подтверждён |
| VK | POST | supported_format | true | BOOLEAN | INTERNAL_POLICY | null | null | HIGH | продуктовая поддержка |
| VK | POST | supported_transport:API | null | NULL | UNKNOWN | null | null | UNKNOWN | зависит от подтверждённой интеграции |
| VK | POST | supported_transport:EXPORT | true | BOOLEAN | INTERNAL_POLICY | null | null | HIGH | export |
| VK | POST | max_body_chars | null | NULL | UNKNOWN | null | null | UNKNOWN | официальный лимит не подтверждён |
| VK | ARTICLE | supported_format | null | NULL | UNKNOWN | null | null | UNKNOWN | capability-gated |
| VK | LINK_POST | supported_format | null | NULL | UNKNOWN | null | null | UNKNOWN | capability-gated |
| OK | MEDIATOPIC | supported_format | true | BOOLEAN | INTERNAL_POLICY | null | null | HIGH | продуктовая поддержка |
| OK | MEDIATOPIC | supported_transport:OFFICIAL_WIDGET_OR_API | null | NULL | UNKNOWN | null | null | UNKNOWN | требует официальной проверки |
| OK | MEDIATOPIC | supported_transport:EXPORT | true | BOOLEAN | INTERNAL_POLICY | null | null | HIGH | export |
| OK | MEDIATOPIC | max_body_chars | null | NULL | UNKNOWN | null | null | UNKNOWN | официальный лимит не подтверждён |

## 6. Capability validation

Adapter получает capability set из кода и сверяет с `PlatformCapabilities`.

- `HARD_LIMIT` с `value != null` может блокировать variant.
- `RECOMMENDED_RANGE` даёт warning, не block.
- `INTERNAL_POLICY` — block/warn по политике Content Factory.
- `UNKNOWN`:
  - не блокирует LIGHT preview;
  - блокирует `AUTOMATIC` publish;
  - требует human confirmation для production/manual.
- `sourceUrl`/`verifiedAt` отсутствуют → нельзя ставить `HARD_LIMIT`.

## 7. Unknown policy

`UNKNOWN` — нормальное состояние до официальной проверки. Нельзя:

- заменять unknown на число из памяти;
- копировать числа из эксперимента Qwen;
- выдавать рекомендацию за hard limit;
- блокировать manual publish только из-за отсутствия числа, если платформа сама валидирует payload;
- разрешать automatic publish при unknown, если ограничение влияет на безопасность.

## 8. Обновление справочника

1. Найти официальный источник.
2. Зафиксировать `sourceUrl`, `verifiedAt`, `confidence`.
3. Указать `kind`.
4. Проверить на тестовом payload.
5. Поднять `version`.
6. Записать AuditLog.
7. Не менять historical records; добавлять новую версию.

## 9. Что нужно подтвердить пользователю

- официальные документы по лимитам WordPress/DZEN/VK/OK;
- поддерживаемые VK/OK API и права приложения;
- точный формат DZEN export/browser-assisted;
- требования к атрибуции изображений на каждой площадке;
- допустимость auto-publish по каналам.
