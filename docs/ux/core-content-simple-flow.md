# CORE CONTENT MVP — простой контролируемый flow

## Продуктовый принцип

> Сначала пользователь контролирует ключевые решения и может вмешаться на любом этапе. Система выполняет промежуточные технические операции сама и останавливается только там, где действительно требуется решение человека. Система изучает принятые решения, исправления, отклонения, перегенерации и выбранные варианты. После накопления достаточного и устойчивого опыта система предлагает автоматизировать отдельные этапы. Автоматизация включается только пользователем и отдельно для каждого этапа. Пользователь всегда может остановить автоматизацию, вернуть этап под свой контроль, отредактировать результат, отказаться от него, перегенерировать или восстановить предыдущую версию. Главный интерфейс остаётся простым: одна кнопка по умолчанию, полный контроль по желанию.

## Архитектурные границы

- `/content/workspace` становится главным пользовательским приложением с компактными последовательными экранами и route/query state.
- Существующие actions, модели, сущности, версии, Jobs, gates, readiness и approval остаются единственными источниками бизнес-истины.
- Presentation resolver — чистая функция над уже прочитанным workspace snapshot; не делает DB-запросов, mutations, Job или approval.
- Отдельные actions остаются отдельными вызовами; после каждого перехода workspace перечитывает актуальное состояние. Никакой непрозрачной compound mutation.
- `/directions`, `/topics`, `/research`, `/briefs`, `/articles` и их detail routes сохраняются как подробные экспертные поверхности.
- UI mode хранится в browser localStorage; SSR и первый render — SIMPLE. UI mode не связан с `content.workflow_mode`.
- Default automation presentation — «С контролем», использующий существующий `SEMI_AUTOMATIC`; final approval остаётся ручным, публикации нет.

## Пять пользовательских стадий

1. **Тема:** Niche, Direction, Topic; пользователь выбирает тему.
2. **Подготовка:** Research/approval, Title selection, Brief/approval; Research и Brief approval остаются отдельными gates. Title + Brief показаны последовательно в одном пользовательском процессе.
3. **Статья:** draft и ручные изменения.
4. **Проверка:** fact-check, human editing, critic, blocking revision, final approval.
5. **Готово:** approved article, versions и Markdown.

Progress всегда показывает пять пунктов; детальные сущности раскрываются внутри этапа.

## States и главный action

- **Entry:** нет подходящего незавершённого материала — «Создать статью».
- **Continuation:** есть незавершённая статья — показать её, этап, причину остановки и «Продолжить» выше entry.
- **Topic selection:** предложить идеи/темы, provenance и confidence; выбрать одну тему — обязательная точка.
- **Preparation:** кнопка «Подготовить материал» ведёт к следующему уже разрешённому действию; после фактического завершения каждого существующего action перечитать данные.
- **Research approval:** остановиться для человеческой проверки.
- **Title + plan:** до трёх рекомендованных вариантов; выбор Title и последующая проверка плана. Title selection и Brief approval технически отдельны.
- **Article:** один контекстно-зависимый action — проверить/улучшить, исправить blocker или принять.
- **Ready:** «Скачать Markdown»; approved state не запускает публикацию.
- **Empty:** объяснить этап, отсутствие данных, ожидаемый результат запуска и одну основную кнопку.
- **Blocked:** человеческое объяснение, причина и одна допустимая remediation action.

## Presentation resolver contract

Предпочтительное имя: `resolveWorkspaceNextStep(snapshot): WorkspacePresentation`. Resolver чистый и детерминированный. Возвращает: `currentUserStage`, `currentState`, `title`, `summary`, `primaryAction`/label, допустимые `secondaryActions`, `blockingReason`, `remediationAction`, `nextRouteState`, progress/completed steps, stale flags, provenance/evidence summary, demo status и automation presentation. Он не выполняет указанные actions и не считает себя источником gate truth: перед любой action server action повторно применяет свои текущие проверки.

## Provenance и evidence confidence

Presentation mapping:

- `WORDSTAT` → «Подтверждено поисковым спросом» только если конкретные данные действительны, актуальны и реальны.
- `SERP` → «Найдено в поисковой выдаче».
- `COMPETITOR` → «Найдено у конкурентов».
- `AUDIENCE` / `PRODUCT` / `BRAND_PROFILE` → «На основе данных проекта»; это гипотеза без внешнего evidence.
- `USER_CREATED` → «Создано вами».
- `MODEL_HYPOTHESIS` → «Гипотеза системы».

Confidence: `CONFIRMED`, `PARTIALLY_CONFIRMED`, `HYPOTHESIS`, `INSUFFICIENT_DATA`. Подтверждение требует real evidence, freshness и non-synthetic provenance. Fixture всегда помечается «Тестовый пример». UNKNOWN показывается как «Нет данных», никогда как ноль. Гипотеза не входит в раздел подтверждённых возможностей. Карточка объясняет аудиторию, проблему, причину рекомендации, confirmed/assumed/unknown и основное действие; технические enum/IDs только в EXPERT.

