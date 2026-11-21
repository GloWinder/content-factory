import { describe, expect, it } from "vitest";
import {
  buildResponseCacheKey,
  buildStaticPrefix,
  evaluateTokenExperiment,
  isResponseCacheEligible,
  validatePreservedRequiredItems,
} from "@/lib/token-efficiency-service";
import {
  cacheHitPercent,
  estimateTokensFromText,
  periodStart,
} from "@/lib/token-efficiency-types";

describe("token efficiency primitives", () => {
  it("UNKNOWN cache hit не превращается в 0", () => {
    expect(cacheHitPercent(null, 100)).toBeNull();
    expect(cacheHitPercent(100, null)).toBeNull();
    expect(cacheHitPercent(100, 25)).toBe(25);
  });

  it("exact response cache key учитывает preferenceProfileVersion", () => {
    const base = {
      taskType: "TOPIC_DISCOVERY",
      promptHash: "prompt",
      staticPrefixHash: "static",
      dynamicContextHash: "dynamic",
      modelId: "qwen4-max",
      parametersHash: "params",
      toolSchemaVersion: "tools-v1",
      outputSchemaVersion: "out-v1",
      articleVersionId: "article-v1",
      sourceVersionHash: "sources-v1",
    };
    const key1 = buildResponseCacheKey({ ...base, preferenceProfileVersion: 1 });
    const key2 = buildResponseCacheKey({ ...base, preferenceProfileVersion: 2 });
    expect(key1).not.toBe(key2);
  });

  it("изменение ArticleVersion и sources инвалидирует cache key", () => {
    const base = {
      taskType: "ARTICLE_WRITING",
      promptHash: "p",
      staticPrefixHash: "s",
      dynamicContextHash: "d",
      modelId: "m",
      parametersHash: "params",
      preferenceProfileVersion: 1,
    };
    expect(buildResponseCacheKey({ ...base, articleVersionId: "v1" })).not.toBe(
      buildResponseCacheKey({ ...base, articleVersionId: "v2" }),
    );
    expect(buildResponseCacheKey({ ...base, sourceVersionHash: "s1" })).not.toBe(
      buildResponseCacheKey({ ...base, sourceVersionHash: "s2" }),
    );
  });

  it("Wordstat/SERP и истёкшая freshness не используют response cache", () => {
    expect(isResponseCacheEligible({ taskType: "WORDSTAT_RESEARCH" })).toBe(false);
    expect(isResponseCacheEligible({ taskType: "SERP_RESEARCH" })).toBe(false);
    expect(isResponseCacheEligible({ taskType: "TOPIC_DISCOVERY", regenerateRequested: true })).toBe(false);
    expect(
      isResponseCacheEligible({
        taskType: "TOPIC_DISCOVERY",
        freshnessExpiresAt: new Date(Date.now() - 60_000),
      }),
    ).toBe(false);
    expect(isResponseCacheEligible({ taskType: "TOPIC_DISCOVERY" })).toBe(true);
  });

  it("static prefix стабилен и сохраняет порядок", () => {
    const input = {
      systemInstruction: "SYSTEM",
      agentInstruction: "AGENT",
      toolSchemas: "TOOLS",
      outputSchema: "OUTPUT",
      editorialPolicy: "POLICY",
    };
    expect(buildStaticPrefix(input)).toBe(
      "SYSTEM\n\n---\n\nAGENT\n\n---\n\nTOOLS\n\n---\n\nOUTPUT\n\n---\n\nPOLICY",
    );
    expect(buildStaticPrefix(input)).toBe(buildStaticPrefix(input));
  });

  it("required safety/schema нельзя удалить, optional можно", () => {
    const baseline = [
      { type: "SYSTEM_INSTRUCTION" },
      { type: "OUTPUT_SCHEMA" },
      { type: "SOURCE" },
    ];
    const optimized = [
      { type: "SYSTEM_INSTRUCTION" },
      { type: "OUTPUT_SCHEMA" },
      { type: "SOURCE" },
    ];
    expect(validatePreservedRequiredItems({ baselineRequired: baseline, optimizedItems: optimized }).ok).toBe(true);
    const missing = validatePreservedRequiredItems({
      baselineRequired: baseline,
      optimizedItems: [{ type: "SOURCE" }],
    });
    expect(missing.ok).toBe(false);
    expect(missing.missingRequiredTypes).toEqual(["SYSTEM_INSTRUCTION", "OUTPUT_SCHEMA"]);
  });

  it("A/B с малой выборкой даёт INSUFFICIENT_DATA", () => {
    const result = evaluateTokenExperiment({
      metrics: {
        sampleSize: 2,
        baseline: { totalTokens: 5000 },
        optimized: { totalTokens: 3000 },
      },
      qualityTolerance: 0.05,
    });
    expect(result.verdict).toBe("INSUFFICIENT_DATA");
  });

  it("quality regression, evidence loss и новые HIGH проваливают эксперимент", () => {
    const base = {
      sampleSize: 6,
      requiredContextPreserved: true,
      baseline: { totalTokens: 5000, completeness: 0.9, evidenceCoverage: 0.9, humanScore: 4 },
      optimized: { totalTokens: 3000, completeness: 0.9, evidenceCoverage: 0.9, humanScore: 4, newHigh: 0, newCritical: 0 },
    };
    expect(evaluateTokenExperiment({ metrics: base, qualityTolerance: 0.05 }).verdict).toBe("PASSED");
    expect(
      evaluateTokenExperiment({
        metrics: { ...base, optimized: { ...base.optimized, humanScore: 3.5 } },
        qualityTolerance: 0.05,
      }).verdict,
    ).toBe("FAILED");
    expect(
      evaluateTokenExperiment({
        metrics: { ...base, optimized: { ...base.optimized, evidenceCoverage: 0.5 } },
        qualityTolerance: 0.05,
      }).verdict,
    ).toBe("FAILED");
    expect(
      evaluateTokenExperiment({
        metrics: { ...base, optimized: { ...base.optimized, newHigh: 1 } },
        qualityTolerance: 0.05,
      }).verdict,
    ).toBe("FAILED");
    expect(
      evaluateTokenExperiment({
        metrics: { ...base, requiredContextPreserved: false },
        qualityTolerance: 0.05,
      }).verdict,
    ).toBe("FAILED");
  });

  it("token estimate и periodStart не зависят от выдуманных данных", () => {
    expect(estimateTokensFromText("")).toBe(0);
    expect(estimateTokensFromText("12345678")).toBe(2);
    expect(periodStart("DAY").getHours()).toBe(0);
    expect(periodStart("MONTH").getDate()).toBe(1);
  });
});
