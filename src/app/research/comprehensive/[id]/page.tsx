import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { getDefaultBlockLimits } from "@/lib/comprehensive-config";
import { buildResearchDecisionSummary, buildTopicRecommendations } from "@/lib/research-decision";
import { resolveResearchDisplayStatus } from "@/lib/research-fixture-worker";
import { ResearchResultsExperience, type ResearchBlockView } from "@/components/research-results-experience";

export const dynamic = "force-dynamic";
export const metadata = { title: "Результаты исследования" };

export default async function ComprehensiveResearchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = await getDefaultProject();
  const research = await prisma.comprehensiveResearch.findFirst({
    where: { id, projectId: project.id },
    include: {
      blocks: { orderBy: { position: "asc" } },
      findings: { orderBy: { createdAt: "asc" } },
      logs: { orderBy: { createdAt: "desc" }, take: 40 },
    },
  });
  if (!research) notFound();

  const summary = buildResearchDecisionSummary({
    productService: research.productService,
    targetAudience: research.targetAudience,
    region: research.region,
    findings: research.findings,
  });
  const recommendations = buildTopicRecommendations(summary, {
    channel: research.channel ?? "DZEN",
    primaryGoal: research.contentGoal ?? "PRACTICAL_SOLUTION",
  });
  const importantFindingIds = Array.from(new Set([
    ...summary.usedFindingIds,
    ...recommendations.flatMap((item) => item.basisFindingIds),
  ]));

  const toView = (finding: typeof research.findings[number]) => ({
    id: finding.id,
    title: finding.title,
    evidenceLevel: finding.evidenceLevel,
    dataOrigin: finding.dataOrigin,
    usefulFor: finding.usefulFor,
    sourceFindingIds: [finding.id],
  });
  const allFindings = research.findings.map(toView);
  const keyPointsByBlock = new Map<string, typeof allFindings>();
  for (const group of [summary.queries, summary.pains, summary.needs, summary.competitorApproaches, summary.gaps]) {
    for (const point of group) {
      const finding = research.findings.find((item) => item.id === point.id);
      if (!finding) continue;
      const list = keyPointsByBlock.get(finding.blockKey) ?? [];
      list.push(toView(finding));
      keyPointsByBlock.set(finding.blockKey, list);
    }
  }

  const blocks: ResearchBlockView[] = research.blocks.map((block) => {
    const blockFindings = allFindings.filter((finding) => {
      const source = research.findings.find((item) => item.id === finding.id);
      return source?.blockKey === block.key;
    });
    return {
      key: block.key,
      title: block.title,
      position: block.position,
      status: block.status,
      count: blockFindings.length,
      needsCheck: blockFindings.filter((item) => item.evidenceLevel === "UNKNOWN").length,
      keyPoints: (keyPointsByBlock.get(block.key) ?? []).slice(0, 3),
      findings: blockFindings,
    };
  });

  const display = resolveResearchDisplayStatus({
    status: research.status,
    workerState: research.workerState,
    lastHeartbeatAt: research.lastHeartbeatAt,
  });
  const run = await prisma.factoryRun.findFirst({
    where: { OR: [{ id: research.sourceFactoryRunId ?? "" }, { researchId: research.id }], projectId: project.id },
    select: { selectedTopicId: true },
  });
  const researchId = research.id;

  const technical = {
    blockLimits: getDefaultBlockLimits(research.depth),
    hasTruncated: research.blocks.some((block) => block.status === "truncated" || block.partial),
    cliState: `node scripts/research-api.mjs state ${researchId}`,
    cliNext: `node scripts/research-api.mjs next ${researchId}`,
    agentPrompt: `Пройди комплексное исследование ${researchId}. Все 7 блоков обязательны. Для каждого вывода укажи FOUND, INFERRED, EXPERT или UNKNOWN и источник. Не объединяй разные находки ради лимита.`,
  };

  return (
    <div>
      <div className="mb-4">
        <Link href="/research" className="text-[11px] text-fog hover:text-lime">← Все исследования</Link>
      </div>
      <ResearchResultsExperience
        researchId={researchId}
        productService={research.productService}
        targetAudience={research.targetAudience}
        region={research.region}
        channel={research.channel}
        contentGoal={research.contentGoal}
        status={research.status}
        displayState={display.state}
        dataOrigin={research.dataOrigin}
        marketCompleteness={research.dataOrigin === "FIXTURE" ? "DEMO_ONLY" : "NOT_EVALUATED"}
        completedBlocks={research.blocks.filter((block) => ["completed", "truncated"].includes(block.status)).length}
        totalBlocks={research.blocks.length}
        findingsCount={research.findings.length}
        maxResults={research.maxResults}
        manualInstruction={research.manualInstruction}
        worker={{
          currentBlockKey: research.currentBlockKey,
          workerStartedAt: research.workerStartedAt?.toISOString() ?? null,
          lastHeartbeatAt: research.lastHeartbeatAt?.toISOString() ?? null,
          lastOperation: research.lastOperation,
          workerError: research.workerError,
        }}
        summary={{
          queries: summary.queries,
          pains: summary.pains,
          needs: summary.needs,
          competitorApproaches: summary.competitorApproaches,
          gaps: summary.gaps,
        }}
        recommendations={recommendations}
        blocks={blocks}
        importantFindingIds={importantFindingIds}
        logs={research.logs.map((log) => ({
          id: log.id,
          level: log.level,
          message: log.message,
          createdAt: log.createdAt.toISOString(),
        }))}
        technical={technical}
        hasSelectedTopic={Boolean(run?.selectedTopicId)}
      />
    </div>
  );
}
