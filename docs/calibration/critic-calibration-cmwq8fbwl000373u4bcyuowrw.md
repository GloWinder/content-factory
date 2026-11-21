# Калибровка Content Critic: Critic calibration E2E cmwq8fbvg000173u4mkxof7xm

- runId: cmwq8fbwl000373u4bcyuowrw
- testRunId: cmwq8fbvg000173u4mkxof7xm
- status: waiting-user
- topics: 5
- articles: 20

## Ограничения

- Выборка мала и предназначена только для внутренней настройки.
- Результаты не являются доказательством авторства.
- Результаты не являются юридической проверкой плагиата.
- Показатели не гарантируют позиции в поиске.
- Рекомендации требуют подтверждения человека и не применяются автоматически к PRODUCTION.

## Summary

```json
{
  "sampleSize": 20,
  "humanEvaluations": 20,
  "findings": {
    "total": 369,
    "evaluated": 369,
    "truePositives": 286,
    "partialPositives": 77,
    "falsePositives": 6,
    "noisy": 6,
    "useful": 286,
    "notUseful": 0,
    "notSure": 0,
    "severityTooHigh": 59,
    "severityTooLow": 0,
    "severityCorrect": 304,
    "shouldNotExist": 6,
    "withoutEvidence": 0
  },
  "usefulnessRate": 77.5,
  "falsePositiveRate": 1.6,
  "articleMetrics": [
    {
      "key": "originality",
      "mae": 16.6,
      "medianAbsoluteError": 11,
      "levelAgreement": 70,
      "compared": 20
    },
    {
      "key": "templateStyleRisk",
      "mae": 33,
      "medianAbsoluteError": 34,
      "levelAgreement": 50,
      "compared": 20
    },
    {
      "key": "expertContribution",
      "mae": 36.4,
      "medianAbsoluteError": 42,
      "levelAgreement": 25,
      "compared": 20
    },
    {
      "key": "practicalValue",
      "mae": 11.1,
      "medianAbsoluteError": 10,
      "levelAgreement": 65,
      "compared": 20
    },
    {
      "key": "competitorAdvantage",
      "mae": 14.6,
      "medianAbsoluteError": 10,
      "levelAgreement": 35,
      "compared": 20
    }
  ],
  "verdictAgreement": 0,
  "rules": [
    {
      "category": "TEXTUAL_SIMILARITY",
      "total": 16,
      "truePositives": 16,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 16,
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
      "total": 69,
      "truePositives": 60,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 60,
      "severityTooHigh": 10,
      "severityTooLow": 0,
      "examplesGood": [
        "Пересечение с другой статьёй проекта",
        "Пересечение с другой статьёй проекта",
        "Пересечение с другой статьёй проекта"
      ],
      "examplesBad": [],
      "usefulRate": 87,
      "falsePositiveRate": 0
    },
    {
      "category": "EXPERT_DATA_NOT_REAL",
      "total": 20,
      "truePositives": 17,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 17,
      "severityTooHigh": 4,
      "severityTooLow": 0,
      "examplesGood": [
        "Экспертные данные не REAL",
        "Экспертные данные не REAL",
        "Экспертные данные не REAL"
      ],
      "examplesBad": [],
      "usefulRate": 85,
      "falsePositiveRate": 0
    },
    {
      "category": "STRUCTURAL_SIMILARITY",
      "total": 20,
      "truePositives": 11,
      "falsePositives": 6,
      "noisy": 6,
      "useful": 11,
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
      "usefulRate": 55,
      "falsePositiveRate": 30
    },
    {
      "category": "DERIVATIVE_PARAPHRASE",
      "total": 37,
      "truePositives": 25,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 25,
      "severityTooHigh": 9,
      "severityTooLow": 0,
      "examplesGood": [
        "Сходство с материалом конкурента",
        "Сходство с материалом конкурента",
        "Сходство с материалом конкурента"
      ],
      "examplesBad": [],
      "usefulRate": 67.6,
      "falsePositiveRate": 0
    },
    {
      "category": "MISSING_PRACTICAL_STEPS",
      "total": 20,
      "truePositives": 16,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 16,
      "severityTooHigh": 4,
      "severityTooLow": 0,
      "examplesGood": [
        "Недостаточно практических шагов",
        "Недостаточно практических шагов",
        "Недостаточно практических шагов"
      ],
      "examplesBad": [],
      "usefulRate": 80,
      "falsePositiveRate": 0
    },
    {
      "category": "MISSING_COMPETITOR_COVERAGE",
      "total": 137,
      "truePositives": 106,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 106,
      "severityTooHigh": 22,
      "severityTooLow": 0,
      "examplesGood": [
        "Конкурентный блок не покрыт",
        "Конкурентный блок не покрыт",
        "Конкурентный блок не покрыт"
      ],
      "examplesBad": [],
      "usefulRate": 77.4,
      "falsePositiveRate": 0
    },
    {
      "category": "VAGUE_SOURCE",
      "total": 5,
      "truePositives": 5,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 5,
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
      "total": 5,
      "truePositives": 3,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 3,
      "severityTooHigh": 1,
      "severityTooLow": 0,
      "examplesGood": [
        "Однотипная длина абзацев",
        "Однотипная длина абзацев",
        "Однотипная длина абзацев"
      ],
      "examplesBad": [],
      "usefulRate": 60,
      "falsePositiveRate": 0
    },
    {
      "category": "SYMMETRIC_LIST",
      "total": 5,
      "truePositives": 3,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 3,
      "severityTooHigh": 1,
      "severityTooLow": 0,
      "examplesGood": [
        "Симметричный список",
        "Симметричный список",
        "Симметричный список"
      ],
      "examplesBad": [],
      "usefulRate": 60,
      "falsePositiveRate": 0
    },
    {
      "category": "MISSING_EXAMPLE",
      "total": 10,
      "truePositives": 8,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 8,
      "severityTooHigh": 3,
      "severityTooLow": 0,
      "examplesGood": [
        "Нет конкретного примера",
        "Нет конкретного примера",
        "Нет конкретного примера"
      ],
      "examplesBad": [],
      "usefulRate": 80,
      "falsePositiveRate": 0
    },
    {
      "category": "TEMPLATE_TRANSITION",
      "total": 10,
      "truePositives": 7,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 7,
      "severityTooHigh": 2,
      "severityTooLow": 0,
      "examplesGood": [
        "Шаблонные переходы и вводные конструкции",
        "Шаблонные переходы и вводные конструкции",
        "Шаблонные переходы и вводные конструкции"
      ],
      "examplesBad": [],
      "usefulRate": 70,
      "falsePositiveRate": 0
    },
    {
      "category": "MISSING_DIRECT_ANSWER",
      "total": 10,
      "truePositives": 6,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 6,
      "severityTooHigh": 1,
      "severityTooLow": 0,
      "examplesGood": [
        "Нет прямого ответа в начале",
        "Нет прямого ответа в начале",
        "Нет прямого ответа в начале"
      ],
      "examplesBad": [],
      "usefulRate": 60,
      "falsePositiveRate": 0
    },
    {
      "category": "NO_LIMITATIONS",
      "total": 5,
      "truePositives": 3,
      "falsePositives": 0,
      "noisy": 0,
      "useful": 3,
      "severityTooHigh": 1,
      "severityTooLow": 0,
      "examplesGood": [
        "Не указаны ограничения подхода",
        "Не указаны ограничения подхода",
        "Не указаны ограничения подхода"
      ],
      "examplesBad": [],
      "usefulRate": 60,
      "falsePositiveRate": 0
    }
  ],
  "note": "Выборка мала и предназначена только для внутренней настройки. Это не научная валидация, не доказательство авторства и не юридическая проверка плагиата."
}
```

