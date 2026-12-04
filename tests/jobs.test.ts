import { describe, expect, it } from "vitest";
import { JOB_TYPES, jobTypeLabel } from "@/lib/job-types";
import { DANGEROUS_JOB_TYPES, inferDedupeKey } from "@/lib/jobs/keys";

describe("типы фоновых заданий", () => {
  it("содержит полный набор типов", () => {
    expect(JOB_TYPES).toHaveLength(20);
    expect(JOB_TYPES).toContain("wordstat-research");
    expect(JOB_TYPES).toContain("content-critic-review");
    expect(JOB_TYPES).toContain("critic-calibration-generate");
    expect(JOB_TYPES).toContain("cms-publish");
    expect(JOB_TYPES).toContain("notification-event");
    expect(jobTypeLabel("cms-draft")).toBe("Черновик CMS");
    expect(jobTypeLabel("notification-event")).toContain("Notification");
  });

  it("строит ключ идемпотентности для CMS по publicationId", () => {
    expect(
      inferDedupeKey("cms-publish", JSON.stringify({ publicationId: "pub_1" })),
    ).toBe("cms-publish:pub_1");
    expect(inferDedupeKey("cms-draft", JSON.stringify({ slug: "article" }))).toBe(
      "cms-draft:article",
    );
    expect(inferDedupeKey("wordstat-research", JSON.stringify({ publicationId: "pub_1" }))).toBe(
      null,
    );
    expect(DANGEROUS_JOB_TYPES.has("cms-publish")).toBe(true);
  });

  it("не ломается на некорректном payload", () => {
    expect(inferDedupeKey("cms-draft", "not-json")).toBeNull();
  });
});
