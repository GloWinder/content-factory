import { describe, expect, it } from "vitest";
import {
  GENERALIZATION_RULES,
  QUALITY_AXES,
  QUALITY_AXIS_LABELS,
  buildEditorialRevision,
  buildQualityReview,
  channelTargetCharacters,
  findForbiddenMatches,
  forbiddenFragments,
  neutralizeGeneralizations,
  normalizeChannel,
  removeForbiddenClaims,
} from "@/lib/model-backed/editorial-revision";

const brief = {
  targetAudience: "малый бизнес и маркетинг",
  segment: "малый бизнес",
  uniqueAngle: "пошаговый выбор системы",
  outline: "Кому подходит\nЧто сравнивать\nИтоговый шаг",
  cta: "Выберите один посильный следующий шаг",
  requiredSources: "Стоимость и сроки подтверждайте источником",
  forbiddenClaims: "экономия без усилий",
};

const concept = {
  angle: "пошаговый выбор системы аналитики",
  readerPromise: "понятный ответ на вопрос, с чего начать",
  structure: ["Кому подходит", "Что сравнивать", "Итоговый шаг"],
  cta: "Выберите один посильный следующий шаг",
  targetCharacters: 3700,
};

function sampleMarkdown(): string {
  const filler = "Текст объясняет аудитории понятный ответ и следующий шаг без лишней воды. ".repeat(12);
  return [
    "# Как выбрать систему аналитики",
    "",
    "## Кому подходит",
    "Малый бизнес и маркетинг получают понятный ответ на вопрос, с чего начать.",
    "Гарантированно лучший результат покажет только пилот.",
    "Все клиенты получают экономию без усилий.",
    "",
    "## Что сравнивать",
    "Пошаговый выбор системы аналитики помогает сравнивать стоимость, сроки и поддержку.",
    "Стоимость и сроки подтверждайте источником.",
    "",
    "## Итоговый шаг",
    "Выберите один посильный следующий шаг и проверьте его за неделю.",
    filler,
  ].join("\n");
}

describe("quality review: 11 осей", () => {
  it("возвращает все 11 осей с метками и evidence", () => {
    const review = buildQualityReview({
      markdown: sampleMarkdown(),
      title: "Как выбрать систему аналитики",
      language: "ru",
      channel: "DZEN",
      targetCharacters: 3700,
      brief,
      concept,
    });
    expect(review.axes).toHaveLength(11);
    expect(review.axes.map((axis) => axis.axis)).toEqual([...QUALITY_AXES]);
    for (const axis of review.axes) {
      expect(axis.label).toBe(QUALITY_AXIS_LABELS[axis.axis]);
      expect(["PASS", "WARN", "FAIL"]).toContain(axis.status);
    }
    expect(review.summary.pass + review.summary.warn + review.summary.fail).toBe(11);
  });

  it("находит запрещённые ТЗ утверждения как BLOCKING и неподтверждённые обобщения как WARN", () => {
    const review = buildQualityReview({
      markdown: sampleMarkdown(),
      title: "Как выбрать систему аналитики",
      language: "ru",
      channel: null,
      brief,
      concept,
    });
    const forbidden = review.axes.find((axis) => axis.axis === "FORBIDDEN_CLAIMS");
    const generalizations = review.axes.find((axis) => axis.axis === "UNSUPPORTED_GENERALIZATIONS");
    expect(forbidden?.status).toBe("FAIL");
    expect(forbidden?.severity).toBe("BLOCKING");
    expect(forbidden?.evidence.join(" ")).toContain("найдено в тексте: 1");
    expect(generalizations?.status).toBe("WARN");
    expect(generalizations?.autoFixable).toBe(true);
    expect(review.verdict).toBe("BLOCKING");
  });

  it("проходит оси языка, аудитории, концепции и ТЗ на согласованном тексте", () => {
    const review = buildQualityReview({
      markdown: sampleMarkdown(),
      title: "Как выбрать систему аналитики",
      language: "ru",
      channel: null,
      brief,
      concept,
    });
    for (const axis of ["LANGUAGE", "AUDIENCE", "CONCEPT", "BRIEF", "CTA", "MANDATORY_PROVISIONS", "MARKDOWN"]) {
      expect(review.axes.find((item) => item.axis === axis)?.status, axis).toBe("PASS");
    }
  });

  it("сообщает о нехватке обязательного положения и о неподходящей длине", () => {
    const review = buildQualityReview({
      markdown: "## Раздел\nГарантированно всё работает.\n",
      title: "Проба",
      language: "ru",
      channel: "DZEN",
      targetCharacters: 3700,
      brief: { ...brief, outline: null, keyPoints: null, requiredSources: "Публикация прайса на сайте" },
      concept: null,
    });
    const provisions = review.axes.find((axis) => axis.axis === "MANDATORY_PROVISIONS");
    const length = review.axes.find((axis) => axis.axis === "LENGTH");
    const markdown = review.axes.find((axis) => axis.axis === "MARKDOWN");
    expect(provisions?.status).toBe("WARN");
    expect(provisions?.autoFixable).toBe(false);
    expect(provisions?.findings.join(" ")).toContain("прайса");
    expect(length?.status).toBe("WARN");
    expect(markdown?.status).toBe("FAIL");
    expect(markdown?.severity).toBe("BLOCKING");
    expect(review.humanRequiredCount).toBeGreaterThan(0);
  });

  it("нормализует канал и целевую длину", () => {
    expect(normalizeChannel("Дзен")).toBe("DZEN");
    expect(normalizeChannel("own website")).toBe("OWN_WEBSITE");
    expect(channelTargetCharacters("DZEN")).toBe(3700);
    expect(channelTargetCharacters("OWN_WEBSITE")).toBe(4000);
    expect(channelTargetCharacters("unknown-channel")).toBeNull();
  });
});

