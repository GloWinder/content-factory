import { describe, expect, it } from "vitest";
import {
  AFTER_END_ACTIONS,
  CAMPAIGN_STATUSES,
  CAMPAIGN_TYPES,
  RECURRENCE_MODES,
  afterEndBehavior,
  campaignConfigWarnings,
  effectiveCampaign,
  isCampaignActive,
  parseCampaignBoundary,
  resolveCampaignForSlot,
  standaloneSlotsPerWeek,
  toCampaignDomain,
  zonedDayBounds,
  type CampaignDomain,
  type CampaignSlot,
} from "../src/lib/campaign";

function campaign(overrides: Partial<CampaignDomain> = {}): CampaignDomain {
  return {
    id: "c1",
    name: "Новогодняя запись",
    campaignType: "PROMOTION",
    status: "ACTIVE",
    startAt: new Date("2026-12-01T00:00:00Z"),
    endAt: new Date("2027-01-08T23:59:59Z"),
    enabled: true,
    recurrenceMode: "EVERY_N_MATERIALS",
    everyNMaterials: 3,
    standalonePerWeek: null,
    maxMentions: null,
    channelIds: [],
    rubricIds: [],
    topicIds: [],
    forbiddenClaims: ["гарантия результата"],
    requiredClaims: [],
    offerText: "Запишитесь заранее",
    callToAction: "Запишитесь",
    afterEndAction: "STOP_INSERTIONS",
    priority: 3,
    timezone: "Europe/Moscow",
    createdAt: new Date("2026-11-01T00:00:00Z"),
    ...overrides,
  };
}

function slot(overrides: Partial<CampaignSlot> = {}): CampaignSlot {
  return {
    scheduledAt: new Date("2026-12-20T10:00:00Z"),
    channelId: "ch1",
    rubric: null,
    topicId: null,
    campaignExcluded: false,
    ...overrides,
  };
}

describe("campaign: перечисления", () => {
  it("8 типов, 6 статусов, 6 режимов повторения, 4 действия после конца", () => {
    expect(CAMPAIGN_TYPES).toHaveLength(8);
    expect(CAMPAIGN_STATUSES).toHaveLength(6);
    expect(RECURRENCE_MODES).toHaveLength(6);
    expect(AFTER_END_ACTIONS).toHaveLength(4);
  });
});

describe("campaign: границы периода и таймзона", () => {
  it("startAt и endAt включительны", () => {
    const c = campaign();
    expect(isCampaignActive(c, new Date("2026-11-30T23:59:59Z"))).toBe(false);
    expect(isCampaignActive(c, c.startAt)).toBe(true);
    expect(isCampaignActive(c, c.endAt)).toBe(true);
    expect(isCampaignActive(c, new Date(c.endAt.getTime() + 1))).toBe(false);
  });

  it("ACTIVE не отменяет проверку дат; PAUSED/CANCELED/FINISHED/disabled не применяются", () => {
    for (const status of ["PAUSED", "CANCELED", "FINISHED", "DRAFT", "READY"] as const) {
      expect(isCampaignActive(campaign({ status }), slot().scheduledAt)).toBe(false);
    }
    expect(isCampaignActive(campaign({ enabled: false }), slot().scheduledAt)).toBe(false);
    // ACTIVE вне периода
    expect(isCampaignActive(campaign(), new Date("2026-11-01T00:00:00Z"))).toBe(false);
    expect(isCampaignActive(campaign(), new Date("2027-02-01T00:00:00Z"))).toBe(false);
  });

  it("zonedDayBounds: Москва (UTC+3, без DST)", () => {
    const { start, end } = zonedDayBounds("2026-12-01", "Europe/Moscow");
    expect(start.toISOString()).toBe("2026-11-30T21:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-01T20:59:59.999Z");
  });

  it("zonedDayBounds: другая зона (Asia/Yekaterinburg, UTC+5)", () => {
    const { start, end } = zonedDayBounds("2026-12-01", "Asia/Yekaterinburg");
    expect(start.toISOString()).toBe("2026-11-30T19:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-01T18:59:59.999Z");
  });

  it("parseCampaignBoundary: дата-только → локальный день в таймзоне кампании", () => {
    // 8 января 2027, конец дня по Москве (UTC+3) = 2027-01-08T20:59:59.999Z
    const end = parseCampaignBoundary("2027-01-08", "Europe/Moscow", "end");
    expect(end?.toISOString()).toBe("2027-01-08T20:59:59.999Z");
    const start = parseCampaignBoundary("2026-12-01", "Europe/Moscow", "start");
    expect(start?.toISOString()).toBe("2026-11-30T21:00:00.000Z");
  });

  it("parseCampaignBoundary: дата со временем — настенное время в таймзоне кампании", () => {
    // 10:00 по Москве = 07:00 UTC, независимо от зоны процесса
    const at = parseCampaignBoundary("2026-12-01T10:00", "Europe/Moscow", "start");
    expect(at?.toISOString()).toBe("2026-12-01T07:00:00.000Z");
    // с явной зоной (Z) — точный инстант
    const utc = parseCampaignBoundary("2026-12-01T10:00:00Z", "Europe/Moscow", "start");
    expect(utc?.toISOString()).toBe("2026-12-01T10:00:00.000Z");
  });

  it("переход месяца и года: весь день endAt включителен", () => {
    // Кампания 31.12.2026 — 01.01.2027 по Москве
    const c = campaign({
      startAt: parseCampaignBoundary("2026-12-31", "Europe/Moscow", "start")!,
      endAt: parseCampaignBoundary("2027-01-01", "Europe/Moscow", "end")!,
    });
    // 1 января в 23:00 по Москве — внутри
    expect(isCampaignActive(c, new Date("2027-01-01T20:00:00Z"))).toBe(true);
    // 2 января в 00:00 по Москве — вне
    expect(isCampaignActive(c, new Date("2027-01-01T21:00:00Z"))).toBe(false);
  });
});

