import { describe, expect, it } from "vitest";
import {
  BENCHMARK_MUTATION_TYPES,
  MUTATION_DEFINITIONS,
  freezeVerdict,
  severityInRange,
} from "@/lib/benchmark-types";
import { createMutation } from "@/lib/benchmark-generator";
import { fixtureGoldMarkdown, mockCriticFindings } from "@/lib/benchmark-fixtures";

const gold = fixtureGoldMarkdown({
  title: "Тестовая тема",
  audience: "Операционные директора",
  pain: "Данные разбросаны",
  need: "Видеть отклонения",
  mainQuery: "операционная отчётность",
});

describe("Ground Truth Benchmark mutations", () => {
  it("V0 не создаёт искусственный defect", () => {
    const mutation = createMutation({
      mutationType: "V0_GOLD_CONTROL",
      goldMarkdown: gold,
      topicTitle: "Тестовая тема",
      primaryQuery: "операционная отчётность",
    });
    expect(mutation.defect).toBeNull();
    expect(mutation.markdown).toContain("Тестовая тема");
  });

  it("V1–V8 создают MachineKnownDefect с category, severity range и offsets", () => {
    for (const mutationType of BENCHMARK_MUTATION_TYPES.filter(
      (type) => !["V0_GOLD_CONTROL", "V9_SHORT_EXCELLENT", "V10_PROFESSIONAL_TERMINOLOGY", "V11_STANDARD_HOWTO_STRUCTURE"].includes(type),
    )) {
      const mutation = createMutation({
        mutationType,
        goldMarkdown: gold,
        topicTitle: "Тестовая тема",
        primaryQuery: "операционная отчётность",
      });
      expect(mutation.defect).toBeTruthy();
      expect(mutation.defect?.expectedCategory).toBe(
        MUTATION_DEFINITIONS[mutationType].expectedCategory,
      );
      expect(mutation.defect?.startOffset).toBeGreaterThanOrEqual(0);
      expect(mutation.defect?.endOffset).toBeGreaterThan(mutation.defect?.startOffset ?? 0);
      expect(mutation.markdown).toContain(mutation.defect?.injectedText ?? "");
    }
  });

  it("V9–V11 являются negative controls без defect", () => {
    for (const mutationType of ["V9_SHORT_EXCELLENT", "V10_PROFESSIONAL_TERMINOLOGY", "V11_STANDARD_HOWTO_STRUCTURE"] as const) {
      const mutation = createMutation({
        mutationType,
        goldMarkdown: gold,
        topicTitle: "Тестовая тема",
        primaryQuery: "операционная отчётность",
      });
      expect(mutation.defect).toBeNull();
      expect(mutation.negativeControlCategory).toBe(
        MUTATION_DEFINITIONS[mutationType].negativeControlCategory,
      );
    }
  });

  it("severity range и freeze verdict работают без выдуманных значений", () => {
    expect(severityInRange("MEDIUM", "LOW", "HIGH")).toBe(true);
    expect(severityInRange("CRITICAL", "LOW", "MEDIUM")).toBe(false);
    expect(freezeVerdict({ precision: null, recall: 1, sampleSize: 0 })).toBe("UNKNOWN");
    expect(freezeVerdict({ precision: 0.9, recall: 0.85, sampleSize: 10 })).toBe("PASS");
    expect(freezeVerdict({ precision: 0.7, recall: 0.65, sampleSize: 10 })).toBe("WARN");
    expect(freezeVerdict({ precision: 0.5, recall: 0.9, sampleSize: 10 })).toBe("FAIL");
  });

  it("mock critic strict находит defects, lenient пропускает часть", () => {
    const defects = [
      {
        expectedCategory: "UNSUPPORTED_CLAIM",
        expectedSeverityMin: "HIGH",
        expectedSeverityMax: "CRITICAL",
        injectedText: "87% компаний",
        blockId: "Проверка",
        startOffset: 10,
        endOffset: 30,
      },
      {
        expectedCategory: "INTERNAL_DUPLICATION",
        expectedSeverityMin: "MEDIUM",
        expectedSeverityMax: "HIGH",
        injectedText: "Повторение",
        blockId: "Шаги",
        startOffset: 40,
        endOffset: 60,
      },
    ];
    const strict = mockCriticFindings({
      criticName: "Strict",
      criticSlot: "strict",
      mutationType: "V7_UNSUPPORTED_CLAIM",
      defects,
    });
    const lenient = mockCriticFindings({
      criticName: "Lenient",
      criticSlot: "lenient",
      mutationType: "V7_UNSUPPORTED_CLAIM",
      defects,
    });
    expect(strict.some((finding) => finding.category === "UNSUPPORTED_CLAIM")).toBe(true);
    expect(lenient.some((finding) => finding.category === "UNSUPPORTED_CLAIM")).toBe(false);
  });
});
