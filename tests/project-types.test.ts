import { describe, expect, it } from "vitest";
import {
  evaluateProjectReadiness,
  isCommercialCollapsed,
  normalizeProjectType,
  parseEnabledBlocks,
  PROJECT_TYPE_DEFAULT_BLOCKS,
  PROJECT_TYPE_LABELS,
  PROJECT_TYPES,
  resolveBlocks,
} from "@/lib/project-types";

describe("project types", () => {
  it("defines all six project types with human labels", () => {
    expect(PROJECT_TYPES).toEqual([
      "PERSONAL_BLOG",
      "BUSINESS_CONTENT",
      "PRODUCT_CHANNEL",
      "TOPICAL_MEDIA",
      "CLIENT_MULTICHANNEL",
      "OTHER",
    ]);
    for (const type of PROJECT_TYPES) {
      expect(PROJECT_TYPE_LABELS[type].length).toBeGreaterThan(0);
    }
  });

  it("normalizes unknown and null values to PERSONAL_BLOG", () => {
    expect(normalizeProjectType(null)).toBe("PERSONAL_BLOG");
    expect(normalizeProjectType("NOT_A_TYPE")).toBe("PERSONAL_BLOG");
    expect(normalizeProjectType("TOPICAL_MEDIA")).toBe("TOPICAL_MEDIA");
  });

  it("collapses commercial blocks for personal blog and topical media", () => {
    expect(isCommercialCollapsed("PERSONAL_BLOG", null)).toBe(true);
    expect(isCommercialCollapsed("TOPICAL_MEDIA", null)).toBe(true);
    expect(isCommercialCollapsed("BUSINESS_CONTENT", null)).toBe(false);
    expect(isCommercialCollapsed("PERSONAL_BLOG", JSON.stringify(["commercial"]))).toBe(false);
  });

  it("parses enabled blocks and ignores unknown values", () => {
    expect(parseEnabledBlocks(null)).toEqual([]);
    expect(parseEnabledBlocks("not json")).toEqual([]);
    const blocks = parseEnabledBlocks(JSON.stringify(["commercial", "unknown-block"]));
    expect(blocks).toEqual(["commercial"]);
  });

  it("resolves blocks from defaults and explicit overrides", () => {
    const defaults = resolveBlocks("PERSONAL_BLOG", null);
    expect(defaults).toEqual(PROJECT_TYPE_DEFAULT_BLOCKS.PERSONAL_BLOG);
    const withCommercial = resolveBlocks("PERSONAL_BLOG", JSON.stringify(["commercial"]));
    expect(withCommercial).toContain("commercial");
  });

  it("keeps data when switching project type", () => {
    // Смена типа не удаляет данные: enabledBlocks остаётся парситься,
    // а resolveBlocks возвращает супerset базовых блоков.
    const before = resolveBlocks("BUSINESS_CONTENT", null);
    const after = resolveBlocks("PERSONAL_BLOG", JSON.stringify(before));
    expect(after.length).toBeGreaterThanOrEqual(before.length);
  });
});

describe("evaluateProjectReadiness", () => {
  const baseInput = {
    project: {
      projectType: "PERSONAL_BLOG",
      brandProfileFilledCount: 20,
      brandProfileTotal: 20,
      hasAuthorProfile: true,
      channelsCount: 1,
      hasApprovedResearch: true,
      hasResearch: true,
      hasStrategy: true,
      publicationConfigured: false,
    },
  };

  it("does not block personal blog on missing publication config", () => {
    const items = evaluateProjectReadiness(baseInput);
    const publication = items.find((item) => item.key === "publication");
    expect(publication?.status).toBe("needs_decision");
    expect(items.some((item) => item.status === "blocks_launch")).toBe(false);
  });

  it("marks incomplete brand base as blocking", () => {
    const items = evaluateProjectReadiness({
      project: {
        ...baseInput.project,
        brandProfileFilledCount: 3,
        brandProfileTotal: 20,
      },
    });
    const contentBase = items.find((item) => item.key === "content_base");
    expect(contentBase?.status).toBe("blocks_launch");
  });

  it("marks unapproved research as needs_decision, not blocking", () => {
    const items = evaluateProjectReadiness({
      project: {
        ...baseInput.project,
        hasApprovedResearch: false,
        hasResearch: true,
      },
    });
    const research = items.find((item) => item.key === "research");
    expect(research?.status).toBe("needs_decision");
  });

  it("suggests research without blocking when none exists", () => {
    const items = evaluateProjectReadiness({
      project: {
        ...baseInput.project,
        hasApprovedResearch: false,
        hasResearch: false,
      },
    });
    const research = items.find((item) => item.key === "research");
    expect(research?.status).toBe("improvable");
  });

  it("reports zero channels as needs_decision with human wording", () => {
    const items = evaluateProjectReadiness({
      project: {
        ...baseInput.project,
        channelsCount: 0,
      },
    });
    const channels = items.find((item) => item.key === "channels");
    expect(channels?.status).toBe("needs_decision");
    expect(channels?.detail).toContain("Добавьте");
  });
});
