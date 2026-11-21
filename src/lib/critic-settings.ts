import { prisma } from "@/lib/db";

export const CRITIC_RULES_VERSION = "1.0";

export type CriticMetricDirection = "HIGHER_BETTER" | "HIGHER_WORSE";

export type CriticThresholds = {
  higherBetter: { green: number; yellow: number };
  higherWorse: { green: number; yellow: number };
};

export type CriticCompletenessRules = Record<
  string,
  { allowPartial: boolean; allowInsufficient: boolean }
>;

export type CriticSettings = {
  enabled: boolean;
  requiredFullReview: boolean;
  thresholds: CriticThresholds;
  maxCompetitors: number;
  maxInternalArticles: number;
  minEvidence: number;
  blockingSeverity: Record<string, string[]>;
  completenessRules: CriticCompletenessRules;
  competitorFreshnessDays: number;
  autoFixEnabled: boolean;
  riskAcceptanceEnabled: boolean;
  riskAcceptanceRole: string;
  riskAcceptanceNoteRequired: boolean;
  rulesVersion: string;
};

export const DEFAULT_CRITIC_THRESHOLDS: CriticThresholds = {
  higherBetter: { green: 70, yellow: 40 },
  higherWorse: { green: 30, yellow: 60 },
};

export const DEFAULT_CRITIC_SETTINGS: CriticSettings = {
  enabled: true,
  requiredFullReview: false,
  thresholds: DEFAULT_CRITIC_THRESHOLDS,
  maxCompetitors: 5,
  maxInternalArticles: 6,
  minEvidence: 1,
  blockingSeverity: {
    TEST: [],
    STAGING: ["CRITICAL"],
    PRODUCTION: ["CRITICAL", "HIGH"],
  },
  completenessRules: {
    TEST: { allowPartial: true, allowInsufficient: true },
    STAGING: { allowPartial: true, allowInsufficient: false },
    PRODUCTION: { allowPartial: false, allowInsufficient: false },
  },
  competitorFreshnessDays: 90,
  autoFixEnabled: false,
  riskAcceptanceEnabled: true,
  riskAcceptanceRole: "operator",
  riskAcceptanceNoteRequired: true,
  rulesVersion: CRITIC_RULES_VERSION,
};

export const CRITIC_SETTING_KEYS = [
  "critic.enabled",
  "critic.required_full_review",
  "critic.thresholds_json",
  "critic.max_competitors",
  "critic.max_internal_articles",
  "critic.min_evidence",
  "critic.blocking_severity_json",
  "critic.completeness_rules_json",
  "critic.competitor_freshness_days",
  "critic.auto_fix_enabled",
  "critic.risk_acceptance_enabled",
  "critic.risk_acceptance_role",
  "critic.risk_acceptance_note_required",
  "critic.rules_version",
] as const;

function parseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(raw) as T) };
  } catch {
    return fallback;
  }
}

function numberValue(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

function boolValue(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined) return fallback;
  return raw === "true" || raw === "1" || raw === "on";
}

export async function getCriticSettings(projectId: string): Promise<CriticSettings> {
  const rows = await prisma.setting.findMany({
    where: { projectId, key: { in: [...CRITIC_SETTING_KEYS] } },
    select: { key: true, value: true },
  });
  const values = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  const defaults = DEFAULT_CRITIC_SETTINGS;

  return {
    enabled: boolValue(values["critic.enabled"], defaults.enabled),
    requiredFullReview: boolValue(
      values["critic.required_full_review"],
      defaults.requiredFullReview,
    ),
    thresholds: parseJson(values["critic.thresholds_json"], defaults.thresholds),
    maxCompetitors: numberValue(values["critic.max_competitors"], defaults.maxCompetitors),
    maxInternalArticles: numberValue(
      values["critic.max_internal_articles"],
      defaults.maxInternalArticles,
    ),
    minEvidence: numberValue(values["critic.min_evidence"], defaults.minEvidence),
    blockingSeverity: parseJson(
      values["critic.blocking_severity_json"],
      defaults.blockingSeverity,
    ),
    completenessRules: parseJson(
      values["critic.completeness_rules_json"],
      defaults.completenessRules,
    ),
    competitorFreshnessDays: numberValue(
      values["critic.competitor_freshness_days"],
      defaults.competitorFreshnessDays,
    ),
    autoFixEnabled: boolValue(values["critic.auto_fix_enabled"], defaults.autoFixEnabled),
    riskAcceptanceEnabled: boolValue(
      values["critic.risk_acceptance_enabled"],
      defaults.riskAcceptanceEnabled,
    ),
    riskAcceptanceRole: values["critic.risk_acceptance_role"] || defaults.riskAcceptanceRole,
    riskAcceptanceNoteRequired: boolValue(
      values["critic.risk_acceptance_note_required"],
      defaults.riskAcceptanceNoteRequired,
    ),
    rulesVersion: values["critic.rules_version"] || defaults.rulesVersion,
  };
}

export function criticMetricLevel(
  value: number,
  direction: CriticMetricDirection,
  thresholds: CriticThresholds,
): "GREEN" | "YELLOW" | "RED" {
  if (direction === "HIGHER_BETTER") {
    if (value >= thresholds.higherBetter.green) return "GREEN";
    if (value >= thresholds.higherBetter.yellow) return "YELLOW";
    return "RED";
  }
  if (value <= thresholds.higherWorse.green) return "GREEN";
  if (value <= thresholds.higherWorse.yellow) return "YELLOW";
  return "RED";
}
