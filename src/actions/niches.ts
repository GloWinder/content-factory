"use server";

import { revalidatePath } from "next/cache";
import { recordAudit, recordStatusChange } from "@/lib/audit";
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
import { uniqueNicheSlug } from "@/lib/slugs";
import {
  discoverNicheCandidates,
  findSemanticDuplicate,
  normalizeSeedKeywords,
  type NicheCandidate,
} from "@/lib/niche-discovery";
import { canTransitionNiche, NICHE_STATUS_LABELS } from "@/lib/niche-status";
import {
  nicheCreateManualSchema,
  nicheFindByKeywordsSchema,
  nicheMergeSchema,
  nicheSelectSchema,
  nicheTransitionSchema,
  nicheUpdateSchema,
} from "@/lib/validation";

function revalidateNiches() {
  revalidatePath("/content/workspace");
  revalidatePath("/directions");
  revalidatePath("/");
}

type CandidateFields = {
  name: string;
  slug: string;
  description: string | null;
  audience: string | null;
  region: string | null;
  language: string;
  productId: string | null;
  contentGoal: string | null;
  seedKeywords: string | null;
  source: string;
  demandEvidence: string | null;
  freshnessEvidence: string | null;
  score: number | null;
  explanation: string | null;
};

async function candidateFields(
  projectId: string,
  candidate: NicheCandidate,
): Promise<CandidateFields> {
  return {
    name: candidate.name,
    slug: await uniqueNicheSlug(projectId, candidate.name),
    description: candidate.description ?? null,
    audience: candidate.audience ?? null,
    region: candidate.region ?? null,
    language: candidate.language,
    productId: candidate.productId ?? null,
    contentGoal: candidate.contentGoal ?? null,
    seedKeywords: candidate.seedKeywords ?? null,
    source: candidate.source,
    demandEvidence: candidate.demandEvidence ?? null,
    freshnessEvidence: candidate.freshnessEvidence ?? null,
    score: candidate.score ?? null,
    explanation: candidate.explanation ?? null,
  };
}

export async function createNicheManualAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("niche.createManual", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(nicheCreateManualSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    if (parsed.data.productId) {
      const product = await prisma.product.findFirst({
        where: { id: parsed.data.productId, projectId: project.id },
        select: { id: true },
      });
      if (!product) return actionFail("Продукт не найден.");
    }

    const duplicate = await findSemanticDuplicate(project.id, parsed.data.name);
    if (duplicate) {
      return actionFail(
        duplicate.kind === "exact"
          ? `Ниша «${duplicate.niche.name}» уже существует.`
          : `Похожая ниша «${duplicate.niche.name}» уже есть — проверьте возможный дубль.`,
      );
    }

    const slug = await uniqueNicheSlug(project.id, parsed.data.name);
    const niche = await prisma.$transaction(async (tx) => {
      const created = await tx.niche.create({
        data: {
          projectId: project.id,
          name: parsed.data.name,
          slug,
          description: parsed.data.description ?? null,
          audience: parsed.data.audience ?? null,
          region: parsed.data.region ?? null,
          language: parsed.data.language,
          productId: parsed.data.productId ?? null,
          contentGoal: parsed.data.contentGoal ?? null,
          seedKeywords: parsed.data.seedKeywords ?? null,
          constraints: parsed.data.constraints ?? null,
          comment: parsed.data.comment ?? null,
          status: "DISCOVERED",
          source: "USER_CREATED",
          explanation: "Создано вручную. Спрос не оценивался автоматически — он не приравнивается к популярности.",
          testRunId: project.activeTestRunId ?? null,
        },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "niche",
        entityId: created.id,
        toStatus: created.status,
        note: "Создана вручную",
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "niche.createManual",
        entityType: "niche",
        entityId: created.id,
        summary: `Создана ниша вручную: «${created.name}» (источник: USER_CREATED)`,
      });
      return created;
    });

    revalidateNiches();
    return actionOk(`Ниша «${niche.name}» создана. Спрос не оценивался автоматически.`);
  });
}

