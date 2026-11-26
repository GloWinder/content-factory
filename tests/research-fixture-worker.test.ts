import { describe, expect, it } from "vitest";
import {
  evidenceExplanation,
  fixtureFindingsForBlock,
  isGenericFixtureTitle,
  isHeartbeatStale,
  marketCompletenessFor,
  resolveResearchAudience,
  resolveResearchDisplayStatus,
} from "@/lib/research-fixture-worker";

describe("research fixture worker", () => {
  it("does not report RUNNING when no worker took a block", () => {
    const state = resolveResearchDisplayStatus({
      status: "running",
      workerState: "NOT_STARTED",
      lastHeartbeatAt: null,
      now: new Date("2026-11-24T00:00:00Z"),
    });
    expect(state.state).toBe("WAITING_FOR_AGENT");
    expect(state.label).toContain("Автоматический исполнитель не запущен");
  });

  it("reports RUNNING only with an active worker and fresh heartbeat", () => {
    const now = new Date("2026-11-24T00:00:00Z");
    expect(resolveResearchDisplayStatus({
      status: "running", workerState: "RUNNING",
      lastHeartbeatAt: new Date(now.getTime() - 1000), now,
    }).state).toBe("RUNNING");
    expect(resolveResearchDisplayStatus({
      status: "running", workerState: "RUNNING",
      lastHeartbeatAt: new Date(now.getTime() - 20 * 60 * 1000), now,
    }).state).toBe("STALLED");
    expect(isHeartbeatStale(new Date(now.getTime() - 20 * 60 * 1000), now, 5 * 60 * 1000)).toBe(true);
  });

  it("maps every explicit lifecycle state", () => {
    const now = new Date();
    const base = { workerState: "RUNNING", lastHeartbeatAt: now, now };
    expect(resolveResearchDisplayStatus({ ...base, status: "queued" }).state).toBe("QUEUED");
    expect(resolveResearchDisplayStatus({ ...base, status: "waiting_for_agent" }).state).toBe("WAITING_FOR_AGENT");
    expect(resolveResearchDisplayStatus({ ...base, status: "waiting_manual" }).state).toBe("WAITING_FOR_MANUAL_ACTION");
    expect(resolveResearchDisplayStatus({ ...base, status: "paused" }).state).toBe("PAUSED");
    expect(resolveResearchDisplayStatus({ ...base, status: "failed" }).state).toBe("FAILED");
    expect(resolveResearchDisplayStatus({ ...base, status: "completed" }).state).toBe("COMPLETED");
    expect(resolveResearchDisplayStatus({ ...base, status: "stalled" }).state).toBe("STALLED");
  });

  it("keeps manual audience override through the research workflow", () => {
    const audience = resolveResearchAudience({
      manualOverride: "женщины 25–55",
      researchAudience: "женщины 25–55",
      projectAudience: "Операционные директора",
    });
    expect(audience).toBe("женщины 25–55");
    expect(resolveResearchAudience({ manualOverride: "", researchAudience: "женщины 25–55", projectAudience: "все" })).toBe("женщины 25–55");
    expect(resolveResearchAudience({ manualOverride: "", researchAudience: "", projectAudience: "" })).not.toBe("все");
  });

  it("produces subject-specific fixture findings for the recipes scenario", () => {
    const context = {
      productService: "Рецепты. Быстро и вкусно приготовить из того что есть в холодильнике",
      targetAudience: "женщины 25–55",
      region: "Россия",
      channel: "DZEN",
      contentGoal: "PRACTICAL_SOLUTION",
    };
    const findings = fixtureFindingsForBlock("pains", 12, 120, context);
    const titles = findings.map((item) => item.title);
    expect(titles).toContain("Нет времени идти в магазин");
    expect(titles.some((title) => isGenericFixtureTitle(title))).toBe(false);
    expect(findings.every((item) => item.dataOrigin === "FIXTURE")).toBe(true);
    expect(findings.every((item) => typeof item.usefulFor === "string" && item.usefulFor.length > 10)).toBe(true);
  });

  it("gives each evidence status a distinct demo explanation", () => {
    const found = evidenceExplanation("FOUND", "FIXTURE");
    expect(found.short).toContain("Реальный источник не запрашивался");
    expect(found.detail).toContain("Демонстрационный пример подтверждённой находки");

    for (const level of ["INFERRED", "EXPERT", "UNKNOWN"] as const) {
      const explanation = evidenceExplanation(level, "FIXTURE");
      expect(explanation.short + explanation.detail).not.toContain("подтверждённая находка");
    }
    expect(evidenceExplanation("INFERRED", "FIXTURE").short).toContain("аналитический вывод");
    expect(evidenceExplanation("EXPERT", "FIXTURE").detail).not.toContain("опыт владельца");
    expect(evidenceExplanation("EXPERT", "FIXTURE").short).toContain("экспертная гипотеза");
    expect(evidenceExplanation("UNKNOWN", "FIXTURE").short).toContain("Данных недостаточно");
  });

  it("distinguishes EXPERT by data origin without changing provenance", () => {
    expect(evidenceExplanation("EXPERT", "USER_INPUT").short).toContain("пользователя");
    expect(evidenceExplanation("EXPERT", "SAVED_PROJECT_DATA").short).toContain("проекта");
    expect(evidenceExplanation("EXPERT", "MANUAL").short).toContain("вручную");
    expect(evidenceExplanation("EXPERT", "FIXTURE").short).not.toContain("пользователя");
  });

  it("separates workflow completion from market research completeness", () => {
    expect(evidenceExplanation("FOUND", "FIXTURE").marketCompleteness).toBe("DEMO_ONLY");
    expect(evidenceExplanation("FOUND", "REAL_SOURCE").marketCompleteness).toBe("NOT_EVALUATED");
  });

  it("separates evidence status from data origin and market completeness", () => {
    expect(marketCompletenessFor("FIXTURE")).toBe("DEMO_ONLY");
    expect(marketCompletenessFor("REAL_SOURCE")).toBe("NOT_EVALUATED");
    const finding = fixtureFindingsForBlock("wordstat", 20, 120, {
      productService: "Рецепты", targetAudience: "женщины 25–55", region: "Россия",
    })[0];
    expect(finding.evidenceLevel).toBe("FOUND");
    expect(finding.dataOrigin).toBe("FIXTURE");
  });

  it("produces deterministic fixture findings with all evidence levels and respects limits", () => {
    const first = fixtureFindingsForBlock("wordstat", 20, 120);
    const second = fixtureFindingsForBlock("wordstat", 20, 120);
    expect(first).toEqual(second);
    expect(first.length).toBeLessThanOrEqual(20);
    expect(new Set(first.map((item) => item.evidenceLevel))).toEqual(new Set(["FOUND", "INFERRED", "EXPERT", "UNKNOWN"]));
    expect(fixtureFindingsForBlock("gaps", 2, 2).length).toBeLessThanOrEqual(2);
    expect(fixtureFindingsForBlock("unknown-block", 5, 5)).toEqual([]);
  });
});
