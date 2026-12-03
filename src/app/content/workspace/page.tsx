import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProjectOrNull } from "@/lib/project";
import { normalizeEnvironment } from "@/lib/environments";
import { evaluateResearchReadiness } from "@/lib/research-readiness";
import { evaluateBriefReadiness } from "@/lib/brief-readiness";
import { CoreContentWorkspace, type WorkspaceData } from "@/components/core-content-workspace";
import { listProjects } from "@/lib/project";
import type { TopicOpportunity } from "@/lib/smart-content-factory";
import type { ArticleConcept } from "@/lib/smart-content-factory";
import { readModelBackedReadiness } from "@/lib/model-backed/generation-service";
import { EmptyState, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Создать статью" };

export default async function WorkspacePage() {
  const project = await getDefaultProjectOrNull();
  if (!project) {
    // Пустая БД: понятный первый шаг вместо ошибки «Проект не найден».
    return (
      <div className="animate-fade-up">
        <PageHeader
          eyebrow="Создать статью"
          title="Контентная фабрика"
          description="Проект — основа всей работы: аудитория, каналы, исследование и выпуск материалов."
        />
        <EmptyState
          title="Проектов пока нет"
          description="Создайте первый проект, чтобы настроить аудиторию, каналы и выпуск материалов."
          action={
            <Link href="/projects" className="btn btn-primary">
              Создать проект
            </Link>
          }
        />
      </div>
    );
  }
  const [projects, niches, topics, researchRuns, titleVariants, briefs, articles, factoryRuns] = await Promise.all([
    listProjects(),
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
    prisma.factoryRun.findMany({
      where: { projectId: project.id },
      include: {
        variants: {
          include: {
            topic: {
              select: {
                id: true,
                title: true,
                brief: { select: { id: true, status: true, approvedAt: true } },
                articles: { select: { id: true, markdown: true, title: true, slug: true }, take: 1 },
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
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
    projectId: project.id,
    projects: projects.map((item) => ({ id: item.id, name: item.name })),
    demo: isDemo,
    modelBacked: await (async () => {
      const readiness = await readModelBackedReadiness({
        projectId: project.id,
        environment: normalizeEnvironment(project.environment),
        taskType: "FACTORY_ARTICLE",
        variables: { topic: "smoke-test", audience: "аудитория проекта" },
      });
      return {
        decision: readiness.status,
        blockers: readiness.blockers,
        notes: readiness.notes,
        writerModelName: readiness.writerModelName,
        writerProviderModelId: readiness.writerProviderModelId,
        reviewerModelName: readiness.reviewerModelName,
        reviewerRequired: readiness.reviewerRequired,
        routingSource: readiness.routingSource,
        waitingFor: readiness.waitingFor,
        estimatedInputTokens: readiness.estimatedInputTokens,
        maxOutputTokens: readiness.requestedOutputTokens,
        requestedOutputTokens: readiness.requestedOutputTokens,
        maxProviderCalls: readiness.maxProviderCalls,
        maxRetries: readiness.maxRetries,
        concurrency: readiness.concurrency,
        timeoutSeconds: readiness.timeoutSeconds,
        budgetConfigured: readiness.evaluation.budgets.some((budget) => budget.action === "BLOCK"),
        budgetStatus: readiness.evaluation.status,
        remainingAllowance: readiness.evaluation.budgets.map((budget) => ({
          limitType: budget.limitType ?? null,
          limit: budget.limit,
          projected: budget.projected ?? null,
          status: budget.status,
        })),
        pricingStatus: "UNKNOWN",
        credentialConfigured: Boolean(readiness.writerProviderModelId),
      };
    })(),
    factoryRuns: factoryRuns.map((run) => ({
      id: run.id,
      channel: run.channel,
      primaryGoal: run.primaryGoal,
      generationMode: run.generationMode,
      targetAudienceOverride: run.targetAudienceOverride,
      additionalInstructions: run.additionalInstructions,
      opportunities: JSON.parse(run.topicOpportunitiesJson) as TopicOpportunity[],
      concepts: JSON.parse(run.conceptsJson) as ArticleConcept[],
      selectedConceptIds: JSON.parse(run.selectedConceptIdsJson) as string[],
      selectedTopicId: run.selectedTopicId,
      researchId: run.researchId,
      status: run.status,
      variants: run.variants.map((variant) => ({
        id: variant.id,
        topicId: variant.topic.id,
        topicTitle: variant.topic.title,
        status: variant.status,
        briefId: variant.topic.brief?.id ?? null,
        briefApprovedAt: variant.topic.brief?.approvedAt ?? null,
        articleId: variant.topic.articles[0]?.id ?? null,
        articleMarkdown: variant.topic.articles[0]?.markdown ?? "",
        actualCharacters: variant.topic.articles[0]?.markdown.length ?? 0,
        concept: JSON.parse(variant.conceptSnapshot) as ArticleConcept,
        titleSnapshot: variant.titleSnapshot ? JSON.parse(variant.titleSnapshot) as { id: string; text: string; titleType: string; honesty: string } : null,
        review: variant.reviewJson ? JSON.parse(variant.reviewJson) as { blocking?: boolean; checks?: Array<{ key: string; status: string; detail: string }>; length?: { status: string; targetCharacters: number | null; actualCharacters: number } } : null,
        cost: JSON.parse(variant.costJson) as { status: string; estimatedCost: number | null },
        modelGeneration: JSON.parse(variant.modelGenerationJson || "{}") as {
          stage?: string;
          status?: string;
          promptId?: string;
          promptVersion?: string;
          requestedModel?: string | null;
          actualModel?: string | null;
          costStatus?: string;
          usage?: Record<string, number | null>;
          error?: string | null;
        },
        isPrimary: variant.isPrimary,
        rejected: variant.rejected,
        rejectionReason: variant.rejectionReason,
      })),
      titles: (JSON.parse(run.titlesJson) as Array<{ topicId: string; titles: Array<{ id: string; text: string; titleType: string; honesty: string; evidenceSupport: string; clickbaitRisk: string; unsupportedPromiseRisk: string; explanation: string; appeal: string }> }>)[0]?.titles ?? [],
      selectedTitle: run.selectedTitleJson ? JSON.parse(run.selectedTitleJson) as { id: string; text: string; titleType: string } : null,
      selectedOpportunity: run.selectedOpportunityJson ? JSON.parse(run.selectedOpportunityJson) as { topicId: string; title: string; provenance: string; demandStatus: string; audience: string; pain: string; need: string } : null,
      comparison: JSON.parse(run.comparisonJson) as Array<{ id: string; title: string; recommendation: string; strengths: string[] }>,
      cost: JSON.parse(run.costJson) as { status: string; estimatedCalls: number; estimatedCost: number | null; actualCostStatus: string },
      competitorMap: JSON.parse(run.competitorMapJson) as { observations?: Array<{ title: string; url?: string | null; headings?: string[]; visibleViews?: number | null; provenance?: string }>; inferences?: Array<{ probableFactors: string[]; probableAudience?: string; probablePain?: string; probableNeed?: string; strengths?: string[]; weaknesses?: string[]; unansweredQuestions?: string[] }>; opportunities?: string[]; contentGaps?: string[]; improvementOpportunities?: string[]; originalityRisks?: string[]; limitations?: string[] },
      createdAt: run.createdAt,
    })),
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