export async function updateNicheAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("niche.update", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(nicheUpdateSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const niche = await prisma.niche.findFirst({
      where: { id: parsed.data.nicheId, projectId: project.id },
    });
    if (!niche) return actionFail("Ниша не найдена.");
    if (niche.status === "ARCHIVED") return actionFail("Архивную нишу нельзя редактировать.");

    if (parsed.data.productId) {
      const product = await prisma.product.findFirst({
        where: { id: parsed.data.productId, projectId: project.id },
        select: { id: true },
      });
      if (!product) return actionFail("Продукт не найден.");
    }

    await prisma.$transaction(async (tx) => {
      await tx.niche.update({
        where: { id: niche.id },
        data: {
          name: parsed.data.name,
          description: parsed.data.description ?? null,
          audience: parsed.data.audience ?? null,
          region: parsed.data.region ?? null,
          language: parsed.data.language,
          productId: parsed.data.productId ?? null,
          contentGoal: parsed.data.contentGoal ?? null,
          seedKeywords: parsed.data.seedKeywords ?? null,
          constraints: parsed.data.constraints ?? null,
          comment: parsed.data.comment ?? null,
        },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "niche.update",
        entityType: "niche",
        entityId: niche.id,
        summary: `Обновлена ниша «${parsed.data.name}»`,
      });
    });

    revalidateNiches();
    return actionOk("Ниша обновлена.");
  });
}

export async function selectNicheAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("niche.select", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(nicheSelectSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const niche = await prisma.niche.findFirst({
      where: { id: parsed.data.nicheId, projectId: project.id },
    });
    if (!niche) return actionFail("Ниша не найдена.");
    if (niche.status === "ARCHIVED") return actionFail("Архивную нишу нельзя выбрать.");

    await prisma.$transaction(async (tx) => {
      await tx.niche.update({
        where: { id: niche.id },
        data: { selectedAt: new Date() },
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "niche.select",
        entityType: "niche",
        entityId: niche.id,
        summary: `Выбрана ниша «${niche.name}»`,
      });
    });

    revalidateNiches();
    return actionOk(`Ниша «${niche.name}» выбрана как активная.`);
  });
}

export async function transitionNicheAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("niche.transition", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(nicheTransitionSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const niche = await prisma.niche.findFirst({
      where: { id: parsed.data.nicheId, projectId: project.id },
    });
    if (!niche) return actionFail("Ниша не найдена.");
    if (!canTransitionNiche(niche.status, parsed.data.toStatus)) {
      return actionFail(
        `Переход «${NICHE_STATUS_LABELS[niche.status] ?? niche.status} → ${NICHE_STATUS_LABELS[parsed.data.toStatus] ?? parsed.data.toStatus}» не разрешён.`,
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.niche.update({
        where: { id: niche.id },
        data: {
          status: parsed.data.toStatus,
          archivedAt: parsed.data.toStatus === "ARCHIVED" ? new Date() : niche.archivedAt,
        },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "niche",
        entityId: niche.id,
        fromStatus: niche.status,
        toStatus: parsed.data.toStatus,
        note: parsed.data.note ?? null,
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "niche.transition",
        entityType: "niche",
        entityId: niche.id,
        summary: `Ниша «${niche.name}»: ${niche.status} → ${parsed.data.toStatus}`,
        details: { note: parsed.data.note ?? null },
      });
    });

    revalidateNiches();
    return actionOk(
      `Статус ниши изменён на «${NICHE_STATUS_LABELS[parsed.data.toStatus] ?? parsed.data.toStatus}».`,
    );
  });
}

