import { describe, expect, it } from "vitest";
import {
  applySectionEdits,
  checkInvariants,
  computePipelineSteps,
  emptyWorkflow,
  evaluateClaims,
  hashText,
  parseWorkflowJson,
  runHumanEditing,
  serializeWorkflow,
  splitMarkdownSections,
  summarizeCost,
  type CoreWorkflowState,
} from "@/lib/content-pipeline";

const MARKDOWN = `# Заголовок

Вводный абзац текста статьи для проверки пайплайна. Важно отметить, что тест детерминированный.

## Как это работает

Данный механизм проверяет 9 стадий контура. Цена составляет 100 рублей в примере.

## Что проверяем

Факт-чек по утверждениям и редактуру с инвариантом.
`;

describe("content pipeline: факт-чек", () => {
  it("без источника и проверки → UNSUPPORTED и блокировка для критических данных", () => {
    const result = evaluateClaims({
      claims: [{ id: "c1", text: "Стоимость 5000 рублей в месяц", status: "unverified", confidence: null, source: null }],
      markdown: MARKDOWN,
      sourceVersion: 1,
    });
    expect(result.verdict).toBe("BLOCKING");
    expect(result.stopsPipeline).toBe(true);
    expect(result.results[0].blocking).toBe(true);
  });

  it("проверенное утверждение с источником → SUPPORTED, пайплайн не остановлен", () => {
    const result = evaluateClaims({
      claims: [
        {
          id: "c2",
          text: "Публикация отключена в локальном режиме",
          status: "verified",
          confidence: 4,
          source: { title: "Тест", url: "https://example.test/x" },
        },
      ],
      markdown: "Публикация отключена в локальном режиме полностью.",
      sourceVersion: 1,
    });
    expect(result.verdict).toBe("PASS");
    expect(result.counts.SUPPORTED).toBe(1);
    expect(result.stopsPipeline).toBe(false);
  });

  it("источник есть, но формулировки нет → PARTIALLY_SUPPORTED (advisory)", () => {
    const result = evaluateClaims({
      claims: [
        { id: "c3", text: "Совершенно другая формулировка без вхождения", status: "proposed", confidence: 4, source: { title: "Т", url: "https://e.test" } },
      ],
      markdown: MARKDOWN,
      sourceVersion: 1,
    });
    expect(result.counts.PARTIALLY_SUPPORTED).toBe(1);
    expect(result.verdict).toBe("NEEDS_REVIEW");
    expect(result.stopsPipeline).toBe(false);
  });

  it("противоречащий источник → UNSUPPORTED", () => {
    const result = evaluateClaims({
      claims: [
        { id: "c4", text: "Обычное утверждение без критики", status: "contradicted", confidence: 2, source: { title: "Т", url: "https://e.test" } },
      ],
      markdown: "Обычное утверждение без критики в тексте.",
      sourceVersion: 1,
    });
    expect(result.counts.UNSUPPORTED).toBe(1);
  });
});