describe("campaign: семантика режимов повторения", () => {
  it("SELECTED_RUBRICS — список включения, а не исключения", () => {
    const c = campaign({ recurrenceMode: "SELECTED_RUBRICS", rubricIds: ["инструкции"] });
    // рубрика в списке → применяется
    expect(effectiveCampaign([c], slot({ rubric: "инструкции" }))?.applied).toBe(true);
    // рубрика вне списка → не применяется
    expect(effectiveCampaign([c], slot({ rubric: "истории" }))).toBeNull();
    // слот без рубрики не подходит автоматически
    expect(effectiveCampaign([c], slot({ rubric: null }))).toBeNull();
  });

  it("SELECTED_TOPICS — тема обязательна и должна входить в список", () => {
    const c = campaign({ recurrenceMode: "SELECTED_TOPICS", topicIds: ["t1"] });
    expect(effectiveCampaign([c], slot({ topicId: "t1" }))?.applied).toBe(true);
    expect(effectiveCampaign([c], slot({ topicId: "t2" }))).toBeNull();
    // слот без темы не подходит автоматически
    expect(effectiveCampaign([c], slot({ topicId: null }))).toBeNull();
  });

  it("MANUAL_PLACEMENT никогда не применяется автоматически", () => {
    const c = campaign({ recurrenceMode: "MANUAL_PLACEMENT" });
    expect(effectiveCampaign([c], slot())).toBeNull();
    // но применяется явным ручным действием
    const manual = effectiveCampaign([c], slot(), { manual: true });
    expect(manual?.applied).toBe(true);
    expect(manual?.reason).toContain("вручную");
  });

  it("STANDALONE_ONLY не вставляет модификатор в обычные материалы", () => {
    const c = campaign({ recurrenceMode: "STANDALONE_ONLY", standalonePerWeek: 1 });
    expect(effectiveCampaign([c], slot())).toBeNull();
    expect(standaloneSlotsPerWeek(c, slot().scheduledAt)).toBe(1);
  });

  it("EVERY_N_MATERIALS: каждый 3-й (индексы 2 и 5), остальные пропускаются", () => {
    const c = campaign();
    const applied = (index: number) => effectiveCampaign([c], slot(), { materialIndex: index })?.applied ?? false;
    expect(applied(2)).toBe(true);
    expect(applied(5)).toBe(true);
    expect(applied(0)).toBe(false);
    expect(applied(1)).toBe(false);
    expect(applied(3)).toBe(false);
    expect(applied(4)).toBe(false);
  });

  it("EVERY_N_MATERIALS с некорректным N не применяется (без modulo по 0/отрицательному)", () => {
    for (const n of [0, 1, -3]) {
      const c = campaign({ everyNMaterials: n });
      expect(effectiveCampaign([c], slot(), { materialIndex: 2 })).toBeNull();
      expect(campaignConfigWarnings(c).length).toBeGreaterThan(0);
    }
    // N не задан — тоже не применяется
    expect(effectiveCampaign([campaign({ everyNMaterials: null })], slot(), { materialIndex: 2 })).toBeNull();
  });

  it("MIXED: мягкие вставки по every-N и standalone-частота одновременно", () => {
    const c = campaign({ recurrenceMode: "MIXED", everyNMaterials: 3, standalonePerWeek: 1 });
    expect(effectiveCampaign([c], slot(), { materialIndex: 2 })?.applied).toBe(true);
    expect(effectiveCampaign([c], slot(), { materialIndex: 1 })).toBeNull();
    expect(standaloneSlotsPerWeek(c, slot().scheduledAt)).toBe(1);
  });

  it("maxMentions: лимит упоминаний соблюдается", () => {
    const c = campaign({ maxMentions: 2 });
    expect(effectiveCampaign([c], slot(), { materialIndex: 2, mentionsSoFar: 1 })).not.toBeNull();
    expect(effectiveCampaign([c], slot(), { materialIndex: 2, mentionsSoFar: 2 })).toBeNull();
  });

  it("канальный таргетинг: только выбранные каналы; слот без канала не подходит при таргетинге", () => {
    const c = campaign({ channelIds: ["tg"] });
    expect(effectiveCampaign([c], slot({ channelId: "tg" }), { materialIndex: 2 })?.applied).toBe(true);
    expect(effectiveCampaign([c], slot({ channelId: "max" }), { materialIndex: 2 })).toBeNull();
    expect(effectiveCampaign([c], slot({ channelId: null }), { materialIndex: 2 })).toBeNull();
  });

  it("manual exclusion: решение объяснимо", () => {
    const decision = resolveCampaignForSlot([campaign()], slot({ campaignExcluded: true }));
    expect(decision.campaign).toBeNull();
    expect(decision.reason).toContain("исключён");
  });
});

