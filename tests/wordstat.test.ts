import { describe, expect, it } from "vitest";
import {
  buildRefinedExpression,
  hasWordstatOperators,
  normalizePhrase,
  parsePhraseList,
} from "@/lib/wordstat-phrases";
import { wordstatCompleteSchema, wordstatRunCreateSchema } from "@/lib/validation";

describe("Wordstat phrase list", () => {
  it("разбирает строки, убирает маркеры и пустые значения", () => {
    const phrases = parsePhraseList(
      "- внедрение BI\n2. дашборд для директора\n\n; kpi производства\n",
    );
    expect(phrases).toEqual([
      "внедрение BI",
      "дашборд для директора",
      "kpi производства",
    ]);
  });

  it("удаляет дубли без учёта регистра и пробелов", () => {
    const phrases = parsePhraseList("Внедрение  BI\nвнедрение bi\nМИГРАЦИЯ отчетов");
    expect(phrases).toEqual(["Внедрение BI", "МИГРАЦИЯ отчетов"]);
  });

  it("нормализует фразу", () => {
    expect(normalizePhrase("  Внедрение   BI ")).toBe("внедрение bi");
  });

  it("строит уточнённые выражения с операторами", () => {
    expect(buildRefinedExpression("внедрение BI", "broad")).toBe("внедрение BI");
    expect(buildRefinedExpression("внедрение BI", "phrase")).toBe('"внедрение BI"');
    expect(buildRefinedExpression("внедрение BI", "word_forms")).toBe("!внедрение !BI");
    expect(buildRefinedExpression("внедрение BI", "exact")).toBe('!"внедрение BI"');
  });

  it("распознаёт операторы в исходных фразах", () => {
    expect(hasWordstatOperators("внедрение bi")).toBe(false);
    expect(hasWordstatOperators('"внедрение bi"')).toBe(true);
    expect(hasWordstatOperators("!внедрение !bi")).toBe(true);
    expect(hasWordstatOperators("+для внедрение")).toBe(true);
  });
});

describe("Wordstat run schema", () => {
  it("понимает чекбоксы и числовые поля формы", () => {
    const parsed = wordstatRunCreateSchema.parse({
      directionId: "",
      phrases: "внедрение bi",
      region: "Россия",
      device: "desktop",
      includeDynamics: "on",
      includeRegions: "on",
      maxPhrases: "10",
      delaySeconds: "2",
      mode: "visible",
    });
    expect(parsed.includeDynamics).toBe(true);
    expect(parsed.includeRegions).toBe(true);
    expect(parsed.maxPhrases).toBe(10);
    expect(parsed.delaySeconds).toBe(2);
    expect(parsed.device).toBe("desktop");
  });

  it("ограничивает размер и задержку", () => {
    const tooMany = wordstatRunCreateSchema.safeParse({
      region: "Россия",
      device: "all",
      maxPhrases: "501",
      delaySeconds: "1",
      mode: "visible",
    });
    expect(tooMany.success).toBe(false);

    const tooFast = wordstatRunCreateSchema.safeParse({
      region: "Россия",
      device: "all",
      maxPhrases: "10",
      delaySeconds: "0",
      mode: "visible",
    });
    expect(tooFast.success).toBe(false);
  });

  it("разделяет режимы частотности и топ уточнений", () => {
    const parsed = wordstatRunCreateSchema.parse({
      region: "Россия",
      device: "all",
      collectPhrase: "on",
      collectWordForms: "on",
      collectExact: "on",
      refineTop: "5",
      maxPhrases: "10",
      delaySeconds: "2",
      mode: "visible",
    });
    expect(parsed.collectPhrase).toBe(true);
    expect(parsed.collectWordForms).toBe(true);
    expect(parsed.collectExact).toBe(true);
    expect(parsed.refineTop).toBe(5);
  });
});

describe("Wordstat complete payload", () => {
  it("принимает популярные, похожие, динамику и регионы", () => {
    const parsed = wordstatCompleteSchema.parse({
      status: "done",
      frequency: 936,
      period: "13.10.2026 – 11.11.2026",
      source: "mixed",
      evidencePath: "work/pulse/research/raw/wordstat.csv",
      results: [
        { phrase: "внедрение bi", frequency: 5300, resultType: "popular" },
        { phrase: "внедрение bi", frequency: 5300, resultType: "similar" },
        { phrase: "2026-10", frequency: 900, resultType: "dynamic" },
        { phrase: "Москва и область", frequency: 410, resultType: "region" },
      ],
    });
    expect(parsed.results).toHaveLength(4);
    expect(parsed.results[2].resultType).toBe("dynamic");
  });

  it("отклоняет неизвестный тип результата", () => {
    const parsed = wordstatCompleteSchema.safeParse({
      status: "done",
      source: "browser",
      results: [{ phrase: "тест", resultType: "unknown" }],
    });
    expect(parsed.success).toBe(false);
  });
});
