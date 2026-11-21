# Калибровка Content Critic: Демонстрационная калибровка Critic

- runId: cmwpclpfo0003733wmj3dbyn6
- testRunId: cmwpclpei0001733wii0jf2dp
- status: waiting-user
- topics: 3
- articles: 12

## Ограничения

- Выборка мала и предназначена только для внутренней настройки.
- Результаты не являются доказательством авторства.
- Результаты не являются юридической проверкой плагиата.
- Показатели не гарантируют позиции в поиске.
- Рекомендации требуют подтверждения человека и не применяются автоматически к PRODUCTION.

## Summary

```json
{
  "sampleSize": 12,
  "humanEvaluations": 12,
  "findings": {
    "total": 215,
    "evaluated": 215,
    "truePositives": 163,
    "partialPositives": 47,
    "falsePositives": 5,
    "noisy": 5,
    "useful": 163,
    "notUseful": 0,
    "notSure": 0,
    "severityTooHigh": 36,
    "severityTooLow": 0,
    "severityCorrect": 174,
    "shouldNotExist": 5,
    "withoutEvidence": 0
  },
  "usefulnessRate": 75.8,
  "falsePositiveRate": 2.3,
  "articleMetrics": [
    {
      "key": "originality",
      "mae": 17.6,
      "medianAbsoluteError": 11,
      "levelAgreement": 66.7,
      "compared": 12
    },
    {
      "key": "templateStyleRisk",
      "mae": 32,
      "medianAbsoluteError": 33,
      "levelAgreement": 50,
      "compared": 12
    },
    {
      "key": "expertContribution",
      "mae": 34.2,
      "medianAbsoluteError": 40,
      "levelAgreement": 25,
      "compared": 12
    },
    {
      "key": "practicalValue",
      "mae": 10.4,
      "medianAbsoluteError": 8,
      "levelAgreement": 66.7,
      "compared": 12
    },
    {
      "key": "competitorAdvantage",
      "mae": 14.2,
      "medianAbsoluteError": 11,
      "levelAgreement": 41.7,
      "compared": 12
    }
  ],
  "verdictAgreement": 0,
  "rules": [
    {
      "category": "TEXTUAL_SIMILARITY",
      "total": 11,
      "truePositives": 11,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 11,
      "severityTooHigh": 0,
      "severityTooLow": 0,
      "examplesGood": [
        "Сходство с материалом конкурента",
        "Сходство с материалом конкурента",
        "Сходство с материалом конкурента"
      ],
      "examplesBad": [],
      "usefulRate": 100,
      "falsePositiveRate": 0
    },
    {
      "category": "INTERNAL_DUPLICATION",
      "total": 38,
      "truePositives": 33,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 33,
      "severityTooHigh": 5,
      "severityTooLow": 0,
      "examplesGood": [
        "Пересечение с другой статьёй проекта",
        "Пересечение с другой статьёй проекта",
        "Пересечение с другой статьёй проекта"
      ],
      "examplesBad": [],
      "usefulRate": 86.8,
      "falsePositiveRate": 0
    },
    {
      "category": "EXPERT_DATA_NOT_REAL",
      "total": 12,
      "truePositives": 8,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 8,
      "severityTooHigh": 1,
      "severityTooLow": 0,
      "examplesGood": [
        "Экспертные данные не REAL",
        "Экспертные данные не REAL",
        "Экспертные данные не REAL"
      ],
      "examplesBad": [],
      "usefulRate": 66.7,
      "falsePositiveRate": 0
    },
    {
      "category": "STRUCTURAL_SIMILARITY",
      "total": 12,
      "truePositives": 3,
      "falsePositives": 5,
      "noisy": 5,
      "useful": 3,
      "severityTooHigh": 1,
      "severityTooLow": 0,
      "examplesGood": [
        "Слишком похожая структура",
        "Слишком похожая структура",
        "Слишком похожая структура"
      ],
      "examplesBad": [
        "Слишком похожая структура",
        "Слишком похожая структура",
        "Слишком похожая структура"
      ],
      "usefulRate": 25,
      "falsePositiveRate": 41.7
    },
    {
      "category": "DERIVATIVE_PARAPHRASE",
      "total": 21,
      "truePositives": 16,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 16,
      "severityTooHigh": 4,
      "severityTooLow": 0,
      "examplesGood": [
        "Сходство с материалом конкурента",
        "Сходство с материалом конкурента",
        "Сходство с материалом конкурента"
      ],
      "examplesBad": [],
      "usefulRate": 76.2,
      "falsePositiveRate": 0
    },
    {
      "category": "MISSING_PRACTICAL_STEPS",
      "total": 12,
      "truePositives": 9,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 9,
      "severityTooHigh": 2,
      "severityTooLow": 0,
      "examplesGood": [
        "Недостаточно практических шагов",
        "Недостаточно практических шагов",
        "Недостаточно практических шагов"
      ],
      "examplesBad": [],
      "usefulRate": 75,
      "falsePositiveRate": 0
    },
    {
      "category": "MISSING_COMPETITOR_COVERAGE",
      "total": 79,
      "truePositives": 60,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 60,
      "severityTooHigh": 14,
      "severityTooLow": 0,
      "examplesGood": [
        "Конкурентный блок не покрыт",
        "Конкурентный блок не покрыт",
        "Конкурентный блок не покрыт"
      ],
      "examplesBad": [],
      "usefulRate": 75.9,
      "falsePositiveRate": 0
    },
    {
      "category": "VAGUE_SOURCE",
      "total": 3,
      "truePositives": 3,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 3,
      "severityTooHigh": 0,
      "severityTooLow": 0,
      "examplesGood": [
        "Неопределённые ссылки без источника",
        "Неопределённые ссылки без источника",
        "Неопределённые ссылки без источника"
      ],
      "examplesBad": [],
      "usefulRate": 100,
      "falsePositiveRate": 0
    },
    {
      "category": "UNIFORM_RHYTHM",
      "total": 3,
      "truePositives": 1,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 1,
      "severityTooHigh": 0,
      "severityTooLow": 0,
      "examplesGood": [
        "Однотипная длина абзацев"
      ],
      "examplesBad": [],
      "usefulRate": 33.3,
      "falsePositiveRate": 0
    },
    {
      "category": "SYMMETRIC_LIST",
      "total": 3,
      "truePositives": 2,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 2,
      "severityTooHigh": 2,
      "severityTooLow": 0,
      "examplesGood": [
        "Симметричный список",
        "Симметричный список"
      ],
      "examplesBad": [],
      "usefulRate": 66.7,
      "falsePositiveRate": 0
    },
    {
      "category": "MISSING_EXAMPLE",
      "total": 6,
      "truePositives": 6,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 6,
      "severityTooHigh": 3,
      "severityTooLow": 0,
      "examplesGood": [
        "Нет конкретного примера",
        "Нет конкретного примера",
        "Нет конкретного примера"
      ],
      "examplesBad": [],
      "usefulRate": 100,
      "falsePositiveRate": 0
    },
    {
      "category": "TEMPLATE_TRANSITION",
      "total": 6,
      "truePositives": 4,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 4,
      "severityTooHigh": 1,
      "severityTooLow": 0,
      "examplesGood": [
        "Шаблонные переходы и вводные конструкции",
        "Шаблонные переходы и вводные конструкции",
        "Шаблонные переходы и вводные конструкции"
      ],
      "examplesBad": [],
      "usefulRate": 66.7,
      "falsePositiveRate": 0
    },
    {
      "category": "MISSING_DIRECT_ANSWER",
      "total": 6,
      "truePositives": 6,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 6,
      "severityTooHigh": 3,
      "severityTooLow": 0,
      "examplesGood": [
        "Нет прямого ответа в начале",
        "Нет прямого ответа в начале",
        "Нет прямого ответа в начале"
      ],
      "examplesBad": [],
      "usefulRate": 100,
      "falsePositiveRate": 0
    },
    {
      "category": "NO_LIMITATIONS",
      "total": 3,
      "truePositives": 1,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 1,
      "severityTooHigh": 0,
      "severityTooLow": 0,
      "examplesGood": [
        "Не указаны ограничения подхода"
      ],
      "examplesBad": [],
      "usefulRate": 33.3,
      "falsePositiveRate": 0
    }
  ],
  "note": "Выборка мала и предназначена только для внутренней настройки. Это не научная валидация, не доказательство авторства и не юридическая проверка плагиата."
}
```

