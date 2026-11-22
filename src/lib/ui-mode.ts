export const UI_MODE_STORAGE_KEY = "core-content-ui-mode";

export const UI_MODES = ["SIMPLE", "MANAGED", "EXPERT"] as const;
export type UiMode = (typeof UI_MODES)[number];

export function getStoredUiMode(value: string | null): UiMode {
  return UI_MODES.includes(value as UiMode) ? (value as UiMode) : "SIMPLE";
}
