import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import {
  discoverAgents,
  normalizeModelEnvironment,
  resolveEffectiveRouting,
} from "@/lib/model-routing-service";
import { prisma } from "@/lib/db";
import { SUGGESTED_AGENT_ROLE } from "@/lib/model-routing-types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }
  const url = new URL(request.url);
  const environment = normalizeModelEnvironment(url.searchParams.get("environment"));
  const project = await getDefaultProject();
  const [agents, overrides] = await Promise.all([
    discoverAgents(),
    prisma.modelAgentOverride.findMany({
      where: { projectId: project.id, environment },
      orderBy: { agentId: "asc" },
    }),
  ]);
  const overridesByAgent = new Map(overrides.map((override) => [override.agentId, override]));
  const missingAgents = overrides.filter(
    (override) => !agents.some((agent) => agent.agentId === override.agentId),
  );
  const rows = [];
  for (const agent of agents) {
    const override = overridesByAgent.get(agent.agentId) ?? null;
    const routing = await resolveEffectiveRouting({
      projectId: project.id,
      environment,
      agentId: agent.agentId,
    });
    rows.push({
      ...agent,
      status: "ACTIVE",
      suggestedRole: SUGGESTED_AGENT_ROLE[agent.agentId] ?? null,
      role: routing.role,
      override: override
        ? {
            id: override.id,
            role: override.role,
            modelConfigurationId: override.modelConfigurationId,
            reviewerModelConfigurationId: override.reviewerModelConfigurationId,
            enabled: override.enabled,
            version: override.version,
            reason: override.reason,
          }
        : null,
      effectiveModel: routing.effectiveModelName,
      effectiveModelConfigurationId: routing.effectiveModelConfigurationId,
      source: routing.source,
      reviewerModel: routing.reviewerModelName,
      waitingFor: routing.waitingFor,
    });
  }
  for (const override of missingAgents) {
    rows.push({
      agentId: override.agentId,
      displayName: override.agentId,
      description: null,
      mode: null,
      fileExists: false,
      status: "MISSING",
      suggestedRole: SUGGESTED_AGENT_ROLE[override.agentId] ?? null,
      role: override.role,
      override,
      effectiveModel: null,
      effectiveModelConfigurationId: null,
      source: "NONE",
      reviewerModel: null,
      waitingFor: "AGENT_MISSING",
    });
  }
  return NextResponse.json({ ok: true, environment, agents: rows });
}
