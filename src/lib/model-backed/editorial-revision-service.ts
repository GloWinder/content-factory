import { prisma } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { excerptFromMarkdown, estimateReadingTime } from "@/lib/markdown";
import { normalizeGenerationMode } from "@/lib/model-backed/generation-config";
import { getWriterProfile, listPromptModifiers } from "@/lib/writer-prompt-modifiers";
import {
  buildEditorialRevision,
  channelTargetCharacters,
  type EditorialRevision,
  type EditorialProvenance,
} from "@/lib/model-backed/editorial-revision";
import type { HumanEditingMode } from "@/lib/content-pipeline";

/**
 * Персистенс редакторского контура MODEL_BACKED.
 *
 * Правила:
 * - исходная ArticleVersion никогда не изменяется;
 * - новая версия создаётся как max(version)+1 по агрегату;
 * - правка детерминированная: model call не выполняется (modelCalls = 0);
 * - применение требует явного подтверждения (confirm).
 */

export type EditorialRevisionPreview = {
  articleId: string;
  projectId: string;
  articleStatus: string;
  generationOrigin: EditorialProvenance["generationOrigin"];
  channel: string;
  /** Откуда взяты канал и ТЗ: прямая связь статьи или проверенный контур MODEL_BACKED. */
  channelResolvedVia: "ARTICLE_CHANNEL" | "FACTORY_RUN" | "NONE";
  briefResolvedVia: "ARTICLE_BRIEF" | "FACTORY_VARIANT_BRIEF" | "NONE";
  language: string;
  sourceVersion: number;
  sourceVersionId: string;
  targetVersion: number;
  versionsCount: number;
  title: string;
  proposedTitle: string;
  applied: boolean;
  willCreateVersion: boolean;
  blockers: string[];
  humanRequiredIssues: string[];
  appliedRules: string[];
  diffSummary: { added: number; removed: number };
  invariant: { ok: boolean; issues: string[] };
  reviewBefore: EditorialRevision["reviewBefore"];
  reviewAfter: EditorialRevision["reviewAfter"];
  humanEditingMode: HumanEditingMode;
  requiresManualConfirmation: true;
  defaultModelCalls: 0;
  provenance: EditorialProvenance;
  /** Не сохраняем весь markdown в неизменяемый артефакт без нужды. */
  sourceMarkdown: string;
  proposedMarkdown: string;
  revision: EditorialRevision;
};

export type ApplyEditorialRevisionResult = {
  ok: boolean;
  reason: string;
  newVersionId: string | null;
  newVersion: number | null;
  preview: EditorialRevisionPreview | null;
};

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

type ConceptSnapshot = {
  angle?: string;
  readerPromise?: string;
  structure?: string[];
  cta?: string;
  targetCharacters?: number | null;
  format?: string;
};

export type EditorialContext = {
  article: NonNullable<Awaited<ReturnType<typeof loadArticle>>>;
};

async function loadArticle(articleId: string) {
  return prisma.article.findUnique({
    where: { id: articleId },
    include: {
      versions: { orderBy: { version: "desc" } },
      brief: true,
      channel: { select: { id: true, name: true } },
      sources: { select: { id: true, title: true, url: true }, orderBy: { createdAt: "asc" } },
      claims: { select: { id: true, text: true, status: true }, orderBy: { createdAt: "asc" } },
      factoryVariant: {
        select: {
          id: true,
          briefId: true,
          conceptSnapshot: true,
          briefSnapshot: true,
          factoryRun: { select: { id: true, generationMode: true, channel: true } },
        },
      },
    },
  });
}