describe("content pipeline: человеческая редактура", () => {
  it("убирает канцелярит и сохраняет инвариант", () => {
    const result = runHumanEditing({ markdown: MARKDOWN, mode: "BALANCED", sourceVersion: 1 });
    expect(result.status).toBe("PROPOSED");
    expect(result.invariant.ok).toBe(true);
    expect(result.proposedMarkdown).not.toContain("Важно отметить");
    expect(result.proposedMarkdown).toContain("100");
  });

  it("STRONG даёт предложения по длинным предложениям", () => {
    const long = `${MARKDOWN}\n## Длинные\n\n${"Очень длинное предложение. ".repeat(20)}`;
    const result = runHumanEditing({ markdown: long, mode: "STRONG", sourceVersion: 1 });
    expect(result.summary.suggestions.length).toBeGreaterThan(0);
  });

  it("не удаляет существительное «данные» как канцелярит", () => {
    const markdown = "# Итог\n\nЕсли деньги закончились раньше срока, это не провал, а данные для следующего планирования.\n";
    const result = runHumanEditing({ markdown, mode: "BALANCED", sourceVersion: 1 });
    expect(result.proposedMarkdown).toContain("а данные для следующего планирования");
    expect(result.summary.rules.filter((rule) => rule === "Убрано «данный»")).toHaveLength(0);
  });

  it("не повреждает словоформы, оканчивающиеся на «данный/данная/данное»: склонения, «данные», причастия", () => {
    // Отрицательные фикстуры: перечисленные формы не являются канцеляритом
    // «данный» и должны сохраняться дословно.
    const fixtures = [
      "данные",
      "база данных",
      "передача данных",
      "анализ данных",
      "данного параметра",
      "данным параметром",
      "созданный документ",
      "заданный параметр",
      "переданный файл",
      "совершенный подход",
    ];
    for (const phrase of fixtures) {
      const markdown = `# Заголовок\n\n${phrase} остаётся без изменений.\n`;
      const result = runHumanEditing({ markdown, mode: "BALANCED", sourceVersion: 1 });
      expect(result.proposedMarkdown, `фикстура: ${phrase}`).toContain(phrase);
    }
  });

  it("по-прежнему убирает указательное «данный/данная/данное» как канцелярит", () => {
    const result = runHumanEditing({
      markdown: "Данный механизм проверяет 9 стадий. Данная ситуация нормальна.",
      mode: "BALANCED",
      sourceVersion: 1,
    });
    expect(result.proposedMarkdown).toContain("механизм проверяет 9 стадий");
    expect(result.proposedMarkdown).toContain("ситуация нормальна");
    expect(result.summary.rules).toContain("Убрано «данный»");
  });

  it("инвариант ловит пропавшие числа и ссылки", () => {
    const broken = checkInvariants("Цена 100 рублей, см. https://example.test", "Цена 200 рублей.");
    expect(broken.ok).toBe(false);
    expect(broken.issues.length).toBeGreaterThanOrEqual(2);
  });
});

describe("content pipeline: секции", () => {
  it("разбивает Markdown на H2-секции", () => {
    const sections = splitMarkdownSections(MARKDOWN);
    expect(sections.map((section) => section.heading)).toEqual(["Как это работает", "Что проверяем"]);
  });

  it("правит только затронутую секцию", () => {
    const edited = applySectionEdits(MARKDOWN, [{ heading: "Что проверяем", replacement: "Новый текст секции." }]);
    expect(edited.applied).toEqual(["Что проверяем"]);
    expect(edited.markdown).toContain("Новый текст секции.");
    expect(edited.markdown).toContain("## Как это работает");
    expect(edited.markdown).toContain("Данный механизм");
  });

  it("пропущенная секция попадает в skipped", () => {
    const edited = applySectionEdits(MARKDOWN, [{ heading: "Нет такой", replacement: "x" }]);
    expect(edited.skipped).toEqual(["Нет такой"]);
  });
});

