# MCP Minimization

Дата: 2026-11-21
Режим: static audit. MCP не подключались, opencode config не изменялся.

## 1. Текущее состояние

Глобальный `%USERPROFILE%\.config\opencode\opencode.json` содержит:

- `bsl-ls` — local, enabled, 2 tools;
- `onec-code` — local, enabled, 4 tools;
- `onec-ops` — local, enabled, 12 tools;
- `onec-data` — local, disabled;
- `1c-local-bridge` — local, enabled, 8 tools;
- `playwright` — local, enabled, 25 tools;
- `browse` — local, enabled, 26 tools.

Дополнительно в текущей сессии доступен `opencode_console` — 11 tools, remote/managed, в проектном config не описан.

Проектного `opencode.json`/`opencode.jsonc`/`.mcp.json` нет. Per-agent MCP allowlist отсутствует.

## 2. Правило

**MCP deny by default.**

MCP разрешается только если:

1. у агента есть конкретный workflow, которому нужен внешний протокол;
2. встроенных tools или app API недостаточно;
3. MCP не дублирует другой MCP;
4. доступ ограничен директорией/репозиторием/toolset;
5. нет secrets в конфиге;
6. destructive actions требуют подтверждения.

## 3. Минимальный набор по ролям

| Роль / агент | Минимальные MCP | Запрещено по умолчанию | Обоснование |
|---|---|---|---|
| RESEARCH_MODEL: wordstat-researcher | `browse` (существующий Browser flow) | 1C, GitHub, Filesystem, Git, Memory, Sequential, opencode_console | Wordstat/SERP уже идут через Browser skill; MCP Fetch — кандидат на benchmark |
| RESEARCH_MODEL: serp-researcher | `browse` | те же | SERP требует реального браузера |
| RESEARCH_MODEL: audience-researcher | `browse` + webfetch | 1C, GitHub, Filesystem, Git | публичные источники; нет записи |
| RESEARCH_MODEL: competitor-analyst | `browse` + webfetch | 1C, GitHub, Filesystem, Git | сайты конкурентов; read-only |
| STRATEGY_MODEL: pain-need-analyst | none | все внешние MCP | работает по сохранённым research artifacts |
| STRATEGY_MODEL: content-strategist | none | все внешние MCP | планирование по данным приложения |
| STRATEGY_MODEL: content-director | none (только app API) | все внешние MCP | оркестрация, не research |
| STRATEGY_MODEL: semantic-clusterer | none | все внешние MCP | локальная кластеризация |
| WRITER_MODEL: brief-writer | none | все внешние MCP | ТЗ по research |
| WRITER_MODEL: expert-interviewer | none | все внешние MCP | вопросы/ответы |
| WRITER_MODEL: article-writer | none | все внешние MCP | текст по ТЗ |
| CRITIC_MODEL: content-critic | none | интернет-MCP | корпус уже сохранён; blind/ground truth isolation |
| EDITOR_MODEL: fact-checker | `browse`/webfetch только при необходимости проверки источника | Filesystem, Git, 1C, Memory | fact-check не должен брать summary вместо источника |
| EDITOR_MODEL: seo-reviewer | `browse`/webfetch только для SERP | Filesystem, Git, 1C | SERP read-only |
| EDITOR_MODEL: human-editor | none | все внешние MCP | работает с facts/SEO |
| VISUAL_MODEL: visual-director | none | все внешние MCP | планирование визуала |
| VISUAL_MODEL: image-generator | `browse` или `playwright`, не оба | Filesystem, Git, 1C, Memory | нужен подбор/скриншоты; duplicate browser stacks запрещены |
| PREFERENCE_MODEL: preference-learning-analyst | none | все внешние MCP | local API `/api/preferences` |
| TOKEN_OPTIMIZER_MODEL: token-efficiency-analyst | none | все внешние MCP | local API `/api/token-efficiency` |
| CODING_MODEL (manual) | `github` MCP при необходимости; `git`/`filesystem` только если built-in недостаточно | 1C, browse, opencode_console | coding workflow; GitHub — только с scope/toolsets |
| Publisher (нет modelRole) | none | все внешние MCP | app CMS adapter, не MCP |
| performance-analyst (нет modelRole) | none | все внешние MCP | app analytics/export |

