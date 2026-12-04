import { describe, expect, it } from "vitest";
import {
  AFTER_END_ACTIONS,
  AFTER_END_ACTION_LABELS,
  CAMPAIGN_STATUSES,
  CAMPAIGN_STATUS_LABELS,
  CAMPAIGN_TYPES,
  CAMPAIGN_TYPE_LABELS,
  RECURRENCE_MODES,
  RECURRENCE_MODE_LABELS,
  afterEndBehavior,
  effectiveCampaign,
  isCampaignActive,
  standaloneSlotsPerWeek,
  toCampaignDomain,
  type CampaignDomain,
} from "@/lib/campaign";

function makeCampaign(overrides: Partial<CampaignDomain> = {}): CampaignDomain {
  return {
    id: "c1",
    name: "Новогодняя запись",
    campaignType: "SEASONAL",
    status: "ACTIVE",
    startAt: new Date("2026-12-01T00:00:00Z"),
    endAt: new Date("2027-01-08T23:59:59Z"),
    enabled: true,
    recurrenceMode: "MIXED",
    everyNMaterials: 3,
    standalonePerWeek: 1,
    maxMentions: null,
    channelIds: [],
    rubricIds: [],
    topicIds: [],
    forbiddenClaims: ["гарантия результата", "гарантируем результат"],
    requiredClaims: [],
    offerText: "Запись на новогодние даты открыта",
    callToAction: "Запишитесь заранее",
    afterEndAction: "STOP_INSERTIONS",
    ...overrides,
  };
}

describe("campaign domain: словари и русские label", () => {
  it("8 типов, 6 статусов, 6 режимов повторения, 4 действия после окончания", () => {
    expect(CAMPAIGN_TYPES.length).toBe(8);
    expect(CAMPAIGN_STATUSES.length).toBe(6);
    expect(RECURRENCE_MODES.length).toBe(6);
    expect(AFTER_END_ACTIONS.length).toBe(4);
  });

  it("у каждого значения есть русский label", () => {
    for (const type of CAMPAIGN_TYPES) expect(CAMPAIGN_TYPE_LABELS[type].length).toBeGreaterThan(0);
    for (const status of CAMPAIGN_STATUSES) expect(CAMPAIGN_STATUS_LABELS[status].length).toBeGreaterThan(0);
    for (const mode of RECURRENCE_MODES) expect(RECURRENCE_MODE_LABELS[mode].length).toBeGreaterThan(0);
    for (const action of AFTER_END_ACTIONS) expect(AFTER_END_ACTION_LABELS[action].length).toBeGreaterThan(0);
  });
});

describe("campaign active range (период, статус, enabled)", () => {
  it("активна внутри периода [startAt; endAt]", () => {
    const campaign = makeCampaign();
    expect(isCampaignActive(campaign, new Date("2026-12-15T12:00:00Z"))).toBe(true);
  });

  it("не активна до начала и после окончания", () => {
    const campaign = makeCampaign();
    expect(isCampaignActive(campaign, new Date("2026-11-30T23:59:59Z"))).toBe(false);
    expect(isCampaignActive(campaign, new Date("2027-01-09T00:00:01Z"))).toBe(false);
  });

  it("границы периода включаются", () => {
    const campaign = makeCampaign();
    expect(isCampaignActive(campaign, campaign.startAt)).toBe(true);
    expect(isCampaignActive(campaign, campaign.endAt)).toBe(true);
  });

  it("PAUSED и не-enabled кампании не активны даже в периоде", () => {
    expect(isCampaignActive(makeCampaign({ status: "PAUSED" }), new Date("2026-12-15T00:00:00Z"))).toBe(false);
    expect(isCampaignActive(makeCampaign({ enabled: false }), new Date("2026-12-15T00:00:00Z"))).toBe(false);
  });
});

describe("every N materials (правило повторения)", () => {
  const campaign = makeCampaign({ recurrenceMode: "EVERY_N_MATERIALS", everyNMaterials: 3 });

  it("применяется к каждому 3-му материалу, не к остальным", () => {
    const slot = () => ({
      scheduledAt: new Date("2026-12-15T10:00:00Z"),
      channelId: null,
      rubric: null,
      topicId: null,
      campaignExcluded: false,
    });
    const applied = (index: number) =>
      effectiveCampaign([campaign], slot(), { materialIndex: index })?.applied ?? false;
    // (index + 1) % 3 === 0 → индексы 2, 5, 8 (третий, шестой, девятый материал)
    expect(applied(0)).toBe(false);
    expect(applied(1)).toBe(false);
    expect(applied(2)).toBe(true);
    expect(applied(5)).toBe(true);
    expect(applied(8)).toBe(true);
    expect(applied(9)).toBe(false);
  });

  it("решение содержит объяснение с правилом", () => {
    const decision = effectiveCampaign([campaign], {
      scheduledAt: new Date("2026-12-15T10:00:00Z"),
      channelId: null,
      rubric: null,
      topicId: null,
      campaignExcluded: false,
    }, { materialIndex: 2 });
    expect(decision?.applied).toBe(true);
    expect(decision?.reason).toContain("каждый 3-й");
  });

  it("вне периода вставок нет независимо от индекса", () => {
    const decision = effectiveCampaign([campaign], {
      scheduledAt: new Date("2026-11-15T10:00:00Z"),
      channelId: null,
    rubric: null,
      topicId: null,
      campaignExcluded: false,
    }, { materialIndex: 2 });
    expect(decision).toBeNull();
  });
});