describe("детерминированное снятие обобщений и запрещённых утверждений", () => {
  it("нейтрализует категоричные формулировки без чисел", () => {
    const input = "Все клиенты всегда получают гарантированно лучший на рынке результат.";
    const result = neutralizeGeneralizations(input);
    expect(result.markdown).not.toMatch(/гарантированно/u);
    expect(result.markdown).not.toMatch(/\bвсегда\b/u);
    expect(result.markdown).not.toMatch(/Все клиенты/u);
    expect(result.rules.length).toBeGreaterThanOrEqual(3);
    expect(GENERALIZATION_RULES.length).toBeGreaterThan(0);
  });

  it("идемпотентно: повторное применение не меняет текст", () => {
    const once = neutralizeGeneralizations("Все пользователи всегда довольны гарантированно.");
    const twice = neutralizeGeneralizations(once.markdown);
    expect(twice.markdown).toBe(once.markdown);
    expect(twice.rules).toHaveLength(0);
  });

  it("удаляет предложение с запрещённым утверждением", () => {
    const result = removeForbiddenClaims(
      "Первый абзац полезен. Экономия без усилий гарантирована. Третий абзац тоже полезен.",
      ["экономия без усилий"],
    );
    expect(result.removed).toHaveLength(1);
    expect(result.markdown).not.toMatch(/экономия без усилий/iu);
    expect(result.markdown).toContain("Первый абзац полезен.");
    expect(result.markdown).toContain("Третий абзац тоже полезен.");
  });

  it("не удаляет числа без нужды (чистый текст не меняется)", () => {
    const result = removeForbiddenClaims("Скидка 50% действует до конца месяца.", []);
    expect(result.markdown).toBe("Скидка 50% действует до конца месяца.");
    expect(result.removed).toHaveLength(0);
  });

  it("длинное правило-политика не удаляет законное предложение", () => {
    const policy =
      "Утверждения, что конкретный метод или приложение гарантированно работает для всех клиентов без исключения.";
    const text = "Курс рассчитан на новичков и объясняет базовые шаги без сложных таблиц.";
    expect(forbiddenFragments(policy)).toHaveLength(0);
    const result = removeForbiddenClaims(text, [policy]);
    expect(result.markdown).toBe(text);
    expect(result.removed).toHaveLength(0);
  });

  it("дословная цитата из правила находится и удаляется, даже если правило длинное", () => {
    const policy = "Запрещено обещать «экономию до N%» без подтверждённого источника расчёта.";
    const text = "Инструмент даёт экономию до 40% уже в первый месяц.";
    const fragments = forbiddenFragments(policy);
    expect(fragments).toHaveLength(1);
    expect(fragments[0].literal).toBe(true);
    const result = removeForbiddenClaims("Полезный абзац. Инструмент даёт экономию до 40%. Ещё один абзац.", [
      "«экономию до 40%»",
    ]);
    expect(result.removed).toHaveLength(1);
    expect(result.markdown).toContain("Полезный абзац.");
    expect(result.markdown).toContain("Ещё один абзац.");
    expect(findForbiddenMatches([policy], text)).toHaveLength(0);
  });

  it("ось FORBIDDEN_CLAIMS отделяет непроверяемые правила в human-required", () => {
    const review = buildQualityReview({
      markdown: "# H1\n\n## Раздел\nНейтральный текст без категоричных обещаний.\n",
      title: "H1",
      language: "ru",
      brief: {
        forbiddenClaims:
          "Любые статистические данные о доле семей, если источник не подтверждён, и ссылки на несуществующие исследования.",
      },
    });
    const axis = review.axes.find((item) => item.axis === "FORBIDDEN_CLAIMS");
    expect(axis?.status).toBe("WARN");
    expect(axis?.severity).toBe("WARNING");
    expect(axis?.findings.join(" ")).toContain("проверить вручную");
    expect(review.verdict).not.toBe("BLOCKING");
  });
});

