import { describe, expect, it } from "vitest";
import { getStoredUiMode, UI_MODE_STORAGE_KEY, type UiMode } from "@/lib/ui-mode";

describe("workspace UI mode preference", () => {
  it("defaults to SIMPLE when storage is absent or contains an invalid value", () => {
    expect(getStoredUiMode(null)).toBe("SIMPLE");
    expect(getStoredUiMode("AUTOMATED")).toBe("SIMPLE");
  });

  it("accepts only presentation modes", () => {
    const modes: UiMode[] = ["SIMPLE", "MANAGED", "EXPERT"];
    expect(modes.map((mode) => getStoredUiMode(mode))).toEqual(modes);
    expect(UI_MODE_STORAGE_KEY).toBe("core-content-ui-mode");
  });
});