export async function buildEditorialRevisionPreview(
  articleId: string,
  options: { mode?: HumanEditingMode; rationale?: string } = {},
): Promise<EditorialRevisionPreview | null> {
  const article = await loadArticle(articleId);
  if (!article) return null;

  const latest = article.versions[0] ?? null;
  const sourceVersion = latest?.version ?? 0;
  const sourceMarkdown = latest?.markdown ?? article.markdown;
  const concept = parseJson<ConceptSnapshot | null>(article.factoryVariant?.conceptSnapshot ?? null, null);
  const generationOrigin: EditorialProvenance["generationOrigin"] = article.factoryVariant?.factoryRun
    ? normalizeGenerationMode(article.factoryVariant.factoryRun.generationMode)
    : "UNKNOWN";

  // Связь Article → Brief/канал у статьи MODEL_BACKED может отсутствовать (исторические
  // данные): тогда ТЗ и канал берём по проверенному контуру FactoryVariant → FactoryRun,
  // чтобы оси AUDIENCE/BRIEF/CHANNEL проверялись по реальному ТЗ, а не по пустому месту.
  const factoryBriefId = article.factoryVariant?.briefId ?? null;
  const fallbackBrief = !article.brief && factoryBriefId
    ? await prisma.brief.findUnique({ where: { id: factoryBriefId } })
    : null;
  const resolvedBrief = article.brief ?? fallbackBrief;
  const briefResolvedVia: EditorialRevisionPreview["briefResolvedVia"] = article.brief
    ? "ARTICLE_BRIEF"
    : fallbackBrief
      ? "FACTORY_VARIANT_BRIEF"
      : "NONE";

  const channelName = article.channel?.name ?? article.factoryVariant?.factoryRun?.channel ?? null;
  const channelResolvedVia: EditorialRevisionPreview["channelResolvedVia"] = article.channel
    ? "ARTICLE_CHANNEL"
    : article.factoryVariant?.factoryRun?.channel
      ? "FACTORY_RUN"
      : "NONE";

  let modifiers: string[] = [];
  let writerProfileVersion: string | null = null;
  if (article.writerProfileId) {
    const profile = await getWriterProfile(article.writerProfileId);
    if (profile) {
      writerProfileVersion = String(profile.version);
      const list = await listPromptModifiers(profile.id);
      modifiers = list
        .filter((modifier) => modifier.enabled !== false)
        .map((modifier) => `${modifier.category}:${modifier.strength}:${modifier.id}`);
    }
  }

  const revision = buildEditorialRevision({
    markdown: sourceMarkdown,
    title: article.title,
    sourceVersion,
    mode: options.mode,
    language: article.language,
    channel: channelName,
    targetCharacters: concept?.targetCharacters ?? channelTargetCharacters(channelName),
    brief: resolvedBrief
      ? {
          targetAudience: resolvedBrief.targetAudience,
          segment: resolvedBrief.segment,
          uniqueAngle: resolvedBrief.uniqueAngle,
          outline: resolvedBrief.outline,
          keyPoints: resolvedBrief.keyPoints,
          cta: resolvedBrief.cta,
          requiredSources: resolvedBrief.requiredSources,
          forbiddenClaims: resolvedBrief.forbiddenClaims,
        }
      : null,
    concept,
    writerProfileId: article.writerProfileId,
    writerProfileVersion,
    modifiers,
    sources: article.sources.map((source) => source.url || source.title),
    claims: article.claims.map((claim) => claim.text),
    generationOrigin,
    briefResolvedVia,
    channelResolvedVia,
    rationale: options.rationale,
  });

  return {
    articleId: article.id,
    projectId: article.projectId,
    articleStatus: article.status,
    generationOrigin,
    channel: channelName ?? "UNKNOWN",
    channelResolvedVia,
    briefResolvedVia,
    language: article.language,
    sourceVersion,
    sourceVersionId: latest?.id ?? "",
    targetVersion: revision.targetVersion,
    versionsCount: article.versions.length,
    title: article.title,
    proposedTitle: revision.proposedTitle,
    applied: revision.applied,
    willCreateVersion: revision.applied,
    blockers: revision.blockers,
    humanRequiredIssues: revision.humanRequiredIssues,
    appliedRules: revision.appliedRules,
    diffSummary: revision.diffSummary,
    invariant: revision.invariant,
    reviewBefore: revision.reviewBefore,
    reviewAfter: revision.reviewAfter,
    humanEditingMode: revision.mode,
    requiresManualConfirmation: true,
    defaultModelCalls: 0,
    provenance: revision.provenance,
    sourceMarkdown,
    proposedMarkdown: revision.proposedMarkdown,
    revision,
  };
}

/**
 * Применяет редакторскую правку: создаёт новую ArticleVersion (v+1) с
 * provenance/review/diff и обновляет текущий текст статьи. Исходная версия
 * остаётся без изменений.
 */