describe("content pipeline: шаги контура", () => {
  const critic = { id: "r1", verdict: "NEEDS_REVISION", completeness: "COMPLETE", status: "completed" };

  function baseWorkflow(): CoreWorkflowState {
    const workflow = emptyWorkflow("SEMI_AUTOMATIC");
    workflow.draft = { generatedAt: new Date().toISOString(), sourceVersion: 1, sections: ["Как это работает"], requestedModel: null, actualModel: null };
    workflow.factCheck = evaluateClaims({ claims: [], markdown: MARKDOWN, sourceVersion: 1 });
    workflow.humanEditing = { ...runHumanEditing({ markdown: MARKDOWN, mode: "BALANCED", sourceVersion: 1 }), status: "ACCEPTED", decidedAt: new Date().toISOString(), decidedBy: "u" };
    return workflow;
  }

  it("без Critic финал заблокирован", () => {
    const { steps } = computePipelineSteps({
      workflow: baseWorkflow(),
      articleStatus: "draft",
      articleVersion: 2,
      markdownHash: hashText(MARKDOWN),
      claimsTotal: 0,
      criticReport: null,
      draftReady: true,
    });
    expect(steps.find((step) => step.key === "final")?.status).toBe("BLOCKED");
  });

  it("NEEDS_REVISION без доработки → доработка READY, финал заблокирован", () => {
    const { steps, nextAction } = computePipelineSteps({
      workflow: baseWorkflow(),
      articleStatus: "draft",
      articleVersion: 2,
      markdownHash: hashText(MARKDOWN),
      claimsTotal: 0,
      criticReport: critic,
      draftReady: true,
    });
    expect(steps.find((step) => step.key === "blocking-revision")?.status).toBe("READY");
    expect(steps.find((step) => step.key === "final")?.status).toBe("BLOCKED");
    expect(nextAction).toBe("blocking-revision");
  });

  it("после доработки и PUBLISH-вердикта финал READY", () => {
    const workflow = baseWorkflow();
    workflow.blockingRevision = { at: new Date().toISOString(), attempt: 1, sections: ["Что проверяем"], claimsRechecked: 1, criticReportId: "r1", waitingFor: "USER_REVIEW" };
    const { steps } = computePipelineSteps({
      workflow,
      articleStatus: "human-review",
      articleVersion: 3,
      markdownHash: hashText(MARKDOWN),
      claimsTotal: 0,
      criticReport: critic,
      draftReady: true,
    });
    expect(steps.find((step) => step.key === "blocking-revision")?.status).toBe("DONE");
  });

  it("изменение текста инвалидирует факт-чек", () => {
    const { steps } = computePipelineSteps({
      workflow: baseWorkflow(),
      articleStatus: "draft",
      articleVersion: 2,
      markdownHash: "h1other:1",
      claimsTotal: 0,
      criticReport: null,
      draftReady: true,
    });
    expect(steps.find((step) => step.key === "final")?.blocking.some((item) => item.includes("повторно"))).toBe(true);
  });
});

describe("content pipeline: стоимость", () => {
  it("без атрибуции — UNKNOWN, не 0", () => {
    const cost = summarizeCost({ traces: [{ totalTokens: 10, estimatedCost: 0.01, status: "ok", articleIdMatches: false }] });
    expect(cost.status).toBe("UNKNOWN");
    expect(cost.estimatedCost).toBeNull();
    expect(cost.warning).toBeTruthy();
  });

  it("полная атрибуция — KNOWN", () => {
    const cost = summarizeCost({ traces: [{ totalTokens: 10, estimatedCost: 0.02, status: "ok", articleIdMatches: true }] });
    expect(cost.status).toBe("KNOWN");
    expect(cost.estimatedCost).toBeCloseTo(0.02);
    expect(cost.totalTokens).toBe(10);
  });

  it("частичная атрибуция — PARTIAL с предупреждением", () => {
    const cost = summarizeCost({
      traces: [
        { totalTokens: 10, estimatedCost: 0.02, status: "ok", articleIdMatches: true },
        { totalTokens: 5, estimatedCost: 0.01, status: "ok", articleIdMatches: false },
      ],
    });
    expect(cost.status).toBe("PARTIAL");
    expect(cost.unattributedCalls).toBe(1);
    expect(cost.warning).toContain("1");
  });
});

describe("content pipeline: состояние", () => {
  it("round-trip с legacy-данными", () => {
    const legacy = { legacyField: "keep-me" };
    const workflow = emptyWorkflow("SEMI_AUTOMATIC");
    workflow.draft = { generatedAt: "2026-01-01T00:00:00.000Z", sourceVersion: 1, sections: [], requestedModel: "m", actualModel: null };
    const json = serializeWorkflow(legacy, workflow);
    const parsed = parseWorkflowJson(json);
    expect(parsed.legacy?.legacyField).toBe("keep-me");
    expect(parsed.core?.draft?.requestedModel).toBe("m");
    expect(parsed.core?.draft?.actualModel).toBeNull();
  });

  it("битый JSON → null, а не падение", () => {
    expect(parseWorkflowJson("{oops")).toEqual({ legacy: null, core: null });
    expect(parseWorkflowJson(null)).toEqual({ legacy: null, core: null });
  });
});
