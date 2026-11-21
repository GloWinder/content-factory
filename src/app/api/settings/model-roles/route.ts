import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { getRoleOverview } from "@/lib/model-routing-admin";
import { listModelRoutingRules, parseRoutingEvidence } from "@/lib/model-routing";
import {
  TASK_TYPES_BY_ROLE,
} from "@/lib/model-routing-types";
import { normalizeModelEnvironment } from "@/lib/model-routing-service";
import { prisma } from "@/lib/db";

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
  const [roles, rules, overrides] = await Promise.all([
    getRoleOverview(project.id, environment),
    listModelRoutingRules(project.id),
    prisma.modelAgentOverride.findMany({
      where: { projectId: project.id, environment },
      orderBy: { agentId: "asc" },
    }),
  ]);
  return NextResponse.json({
    ok: true,
    projectId: project.id,
    environment,
    roles: roles.map((role) => ({
      ...role,
      tasks: TASK_TYPES_BY_ROLE[role.role],
      evidence: rules
        .filter((rule) => TASK_TYPES_BY_ROLE[role.role].includes(rule.taskType))
        .map((rule) => ({
          taskType: rule.taskType,
          status: rule.status,
          primaryModelName: rule.primaryModelName,
          evidenceUrl: rule.evidenceUrl,
          ...parseRoutingEvidence(rule),
        })),
      agents: overrides
        .filter((override) => override.role === role.role)
        .map((override) => override.agentId),
    })),
  });
}