export async function applyEditorialRevision(
  articleId: string,
  options: { mode?: HumanEditingMode; rationale?: string; confirm: boolean; decidedBy?: string },
): Promise<ApplyEditorialRevisionResult> {
  const preview = await buildEditorialRevisionPreview(articleId, {
    mode: options.mode,
    rationale: options.rationale,
  });
  if (!preview) {
    return { ok: false, reason: "ARTICLE_NOT_FOUND", newVersionId: null, newVersion: null, preview: null };
  }
  if (!options.confirm) {
    return { ok: false, reason: "CONFIRMATION_REQUIRED", newVersionId: null, newVersion: null, preview };
  }
  if (!preview.applied) {
    return { ok: false, reason: "REVISION_NOT_APPLICABLE", newVersionId: null, newVersion: null, preview };
  }

  const created = await prisma.$transaction(async (tx) => {
    const aggregate = await tx.articleVersion.aggregate({
      where: { articleId },
      _max: { version: true },
    });
    const nextVersion = (aggregate._max.version ?? 0) + 1;
    const excerpt = excerptFromMarkdown(preview.proposedMarkdown);
    const readingTime = estimateReadingTime(preview.proposedMarkdown);

    const workflow = parseJson<{ steps?: Array<{ key: string; label: string; ok: boolean; detail: string }> }>(
      (
        await tx.article.findUniqueOrThrow({ where: { id: articleId }, select: { workflowJson: true } })
      ).workflowJson,
      {},
    );
    const steps = (workflow.steps ?? []).map((step) =>
      step.key === "human_checks"
        ? {
            ...step,
            ok: true,
            detail: `Ручная редакторская правка применена (v${nextVersion}), model calls: 0, правил: ${preview.appliedRules.length}.`,
          }
        : step,
    );

    const version = await tx.articleVersion.create({
      data: {
        articleId,
        version: nextVersion,
        title: preview.proposedTitle,
        markdown: preview.proposedMarkdown,
        status: preview.articleStatus,
        changeNote: [
          "MANUAL_EDITORIAL_REVISION: детерминированная правка поверх черновика без model call.",
          `generationOrigin=${preview.generationOrigin}, revisionOrigin=MANUAL, transformation=DETERMINISTIC.`,
          `review: ${preview.reviewBefore.verdict} → ${preview.reviewAfter.verdict}.`,
          `diff: +${preview.diffSummary.added}/-${preview.diffSummary.removed}.`,
          options.rationale ? `Причина: ${options.rationale}` : null,
        ]
          .filter(Boolean)
          .join(" "),
        reviewJson: JSON.stringify(preview.reviewAfter),
        provenanceJson: JSON.stringify(preview.provenance),
        diffJson: JSON.stringify({ summary: preview.diffSummary, lines: preview.revision.diff }),
        createdBy: options.decidedBy ?? "local-user",
      },
    });

    await tx.article.update({
      where: { id: articleId },
      data: {
        markdown: preview.proposedMarkdown,
        excerpt,
        readingTime,
        workflowJson: JSON.stringify({ ...workflow, steps }),
      },
    });

    await recordAudit(tx, {
      projectId: preview.projectId,
      action: "article.editorialRevision.apply",
      entityType: "article",
      entityId: articleId,
      summary: `Редакторская правка применена: v${preview.sourceVersion} → v${nextVersion}, model calls: 0`,
      details: {
        sourceVersion: preview.sourceVersion,
        targetVersion: nextVersion,
        mode: preview.humanEditingMode,
        generationOrigin: preview.generationOrigin,
        revisionOrigin: preview.provenance.revisionOrigin,
        transformation: preview.provenance.transformation,
        modelCalls: 0,
        appliedRules: preview.appliedRules,
        reviewVerdictBefore: preview.reviewBefore.verdict,
        reviewVerdictAfter: preview.reviewAfter.verdict,
        diffSummary: preview.diffSummary,
        humanRequiredIssues: preview.humanRequiredIssues,
        rationale: options.rationale ?? null,
      },
    });

    return version;
  });

  return { ok: true, reason: "APPLIED", newVersionId: created.id, newVersion: created.version, preview };
}