describe("standalone frequency (акционные материалы в неделю)", () => {
  it("MIXED/STANDALONE_ONLY возвращают заданное число", () => {
    expect(standaloneSlotsPerWeek(makeCampaign(), new Date("2026-12-15T00:00:00Z"))).toBe(1);
    expect(
      standaloneSlotsPerWeek(makeCampaign({ recurrenceMode: "STANDALONE_ONLY", standalonePerWeek: 2 }), new Date("2026-12-15T00:00:00Z")),
    ).toBe(2);
  });

  it("вне периода и в других режимах — 0", () => {
    expect(standaloneSlotsPerWeek(makeCampaign(), new Date("2027-02-01T00:00:00Z"))).toBe(0);
    expect(
      standaloneSlotsPerWeek(makeCampaign({ recurrenceMode: "EVERY_N_MATERIALS" }), new Date("2026-12-15T00:00:00Z")),
    ).toBe(0);
  });
});

describe("after-end (поведение после окончания)", () => {
  it("описывает завершение с датой и действием", () => {
    const campaign = makeCampaign();
    const after = afterEndBehavior(campaign, new Date("2027-01-20T00:00:00Z"));
    expect(after.ended).toBe(true);
    expect(after.description).toContain("завершилась");
    expect(after.description).toContain("Прекратить вставки");
  });

  it("до окончания — не ended", () => {
    const after = afterEndBehavior(makeCampaign(), new Date("2026-12-15T00:00:00Z"));
    expect(after.ended).toBe(false);
    expect(after.description).toContain("действует до");
  });
});

describe("channel targeting (каналы кампании)", () => {
  it("пустой список каналов = все каналы", () => {
    const campaign = makeCampaign({ channelIds: [] });
    const decision = effectiveCampaign([campaign], {
      scheduledAt: new Date("2026-12-15T10:00:00Z"),
      channelId: "max-channel",
      rubric: null,
      topicId: null,
      campaignExcluded: false,
    }, { materialIndex: 2 });
    expect(decision?.applied).toBe(true);
  });

  it("канал вне списка — кампания не применяется", () => {
    const campaign = makeCampaign({ channelIds: ["tg-channel"] });
    const decision = effectiveCampaign([campaign], {
      scheduledAt: new Date("2026-12-15T10:00:00Z"),
      channelId: "max-channel",
      rubric: null,
      topicId: null,
      campaignExcluded: false,
    });
    expect(decision).toBeNull();
  });
});

describe("manual override (исключение материала из кампании)", () => {
  it("campaignExcluded даёт решение с applied: false и объяснением", () => {
    const decision = effectiveCampaign([makeCampaign()], {
      scheduledAt: new Date("2026-12-15T10:00:00Z"),
      channelId: null,
      rubric: null,
      topicId: null,
      campaignExcluded: true,
    });
    expect(decision).not.toBeNull();
    expect(decision?.applied).toBe(false);
    expect(decision?.reason).toContain("исключён");
  });
});

describe("maxMentions (лимит упоминаний)", () => {
  it("кампания не применяется, когда лимит исчерпан", () => {
    const campaign = makeCampaign({ maxMentions: 5, recurrenceMode: "MIXED" });
    const decision = effectiveCampaign([campaign], {
      scheduledAt: new Date("2026-12-15T10:00:00Z"),
      channelId: null,
      rubric: null,
      topicId: null,
      campaignExcluded: false,
    }, { mentionsSoFar: 5, materialIndex: 2 });
    expect(decision).toBeNull();
  });

  it("до исчерпания лимита применяется", () => {
    const campaign = makeCampaign({ maxMentions: 5, recurrenceMode: "MIXED" });
    const decision = effectiveCampaign([campaign], {
      scheduledAt: new Date("2026-12-15T10:00:00Z"),
      channelId: null,
      rubric: null,
      topicId: null,
      campaignExcluded: false,
    }, { mentionsSoFar: 4, materialIndex: 2 });
    expect(decision?.applied).toBe(true);
  });
});

describe("toCampaignDomain (нормализация записи БД)", () => {
  it("парсит JSON-поля и сохраняет скалярные", () => {
    const domain = toCampaignDomain({
      id: "c9",
      name: "Запуск продукта",
      campaignType: "PRODUCT_LAUNCH",
      status: "DRAFT",
      startAt: new Date("2026-12-01T00:00:00Z"),
      endAt: new Date("2027-01-08T23:59:59Z"),
      enabled: true,
      recurrenceMode: "MIXED",
      everyNMaterials: 3,
      standalonePerWeek: 1,
      maxMentions: null,
      channelIdsJson: JSON.stringify(["a", "b"]),
      rubricIdsJson: "not-json",
      topicIdsJson: JSON.stringify([1, 2]),
      forbiddenClaimsJson: JSON.stringify(["гарантия результата"]),
      requiredClaimsJson: JSON.stringify([]),
      offerText: null,
      callToAction: null,
      afterEndAction: "STOP_INSERTIONS",
    });
    expect(domain.channelIds).toEqual(["a", "b"]);
    expect(domain.rubricIds).toEqual([]);
    expect(domain.topicIds).toEqual([]);
    expect(domain.forbiddenClaims).toEqual(["гарантия результата"]);
    expect(domain.enabled).toBe(true);
  });
});