## Recommendations

- **NO_CHANGE** TEXTUAL_SIMILARITY: enabled → keep (PROPOSED, evidence=16, confidence=medium)
  Полезность: 16 из 16.
- **NO_CHANGE** INTERNAL_DUPLICATION: enabled → keep (PROPOSED, evidence=69, confidence=medium)
  Полезность: 60 из 69.
- **NO_CHANGE** EXPERT_DATA_NOT_REAL: enabled → keep (PROPOSED, evidence=20, confidence=medium)
  Полезность: 17 из 20.
- **NO_CHANGE** MISSING_PRACTICAL_STEPS: enabled → keep (PROPOSED, evidence=20, confidence=medium)
  Полезность: 16 из 20.
- **NO_CHANGE** MISSING_COMPETITOR_COVERAGE: enabled → keep (PROPOSED, evidence=137, confidence=medium)
  Полезность: 106 из 137.
- **NO_CHANGE** VAGUE_SOURCE: enabled → keep (PROPOSED, evidence=5, confidence=medium)
  Полезность: 5 из 5.
- **NO_CHANGE** MISSING_EXAMPLE: enabled → keep (PROPOSED, evidence=10, confidence=medium)
  Полезность: 8 из 10.
- **NO_CHANGE** TEMPLATE_TRANSITION: enabled → keep (PROPOSED, evidence=10, confidence=medium)
  Полезность: 7 из 10.
- **ADJUST_THRESHOLD** templateStyleRisk: {"higherBetter":{"green":70,"yellow":40},"higherWorse":{"green":30,"yellow":60}} → review_threshold_band (PROPOSED, evidence=20, confidence=medium)
  MAE=33, согласие уровней=50%.
- **ADJUST_THRESHOLD** expertContribution: {"higherBetter":{"green":70,"yellow":40},"higherWorse":{"green":30,"yellow":60}} → review_threshold_band (PROPOSED, evidence=20, confidence=medium)
  MAE=36.4, согласие уровней=25%.
