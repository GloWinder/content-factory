#!/usr/bin/env node
/**
 * Builds the saved input package for the Topic Discovery Smoke Test.
 * Real project data only; TestRun/calibration/E2E fixtures are excluded.
 */
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

function isFixtureUrl(url: string | null | undefined) {
  if (!url) return false;
  return (
    url.startsWith("fixture://") ||
    url.includes("localhost") ||
    url.includes("127.0.0.1") ||
    url.startsWith("http://example.com")
  );
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function main() {
  process.loadEnvFile(path.join(process.cwd(), ".env"));
  const prisma = new PrismaClient();
  const project = await prisma.project.findFirstOrThrow({
    where: { id: "proj_pulse" },
  });
  const [
    brand,
    audiences,
    products,
    pains,
    needs,
    keywords,
    wordstat,
    competitors,
    gaps,
    sources,
    research,
    topics,
  ] = await Promise.all([
    prisma.brandProfile.findUnique({ where: { projectId: project.id } }),
    prisma.audience.findMany({ where: { projectId: project.id }, orderBy: { name: "asc" } }),
    prisma.product.findMany({ where: { projectId: project.id }, orderBy: { name: "asc" } }),
    prisma.painPoint.findMany({
      where: { projectId: project.id, excluded: false },
      orderBy: [{ priority: "desc" }, { title: "asc" }],
    }),
    prisma.audienceNeed.findMany({
      where: { projectId: project.id },
      orderBy: [{ priority: "desc" }, { title: "asc" }],
    }),
    prisma.keyword.findMany({
      where: { projectId: project.id },
      orderBy: { frequency: "desc" },
      take: 20,
    }),
    prisma.wordstatResult.findMany({
      where: {
        run: { projectId: project.id, testRunId: null },
        isJunk: false,
      },
      orderBy: { frequency: "desc" },
      take: 25,
    }),
    prisma.competitor.findMany({
      where: { projectId: project.id, testRunId: null },
      orderBy: { name: "asc" },
    }),
    prisma.contentGap.findMany({
      where: { projectId: project.id },
      orderBy: [{ priority: "desc" }, { title: "asc" }],
    }),
    prisma.source.findMany({
      where: { projectId: project.id, testRunId: null },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    prisma.comprehensiveResearch.findFirst({
      where: { projectId: project.id, testRunId: null },
      include: { blocks: true, findings: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.topic.findMany({
      where: {
        projectId: project.id,
        testRunId: null,
        NOT: [
          { slug: { startsWith: "e2e-" } },
          { slug: { startsWith: "calibration" } },
          { slug: { startsWith: "bench-" } },
        ],
      },
      orderBy: { updatedAt: "desc" },
      take: 20,
    }),
  ]);
  const realCompetitors = competitors.filter(
    (item) => !isFixtureUrl(item.url) && !item.name.startsWith("SYNTHETIC_FIXTURE"),
  );
  const realSources = sources.filter((item) => !isFixtureUrl(item.url));
  const researchFindings = research?.findings ?? [];
  const serpFindings = researchFindings.filter(
    (item) => item.blockKey === "serp" || item.blockKey === "competitors",
  );

  const packageBody = {
    packageVersion: 1,
    generatedAt: new Date().toISOString(),
    projectId: project.id,
    business: {
      evidenceId: "business:project",
      name: project.name,
      description: project.description,
      siteUrl: project.siteUrl,
      mission: project.mission,
      brand: brand
        ? {
            evidenceId: "business:brand",
            businessDescription: brand.businessDescription,
            productsServices: brand.productsServices,
            targetAudience: brand.targetAudience,
            decisionMakers: brand.decisionMakers,
            geography: brand.geography,
            clientProblems: brand.clientProblems,
            clientNeeds: brand.clientNeeds,
            advantages: brand.advantages,
            expertiseAreas: brand.expertiseAreas,
            knownCompetitors: brand.knownCompetitors,
            desiredTone: brand.desiredTone,
            forbiddenTopics: brand.forbiddenTopics,
          }
        : null,
    },
    audiences: audiences.map((item) => ({
      evidenceId: `audience:${item.id}`,
      name: item.name,
      segment: item.segment,
      description: item.description,
    })),
    products: products.map((item) => ({
      evidenceId: `product:${item.id}`,
      name: item.name,
      description: item.description,
      valueProp: item.valueProp,
      url: item.url,
    })),
    pains: pains.map((item) => ({
      evidenceId: `pain:${item.id}`,
      title: item.title,
      description: item.description,
      segment: item.segment,
      context: item.context,
      cause: item.cause,
      consequences: item.consequences,
      searchIntent: item.searchIntent,
      expertise: item.expertise,
      possibleMaterial: item.possibleMaterial,
      possibleOffer: item.possibleOffer,
      solutionStrengths: item.solutionStrengths,
      solutionWeaknesses: item.solutionWeaknesses,
      evidenceLevel: item.evidenceLevel,
      severity: item.severity,
      priority: item.priority,
      frequency: item.frequency,
    })),
    needs: needs.map((item) => ({
      evidenceId: `need:${item.id}`,
      title: item.title,
      description: item.description,
      priority: item.priority,
      status: item.status,
    })),
    wordstat: wordstat.map((item) => ({
      evidenceId: `wordstat:${item.id}`,
      phrase: item.phrase,
      frequency: item.frequency,
      resultType: item.resultType,
      region: item.region,
      device: item.device,
      source: item.source,
    })),
    keywords: keywords.map((item) => ({
      evidenceId: `keyword:${item.id}`,
      phrase: item.phrase,
      frequency: item.frequency,
      intent: item.intent,
      difficulty: item.difficulty,
      priority: item.priority,
    })),
    serp: {
      evidenceId: "serp:research",
      researchId: research?.id ?? null,
      completeness: research?.researchCompleteness ?? "UNKNOWN",
      blocks: (research?.blocks ?? []).map((block) => ({
        key: block.key,
        title: block.title,
        status: block.status,
        payload: parseJson<Record<string, unknown>>(block.payload, {}),
      })),
      findings: serpFindings.map((finding) => ({
        evidenceId: `serp:${finding.id}`,
        blockKey: finding.blockKey,
        category: finding.category,
        title: finding.title,
        summary: finding.summary,
        sourceUrl: finding.sourceUrl,
        evidenceLevel: finding.evidenceLevel,
        payload: parseJson<Record<string, unknown>>(finding.payload, {}),
      })),
    },
    competitors: realCompetitors.map((item) => ({
      evidenceId: `competitor:${item.id}`,
      name: item.name,
      url: item.url,
      description: item.description,
      strengths: item.strengths,
      weaknesses: item.weaknesses,
    })),
    informationGaps: gaps.map((item) => ({
      evidenceId: `gap:${item.id}`,
      title: item.title,
      description: item.description,
      opportunity: item.opportunity,
      priority: item.priority,
      status: item.status,
    })),
    sources: realSources.map((item) => ({
      evidenceId: `source:${item.id}`,
      title: item.title,
      url: item.url,
      type: item.type,
      publisher: item.publisher,
    })),
    existingTopics: topics
      .filter((item) => !item.title.startsWith("E2E:"))
      .map((item) => ({
        evidenceId: `topic:${item.id}`,
        title: item.title,
        targetQuery: item.targetQuery,
        angle: item.angle,
        intent: item.intent,
        format: item.format,
        gap: item.gap,
        serpSummary: item.serpSummary,
      })),
    missingData: [
      !research ? "SERP/comprehensive research отсутствует" : null,
      realCompetitors.length === 0 ? "competitors отсутствуют" : null,
      wordstat.length === 0 ? "Wordstat отсутствует" : null,
    ].filter(Boolean),
    researchCompleteness: research?.researchCompleteness ?? "UNKNOWN",
  };
  const hash = createHash("sha256")
    .update(JSON.stringify(packageBody))
    .digest("hex");
  const inputPackage = { ...packageBody, packageHash: hash };
  const directory = path.join(process.cwd(), "docs", "topic-discovery");
  await mkdir(directory, { recursive: true });
  const jsonFile = path.join(directory, "input-package.json");
  await writeFile(jsonFile, JSON.stringify(inputPackage, null, 2), "utf8");
  const counts = Object.fromEntries(
    Object.entries(inputPackage)
      .filter(([, value]) => Array.isArray(value))
      .map(([key, value]) => [key, (value as unknown[]).length]),
  );
  console.log(
    JSON.stringify(
      {
        jsonFile,
        packageHash: hash,
        bytes: JSON.stringify(inputPackage).length,
        counts,
        researchCompleteness: inputPackage.researchCompleteness,
        missingData: inputPackage.missingData,
      },
      null,
      2,
    ),
  );
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