describe("editorial revision: правка поверх существующего черновика", () => {
  it("создаёт целевую версию v+1, модель не вызывается, provenance фиксируется", () => {
    const markdown = sampleMarkdown();
    const revision = buildEditorialRevision({
      markdown,
      title: "Как выбрать систему аналитики",
      sourceVersion: 1,
      mode: "BALANCED",
      language: "ru",
      channel: "DZEN",
      targetCharacters: 3700,
      brief,
      concept,
      writerProfileId: "wp_1",
      writerProfileVersion: "3",
      modifiers: ["STYLE:REQUIRED:m1"],
      sources: ["https://example.com/source"],
      claims: ["Стоимость зависит от объёма"],
      generationOrigin: "MODEL_BACKED",
      rationale: "согласован период; убраны неподтверждённые обобщения",
    });

    expect(revision.applied).toBe(true);
    expect(revision.targetVersion).toBe(2);
    expect(revision.blockers).toHaveLength(0);
    expect(revision.invariant.ok).toBe(true);
    expect(revision.proposedMarkdown).not.toMatch(/гарантированно/u);
    expect(revision.proposedMarkdown).not.toMatch(/экономия без усилий/iu);
    expect(revision.reviewBefore.verdict).toBe("BLOCKING");
    expect(revision.reviewAfter.axes.find((axis) => axis.axis === "FORBIDDEN_CLAIMS")?.status).toBe("PASS");
    expect(revision.diffSummary.removed).toBeGreaterThan(0);

    expect(revision.provenance.modelCalls).toBe(0);
    expect(revision.provenance.model).toBeNull();
    expect(revision.provenance.promptId).toBeNull();
    expect(revision.provenance.transformation).toBe("DETERMINISTIC");
    expect(revision.provenance.revisionOrigin).toBe("MANUAL");
    expect(revision.provenance.generationOrigin).toBe("MODEL_BACKED");
    expect(revision.provenance.generatedFromVersion).toBe(1);
    expect(revision.provenance.targetVersion).toBe(2);
    expect(revision.provenance.writerProfileId).toBe("wp_1");
    expect(revision.provenance.writerProfileVersion).toBe("3");
    expect(revision.provenance.modifiers).toEqual(["STYLE:REQUIRED:m1"]);
    expect(revision.provenance.sources).toEqual(["https://example.com/source"]);
    expect(revision.provenance.claims).toEqual(["Стоимость зависит от объёма"]);
    expect(revision.provenance.rationale).toContain("согласован период");
    expect(revision.provenance.appliedRules.length).toBeGreaterThan(0);
  });

  it("не применяет правку, если она нарушает инвариант (пропадает число)", () => {
    const revision = buildEditorialRevision({
      markdown: "Скидка 50% и экономия без усилий.",
      title: "Проба",
      sourceVersion: 4,
      brief: { forbiddenClaims: "экономия без усилий" },
    });
    expect(revision.applied).toBe(false);
    expect(revision.blockers.join(" ")).toContain("Пропали числа");
    expect(revision.proposedMarkdown).toBe(revision.sourceMarkdown);
  });

  it("не создаёт версию, если правка ничего не меняет", () => {
    const clean = "# Заголовок\n\n## Раздел\nОбычный нейтральный текст без обобщений и чисел.\n";
    const revision = buildEditorialRevision({
      markdown: clean,
      title: "Заголовок",
      sourceVersion: 1,
      mode: "MINIMAL",
    });
    expect(revision.applied).toBe(false);
    expect(revision.appliedRules).toHaveLength(0);
    expect(revision.diffSummary).toEqual({ added: 0, removed: 0 });
    expect(revision.proposedMarkdown).toBe(revision.sourceMarkdown);
  });

  it("идемпотентно: повторная правка уже исправленного текста ничего не меняет", () => {
    const first = buildEditorialRevision({
      markdown: sampleMarkdown(),
      title: "Как выбрать систему аналитики",
      sourceVersion: 1,
      brief,
      concept,
    });
    const second = buildEditorialRevision({
      markdown: first.proposedMarkdown,
      title: "Как выбрать систему аналитики",
      sourceVersion: 2,
      brief,
      concept,
    });
    expect(second.applied).toBe(false);
    expect(second.proposedMarkdown).toBe(first.proposedMarkdown);
  });
});
