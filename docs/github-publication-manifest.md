# GitHub Publication Manifest

Дата подготовки: 2026-11-21T18:05:00+03:00
Проект: `content-factory`
Предполагаемый репозиторий: `content-factory`
Visibility: **public**
Ветка: `main`
Commit до публикации: **нет** (репозиторий инициализирован, коммитов 0)
Push: **не выполнялся**

## 1. Что планируется опубликовать

Основные каталоги и файлы:

- `.opencode/agents/` — 22 агента;
- `.opencode/skills/` — 32 skill;
- `.opencode/commands/` — 5 команд;
- `src/` — приложение, компоненты, доменные модули и server actions;
- `prisma/schema.prisma`, `prisma/migrations/`, `prisma/seed.ts`;
- `scripts/`, `tests/`;
- `docs/`, включая документационные screenshots;
- `brand/` — демонстрационная база знаний проекта «Пульс»;
- `work/README.md` — описание workspace;
- `package.json`, `package-lock.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `postcss.config.mjs`, `vitest.config.mts`;
- `README.md`, `AGENTS.md`, `.env.example`, `.gitignore`.

Файлов-кандидатов: **478**. Текстовых: 444. Бинарных: 34 (только PNG-скриншоты документации).

## 2. Исключено из Git

| Категория | Путь / пример | Причина |
|---|---|---|
| Секреты | `.env` | реальные значения окружения |
| Зависимости | `node_modules/` | не исходный код, ~880 MB |
| Build output | `.next/` | генерируется, ~1.29 GB |
| Локальная БД | `prisma/dev.db` | содержимое SQLite, 8.99 MB |
| Логи | `logs/`, `*.log` | runtime-данные |
| Временные research-файлы | `tmp-*.json` | временные артефакты |
| Архивы и копии аудита | `*.zip`, `content-factory-audit*` | экспортные копии, не исходники |
| Raw calibration JSON | `docs/calibration/*.json` | крупные записи model responses; `.md`/`.csv` оставлены |
| Uploaded files | `uploads/`, `public/uploads/` | пользовательские загрузки |
| Browser state | `browser-data/`, `browser-profile/`, `playwright/.auth/`, `storage-state*.json`, `cookies*.json`, `session*.json` | сессии и cookies |
| Ключи | `*.pem`, `*.key`, `*.p12`, `*.pfx` | приватные ключи |
| Generated images | `content/images/**/original/`, `content/images/**/generated/` | генерируемые изображения |
| Build cache | `*.tsbuildinfo`, `coverage/`, `dist/`, `build/` | артефакты сборки |

Документационные screenshots `docs/screenshots/` **оставлены**: это PNG с демонстрационными данными, без видимых секретов, cookies, логинов и реальных персональных данных. Проверены ключевые экраны настроек, model routing, диагностики, preferences, publications, jobs и critic.

## 3. Secret scan

Сканировались все 478 файлов-кандидатов, включая текстовые файлы и точные значения из `.env` (сравнение в памяти, без вывода значений).

| Проверка | Результат |
|---|---|
| Реальные API keys / access tokens / GitHub tokens | **0** |
| WordPress Application Passwords / CMS credentials | **0** |
| OAuth tokens / Authorization headers / Bearer tokens | **0** |
| Cookies / browser sessions | **0** |
| Database connection strings с credentials | **0** |
| Private keys | **0** |
| Реальные пароли | **0** |
| Email-адреса | **0** |
| Телефонные номера | **0** |
| Абсолютные пользовательские пути | **0** после санитизации |
| Git history | 0 коммитов, истории для проверки нет |

Пояснения по срабатываниям:

- 45 совпадений `exact-env-value` — локальный `CONTENT_FACTORY_BASE_URL` и `DATABASE_URL` (`file:./dev.db`), не секреты;
- 7 совпадений `assigned-secret` — сгенерированные `sessionId` вида `cf-bench-*` и тестовый fixture `test-app-password`, не рабочие credentials;
- 5 совпадений `env-secret-line` — пустые placeholder-строки в `.env.example` и README-пример;
- локальные `gitleaks`, `trufflehog`, `secretlint`, `ggshield` не установлены; сторонний scanner не устанавливался.

Итог: **секретов, требующих удаления или отзыва, не найдено.**

## 4. Большие файлы

Среди файлов, планируемых в Git, файлов больше 20 MB **нет**. Самый большой — PNG `docs/screenshots/22-model-routing-roles.png` (~496 KB).

Исключённые крупные объекты:

| Объект | Размер | Статус |
|---|---:|---|
| `.next/` | ~1.29 GB | excluded |
| `node_modules/` | ~880 MB | excluded |
| `prisma/dev.db` | 8.99 MB | excluded |
| `docs/screenshots/` | 6.85 MB | included, documentation |
| `docs/calibration/*.json` | ~1.98 MB | excluded |
| `content-factory-audit*.zip` / `.txt` | ~1.43 MB каждый | excluded |
| `tsconfig.tsbuildinfo` | 203.5 KB | excluded |
| `logs/app.log` | 60 KB | excluded |

## 5. Проверенные config-файлы

- `.env.example` — только имена переменных и пустые значения;
- `.gitignore` — проверен и дополнен;
- `package.json`, `package-lock.json` — секретов нет;
- `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `postcss.config.mjs`, `vitest.config.mts` — секретов нет;
- `prisma/schema.prisma` — секретов нет;
- `README.md`, `AGENTS.md` — секретов нет, README обновлён;
- `.opencode/agents/`, `.opencode/skills/`, `.opencode/commands/` — секретов нет;
- `opencode.json` / `opencode.jsonc` — **отсутствуют** в проекте;
- MCP-конфигурация находится в глобальном `%USERPROFILE%\.config\opencode\opencode.json` и в репозиторий не включается.

## 6. MCP без секретов

Глобально настроены:

- `bsl-ls` — local;
- `onec-code` — local;
- `onec-ops` — local;
- `onec-data` — local, disabled;
- `1c-local-bridge` — local;
- `playwright` — local;
- `browse` — local.

Дополнительно в runtime доступен `opencode_console` (managed/remote). Значения env, токены и команды с секретами не публикуются. Проектного MCP-конфига нет.

## 7. Агенты, skills, команды

| Компонент | Количество |
|---|---:|
| Agents | 21 |
| Skills | 31 |
| Commands | 5 |

README синхронизирован с фактическим количеством. `docs/content-skills.md` обновлён: 32 skill, исправлена таблица, удалён несуществующий skill `critic-benchmark` (это E2E-сценарий и диагностическая страница приложения).

## 8. Результаты проверок

| Проверка | Команда | Exit code | Результат |
|---|---|---:|---|
| Typecheck | `npm run typecheck` | 0 | ошибок нет |
| Lint | `npm run lint` | 0 | ошибок нет |
| Tests | `npm test` | 0 | 27 файлов, 215 тестов passed |
| Build | `npm run build` | 0 | Next.js 16.4.6 production build завершён |

## 9. Известные ограничения

- Git-репозиторий создан с нуля: предыдущей истории и commit hash нет.
- `git user.name` и `git user.email` настроены локально для этого репозитория: `GloWinder` и GitHub noreply-адрес; глобальная конфигурация не менялась.
- Проектного `opencode.json`/`opencode.jsonc` нет; MCP-конфиг глобальный и не входит в репозиторий.
- Raw calibration responses (`docs/calibration/*.json`) исключены; читаемые `.md`/`.csv` оставлены.
- Документационные screenshots содержат демонстрационные данные и названия моделей; значения секретов не видны.
- `brand/` — демонстрационная база знаний, не production-выгрузка.
- Secret scan — regex + exact-value проверка; full entropy scan и provider-side revocation check не выполнялись.
- Push, создание GitHub repository, release, Pages и production Actions не выполнялись.
