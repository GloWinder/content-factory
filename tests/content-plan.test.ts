import { describe, expect, it } from "vitest";
import {
  PLAN_HORIZONS,
  PLAN_HORIZON_LABELS,
  SLOT_IMAGE_STATUSES,
  SLOT_IMAGE_STATUS_LABELS,
  SLOT_STATUSES,
  SLOT_STATUS_LABELS,
  evaluateSlotReadiness,
  findSlotConflict,
  horizonWeeks,
  noResearchBasis,
  researchBasisFromRun,
} from "@/lib/content-plan";

describe("content plan: словари и русские label", () => {
  it("5 горизонтов и 11 статусов слота", () => {
    expect(PLAN_HORIZONS.length).toBe(5);
    expect(SLOT_STATUSES.length).toBe(11);
  });

  it("у каждого значения есть русский label", () => {
    for (const horizon of PLAN_HORIZONS) {
      expect(PLAN_HORIZON_LABELS[horizon].length).toBeGreaterThan(0);
    }
    for (const status of SLOT_STATUSES) {
      expect(SLOT_STATUS_LABELS[status].length).toBeGreaterThan(0);
    }
    for (const status of SLOT_IMAGE_STATUSES) {
      expect(SLOT_IMAGE_STATUS_LABELS[status].length).toBeGreaterThan(0);
    }
  });
});

describe("horizonWeeks", () => {
  it("неделя=1, месяц=4, квартал=13, год=52", () => {
    expect(horizonWeeks("week")).toBe(1);
    expect(horizonWeeks("month")).toBe(4);
    expect(horizonWeeks("quarter")).toBe(13);
    expect(horizonWeeks("year")).toBe(52);
  });

  it("custom ограничен диапазоном [1; 52]", () => {
    expect(horizonWeeks("custom", 0)).toBe(1);
    expect(horizonWeeks("custom", 8)).toBe(8);
    expect(horizonWeeks("custom", 999)).toBe(52);
  });
});

describe("research basis: честная пометка без выдумывания", () => {
  it("noResearchBasis помечает предложение как неподтверждённое", () => {
    const basis = noResearchBasis();
    expect(basis.researchRunId).toBeNull();
    expect(basis.unconfirmed).toBe(true);
    expect(basis.reason).toContain("не подтверждено актуальным исследованием");
  });

  it("researchBasisFromRun: свежее утверждённое исследование → confirmed", () => {
    const basis = researchBasisFromRun({
      id: "run-1",
      researchType: "researchRun",
      approved: true,
      completedAt: new Date(Date.now() - 7 * 86_400_000),
      maxAgeDays: 90,
      reason: "Тема предложена на основе исследования.",
    });
    expect(basis.unconfirmed).toBe(false);
    expect(basis.researchRunId).toBe("run-1");
    expect(basis.reason).not.toContain("устарело");
  });

  it("stale research: устаревшее исследование помечается предупреждением", () => {
    const basis = researchBasisFromRun({
      id: "run-2",
      researchType: "researchRun",
      approved: true,
      completedAt: new Date(Date.now() - 120 * 86_400_000),
      maxAgeDays: 90,
      reason: "Тема предложена на основе исследования.",
    });
    expect(basis.unconfirmed).toBe(true);
    expect(basis.reason).toContain("устарело");
  });

  it("неутверждённое исследование → unconfirmed", () => {
    const basis = researchBasisFromRun({
      id: "run-3",
      researchType: "researchRun",
      approved: false,
      completedAt: new Date(Date.now() - 7 * 86_400_000),
      maxAgeDays: 90,
      reason: "Тема предложена на основе исследования.",
    });
    expect(basis.unconfirmed).toBe(true);
  });

  it("незавершённое исследование (completedAt = null) → unconfirmed", () => {
    const basis = researchBasisFromRun({
      id: "run-4",
      researchType: "researchRun",
      approved: false,
      completedAt: null,
      maxAgeDays: 90,
      reason: "Тема предложена на основе исследования.",
    });
    expect(basis.unconfirmed).toBe(true);
    expect(basis.freshAt).toBeNull();
  });
});

describe("findSlotConflict (конфликт времени в канале)", () => {
  it("два слота в одном канале в одно время — конфликт найден", () => {
    const at = new Date("2026-12-15T10:00:00Z");
    const conflict = findSlotConflict([
      { id: "s1", channelId: "tg", scheduledAt: at },
      { id: "s2", channelId: "tg", scheduledAt: at },
    ]);
    expect(conflict).not.toBeNull();
    expect(conflict?.aId).toBe("s1");
    expect(conflict?.bId).toBe("s2");
    expect(conflict?.channelId).toBe("tg");
  });

  it("разные каналы в одно время — конфликта нет", () => {
    const at = new Date("2026-12-15T10:00:00Z");
    expect(
      findSlotConflict([
        { id: "s1", channelId: "tg", scheduledAt: at },
        { id: "s2", channelId: "max", scheduledAt: at },
      ]),
    ).toBeNull();
  });

  it("один канал в разное время — конфликта нет", () => {
    expect(
      findSlotConflict([
        { id: "s1", channelId: "tg", scheduledAt: new Date("2026-12-15T10:00:00Z") },
        { id: "s2", channelId: "tg", scheduledAt: new Date("2026-12-15T12:00:00Z") },
      ]),
    ).toBeNull();
  });

  it("слоты без канала не конфликтуют", () => {
    const at = new Date("2026-12-15T10:00:00Z");
    expect(
      findSlotConflict([
        { id: "s1", channelId: null, scheduledAt: at },
        { id: "s2", channelId: null, scheduledAt: at },
      ]),
    ).toBeNull();
  });
});

describe("evaluateSlotReadiness", () => {
  const readySlot = {
    topicId: "t1",
    researchBasis: null,
    hasArticle: true,
    textReady: true,
    imagesStatus: "ready",
    reviewDone: true,
    campaignApplied: false,
    publicationAllowed: false,
  };

  it("возвращает набор проверок с человеческими объяснениями", () => {
    const checks = evaluateSlotReadiness(readySlot);
    expect(checks.length).toBeGreaterThanOrEqual(5);
    for (const check of checks) {
      expect(check.label.length).toBeGreaterThan(0);
      expect(check.detail.length).toBeGreaterThan(0);
    }
  });

  it("тема не выбрана → needs_decision", () => {
    const checks = evaluateSlotReadiness({ ...readySlot, topicId: null });
    const topic = checks.find((c) => c.key === "topic");
    expect(topic?.status).toBe("needs_decision");
  });

  it("неподтверждённое исследование → improvable, не blocks_launch", () => {
    const checks = evaluateSlotReadiness({
      ...readySlot,
      researchBasis: noResearchBasis(),
    });
    const research = checks.find((c) => c.key === "research");
    expect(research?.status).toBe("improvable");
    expect(research?.detail).toContain("не подтверждено актуальным исследованием");
  });

  it("все проверки могут быть ready одновременно", () => {
    const checks = evaluateSlotReadiness({
      ...readySlot,
      campaignApplied: true,
      publicationAllowed: true,
    });
    expect(checks.every((c) => c.status === "ready")).toBe(true);
  });
});
