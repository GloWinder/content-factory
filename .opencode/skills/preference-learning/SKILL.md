---
name: preference-learning
description: Обучение на человеческом выборе без fine-tuning: preference events, гипотезы, версии профиля, context builder, drift и A/B effectiveness
---

# Preference Learning

## 1. Принцип

Это **не fine-tuning**. Изменяются preference profile, контекст, few-shot examples, editorial policy recommendation или routing recommendation. Модель не переобучается.

## 2. События

Фиксируй `HumanPreferenceEvent` с источником:

- `EXPLICIT_USER` — наибольший вес;
- `WORKFLOW`;
- `PUBLICATION`;
- `ANALYTICS`;
- `BENCHMARK`;
- `IMPORT`.

Сравнительный выбор важнее одиночного: сохраняй comparison group, selected candidate, rejected candidates и причину.

## 3. Гипотезы

- `OBSERVED_ONCE` — одно наблюдение.
- `EMERGING` — несколько согласованных наблюдений на разных материалах.
- `CONSISTENT` — устойчивое предпочтение на разных темах/форматах.
- `CONFLICTING` — сигналы расходятся.
- `DEPRECATED` — правило устарело.

Не выводи правило из одного признака. Длинная выбранная статья не означает предпочтение длинных статей. Публикация не означает «идеально».

## 4. Профиль

`PreferenceProfile` версионируется. Статусы: `DRAFT`, `PROPOSED`, `APPROVED_TEST`, `APPROVED_STAGING`, `APPROVED_PRODUCTION`, `SUPERSEDED`, `REJECTED`.

PRODUCTION требует точную фразу:

```text
APPROVE PREFERENCE PROFILE: <profileId>:<version>
```

## 5. Context Builder

Перед заданием формируется ограниченный блок:

```text
PROJECT PREFERENCES
Task: ...
Use:
- ...
Avoid:
- ...
Preferred examples:
- ...
Counterexamples:
- ...
Constraints:
- ...
```

Контекст фильтруется по taskType/articleType/audience/intent, ограничивается по размеру, хэшируется и сохраняется в Job snapshot. Не передавай весь журнал.

## 6. Запреты

- Не отменять fact-check.
- Не понижать severity.
- Не скрывать ограничения.
- Не подменять compliance и safety.
- Не заставлять Critic считать выбранную статью идеальной.
- Не менять файлы агентов автоматически.

## 7. Drift

Проверяй:

- новые выборы противоречат профилю;
- разные articleType/audience требуют разных правил;
- изменился tone of voice, продукт или стратегия;
- профиль перестал улучшать результат.

При drift: `DRIFT_DETECTED`/`CONFLICTING`/`NEEDS_REVIEW`, Inbox item `PREFERENCE_DRIFT_REVIEW`, без автоматического переписывания.

## 8. Effectiveness

Сравнивай `WITHOUT_PROFILE` и `WITH_PROFILE` вслепую. Показывай acceptance rate, human score, доработки, отклонённые варианты, false-positive Critic findings, время до утверждения и стоимость. При малой выборке — `INSUFFICIENT_DATA`, без заявления об улучшении.
