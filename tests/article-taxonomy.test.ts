import { describe, expect, it } from "vitest";
import {
  ARTICLE_TYPES,
  ARTICLE_TYPE_LABELS,
  ARTICLE_TAXONOMY,
  CONTENT_PURPOSES,
  FUNNEL_STAGES,
  SEARCH_INTENTS,
  articleTaxonomySchema,
  defaultArticleTaxonomy,
} from "@/lib/article-taxonomy";
import {
  CALIBRATION_ARTICLE_TYPES,
  CALIBRATION_ARTICLE_TYPE_LABELS,
} from "@/lib/calibration-types";

describe("article taxonomy", () => {
  it("keeps the ten calibration article types without duplication", () => {
    expect(ARTICLE_TYPES).toEqual([
      "HOW_TO",
      "COMPARISON",
      "EXPERT_ARTICLE",
      "CHECKLIST",
      "CASE",
      "FAQ",
      "REVIEW",
      "PROBLEM_SOLUTION",
      "DECISION_GUIDE",
      "ANALYTICAL",
    ]);
    expect(CALIBRATION_ARTICLE_TYPES).toBe(ARTICLE_TYPES);
    expect(CALIBRATION_ARTICLE_TYPE_LABELS).toBe(ARTICLE_TYPE_LABELS);
    expect(Object.keys(ARTICLE_TYPE_LABELS)).toHaveLength(ARTICLE_TYPES.length);
  });

  it("separates articleType, format, searchIntent, funnelStage and contentPurpose", () => {
    expect(SEARCH_INTENTS).toEqual([
      "informational",
      "commercial",
      "transactional",
      "navigational",
    ]);
    expect(FUNNEL_STAGES).toEqual([
      "awareness",
      "consideration",
      "decision",
      "retention",
    ]);
    expect(CONTENT_PURPOSES).toEqual([
      "EDUCATE",
      "COMPARE",
      "SOLVE_PROBLEM",
      "PROVE_EXPERTISE",
      "CONVERT",
      "RETAIN",
    ]);
  });

  it("every article type has a valid default taxonomy", () => {
    for (const articleType of ARTICLE_TYPES) {
      const taxonomy = defaultArticleTaxonomy(articleType);
      expect(articleTaxonomySchema.safeParse(taxonomy).success).toBe(true);
      expect(ARTICLE_TAXONOMY[articleType].allowedFormats).toContain(taxonomy.format);
      expect(ARTICLE_TAXONOMY[articleType].searchIntents).toContain(taxonomy.searchIntent);
      expect(ARTICLE_TAXONOMY[articleType].funnelStages).toContain(taxonomy.funnelStage);
      expect(ARTICLE_TAXONOMY[articleType].contentPurposes).toContain(taxonomy.contentPurpose);
    }
  });

  it("rejects an invalid taxonomy at the boundary", () => {
    expect(
      articleTaxonomySchema.safeParse({
        articleType: "HOW_TO",
        format: "instruction",
        searchIntent: "informational",
        funnelStage: "consideration",
        contentPurpose: "EDUCATE",
      }).success,
    ).toBe(true);
    expect(
      articleTaxonomySchema.safeParse({
        articleType: "UNKNOWN",
        format: "instruction",
        searchIntent: "informational",
        funnelStage: "consideration",
        contentPurpose: "EDUCATE",
      }).success,
    ).toBe(false);
    expect(
      articleTaxonomySchema.safeParse({
        articleType: "HOW_TO",
        format: "podcast",
        searchIntent: "informational",
        funnelStage: "consideration",
        contentPurpose: "EDUCATE",
      }).success,
    ).toBe(false);
  });
});
