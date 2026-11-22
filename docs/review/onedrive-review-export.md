# Безопасный экспорт review-архивов в OneDrive

## Назначение

После создания review-архива автоматически копировать его в выделенную локальную
папку OneDrive (`ContentFactory\CopilotReview`). Дальнейшую облачную синхронизацию
выполняет установленное приложение OneDrive — сам проект **не** обращается к облаку.

## Что НЕ используется (жёсткие ограничения)

- Нет Microsoft Graph API.
- Нет регистрации Azure application / OAuth application.
- Нет запроса `Files.ReadWrite`, access token, refresh token.
- Нет хранения Microsoft credentials.
- Нет браузерной авторизации.
- Нет нового MCP.
- Нет rclone.
- Нет загрузки через OneDrive Web.
- Нет доступа ко всему OneDrive — только к подпапке `ContentFactory\CopilotReview`.

## Как определяется OneDrive root

Только из environment variables (без чтения баз/конфигов OneDrive, без cookies,
без Credential Manager, без угадывания пути):

1. `OneDriveConsumer` — если путь существует.
2. `OneDrive` — если путь существует.
3. `OneDriveCommercial` — только если других нет и путь существует.

Каждый кандидат проверяется на фактическое существование каталога через
`Resolve-Path`. Если найден один root — он используется. Если несколько —
скрипт **не копирует автоматически**, выводит только безопасные пути и останавливается
(`ONEDRIVE_ROOT_SELECTION`). Если root не найден — остановка `ONEDRIVE_SETUP`
(пользователю нужно запустить/настроить приложение OneDrive).

## Destination (относительный путь)

```
<OneDriveRoot>\ContentFactory\CopilotReview\<runFolder>\
```

`runFolder` = `<timestamp>-<shortCommit>` (например `20261122-153000-a58b7f1`),
чтобы новые выгрузки не перезаписывали предыдущие. Timestamp — локальное время
Windows, timezone фиксируется в READY.txt и manifest.

## Схема безопасного копирования

1. Архив создаётся и проверяется в **временном каталоге вне репозитория**
   (не в синхронизируемой папке, чтобы OneDrive не загружал частично записанный файл).
2. Проверяется целостность архива (извлечение без ошибок).
3. Secret scan (значения, не имена полей).
4. Вычисляется SHA-256 ZIP и TXT.
5. TXT создаётся как byte-for-byte копия ZIP (без base64/перекодировки).
6. Проверяется совпадение SHA-256.
7. Готовые файлы копируются во временный каталог `<runFolder>.uploading`.
8. Атомарное переименование `<runFolder>.uploading` → `<runFolder>`
   (при невозможности rename используется marker-файл `READY.txt`).
9. Проверка выполняется по файлам в OneDrive destination, а не только по временной копии.

## Какие файлы создаются в run folder

- `content-factory-core-content-mvp-review.zip` — архив репозитория.
- `content-factory-core-content-mvp-review.txt` — byte-for-byte копия ZIP (для Copilot).
- `core-content-mvp-review-manifest.md` — манифест ревью.
- `core-content-mvp-review-inventory.json` — инвентаризация ревью.
- `checksums.sha256` — SHA-256 всех файлов run folder.
- `READY.txt` — marker готовности (только после полного копирования и проверки).

## Что исключается из архива

`.env`, `.env.*`, `node_modules`, `.next`, `coverage`, `*.db`, `*.sqlite`,
`*.sqlite3`, `.git` (Git objects), `public/uploads`, browser profiles, cookies,
sessions, credentials, tokens, API keys, пользовательские загрузки, production data,
реальные экспортированные статьи, глобальная конфигурация OpenCode/MCP.

## Запуск скрипта

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/export-review-to-onedrive.ps1
```

Параметры:

- `-ProjectRoot` — корень репозитория (по умолчанию — на уровень выше скрипта).
- `-OneDriveRoot` — явный override root (опционально).
- `-DestinationFolder` — относительный destination (по умолчанию `ContentFactory\CopilotReview`).
- `-SkipTests` — не запускать project tests (переиспользовать ранее записанные результаты).
- `-DoNotStartServer` — не запускать dev server.

## Как проверяется SHA-256

- ZIP и TXT сравниваются на byte-совпадение (`Get-FileHash -Algorithm SHA256`).
- `checksums.sha256` содержит хэш каждого файла run folder.
- `READY.txt` дублирует `ZIP_SHA256`, `TXT_SHA256`, `HASHES_MATCH`.

## Как определяется READY

`READY.txt` создаётся только после успешного копирования всех файлов и проверки
архива. Содержимое — только безопасные поля: `STATUS=READY`, `PROJECT`, `BRANCH`,
`HEAD`, `CREATED_AT`, `ZIP_SHA256`, `TXT_SHA256`, `HASHES_MATCH`, `SECRET_SCAN`,
`ARCHIVE_VALIDATION`, `TEST_RESULTS_REUSED`. Без email, username, secrets, tokens,
абсолютных путей пользователя.

## Как пользователь проверяет синхронизацию

Скрипт не утверждает, что файл загружен в облако (он лишь записан в локальную папку).
Статус по умолчанию — `SYNC_STATUS_UNKNOWN`. Пользователь проверяет значок OneDrive
в области уведомлений (зелёная отметка = файл синхронизирован). Локальная запись —
это `COPIED_TO_ONEDRIVE_FOLDER`, не ошибка.

## Как передать файл Copilot

После появления зелёной отметки OneDrive сообщить Copilot:

- имя файла: `content-factory-core-content-mvp-review.txt`;
- относительную папку: `ContentFactory/CopilotReview/<runFolder>`.

## Безопасность скрипта

- Нет `Invoke-WebRequest` для загрузки в OneDrive, Graph API, OAuth.
- Нет чтения Credential Manager, cookies, паролей.
- Нет elevation, изменения настроек/остановки/перезапуска OneDrive, изменения ACL.
- Чтение ограничено project root, временным export folder и выбранным destination.
- Все пути валидируются через `Resolve-Path`.
- Защита от: path traversal, destination внутри source archive, рекурсивного
  включения OneDrive export в следующий архив, копирования архива внутрь себя,
  символических ссылок, ведущих вне разрешённых каталогов.
- OneDrive root не сохраняется с именем пользователя в tracked config.

## Тесты

`tests/onedrive-export.tests.ps1` (Pester) — без обращения к реальному облаку,
на temporary fixture directories. Запуск: `scripts/run-onedrive-export-tests.ps1`.

Покрытие: выбор `OneDriveConsumer` при существовании пути, fallback на `OneDrive`,
множественные roots требуют выбора, отсутствие root → `ONEDRIVE_SETUP`, создание
destination, совпадение ZIP/TXT хэшей, suffix `.uploading`, READY только после проверки,
исключение `.env`/database/`node_modules`/`.next`/Git objects, исключение export folder
из следующего архива, потенциальный секрет исключает файл, архив не добавляется в Git,
блокировка path traversal, отсутствие absolute user path в tracked documentation.

## Ограничения

- Облачная синхронизация не подтверждается скриптом (нет чтения баз OneDrive).
- `OneDrive.exe` может быть не запущен в момент экспорта — это `SYNC_STATUS_UNKNOWN`,
  а не ошибка копирования.
- При нескольких доступных roots требуется ручной выбор пользователя.

## Отсутствие внешних зависимостей

Нет Graph API, OAuth, нового MCP, rclone, Azure application, Microsoft credentials.
