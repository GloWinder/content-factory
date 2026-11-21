import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { normalizeModelEnvironment } from "@/lib/model-routing-service";
import {
  PREFERENCE_CONTEXT_CONSTRAINTS,
  PREFERENCE_DEFAULT_SETTINGS,
} from "@/lib/preference-types";
import { getPreferenceSettings, parseJson } from "@/lib/preference-service";

type ProfileRule = {
  feature?: string;
  preferredValue?: string | null;
  avoidedValue?: string | null;
  rule?: string;
  taskType?: string | null;
  articleType?: string | null;
  audience?: string | null;
  intent?: string | null;
  scope?: string | null;
  confidence?: number | null;
};

type ProfileExample = {
  eventId?: string;
  snapshotId?: string;
  articleId?: string;
  articleVersionId?: string;
  title?: string | null;
  reason?: string | null;
  taskType?: string | null;
  articleType?: string | null;
};

export type PreferenceContext = {
  environment: string;
  agentId: string | null;
  taskType: string | null;
  articleType: string | null;
  audience: string | null;
  intent: string | null;
  profileId: string | null;
  profileIds: string[];
  profileVersion: number | null;
  profileStatus: string | null;
  contextText: string;
  contextHash: string;
  rulesUsed: Array<{ rule: string; feature: string | null; preferredValue: string | null }>;
  positiveExamples: ProfileExample[];
  counterExamples: ProfileExample[];
  constraints: string[];
  truncated: boolean;
  insufficientData: boolean;
  maxChars: number;
};

function matches(
  rule: ProfileRule,
  input: {
    taskType: string | null;
    articleType: string | null;
    audience: string | null;
    intent: string | null;
    agentId: string | null;
  },
): boolean {
  if (rule.taskType && input.taskType && rule.taskType !== input.taskType) return false;
  if (rule.articleType && input.articleType && rule.articleType !== input.articleType) return false;
  if (rule.audience && input.audience && rule.audience !== input.audience) return false;
  if (rule.intent && input.intent && rule.intent !== input.intent) return false;
  return true;
}

function exampleMatches(
  example: ProfileExample,
  input: { taskType: string | null; articleType: string | null },
): boolean {
  if (example.taskType && input.taskType && example.taskType !== input.taskType) return false;
  if (example.articleType && input.articleType && example.articleType !== input.articleType) return false;
  return true;
}

function ruleText(rule: ProfileRule): string {
  if (rule.rule) return rule.rule;
  if (rule.feature && rule.preferredValue) {
    return `${rule.feature}: предпочитать ${rule.preferredValue}${rule.avoidedValue ? `; избегать ${rule.avoidedValue}` : ""}`;
  }
  return "";
}

function truncateToLimit(lines: string[], maxChars: number): { text: string; truncated: boolean } {
  const output: string[] = [];
  let length = 0;
  let truncated = false;
  for (const line of lines) {
    if (length + line.length + 1 > maxChars) {
      truncated = true;
      break;
    }
    output.push(line);
    length += line.length + 1;
  }
  return { text: output.join("\n"), truncated };
}