## 4. MCP по компонентам

| MCP | Кому нужен | Кому не нужен | Решение |
|---|---|---|---|
| `browse` | RESEARCH, VISUAL | WRITER, CRITIC, EDITOR (кроме fact/SEO source), PREFERENCE, TOKEN, Publisher, performance | KEEP, scoped |
| `playwright` | CODING/UI testing, при необходимости VISUAL | RESEARCH, WRITER, CRITIC, PREFERENCE, TOKEN | REPLACE_CANDIDATE; не включать одновременно с browse |
| `opencode_console` | только admin/coding | все content-агенты | DISABLED для content |
| `bsl-ls`, `onec-code`, `onec-ops`, `1c-local-bridge` | 1C engineering profile | все Content Factory агенты | DISABLED/out of project |
| `onec-data` | 1C data profile | все Content Factory агенты | уже DISABLED |
| GitHub MCP | CODING_MODEL | все content-агенты | KEEP only coding, toolsets scoped |
| MCP Fetch | RESEARCH (candidate) | WRITER, CRITIC, PREFERENCE, TOKEN | BENCHMARK before enable |
| MCP Filesystem | none | все | DO_NOT_USE |
| MCP Git | CODING only if needed | все content-агенты | DO_NOT_USE for content |
| MCP Memory | none | все | DO_NOT_USE |
| MCP Sequential Thinking | none | все | DO_NOT_USE |

## 5. Token/context impact

Оценка upper bound: 88 enabled MCP tools × ~300 tokens ≈ 26 400 tokens, если все schemas загружаются eagerly. Точный расход не измерен; OpenCode может загружать schemas лениво.

Ожидаемое сокращение при рекомендуемой политике:

- отключить 1C MCP для Content Factory: ~7 800 tokens upper bound;
- оставить один browser stack вместо browse+playwright: ~7 500 tokens;
- убрать opencode_console из content profile: ~3 300 tokens;
- не добавлять Filesystem/Git/Memory/Sequential/Fetch без benchmark: предотвращает ~11 650 tokens дополнительного schema-контекста.

Это оценка, не доказанный measurement.

## 6. Security risks

1. `playwright` через `npx @playwright/mcp@latest` — supply-chain и auto-update.
2. `browse` с `OPENCODE_BROWSER_RUNTIME=auto-update` — uncontrolled update.
3. 1C MCPs имеют доступ к локальным путям (`Desktop/1C-WORK`, live 1C session) и не нужны Content Factory.
4. `opencode_console` — high privilege, remote/managed; не давать контент-агентам.
5. `opencode-mem` plugin с `autoCaptureEnabled: true` может сохранять чувствительный контекст локально.
6. `~/.config/opencode/service.json` содержит plaintext secret-поле; значение не раскрыто, но требует review/rotation.
7. `~/.config/opencode/.closerouter-key` — plaintext API key file.
8. MCP Filesystem/Git могут писать/удалять; без `--read-only`/`--repository` это опасно.
9. GitHub MCP может менять issues/PR/repo; нужен минимальный toolset/OAuth scope.
10. Prompt injection в research pages: внешние skills уже предупреждают, но MCP Fetch/Browser должны возвращать untrusted content.

## 7. Политика, которую нужно применить вручную

Не изменено в рамках аудита:

```text
MCP default: DENY
Allow:
  RESEARCH: browse (read-only workflow)
  VISUAL: browse OR playwright (one only)
  CODING: github (scoped), git/filesystem only if built-in insufficient
Deny:
  WRITER, CRITIC, EDITOR, PREFERENCE, TOKEN, Publisher, performance
  1C MCPs outside 1C engineering profile
  opencode_console outside admin/coding
  Memory, Sequential, Fetch (until benchmark)
```

## 8. Итог

- Content Factory не нуждается в 1C MCP.
- Для research достаточно `browse`; MCP Fetch — кандидат на benchmark.
- Для writer/critic/preference/token MCP не нужен.
- Git/Filesystem/Memory/Sequential дублируют существующие возможности и повышают риск.
- Нужна явная per-agent MCP policy; текущая глобальная конфигурация не является least-privilege.