«Почему предложено?» раскрывает использованные project fields, подтверждённые факты, предположения, неизвестное и следующий шаг. Technical details раскрываются отдельно.

## Три UI modes

- **SIMPLE (default):** текущий этап, короткий summary, одна primary action, blocker, provenance/confidence и DEMO-маркер. Дополнительные действия свёрнуты.
- **MANAGED:** выборы, Sources/Claims, approvals, версии, edit/regenerate/reject и профиль качества.
- **EXPERT:** model routing/ID, reasoning, tokens/cost, Jobs, fingerprints, raw statuses, техническая provenance.

Переключение режима меняет только представление и не меняет workflow, approvals, selections, versions, manual override или automation state. UI mode — не automation mode.

## Controlled semi-automatic UX

Пользователь выбирает цель, затем система подготавливает ближайший допустимый результат, не перекладывая каждую техническую операцию на человека. Человек остаётся у обязательных точек: Topic selection, Research approval, Title selection + Brief approval, Final article approval. Между ними могут выполняться только уже разрешённые действия и текущие ограничения model calls; никакой новый gate bypass или автоматическое утверждение.

В SIMPLE показывается «С контролем»: система готовит следующий результат, пользователь проверяет важные решения. Настройка автоматизации отдельных стадий и зрелость делегирования сейчас не исполняются.

## Research, Title + plan, Article

- Research Summary группирует только фактические результаты в подтверждённое, предположения, неизвестное и фактическое summary источников. Approval action видна только если текущий readiness допускает approval.
- «Название и план статьи» показывает максимум три рекомендаций, остальное за «Показать ещё». После выбора заголовка — краткая цель, аудитория, ответ, структура, необходимые факты и CTA. Полное ТЗ доступно как подробность.
- Article surface показывает текст, статус и ровно одну главную кнопку. Редактирование, перегенерация, секционная правка, выбор модели, версии и отказ находятся в применимом меню «Другие действия».
- Version comparison в SIMPLE/MANAGED использует существующее diff/summary; raw diff сохраняется для EXPERT.

## Blockers, errors, DEMO

Не выводить пользователю raw readiness/gate/fingerprint/transition/provider error в SIMPLE. Переводить известные причины в «что произошло / почему / что сделать» и единственную remediation action. Unknown error не маскировать как workflow blocker и не предлагать небезопасное действие.

DEMO banner остаётся виден при всех workspace states: тестовые данные, реальные Wordstat/search/models не вызывались. Каждая fixture-result помечена. Project-derived идеи называются именно идеями проекта.

## Future automation presentation contract (не включено)

Состояния интерфейсного контракта: `LEARNING`, `MANUAL_CONTROL`, `READY_TO_AUTOMATE`, `AUTOMATED`, `PAUSED`, `DEGRADED`. Сейчас только presentation types/copy и inert fixtures; maturity computation и stage automation deferred. Без explicit user action автоматизация не включается. В будущем — отдельное разрешение по этапу, остановка новых запусков, возврат к контролю без удаления данных/версий; running Job нельзя небезопасно прерывать. Final Approval остаётся MANUAL; publication отсутствует.

Preference Learning не дублируется: будущие сигналы могут быть отображены, но текущий интерфейс не меняет PreferenceProfile автоматически.

## Accessibility и responsive behavior

Семантические headings, последовательный focus order, заметный focus ring, touch-friendly targets, aria-expanded у disclosure, loading/status через live region, ошибки связаны с полями, blocker имеет текст и не только цвет. На узком экране — вертикальный прогресс/карточки, sticky primary action только если не закрывает содержимое; на широком — основное содержимое с компактной боковой панелью контекста.

## Acceptance scenarios

1. Новый пользователь видит «Создать статью», а не технический dashboard.
2. Активный материал предлагается продолжить первым.
3. Гипотеза проекта показана как идея, спрос — «Нет данных», fixture — тестовая.
4. Topic selection остаётся явной точкой; далее workspace ведёт по существующим действиям до обязательного Research approval.
5. Research approval и Brief approval не обходятся; Title + plan выглядят единым пользовательским процессом.
6. Article/Review/Final approval показывают один context-aware action и понятные blockers.
7. SIMPLE→MANAGED→EXPERT не меняет workflow state, selected entity, approvals или override.
8. Любой существующий применимый intervention доступен из «Другие действия».
9. DEMO banner сохраняется во всех workspace states; UX E2E не делает external/model/publication/production calls.
10. Controls будущей automation не создают реального policy mutation; Final Approval MANUAL и publication отсутствует.
