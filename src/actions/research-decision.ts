"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { actionFail, actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { recordStatusChange } from "@/lib/audit";
import { buildTopicOpportunities, opportunityInputsFromResearch } from "@/lib/smart-content-factory";
import { buildResearchDecisionSummary, buildTopicRecommendations } from "@/lib/research-decision";
import { uniqueTopicSlug } from "@/lib/slugs";

const selectSchema = z.object({
  researchId: z.string().min(1),
  recommendationId: z.string().min(1),
});

export async function selectResearchRecommendationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("research.recommendation.select", async () => {
    const parsed = parseWith(selectSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const project = await getDefaultProject();
    const research = await prisma.comprehensiveResearch.findFirst({
      where: { id: parsed.data.researchId, projectId: project.id },
      include: { findings: true },
    });
    if (!research) return actionFail("Исследование не найдено.");
    if (research.findings.length === 0) return actionFail("В исследовании нет находок для темы.");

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
    const recommendation = recommendations.find((item) => item.id === parsed.data.recommendationId);
    if (!recommendation) return actionFail("Тема не найдена в рекомендациях этого исследования.");

    let run = research.sourceFactoryRunId
      ? await prisma.factoryRun.findFirst({ where: { id: research.sourceFactoryRunId, projectId: project.id } })
      : null;
    if (!run) {
      const opportunities = buildTopicOpportunities(
        opportunityInputsFromResearch({
          audience: research.targetAudience,
          findings: research.findings,
          channel: (research.channel as "DZEN" | "OWN_WEBSITE") ?? "DZEN",
          primaryGoal: (research.contentGoal as never) ?? "PRACTICAL_SOLUTION",
        }),
        {
          channel: (research.channel as "DZEN" | "OWN_WEBSITE") ?? "DZEN",
          primaryGoal: (research.contentGoal as never) ?? "PRACTICAL_SOLUTION",
        },
      );
      run = await prisma.factoryRun.create({ data: {
        projectId: project.id,
        status: "TOPICS_READY",
        channel: research.channel ?? "DZEN",
        primaryGoal: research.contentGoal ?? "PRACTICAL_SOLUTION",
        region: research.region,
        language: "ru-RU",
        targetAudienceOverride: research.targetAudience,
        topicOpportunitiesJson: JSON.stringify(opportunities),
        competitorMapJson: "{}",
        researchId: research.id,
        testRunId: research.testRunId,
      } });
      await prisma.comprehensiveResearch.update({
        where: { id: research.id },
        data: { sourceFactoryRunId: run.id },
      });
    }

    const existing = await prisma.topic.findFirst({
      where: { projectId: project.id, title: recommendation.title },
      select: { id: true },
    });
    const topic = existing ?? await prisma.topic.create({ data: {
      projectId: project.id,
      title: recommendation.title,
      slug: await uniqueTopicSlug(project.id, recommendation.title),
      status: "approved",
      segment: recommendation.audience,
      angle: recommendation.pain,
      gap: recommendation.gap,
      region: research.region,
      intent: "INFORMATIONAL",
      testRunId: research.testRunId,
    } });

    await prisma.factoryRun.update({ where: { id: run.id }, data: {
      selectedTopicId: topic.id,
      selectedOpportunityJson: JSON.stringify({
        topicId: topic.id,
        title: recommendation.title,
        audience: recommendation.audience,
        pain: recommendation.pain,
        need: recommendation.need,
        evidenceStatus: "FIXTURE",
        provenance: "FIXTURE",
      }),
      status: "TOPIC_SELECTED",
    } });
    await prisma.$transaction(async (tx) => {
      await recordAudit(tx, {
        projectId: project.id,
        action: "research.recommendation.select",
        entityType: "factoryRun",
        entityId: run.id,
        summary: `Выбрана тема из исследования: ${recommendation.title}`,
        details: { researchId: research.id, topicId: topic.id, basisFindingIds: recommendation.basisFindingIds },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "topic",
        entityId: topic.id,
        toStatus: "approved",
        note: "Тема выбрана из рекомендаций исследования",
      });
    });
    revalidatePath("/content/workspace");
    revalidatePath(`/research/comprehensive/${research.id}`);
    return actionOk(`Тема «${recommendation.title}» выбрана. Продолжайте в workspace.`);
  });
}
