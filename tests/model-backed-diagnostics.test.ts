import { describe, expect, it } from "vitest";
import {
  MODEL_BACKED_TASK_TYPES,
  diagnosePromptResponse,
  parsePromptResponse,
  repairJsonSyntax,
} from "@/lib/model-backed/prompt-registry";

describe("MODEL_BACKED safe validation diagnostics", () => {
  it("classifies malformed JSON without storing raw response", () => {
    const diagnostic = diagnosePromptResponse(MODEL_BACKED_TASK_TYPES.FACTORY_TITLES, "{not json", "stop");
    expect(diagnostic.errorType).toBe("malformed_json");
    expect(diagnostic.failingPaths[0].code).toBe("invalid_json");
    expect(diagnostic.contentLength).toBe(9);
  });

  it("classifies empty content separately", () => {
    const diagnostic = diagnosePromptResponse(MODEL_BACKED_TASK_TYPES.FACTORY_TITLES, "   ", "stop");
    expect(diagnostic.errorType).toBe("empty_content");
    expect(diagnostic.contentLength).toBe(3);
  });

  it("returns safe field paths for schema mismatch", () => {
    const diagnostic = diagnosePromptResponse(
      MODEL_BACKED_TASK_TYPES.FACTORY_CONCEPTS,
      JSON.stringify({ concepts: [{ title: "x", angle: "y", format: "z", opening: "short", structure: [], retentionStrategy: "r", readerPromise: "p", competitorDifference: "c", contentGapCovered: "g", cta: "cta" }] }),
      "stop",
    );
    expect(diagnostic.errorType).toBe("schema_mismatch");
    expect(diagnostic.failingPaths.some((issue) => issue.path === "concepts.0.structure")).toBe(true);
    expect(diagnostic.arrayLengths.concepts).toBe(1);
  });

  it("marks non-stop finish reason as truncation", () => {
    const diagnostic = diagnosePromptResponse(MODEL_BACKED_TASK_TYPES.FACTORY_TITLES, JSON.stringify({ titles: [] }), "length");
    expect(diagnostic.truncation).toBe(true);
    expect(diagnostic.finishReason).toBe("length");
  });

  it("repairs a safe trailing comma without changing semantics", () => {
    expect(repairJsonSyntax('{"titles":[{"text":"x",}]}')).toBe('{"titles":[{"text":"x"}]}');
    const parsed = parsePromptResponse(
      MODEL_BACKED_TASK_TYPES.FACTORY_TITLES,
      '```json\n{"titles":[{"text":"Честный заголовок 1","titleType":"DIRECT_USEFUL","readerPromise":"Понять расходы","appeal":"Польза","explanation":"Без обещаний",},{"text":"Честный заголовок 2","titleType":"DIRECT_USEFUL","readerPromise":"Понять расходы","appeal":"Польза","explanation":"Без обещаний",},{"text":"Честный заголовок 3","titleType":"DIRECT_USEFUL","readerPromise":"Понять расходы","appeal":"Польза","explanation":"Без обещаний",}]}\n```',
    );
    expect((parsed as { titles: unknown[] }).titles).toHaveLength(3);
  });

  it("rejects arbitrary mixed text instead of extracting JSON", () => {
    expect(() => parsePromptResponse(MODEL_BACKED_TASK_TYPES.FACTORY_TITLES, "Sure, here is the JSON: {\"titles\":[]} and more text")).toThrow();
    const diagnostic = diagnosePromptResponse(MODEL_BACKED_TASK_TYPES.FACTORY_TITLES, "Sure, here is the JSON: {\"titles\":[]}", "stop");
    expect(diagnostic.errorType).toBe("malformed_json");
  });

  it("strips a single fenced JSON block during parsing", () => {
    const parsed = parsePromptResponse(
      MODEL_BACKED_TASK_TYPES.FACTORY_TITLES,
      "```json\n{\"titles\":[{\"text\":\"Честный заголовок 1\",\"titleType\":\"DIRECT_USEFUL\",\"readerPromise\":\"Понять расходы\",\"appeal\":\"Польза\",\"explanation\":\"Без обещаний\"},{\"text\":\"Честный заголовок 2\",\"titleType\":\"DIRECT_USEFUL\",\"readerPromise\":\"Понять расходы\",\"appeal\":\"Польза\",\"explanation\":\"Без обещаний\"},{\"text\":\"Честный заголовок 3\",\"titleType\":\"DIRECT_USEFUL\",\"readerPromise\":\"Понять расходы\",\"appeal\":\"Польза\",\"explanation\":\"Без обещаний\"}]}\n```",
    );
    expect((parsed as { titles: unknown[] }).titles).toHaveLength(3);
  });
});