export async function mergeNichesAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("niche.merge", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(nicheMergeSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    if (parsed.data.primaryId === parsed.data.secondaryId) {
      return actionFail("Нельзя объединить нишу саму с собой.");
    }
    const [primary, secondary] = await Promise.all([
      prisma.niche.findFirst({ where: { id: parsed.data.primaryId, projectId: project.id } }),
      prisma.niche.findFirst({ where: { id: parsed.data.secondaryId, projectId: project.id } }),
    ]);
    if (!primary) return actionFail("Основная ниша не найдена.");
    if (!secondary) return actionFail("Ниша для объединения не найдена.");

    await prisma.$transaction(async (tx) => {
      await tx.niche.update({
        where: { id: secondary.id },
        data: { status: "ARCHIVED", mergedIntoId: primary.id, archivedAt: new Date() },
      });
      // Направления вторичной ниши перепривязываем к основной.
      await tx.direction.updateMany({
        where: { nicheId: secondary.id },
        data: { nicheId: primary.id },
      });
      await recordStatusChange(tx, {
        projectId: project.id,
        entityType: "niche",
        entityId: secondary.id,
        fromStatus: secondary.status,
        toStatus: "ARCHIVED",
        note: `Объединена с «${primary.name}»`,
      });
      await recordAudit(tx, {
        projectId: project.id,
        action: "niche.merge",
        entityType: "niche",
        entityId: primary.id,
        summary: `Ниша «${secondary.name}» объединена с «${primary.name}»`,
        details: { secondaryId: secondary.id, reason: parsed.data.reason ?? null },
      });
    });

    revalidateNiches();
    return actionOk(`Ниша «${secondary.name}» объединена с «${primary.name}».`);
  });
}

function batchId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * «Найти ещё»: батч новых кандидатов из реальных данных проекта.
 * Не перезаписывает существующие ниши; точные дубли пропускает,
 * семантические помечает как POSSIBLE_DUPLICATE.
 */
export async function findMoreNichesAction(
  _prev: ActionState,
  _formData: FormData,
): Promise<ActionState> {
  return runAction("niche.findMore", async () => {
    const project = await getDefaultProject();
    const candidates = await discoverNicheCandidates(project.id);
    if (candidates.length === 0) {
      return actionFail("Не нашлось данных для новых ниш: добавьте кластеры, боли, продукты или конкурентов.");
    }

    const parentBatchId = batchId("batch");
    let created = 0;
    let exactDup = 0;
    let possibleDup = 0;

    await prisma.$transaction(async (tx) => {
      for (const candidate of candidates) {
        const dup = await findSemanticDuplicate(project.id, candidate.name);
        if (dup?.kind === "exact") {
          exactDup += 1;
          continue;
        }
        const fields = await candidateFields(project.id, candidate);
        const slug = fields.slug;
        const isPossibleDup = dup?.kind === "possible";
        if (isPossibleDup) possibleDup += 1;

        await tx.niche.create({
          data: {
            projectId: project.id,
            name: fields.name,
            slug,
            description: fields.description,
            audience: fields.audience,
            region: fields.region,
            language: fields.language,
            productId: fields.productId,
            contentGoal: fields.contentGoal,
            seedKeywords: fields.seedKeywords,
            source: fields.source,
            demandEvidence: fields.demandEvidence,
            freshnessEvidence: fields.freshnessEvidence,
            score: fields.score,
            explanation: fields.explanation,
            status: "DISCOVERED",
            duplicateOfId: isPossibleDup ? dup!.niche.id : null,
            duplicateReason: isPossibleDup ? "Возможный семантический дубль" : null,
            discoveryBatchId: parentBatchId,
            parentDiscoveryBatchId: null,
            generationReason: "MORE_OPTIONS",
            testRunId: project.activeTestRunId ?? null,
          },
        });
        created += 1;
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "niche.findMore",
        entityType: "niche",
        summary: `Батч «Найти ещё»: создано ниш ${created}, точных дублей ${exactDup}, возможных дублей ${possibleDup}`,
        details: { discoveryBatchId: parentBatchId, generationReason: "MORE_OPTIONS" },
      });
    });

    revalidateNiches();
    return actionOk(
      `Найдено ниш: ${created}. Точные дубли пропущены: ${exactDup}. Возможные дубли: ${possibleDup} (проверьте и объедините).`,
    );
  });
}

/**
 * «Найти по ключевым словам»: мультиполя ввода. Для каждого ключевого слова ищем
 * реальное подтверждение в кластерах/запросах проекта (источник WORDSTAT),
 * иначе создаём гипотезу модели (MODEL_HYPOTHESIS, спрос не придумываем).
 */
