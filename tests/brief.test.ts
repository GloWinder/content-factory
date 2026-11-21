import { describe, expect, it } from "vitest";
import { buildBriefDraft } from "@/lib/brief-draft";
import { evaluateBriefReadiness } from "@/lib/brief-readiness";

const baseInput = {
  direction: { name: "Операционная эффективность", status: "approved" },
  topic: {
    status: "briefed",
    angle: "Показать путь от сигнала к решению.",
    competitorSolutions: "Конкурент: готовый дашборд",
  },
  pain: {
    title: "Отклонения видны поздно",
    status: "confirmed",
    evidenceLevel: "FOUND",
    excluded: false,
    mergedIntoId: null,
    solutions: [{ id: "sol_1" }],
  },
  need: { title: "Видеть отклонения раньше", status: "confirmed" },
  brief: {
    expertQuestions: "Какие сигналы считаются ранними?",
    expertAnswers: [
      {
        question: "Какие сигналы считаются ранними?",
        answer: "Порог и владелец метрики.",
        status: "answered",
        required: true,
      },
    ],
  },
};

describe("готовность ТЗ", () => {
  it("готова, когда все критические данные есть", () => {
    const readiness = evaluateBriefReadiness(baseInput);
    expect(readiness.ok).toBe(true);
    expect(readiness.status).toBe("ready");
    expect(readiness.missing).toEqual([]);
  });

  it("уходит в waiting-expert без подтверждённой боли", () => {
    const readiness = evaluateBriefReadiness({
      ...baseInput,
      pain: { ...baseInput.pain, evidenceLevel: "INFERRED" },
    });
    expect(readiness.ok).toBe(false);
    expect(readiness.status).toBe("waiting-expert");
    expect(readiness.missing).toContain("Боль подтверждена");
  });

  it("уходит в waiting-expert без ответа эксперта", () => {
    const readiness = evaluateBriefReadiness({
      ...baseInput,
      brief: {
        expertQuestions: "Какие сигналы считаются ранними?",
        expertAnswers: [
          {
            question: "Какие сигналы считаются ранними?",
            answer: null,
            status: "pending",
            required: true,
          },
        ],
      },
    });
    expect(readiness.status).toBe("waiting-expert");
    expect(readiness.missing).toContain("Обязательные ответы эксперта получены");
  });

  it("не требует ответов, если обязательных вопросов нет", () => {
    const readiness = evaluateBriefReadiness({
      ...baseInput,
      brief: { expertQuestions: null, expertAnswers: [] },
    });
    expect(readiness.ok).toBe(true);
  });
});

describe("генерация черновика ТЗ", () => {
  const draft = buildBriefDraft({
    topic: {
      title: "Как видеть отклонения раньше",
      targetQuery: "отклонения производства",
      additionalQueries: "ранние сигналы",
      intent: "informational",
      segment: "Операционные директора",
      angle: "Путь от сигнала к решению.",
      gap: "Нет порога сигнала.",
      competitorSolutions: "Конкурент: готовый дашборд",
      expertInfo: "Опыт планёрок.",
      format: "instruction",
    },
    direction: {
      name: "Операционная эффективность",
      targetSegment: "Операционные директора",
      targetAudience: null,
      goal: "Показать путь к решению.",
      commercialLink: "Пульс.Мониторинг",
      expertise: "KPI и планёрки",
    },
    pain: {
      title: "Отклонения видны поздно",
      description: "Сигнал приходит после закрытия периода.",
      context: "Закрытие периода",
      consequences: "Решения постфактум",
      openQuestions: "Какой горизонт прогноза нужен?",
      solutionWeaknesses: "Алерты без порога",
      evidenceLevel: "FOUND",
      searchIntent: "informational",
      solutions: [],
    },
    need: { title: "Видеть отклонения раньше", description: null },
    product: { name: "Пульс.Мониторинг" },
  });

  it("заполняет обязательные разделы", () => {
    expect(draft.title).toContain("ТЗ:");
    expect(draft.segment).toBe("Операционные директора");
    expect(draft.mainQuery).toBe("отклонения производства");
    expect(draft.h1).toBe("Как видеть отклонения раньше");
    expect(draft.outline).toContain("1.");
    expect(draft.faq).toContain("TODO");
    expect(draft.expertQuestions).toContain("горизонт прогноза");
    expect(draft.forbiddenClaims).toContain("Не выдумывать");
  });

  it("не подменяет отсутствующие данные вымыслом", () => {
    const empty = buildBriefDraft({
      topic: {
        title: "Тема",
        targetQuery: null,
        additionalQueries: null,
        intent: null,
        segment: null,
        angle: null,
        gap: null,
        competitorSolutions: null,
        expertInfo: null,
        format: "article",
      },
      direction: null,
      pain: null,
      need: null,
      product: null,
    });
    expect(empty.mainQuery).toContain("TODO");
    expect(empty.competitorSolutions).toContain("TODO");
    expect(empty.uniqueAngle).toContain("TODO");
  });
});
