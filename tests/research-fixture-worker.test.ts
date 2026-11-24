import { describe, expect, it } from "vitest";
import {
  fixtureFindingsForBlock,
  isHeartbeatStale,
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
