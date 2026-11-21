import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";

export async function cleanupTestRunData(projectId: string, testRunId: string) {
  return prisma.$transaction(async (tx) => {
    const where = { testRunId };
    const counts = {
      benchmarkHumanValidations: (await tx.benchmarkHumanValidation.deleteMany({ where })).count,
      benchmarkMatches: (await tx.benchmarkMatch.deleteMany({ where })).count,
      benchmarkCriticFindings: (await tx.benchmarkCriticFinding.deleteMany({ where })).count,
      benchmarkCriticResults: (await tx.benchmarkCriticResult.deleteMany({ where })).count,
      machineKnownDefects: (await tx.machineKnownDefect.deleteMany({ where })).count,
      benchmarkMutations: (await tx.benchmarkMutation.deleteMany({ where })).count,
      goldArticles: (await tx.goldArticle.deleteMany({ where })).count,
      writerHumanEvaluations: (await tx.writerHumanEvaluation.deleteMany({ where })).count,
      writerArenaVariants: (await tx.writerArenaVariant.deleteMany({ where })).count,
      benchmarkTopics: (await tx.benchmarkTopic.deleteMany({ where })).count,
      benchmarkRecommendations: (await tx.benchmarkRecommendation.deleteMany({ where })).count,
      benchmarkRuns: (await tx.benchmarkRun.deleteMany({ where })).count,
      preferenceEffectivenessTests: (await tx.preferenceEffectivenessTest.deleteMany({ where })).count,
      preferenceAnalysisRuns: (await tx.preferenceAnalysisRun.deleteMany({ where })).count,
      preferenceProfiles: (await tx.preferenceProfile.deleteMany({ where })).count,
      preferenceHypotheses: (await tx.preferenceHypothesis.deleteMany({ where })).count,
      humanPreferenceEvents: (await tx.humanPreferenceEvent.deleteMany({ where })).count,
      tokenOptimizationExperiments: (await tx.tokenOptimizationExperiment.deleteMany({ where })).count,
      tokenOptimizationRecommendations: (await tx.tokenOptimizationRecommendation.deleteMany({ where })).count,
      tokenEfficiencyAnalysisRuns: (await tx.tokenEfficiencyAnalysisRun.deleteMany({ where })).count,
      tokenBudgets: (await tx.tokenBudget.deleteMany({ where })).count,
      contextPackages: (await tx.contextPackage.deleteMany({ where })).count,
      contextManifests: (await tx.contextManifest.deleteMany({ where })).count,
      modelCallTraces: (await tx.modelCallTrace.deleteMany({ where })).count,
      modelUsageEvents: (await tx.modelUsageEvent.deleteMany({ where })).count,
      modelDiagnosticRuns: (await tx.modelDiagnosticRun.deleteMany({ where })).count,
      modelRoutingHistory: (await tx.modelRoutingHistory.deleteMany({ where })).count,
      modelAgentOverrides: (await tx.modelAgentOverride.deleteMany({ where })).count,
      modelRoleConfigurations: (await tx.modelRoleConfiguration.deleteMany({ where })).count,
      modelConfigurations: (await tx.modelConfiguration.deleteMany({ where })).count,
      criticReports: (await tx.contentCriticReport.deleteMany({ where })).count,
      humanFindingEvaluations: (await tx.humanFindingEvaluation.deleteMany({ where })).count,
      humanArticleEvaluations: (await tx.humanArticleEvaluation.deleteMany({ where })).count,
      calibrationRecommendations: (await tx.calibrationRecommendation.deleteMany({ where })).count,
      calibrationArticles: (await tx.calibrationArticle.deleteMany({ where })).count,
      calibrationTopics: (await tx.calibrationTopic.deleteMany({ where })).count,
      calibrationRuns: (await tx.calibrationRun.deleteMany({ where })).count,
      channelContentVariants: (await tx.channelContentVariant.deleteMany({ where })).count,
      imageRightsManifests: (await tx.imageRightsManifest.deleteMany({ where })).count,
      projectPublicationPolicies: (await tx.projectPublicationPolicy.deleteMany({ where })).count,
      publications: (await tx.publication.deleteMany({ where })).count,
      images: (await tx.imageAsset.deleteMany({ where })).count,
      articles: (await tx.article.deleteMany({ where })).count,
      sources: (await tx.source.deleteMany({ where })).count,
      claims: (await tx.claim.deleteMany({ where })).count,
      briefs: (await tx.brief.deleteMany({ where })).count,
      topics: (await tx.topic.deleteMany({ where })).count,
      jobs: (await tx.job.deleteMany({ where })).count,
      wordstatRuns: (await tx.wordstatRun.deleteMany({ where })).count,
      researchRuns: (await tx.researchRun.deleteMany({ where })).count,
      comprehensiveResearches: (await tx.comprehensiveResearch.deleteMany({ where })).count,
      directions: (await tx.direction.deleteMany({ where })).count,
      competitors: (await tx.competitor.deleteMany({ where })).count,
    };
    await tx.testRun.update({
      where: { id: testRunId },
      data: { status: "cleaned", cleanedAt: new Date(), summaryJson: JSON.stringify(counts) },
    });
    const project = await tx.project.findUnique({ where: { id: projectId }, select: { activeTestRunId: true } });
    if (project?.activeTestRunId === testRunId) {
      await tx.project.update({ where: { id: projectId }, data: { activeTestRunId: null } });
    }
    await recordAudit(tx, {
      projectId,
      action: "test_run.cleanup",
      entityType: "testRun",
      entityId: testRunId,
      summary: `Очищен тестовый прогон ${testRunId}`,
      details: counts,
    });
    return counts;
  });
}
