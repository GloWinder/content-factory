# GitHub Publication Report

Дата публикации: 2026-11-21
Репозиторий: `GloWinder/content-factory`
URL: https://github.com/GloWinder/content-factory
Visibility: **PUBLIC** (по явному запросу пользователя)
Branch: `main`
Initial publication commit: `bc3fb1de7429c139df98928a8711211ccab552a4`
Initial commit message: `Initial Content Factory repository`

## 1. Что опубликовано

- `.opencode/agents/` — 22 агента;
- `.opencode/skills/` — 32 skill;
- `.opencode/commands/` — 5 команд;
- `src/` — приложение, API, компоненты, доменные модули;
- `prisma/schema.prisma`, 32 миграции, `prisma/seed.ts`;
- `scripts/`, `tests/`;
- `docs/`, включая audit-документы и документационные screenshots;
- `brand/` — демонстрационная база знаний;
- `work/README.md`;
- конфигурации проекта, `package.json`, `package-lock.json`, `README.md`, `.env.example`, `.gitignore`.

Initial commit: **478 files**, 104 120 insertions.
После добавления этого отчёта в репозитории будет 479 files.

## 2. Исключено

- `.env`;
- `prisma/dev.db` и другие SQLite-базы;
- `node_modules/`;
- `.next/`;
- `logs/` и `*.log`;
- `tmp-*.json`;
- `*.zip` и `content-factory-audit*`;
- raw `docs/calibration/*.json`;
- `public/uploads/` и `uploads/`;
- browser profiles, cookies, sessions, storage state;
- `*.pem`, `*.key`, `*.p12`, `*.pfx`;
- generated images;
- `dist/`, `build/`, `coverage/`, `*.tsbuildinfo`.

Проверка `git ls-tree` подтвердила отсутствие `.env`, `prisma/dev.db`, `node_modules`, `.next`, logs, архивов аудита и raw calibration JSON. `.env.example` присутствует.

## 3. Secret scan

Перед commit просканированы все **478 staged files**: 444 текстовых и 34 PNG.

| Проверка | Результат |
|---|---|
| Реальные API keys / tokens | **0** |
| WordPress / CMS credentials | **0** |
| OAuth / Bearer / Authorization | **0** |
| Cookies / browser sessions | **0** |
| Database URLs с credentials | **0** |
| Private keys | **0** |
| Реальные пароли | **0** |
| Email-адреса | **0** |
| Телефоны | **0** |
| Абсолютные пользовательские пути | **0** |

False positives:

- 45 — локальный `CONTENT_FACTORY_BASE_URL` и `DATABASE_URL` (`file:./dev.db`);
- 7 — сгенерированные `sessionId` и тестовый fixture `test-app-password`;
- 5 — пустые placeholder-строки в `.env.example`/README.

Локальные `gitleaks`, `trufflehog`, `secretlint`, `ggshield` не установлены; сторонний scanner не устанавливался.

Итог: **секретов, требующих удаления или отзыва, не найдено.**

## 4. Проверки

| Проверка | Exit code | Результат |
|---|---:|---|
| `npm run typecheck` | 0 | ошибок нет |
| `npm run lint` | 0 | ошибок нет |
| `npm test` | 0 | 30 файлов, 237 тестов passed |
| `npm run build` | 0 | Next.js 16.4.6 production build завершён |
| `npm run test:e2e:safe` | 0 | mock CMS; draft создан, публикация не выполнялась |
| `npm run test:e2e:model-routing` | 0 | mock provider; 2 mock calls; cleanup; publications=0 |

Дополнительно:

- реальные model calls: **0**;
- PRODUCTION routing не изменялся;
- E2E работал в отдельном TEST-проекте и очистил его;
- `git diff --cached --check` перед commit: **0**;
- staged secret scan: **0 real secrets**.

## 5. GitHub

- Remote `origin`: `https://github.com/GloWinder/content-factory.git`;
- Default branch: `main`;
- Visibility: `PUBLIC`;
- GitHub Actions: не добавлялись;
- GitHub Pages: не включались;
- Releases: не создавались;
- Production deployment secrets: не подключались.

## 6. Известные ограничения

- Репозиторий публичный по явному запросу; документационные screenshots и audit-документы видны всем.
- Реальные model calls не выполнялись; E2E model routing использует mock provider.
- Permissions агентов проверены статическими тестами frontmatter, runtime enforcement OpenCode отдельно не прогонялся.
- UI проверен production build, без ручного browser smoke после последних изменений.
- Исторические implementation reports сохраняют старые counts как историю.
- `docs/github-publication-manifest.md` — pre-publication snapshot; после добавления отчёта его file count может отличаться на 1.
- GitHub Actions, Pages, releases и production deployment не настраивались.
