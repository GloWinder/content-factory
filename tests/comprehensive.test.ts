import { describe, expect, it } from "vitest";
import {
  comprehensiveBlockCompleteSchema,
  comprehensiveFindingSchema,
  comprehensiveResearchCreateSchema,
} from "@/lib/validation";
import {
  findingFingerprint,
  planFindingImport,
} from "@/lib/comprehensive-config";

describe("Comprehensive research wizard", () => {
  it("принимает обязательные поля, глубину и лимиты блоков", () => {
    const parsed = comprehensiveResearchCreateSchema.parse({
      productService: "Операционная аналитика",
      targetAudience: "Операционные директора производств",
      region: "Россия",
      seedQueries: "операционная аналитика",
      competitors: "Конкурент A",
      depth: "deep",
      maxResults: "120",
      limit_wordstat: "30",
      limit_serp: "20",
      limit_competitors: "18",
      limit_pains: "14",
      limit_needs: "14",
      limit_solutions: "18",
      limit_gaps: "14",
    });
    expect(parsed.depth).toBe("deep");
    expect(parsed.maxResults).toBe(120);
    expect(parsed.limit_wordstat).toBe(30);
    expect(parsed.limit_gaps).toBe(14);
  });

  it("подставляет лимиты блоков по умолчанию", () => {
    const parsed = comprehensiveResearchCreateSchema.parse({
      productService: "Продукт",
      targetAudience: "Аудитория",
      region: "Россия",
      depth: "standard",
      maxResults: "120",
    });
    expect(parsed.limit_wordstat).toBe(20);
    expect(parsed.limit_serp).toBe(15);
    expect(parsed.limit_pains).toBe(12);
  });

  it("требует продукт, аудиторию и регион", () => {
    const parsed = comprehensiveResearchCreateSchema.safeParse({
      productService: "",
      targetAudience: "",
      region: "",
      depth: "standard",
      maxResults: "50",
    });
    expect(parsed.success).toBe(false);
  });

  it("ограничивает максимальное количество результатов", () => {
    const parsed = comprehensiveResearchCreateSchema.safeParse({
      productService: "Продукт",
      targetAudience: "Аудитория",
      region: "Россия",
      depth: "quick",
      maxResults: "9",
    });
    expect(parsed.success).toBe(false);
  });

  it("отклоняет нулевой лимит блока", () => {
    const parsed = comprehensiveResearchCreateSchema.safeParse({
      productService: "Продукт",
      targetAudience: "Аудитория",
      region: "Россия",
      depth: "quick",
      maxResults: "70",
      limit_wordstat: "0",
    });
    expect(parsed.success).toBe(false);
  });
});

describe("Comprehensive findings", () => {
  it("по умолчанию ставит UNKNOWN и принимает доказательные метки", () => {
    const fallback = comprehensiveFindingSchema.parse({
      title: "Находка",
      payload: {},
    });
    expect(fallback.evidenceLevel).toBe("UNKNOWN");

    for (const level of ["FOUND", "INFERRED", "EXPERT", "UNKNOWN"] as const) {
      const parsed = comprehensiveFindingSchema.parse({
        title: "Находка",
        evidenceLevel: level,
        payload: {},
      });
      expect(parsed.evidenceLevel).toBe(level);
    }
  });

  it("отклоняет неизвестную метку доказательности", () => {
    const parsed = comprehensiveFindingSchema.safeParse({
      title: "Находка",
      evidenceLevel: "PROBABLY",
      payload: {},
    });
    expect(parsed.success).toBe(false);
  });

  it("принимает блок с находками и пустой блок", () => {
    const withFindings = comprehensiveBlockCompleteSchema.parse({
      summary: "Собрано",
      findings: [{ title: "Боль", evidenceLevel: "FOUND", payload: { segment: "B2B" } }],
    });
    expect(withFindings.findings).toHaveLength(1);
    expect(withFindings.truncated).toBe(false);

    const empty = comprehensiveBlockCompleteSchema.parse({ findings: [] });
    expect(empty.findings).toHaveLength(0);

    const partial = comprehensiveBlockCompleteSchema.parse({
      findings: [{ title: "Боль" }],
      truncated: true,
    });
    expect(partial.truncated).toBe(true);
  });
});

describe("Comprehensive limits", () => {
  it("не объединяет разные находки ради лимита", () => {
    const plan = planFindingImport({
      fingerprints: ["a", "b", "c", "d", "e"],
      existingFingerprints: new Set(),
      blockRemaining: 2,
      totalRemaining: 10,
    });
    expect(plan.acceptedIndexes).toEqual([0, 1]);
    expect(plan.dropped).toBe(3);
    expect(plan.limitReached).toBe(true);
  });

  it("пропускает уже сохранённые находки и дубли в пачке", () => {
    const plan = planFindingImport({
      fingerprints: ["a", "b", "a", "c"],
      existingFingerprints: new Set(["a", "b"]),
      blockRemaining: 10,
      totalRemaining: 10,
    });
    expect(plan.acceptedIndexes).toEqual([3]);
    expect(plan.duplicates).toBe(3);
    expect(plan.dropped).toBe(0);
    expect(plan.limitReached).toBe(false);
  });

  it("учитывает общий safety-limit раньше лимита блока", () => {
    const plan = planFindingImport({
      fingerprints: ["a", "b", "c"],
      existingFingerprints: new Set(),
      blockRemaining: 10,
      totalRemaining: 1,
    });
    expect(plan.acceptedIndexes).toEqual([0]);
    expect(plan.dropped).toBe(2);
    expect(plan.limitReached).toBe(true);
  });

  it("строит одинаковый отпечаток при разном порядке ключей payload", () => {
    const left = findingFingerprint({
      title: "Находка",
      payload: { a: 1, b: 2 },
    });
    const right = findingFingerprint({
      title: "Находка",
      payload: { b: 2, a: 1 },
    });
    expect(left).toBe(right);
  });

  it("различает разные находки", () => {
    const left = findingFingerprint({ title: "Находка A", payload: { a: 1 } });
    const right = findingFingerprint({ title: "Находка B", payload: { a: 1 } });
    expect(left).not.toBe(right);
  });
});