export async function buildPreferenceContext(input: {
  projectId: string;
  environment: string;
  agentId?: string | null;
  taskType?: string | null;
  articleType?: string | null;
  audience?: string | null;
  intent?: string | null;
  maxChars?: number;
}): Promise<PreferenceContext> {
  const environment = normalizeModelEnvironment(input.environment);
  const settings = await getPreferenceSettings(input.projectId);
  const maxChars = Math.max(400, Math.min(12_000, input.maxChars ?? settings.contextMaxChars ?? PREFERENCE_DEFAULT_SETTINGS.contextMaxChars));
  const approvedStatus = `APPROVED_${environment}`;
  const profiles = await prisma.preferenceProfile.findMany({
    where: { projectId: input.projectId, environment, status: approvedStatus },
    orderBy: { version: "desc" },
  });
  const rules: Array<{ rule: ProfileRule; profileId: string; version: number }> = [];
  const positiveExamples: Array<ProfileExample & { profileId: string }> = [];
  const counterExamples: Array<ProfileExample & { profileId: string }> = [];
  for (const profile of profiles) {
    const parsedRules = parseJson<ProfileRule[]>(profile.profile, []);
    for (const rule of parsedRules) {
      const scopedRule: ProfileRule = {
        ...rule,
        taskType: rule.taskType ?? profile.taskType,
        articleType: rule.articleType ?? profile.articleType,
        audience: rule.audience ?? profile.audience,
        intent: rule.intent ?? profile.intent,
      };
      if (matches(scopedRule, {
        taskType: input.taskType ?? null,
        articleType: input.articleType ?? null,
        audience: input.audience ?? null,
        intent: input.intent ?? null,
        agentId: input.agentId ?? null,
      })) {
        rules.push({ rule: scopedRule, profileId: profile.id, version: profile.version });
      }
    }
    for (const example of parseJson<ProfileExample[]>(profile.examples, [])) {
      const scopedExample: ProfileExample = {
        ...example,
        taskType: example.taskType ?? profile.taskType,
        articleType: example.articleType ?? profile.articleType,
      };
      if (exampleMatches(scopedExample, { taskType: input.taskType ?? null, articleType: input.articleType ?? null })) {
        positiveExamples.push({ ...scopedExample, profileId: profile.id });
      }
    }
    for (const example of parseJson<ProfileExample[]>(profile.counterExamples, [])) {
      const scopedExample: ProfileExample = {
        ...example,
        taskType: example.taskType ?? profile.taskType,
        articleType: example.articleType ?? profile.articleType,
      };
      if (exampleMatches(scopedExample, { taskType: input.taskType ?? null, articleType: input.articleType ?? null })) {
        counterExamples.push({ ...scopedExample, profileId: profile.id });
      }
    }
  }
  const dedupedRules = [...new Map(rules.map((item) => [ruleText(item.rule), item])).values()]
    .filter((item) => Boolean(ruleText(item.rule)))
    .slice(0, 12);
  const uniquePositive = [...new Map(positiveExamples.map((item) => [item.eventId ?? item.articleId ?? item.title, item])).values()].slice(0, 3);
  const uniqueCounter = [...new Map(counterExamples.map((item) => [item.eventId ?? item.articleId ?? item.title, item])).values()].slice(0, 3);
  const currentProfile = profiles[0] ?? null;
  const lines: string[] = [];
  lines.push("PROJECT PREFERENCES");
  lines.push(`Task: ${input.taskType ?? "—"}`);
  if (input.articleType) lines.push(`Article type: ${input.articleType}`);
  if (input.agentId) lines.push(`Agent: ${input.agentId}`);
  if (currentProfile) {
    lines.push(`Profile: v${currentProfile.version} (${currentProfile.status})`);
  } else {
    lines.push("Profile: INSUFFICIENT_DATA");
  }
  if (dedupedRules.length) {
    lines.push("");
    lines.push("Use:");
    for (const item of dedupedRules) lines.push(`- ${ruleText(item.rule)}`);
  }
  if (uniquePositive.length) {
    lines.push("");
    lines.push("Preferred examples:");
    for (const item of uniquePositive) {
      lines.push(`- ${item.title ?? item.articleId ?? item.eventId ?? "example"}${item.reason ? `: ${item.reason}` : ""}`);
    }
  }
  if (uniqueCounter.length) {
    lines.push("");
    lines.push("Counterexamples:");
    for (const item of uniqueCounter) {
      lines.push(`- ${item.title ?? item.articleId ?? item.eventId ?? "example"}${item.reason ? `: ${item.reason}` : ""}`);
    }
  }
  lines.push("");
  lines.push("Constraints:");
  for (const constraint of PREFERENCE_CONTEXT_CONSTRAINTS) lines.push(`- ${constraint}`);
  const truncated = truncateToLimit(lines, maxChars);
  const contextText = truncated.text;
  const contextHash = createHash("sha256").update(contextText).digest("hex");
  return {
    environment,
    agentId: input.agentId ?? null,
    taskType: input.taskType ?? null,
    articleType: input.articleType ?? null,
    audience: input.audience ?? null,
    intent: input.intent ?? null,
    profileId: currentProfile?.id ?? null,
    profileIds: [...new Set(dedupedRules.map((item) => item.profileId))],
    profileVersion: currentProfile?.version ?? null,
    profileStatus: currentProfile?.status ?? null,
    contextText,
    contextHash,
    rulesUsed: dedupedRules.map((item) => ({
      rule: ruleText(item.rule),
      feature: item.rule.feature ?? null,
      preferredValue: item.rule.preferredValue ?? null,
    })),
    positiveExamples: uniquePositive.map(({ profileId: _profileId, ...item }) => item),
    counterExamples: uniqueCounter.map(({ profileId: _profileId, ...item }) => item),
    constraints: [...PREFERENCE_CONTEXT_CONSTRAINTS],
    truncated: truncated.truncated,
    insufficientData: !currentProfile,
    maxChars,
  };
}

export async function preferenceContextForJob(input: {
  projectId: string;
  environment: string;
  agentId?: string | null;
  taskType?: string | null;
  articleType?: string | null;
  audience?: string | null;
  intent?: string | null;
  maxChars?: number;
}) {
  const context = await buildPreferenceContext(input);
  return {
    preferenceProfileVersion: context.profileVersion,
    preferenceContextHash: context.contextHash,
    preferenceContextJson: JSON.stringify(context),
    context,
  };
}
