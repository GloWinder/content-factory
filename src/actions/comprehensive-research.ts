"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { recordAudit } from "@/lib/audit";
import {
  actionFail,
  actionOk,
  formToObject,
  parseWith,
  runAction,
  type ActionState,
} from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import {
  BLOCK_CONTINUE_STEP,
  COMPREHENSIVE_BLOCKS,
  continueComprehensiveBlock,
  logComprehensive,
  pauseComprehensive,
  resumeComprehensive,
} from "@/lib/comprehensive-research";
import { comprehensiveResearchCreateSchema } from "@/lib/validation";

export async function createComprehensiveResearchAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let createdId: string | null = null;

  const result = await runAction("comprehensive.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(comprehensiveResearchCreateSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const research = await prisma.$transaction(async (tx) => {
      const blockLimits: Record<string, number> = {
        wordstat: parsed.data.limit_wordstat,
        serp: parsed.data.limit_serp,
        competitors: parsed.data.limit_competitors,
        pains: parsed.data.limit_pains,
        needs: parsed.data.limit_needs,
        solutions: parsed.data.limit_solutions,
        gaps: parsed.data.limit_gaps,
      };

      const created = await tx.comprehensiveResearch.create({
        data: {
          projectId: project.id,
          productService: parsed.data.productService,
          targetAudience: parsed.data.targetAudience,
          region: parsed.data.region,
          seedQueries: parsed.data.seedQueries ?? "",
          competitors: parsed.data.competitors ?? "",
          depth: parsed.data.depth,
          maxResults: parsed.data.maxResults,
          status: "running",
          startedAt: new Date(),
          testRunId: project.activeTestRunId ?? null,
        },
      });

      await tx.comprehensiveBlock.createMany({
        data: COMPREHENSIVE_BLOCKS.map((block) => ({
          researchId: created.id,
          key: block.key,
          title: block.title,
          position: block.position,
          status: "pending",
          maxFindings: blockLimits[block.key] ?? 15,
        })),
      });

      await logComprehensive(tx, created.id, "info", "Комплексное исследование создано", {
        blocks: COMPREHENSIVE_BLOCKS.length,
        depth: parsed.data.depth,
        maxResults: parsed.data.maxResults,
        blockLimits,
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "comprehensive.create",
        entityType: "comprehensiveResearch",
        entityId: created.id,
        summary: `Создано комплексное исследование: ${parsed.data.productService}`,
        details: {
          depth: parsed.data.depth,
          maxResults: parsed.data.maxResults,
          blockLimits,
        },
      });
      return created;
    });

    createdId = research.id;
    revalidatePath("/research");
    return actionOk("Исследование создано. Передайте его агенту.");
  });

  if (result?.ok && createdId) {
    redirect(`/research/comprehensive/${createdId}`);
  }
  return result;
}

export async function pauseComprehensiveAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("comprehensive.pause", async () => {
    const project = await getDefaultProject();
    const researchId = String(formData.get("researchId") ?? "");
    const expectedStatus = String(formData.get("expectedStatus") ?? "");
    await pauseComprehensive(researchId, project.id, expectedStatus || undefined);
    revalidatePath("/research");
    revalidatePath(`/research/comprehensive/${researchId}`);
    return actionOk("Исследование поставлено на паузу.");
  });
}

export async function resumeComprehensiveAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("comprehensive.resume", async () => {
    const project = await getDefaultProject();
    const researchId = String(formData.get("researchId") ?? "");
    const expectedStatus = String(formData.get("expectedStatus") ?? "");
    await resumeComprehensive(researchId, project.id, expectedStatus || undefined);
    revalidatePath("/research");
    revalidatePath(`/research/comprehensive/${researchId}`);
    return actionOk("Исследование продолжено.");
  });
}

export async function continueComprehensiveBlockAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("comprehensive.block.continue", async () => {
    const project = await getDefaultProject();
    const researchId = String(formData.get("researchId") ?? "");
    const blockKey = String(formData.get("blockKey") ?? "");
    if (!blockKey) return actionFail("Не указан блок исследования.");
    await continueComprehensiveBlock(researchId, project.id, blockKey, BLOCK_CONTINUE_STEP);
    revalidatePath("/research");
    revalidatePath(`/research/comprehensive/${researchId}`);
    return actionOk(
      `Блок продолжен. Лимит увеличен на ${BLOCK_CONTINUE_STEP}; уже сохранённые находки не будут созданы повторно.`,
    );
  });
}