describe("campaign: детерминированное разрешение нескольких кампаний", () => {
  it("победитель по priority, не по порядку массива", () => {
    const low = campaign({ id: "low", name: "Низкий", priority: 5, createdAt: new Date("2026-10-01") });
    const high = campaign({ id: "high", name: "Высокий", priority: 1, createdAt: new Date("2026-11-15") });
    // тот же слот, оба подходят (same channel rules)
    const first = resolveCampaignForSlot([low, high], slot(), { materialIndex: 2 });
    const second = resolveCampaignForSlot([high, low], slot(), { materialIndex: 2 });
    expect(first.campaign?.id).toBe("high");
    expect(second.campaign?.id).toBe("high");
  });

  it("при равном priority выигрывает более узкое правило", () => {
    const broad = campaign({ id: "broad", name: "Общая", channelIds: [] });
    const narrow = campaign({ id: "narrow", name: "Канальная", channelIds: ["ch1"] });
    const decision = resolveCampaignForSlot([broad, narrow], slot({ channelId: "ch1" }), { materialIndex: 2 });
    expect(decision.campaign?.id).toBe("narrow");
  });

  it("при равных priority/специфичности — стабильная сортировка по createdAt, затем id", () => {
    const later = campaign({ id: "b", name: "Позже", createdAt: new Date("2026-11-01") });
    const earlier = campaign({ id: "a", name: "Раньше", createdAt: new Date("2026-10-01") });
    const decision = resolveCampaignForSlot([later, earlier], slot(), { materialIndex: 2 });
    expect(decision.campaign?.id).toBe("a");
  });

  it("конфликт кампаний сообщается пользователю", () => {
    const first = campaign({ id: "c1", name: "Первая", priority: 1 });
    const second = campaign({ id: "c2", name: "Вторая", priority: 3 });
    const decision = resolveCampaignForSlot([second, first], slot(), { materialIndex: 2 });
    expect(decision.conflicts.length).toBe(1);
    expect(decision.conflicts[0]).toContain("Вторая");
    expect(decision.conflicts[0]).toContain("Первая");
  });
});

describe("campaign: afterEndBehavior", () => {
  it("до конца — не завершена; после — завершена с действием", () => {
    const c = campaign();
    expect(afterEndBehavior(c, new Date("2026-12-20T10:00:00Z")).ended).toBe(false);
    const after = afterEndBehavior(c, new Date("2027-02-01T00:00:00Z"));
    expect(after.ended).toBe(true);
    expect(after.action).toBe("STOP_INSERTIONS");
  });
});

describe("campaign: toCampaignDomain", () => {
  it("парсит JSON-поля и заполняет priority/timezone/createdAt по умолчанию", () => {
    const domain = toCampaignDomain({
      id: "x",
      name: "X",
      campaignType: "PROMOTION",
      status: "ACTIVE",
      startAt: new Date("2026-12-01T00:00:00Z"),
      endAt: new Date("2027-01-08T00:00:00Z"),
      enabled: true,
      recurrenceMode: "MIXED",
      everyNMaterials: 3,
      standalonePerWeek: 1,
      maxMentions: null,
      channelIdsJson: '["a","b"]',
      rubricIdsJson: "[]",
      topicIdsJson: "[]",
      forbiddenClaimsJson: '["гарантия результата"]',
      requiredClaimsJson: "[]",
      offerText: null,
      callToAction: null,
      afterEndAction: "STOP_INSERTIONS",
      priority: 1,
      timezone: "Asia/Yekaterinburg",
      createdAt: new Date("2026-10-01T00:00:00Z"),
    });
    expect(domain.channelIds).toEqual(["a", "b"]);
    expect(domain.priority).toBe(1);
    expect(domain.timezone).toBe("Asia/Yekaterinburg");
    expect(domain.createdAt).toEqual(new Date("2026-10-01T00:00:00Z"));
  });

  it("битый JSON не ломает домен: пустые списки", () => {
    const domain = toCampaignDomain({
      id: "x",
      name: "X",
      campaignType: "PROMOTION",
      status: "ACTIVE",
      startAt: new Date(),
      endAt: new Date(),
      enabled: true,
      recurrenceMode: "MANUAL_PLACEMENT",
      everyNMaterials: null,
      standalonePerWeek: null,
      maxMentions: null,
      channelIdsJson: "{oops}",
      rubricIdsJson: "not-json",
      topicIdsJson: "[]",
      forbiddenClaimsJson: "[]",
      requiredClaimsJson: "[]",
      offerText: null,
      callToAction: null,
      afterEndAction: "STOP_INSERTIONS",
    });
    expect(domain.channelIds).toEqual([]);
    expect(domain.rubricIds).toEqual([]);
  });
});