## Recommendations

- **NO_CHANGE** TEXTUAL_SIMILARITY: enabled → keep (PROPOSED, evidence=11, confidence=medium)
  Полезность: 11 из 11.
- **NO_CHANGE** INTERNAL_DUPLICATION: enabled → keep (PROPOSED, evidence=38, confidence=medium)
  Полезность: 33 из 38.
- **NO_CHANGE** DERIVATIVE_PARAPHRASE: enabled → keep (PROPOSED, evidence=21, confidence=medium)
  Полезность: 16 из 21.
- **NO_CHANGE** MISSING_PRACTICAL_STEPS: enabled → keep (PROPOSED, evidence=12, confidence=medium)
  Полезность: 9 из 12.
- **NO_CHANGE** MISSING_COMPETITOR_COVERAGE: enabled → keep (PROPOSED, evidence=79, confidence=medium)
  Полезность: 60 из 79.
- **NO_CHANGE** VAGUE_SOURCE: enabled → keep (PROPOSED, evidence=3, confidence=medium)
  Полезность: 3 из 3.
- **LOWER_SEVERITY** SYMMETRIC_LIST: current severity → severity_down_one_level (PROPOSED, evidence=3, confidence=medium)
  Severity завышена в 2 из 3 оценок.
- **NO_CHANGE** MISSING_EXAMPLE: enabled → keep (PROPOSED, evidence=6, confidence=medium)
  Полезность: 6 из 6.
- **NO_CHANGE** MISSING_DIRECT_ANSWER: enabled → keep (PROPOSED, evidence=6, confidence=medium)
  Полезность: 6 из 6.
- **ADJUST_THRESHOLD** templateStyleRisk: {"higherBetter":{"green":70,"yellow":40},"higherWorse":{"green":30,"yellow":60}} → review_threshold_band (PROPOSED, evidence=12, confidence=medium)
  MAE=32, согласие уровней=50%.
- **ADJUST_THRESHOLD** expertContribution: {"higherBetter":{"green":70,"yellow":40},"higherWorse":{"green":30,"yellow":60}} → review_threshold_band (PROPOSED, evidence=12, confidence=medium)
  MAE=34.2, согласие уровней=25%.
