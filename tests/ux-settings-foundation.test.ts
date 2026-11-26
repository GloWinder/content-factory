import { describe, expect, it } from "vitest";
import { getUxHelp } from "@/lib/ux-help";
import { searchSettings } from "@/lib/settings-search";
import { statusLabel } from "@/lib/status-labels";

describe("ux settings foundation", () => {
  it("has help for key settings", () => {
    expect(getUxHelp("model.temperature")?.title).toBe("Вариативность ответа");
    expect(getUxHelp("writer.profile")?.docsRoute).toBe("/writer-profile");
  });

  it("searches settings by Russian synonyms", () => {
    expect(searchSettings("стоимость").some((item) => item.key === "budget.limit")).toBe(true);
    expect(searchSettings("промпт").some((item) => item.key === "prompt.registry")).toBe(true);
  });

  it("maps technical statuses to Russian", () => {
    expect(statusLabel("AWAITING_MANUAL_REVIEW")).toBe("Ожидает ручной проверки");
    expect(statusLabel("BLOCKED_BY_BUDGET")).toBe("Заблокировано лимитом");
  });
});
