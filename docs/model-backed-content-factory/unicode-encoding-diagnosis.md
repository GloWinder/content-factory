# Unicode encoding diagnosis — MODEL_BACKED mock artifacts

Дата: 2026-11-25. Ветка: `feature/model-backed-content-factory`. Проблемный mock run: `mbe-9048`, TestRun `cmwwftrv1000273zcmbkt42hm`. Новые model calls не выполнялись. Секреты, Authorization и полный raw response не выводились.

## 1. Точная граница повреждения

Первый слой, где корректная кириллица становилась mojibake, находился в **HTTP-ответе локального mock provider**, а не в React/browser.

Фактически:

- mock provider писал `Content-Type: application/json` **без `charset=utf-8`**;
- тело ответа было корректным UTF-8 (`first bytes` декодировались как `Семейный бюджет...` при явном `toString("utf8")`);
- `fetch`/`response.text()` в Node при отсутствии charset декодировал тело как Latin-1/legacy, поэтому `callOpenAICompatibleDetailed` получал mojibake (`РЎРµРјРµР№РЅС‹Р№...`);
- mojibake попадал в `ModelCallTrace` и `TitleVariant.title`, а затем отображался в `/model-review`.

Проверено по слоям:

| Слой | Результат |
|---|---|
| Mock provider source literals | корректная кириллица |
| HTTP response bytes | корректный UTF-8 (`d0 a1 d0 b5 ...`) |
| `Content-Type` | отсутствовал `charset=utf-8` |
| `response.text()` без charset | mojibake |
| `callOpenAICompatibleDetailed` после явного UTF-8 decode | корректная кириллица |
| SQLite `TitleVariant.title` до исправления | mojibake |
| SQLite после исправления | `Семейный бюджет: честный практический разбор 1`, codepoints `[1057,1077,1084,...]` |
| Server-rendered HTML | `text/html; charset=utf-8`, корректная строка присутствует |
| Browser DOM | корректная строка, mojibake-последовательность отсутствует, console errors = 0 |

## 2. Root cause

Причина — не React, не Prisma и не UI. Она находилась на границе HTTP mock provider / model adapter:

1. mock provider отправлял `application/json` без charset;
2. `callOpenAICompatibleDetailed` использовал `response.text()`, который при отсутствии charset мог декодировать UTF-8-байты неверно;
3. mojibake сохранялся в БД и отображался без дополнительного повреждения.

## 3. Исправление

Минимальное и безопасное:

- в mock provider добавлен `Content-Type: application/json; charset=utf-8`;
- в `callOpenAICompatibleDetailed` тело ответа декодируется явно как UTF-8: `new TextDecoder("utf-8").decode(await response.arrayBuffer())`.

Это не глобальная функция `repairRussianEncoding(text)`, не эвристическое перекодирование пользовательского текста и не изменение charset страницы вслепую. Декодирование выполняется на границе HTTP adapter.

## 4. Почему глобальная перекодировка не использовалась

Глобальная «починка» текста могла бы повредить уже корректный UTF-8 и скрыть реальную причину. Исправление применено только к HTTP response body model adapter и mock provider, где контракт явно JSON/UTF-8.

## 5. Mock Unicode path

- Mock provider возвращает корректный UTF-8 JSON.
- `callOpenAICompatibleDetailed` получает те же Unicode code points.
- JSON parse и Zod validation сохраняют строки.
- Persistence и Prisma read возвращают исходные строки.
- Partial-review page отображает исходные строки.
- Markdown сохраняет UTF-8.
- Нет mojibake-последовательности `РЎРµРјРµР№РЅС‹Р№` в контролируемом fixture output.

## 6. Real provider Unicode path

`REAL MODEL UTF-8 = NOT_VERIFIED_ARTIFACTS_UNAVAILABLE`.

Реальный сохранённый контент недоступен: smoke-артефакты очищены. Нельзя утверждать, что real provider path прошёл Unicode round-trip. Адаптер теперь декодирует ответы явно как UTF-8, но это техническое улучшение, а не подтверждённый real-provider результат.

## 7. Browser result

Проверено на mock retained run:
- page `200`;
- `Content-Type: text/html; charset=utf-8`;
- заголовок отображается корректно;
- mojibake-последовательность отсутствует;
- console errors = 0.

## 8. Test results

`typecheck` — PASS; `lint` — PASS (1 исходное предупреждение); `npm test` — 44 файла / 378 тестов PASS; `build` — PASS; mock normal E2E и mock partial regression — PASS; Safe E2E — PASS; secret scan — чистый.

## 9. Изменённые файлы

- `src/lib/model-configuration.ts`
- `scripts/e2e-model-backed-factory.ts`
- `tests/model-backed-diagnostics.test.ts`

## 10. Оставшиеся ограничения

- Real provider Unicode path не верифицирован.
- Monetary cost остаётся UNKNOWN.
- Manual review real smoke test не выполнен.