export async function findNichesByKeywordsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("niche.findByKeywords", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(nicheFindByKeywordsSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;

    const keywords = normalizeSeedKeywords(parsed.data.keywords);
    if (keywords.length === 0) return actionFail("Укажите хотя бы одно ключевое слово.");
    if (keywords.length > 30) return actionFail("За один раз — не более 30 ключевых слов.");

    const lowered = keywords.map((keyword) => keyword.toLowerCase());

    // Реальные подтверждения: кластеры с их ключевыми фразами и частотностью.
    const clusters = await prisma.keywordCluster.findMany({
      where: { projectId: project.id },
      include: {
        keywords: {
          select: { phrase: true, frequency: true },
          orderBy: { frequency: "desc" },
        },
      },
    });

    const parentBatchId = batchId("batch");
    const candidates: NicheCandidate[] = [];

    for (const keyword of keywords) {
      const matched = clusters.find((cluster) =>
        cluster.keywords.some(
          (entry) => entry.phrase.toLowerCase().includes(keyword) || keyword.includes(entry.phrase.toLowerCase()),
        ),
      );
      if (matched) {
        const top = matched.keywords.find((entry) => entry.frequency !== null);
        const hasFrequency = Boolean(top?.frequency);
        candidates.push({
          name: keyword.charAt(0).toUpperCase() + keyword.slice(1),
          description: `Ниша по ключевому слову «${keyword}» с опорой на кластер «${matched.name}».`,
          audience: null,
          region: parsed.data.region ?? "Россия",
          language: parsed.data.language,
          productId: null,
          contentGoal: null,
          seedKeywords: keyword,
          source: hasFrequency ? "WORDSTAT" : "MODEL_HYPOTHESIS",
          demandEvidence: hasFrequency
            ? `Ведущий запрос «${top!.phrase}» — частотность ${top!.frequency}`
            : null,
          freshnessEvidence: null,
          score: null,
          explanation: hasFrequency
            ? "Спрос подтверждён данными Wordstat проекта."
            : "Точного подтверждения спроса нет — ниша помечена как гипотеза модели, а не как популярность.",
        });
      } else {
        candidates.push({
          name: keyword.charAt(0).toUpperCase() + keyword.slice(1),
          description: `Гипотеза ниши по ключевому слову «${keyword}». Подтверждения спроса в данных проекта нет.`,
          audience: null,
          region: parsed.data.region ?? "Россия",
          language: parsed.data.language,
          productId: null,
          contentGoal: null,
          seedKeywords: keyword,
          source: "MODEL_HYPOTHESIS",
          demandEvidence: null,
          freshnessEvidence: null,
          score: null,
          explanation: "Модельная гипотеза: подтверждения спроса в данных проекта нет.",
        });
      }
    }

    let created = 0;
    let exactDup = 0;
    await prisma.$transaction(async (tx) => {
      for (const candidate of candidates) {
        const dup = await findSemanticDuplicate(project.id, candidate.name);
        if (dup?.kind === "exact") {
          exactDup += 1;
          continue;
        }
        const fields = await candidateFields(project.id, candidate);
        await tx.niche.create({
          data: {
            projectId: project.id,
            name: fields.name,
            slug: fields.slug,
            description: fields.description,
            audience: fields.audience,
            region: fields.region,
            language: fields.language,
            productId: fields.productId,
            contentGoal: fields.contentGoal,
            seedKeywords: fields.seedKeywords,
            source: fields.source,
            demandEvidence: fields.demandEvidence,
            freshnessEvidence: fields.freshnessEvidence,
            score: fields.score,
            explanation: fields.explanation,
            status: "DISCOVERED",
            discoveryBatchId: parentBatchId,
            generationReason: "KEYWORDS",
            filters: JSON.stringify({ keywords: lowered, region: parsed.data.region ?? null, language: parsed.data.language }),
            testRunId: project.activeTestRunId ?? null,
          },
        });
        created += 1;
      }
      await recordAudit(tx, {
        projectId: project.id,
        action: "niche.findByKeywords",
        entityType: "niche",
        summary: `Поиск по ключевым словам: создано ниш ${created}, точных дублей ${exactDup}`,
        details: { discoveryBatchId: parentBatchId, keywords: lowered },
      });
    });

    revalidateNiches();
    return actionOk(
      `По ключевым словам создано ниш: ${created}. Точные дубли пропущены: ${exactDup}. Спрос указан только там, где подтверждён данными.`,
    );
  });
}
