import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { normalizeEnvironment } from "@/lib/environments";
import { evaluateResearchReadiness } from "@/lib/research-readiness";
import { evaluateBriefReadiness } from "@/lib/brief-readiness";
import { CoreContentWorkspace, type WorkspaceData } from "@/components/core-content-workspace";

export const dynamic = "force-dynamic";
export const metadata = { title: "Создать статью" };

export default async function WorkspacePage() {
  const project = await getDefaultProject();
  const [niches, topics, researchRuns, titleVariants, briefs, articles] = await Promise.all([
    prisma.niche.findMany({
      where: { projectId: project.id, status: { notIn: ["ARCHIVED", "REJECTED"] } },
      select: { id: true, name: true, description: true, audience: true, source: true, status: true, explanation: true, demandEvidence: true, freshnessEvidence: true, selectedAt: true, testRunId: true },
      orderBy: [{ selectedAt: "desc" }, { updatedAt: "desc" }],
      take: 20,
    }),
    prisma.topic.findMany({
      where: { projectId: project.id, status: { not: "archived" } },
      include: {
        direction: { select: { id: true, name: true, status: true } },
        keywordCluster: { select: { researchRunId: true } },
        pain: { select: { title: true, status: true, evidenceLevel: true, excluded: true, mergedIntoId: true } },
        need: { select: { title: true, status: true } },
        product: { select: { name: true } },
        articles: { select: { id: true }, take: 1 },
      },
      orderBy: [{ priority: "desc" }, { updatedAt: "desc" }],
      take: 30,
    }),
    prisma.researchRun.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true, status: true, approvedAt: true, approvalFingerprint: true },
      orderBy: { updatedAt: "desc" },
      take: 30,
    }),
    prisma.titleVariant.findMany({ where: { projectId: project.id }, orderBy: [{ score: "desc" }, { createdAt: "desc" }], take: 100 }),
    prisma.brief.findMany({ where: { projectId: project.id }, orderBy: { updatedAt: "desc" }, take: 30 }),
    prisma.article.findMany({
      where: { projectId: project.id },
      select: { id: true, topicId: true, title: true, status: true, markdown: true, workflowJson: true, updatedAt: true, testRunId: true },
      orderBy: { updatedAt: "desc" },
      take: 30,
    }),
  ]);

  const research = await Promise.all(researchRuns.map(async (run) => ({
    run,
    readiness: await evaluateResearchReadiness({ projectId: project.id, researchId: run.id }),
  })));
  const researchApprovalCurrent = (run: (typeof research)[number]["run"], inputFingerprint: string) =>
    Boolean(run.approvedAt && run.approvalFingerprint === inputFingerprint);
  const briefReadiness = new Map(briefs.map((brief) => {
    const topic = topics.find((item) => item.id === brief.topicId);
    if (!topic) return [brief.id, false] as const;
    return [brief.id, evaluateBriefReadiness({ direction: topic.direction, topic, pain: topic.pain, need: topic.need, brief }).ok] as const;
  }));
  const articleStates = articles.map((article) => {
    let core: { finalApproval?: unknown; critic?: { verdict?: string }; factCheck?: { stopsPipeline?: boolean; blockingCount?: number } } = {};
    try {
      const parsed = JSON.parse(article.workflowJson ?? "{}") as { coreMvp?: typeof core };
      core = parsed.coreMvp ?? {};
    } catch { /* malformed legacy state is presented conservatively */ }
    const approved = Boolean(core.finalApproval) || article.status === "approved";
    const criticPassed = core.critic?.verdict === "PUBLISH";
    const blockingReason = core.factCheck?.stopsPipeline || (core.factCheck?.blockingCount ?? 0) > 0
      ? "UNSUPPORTED_CLAIM"
      : core.critic?.verdict && core.critic.verdict !== "PUBLISH" ? "CRITIC_BLOCKING_FINDING" : undefined;
    return { ...article, finalApproved: approved, criticPassed, blockingReason };
  });
  const isDemo = normalizeEnvironment(project.environment) === "TEST";

  const data: WorkspaceData = {
    projectName: project.name,
    demo: isDemo,
    niches,
    topics,
    research: research.map(({ run, readiness }) => ({
      id: run.id,
      name: run.name,
      topicId: topics.find((topic) => topic.keywordCluster?.researchRunId === run.id)?.id ?? null,
      status: run.status,
      approvedAt: researchApprovalCurrent(run, readiness.inputFingerprint) ? run.approvedAt : null,
      readiness: { ready: readiness.ready, blockingReasons: readiness.blockingReasons, checks: readiness.checks.map((check) => ({ label: check.label, ok: check.ok })) },
    })),
    titleVariants: titleVariants.map((variant) => ({ id: variant.id, topicId: variant.topicId, title: variant.title, rationale: variant.rationale, status: variant.status, score: variant.score })),
    briefs: briefs.map((brief) => ({ id: brief.id, topicId: brief.topicId, title: brief.title, outline: brief.outline, expectedResult: brief.expectedResult, approvedAt: brief.approvedAt, ready: briefReadiness.get(brief.id) ?? false })),
    articles: articleStates.filter((article): article is typeof article & { topicId: string } => article.topicId !== null),
    snapshot: {
      demo: isDemo,
      niches: niches.map((niche) => ({ id: niche.id, name: niche.name, source: niche.source, hasEvidence: Boolean(niche.demandEvidence) })),
      topics: topics.map((topic) => ({ id: topic.id, title: topic.title, status: topic.status })),
      research: research.map(({ run, readiness }) => ({
        id: run.id,
        topicId: topics.find((topic) => topic.keywordCluster?.researchRunId === run.id)?.id ?? "",
        status: run.status,
        approved: researchApprovalCurrent(run, readiness.inputFingerprint),
        ready: readiness.ready || researchApprovalCurrent(run, readiness.inputFingerprint),
        stale: Boolean(run.approvedAt && !researchApprovalCurrent(run, readiness.inputFingerprint)),
      })),
      titleVariants: titleVariants.map((variant) => ({ id: variant.id, topicId: variant.topicId, title: variant.title, selected: variant.status === "SELECTED" })),
      briefs: briefs.map((brief) => ({ id: brief.id, topicId: brief.topicId, approved: Boolean(brief.approvedAt), ready: briefReadiness.get(brief.id) ?? false })),
      articles: articleStates.map((article) => ({ id: article.id, topicId: article.topicId ?? "", title: article.title, status: article.status, finalApproved: article.finalApproved, criticPassed: article.criticPassed, blockingReason: article.blockingReason })),
    },
  };

  return <CoreContentWorkspace data={data} />;
}
