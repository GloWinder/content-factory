import { afterAll, beforeAll, describe, expect, it } from "vitest";

type PrismaClientType = import("@prisma/client").PrismaClient;
type Service = typeof import("@/lib/content-critic-service");

let prisma: PrismaClientType;
let service: Service;
let projectId: string;
let articleId: string;
let firstVersionId: string;

beforeAll(async () => {
  process.loadEnvFile();
  const { PrismaClient } = await import("@prisma/client");
  prisma = new PrismaClient();
  service = await import("@/lib/content-critic-service");

  const slug = `critic-integration-${Date.now()}`;
  const project = await prisma.project.create({
    data: {
      name: "Critic integration",
      slug,
      defaultLocale: "ru-RU",
      environment: "TEST",
    },
  });
  projectId = project.id;
  const direction = await prisma.direction.create({
    data: {
      projectId,
      name: "Critic integration direction",
      slug: `${slug}-direction`,
      status: "approved",
    },
  });
  const topic = await prisma.topic.create({
    data: {
      projectId,
      directionId: direction.id,
      title: "Critic integration topic",
      slug: `${slug}-topic`,
      status: "approved",
      targetQuery: "operational reporting",
    },
  });
  const brief = await prisma.brief.create({
    data: {
      projectId,
      topicId: topic.id,
      title: topic.title,
      mainQuery: "operational reporting",
      pain: "manual reporting",
      need: "automatic reporting",
      uniqueAngle: "five-step route",
      expertDataKind: "TEST",
      status: "ready",
    },
  });
  const article = await prisma.article.create({
    data: {
      projectId,
      topicId: topic.id,
      briefId: brief.id,
      title: "Critic integration article",
      slug: `${slug}-article`,
      status: "seo-review",
      markdown: `# Critic integration article\n\n${"Важно отметить, что отчётность требует владельца метрики и проверки данных. ".repeat(8)}`,
      seoTitle: "Operational reporting",
      seoDescription: "Practical reporting route.",
    },
  });
  articleId = article.id;
  const version = await prisma.articleVersion.create({
    data: {
      articleId: article.id,
      version: 1,
      title: article.title,
      markdown: article.markdown,
      status: article.status,
      changeNote: "Initial",
    },
  });
  firstVersionId = version.id;
  await prisma.source.create({
    data: {
      projectId,
      articleId: article.id,
      title: "Source",
      url: "https://example.test/source",
      type: "web",
      notes: "Владелец метрики, источник, период и проверка качества данных.",
    },
  });
  const competitor = await prisma.competitor.create({
    data: {
      projectId,
      name: "Competitor",
      url: "https://example.test/competitor",
      description: "Дашборд и KPI.",
    },
  });
  await prisma.source.create({
    data: {
      projectId,
      title: "Competitor page",
      url: "https://example.test/competitor",
      type: "competitor",
      competitorId: competitor.id,
      notes: "Дашборд для руководителя\nKPI и планёрки\nВизуализация данных",
    },
  });
});

afterAll(async () => {
  if (prisma && projectId) {
    await prisma.project.delete({ where: { id: projectId } }).catch(() => null);
  }
  await prisma?.$disconnect();
});

describe("Content Critic integration", () => {
  it("привязывает отчёт к ArticleVersion и не дублирует одинаковый запуск", async () => {
    const first = await service.startCriticReview({
      articleId,
      projectId,
      mode: "full-review",
      createdBy: "vitest",
    });
    const report = await prisma.contentCriticReport.findUniqueOrThrow({
      where: { id: first.reportId },
      include: { sections: true, findings: true },
    });
    expect(report.articleVersionId).toBe(firstVersionId);
    // UX Phase B: добавлена пятая секция research-fit
    expect(report.sections).toHaveLength(5);
    expect(report.findings.length).toBeGreaterThan(0);
    expect(report.findings.every((finding) => Boolean(finding.evidence))).toBe(true);

    const second = await service.startCriticReview({
      articleId,
      projectId,
      mode: "full-review",
      createdBy: "vitest",
    });
    expect(second.existing).toBe(true);
    expect(second.reportId).toBe(first.reportId);
  });

  it("новая версия делает предыдущий отчёт superseded и меняет fingerprint", async () => {
    const before = await service.buildCriticInput(articleId, projectId, "full-review");
    const previous = await prisma.contentCriticReport.findFirstOrThrow({
      where: { articleId, projectId, mode: "full-review" },
      orderBy: { createdAt: "desc" },
    });
    const article = await prisma.article.findUniqueOrThrow({ where: { id: articleId } });
    const nextMarkdown = `${article.markdown}\n\n## Новый раздел\n\nДополнительный текст.`;
    const version = await prisma.articleVersion.create({
      data: {
        articleId,
        version: 2,
        title: article.title,
        markdown: nextMarkdown,
        status: article.status,
        changeNote: "Integration second version",
      },
    });
    await prisma.article.update({
      where: { id: articleId },
      data: { markdown: nextMarkdown },
    });
    const after = await service.buildCriticInput(articleId, projectId, "full-review");
    expect(after?.fingerprint).not.toBe(before?.fingerprint);
    expect(after?.articleVersionId).toBe(version.id);

    const newReport = await service.startCriticReview({
      articleId,
      projectId,
      mode: "full-review",
      createdBy: "vitest",
    });
    expect(newReport.existing).toBe(false);
    expect(newReport.reportId).not.toBe(previous.id);
    const old = await prisma.contentCriticReport.findUniqueOrThrow({ where: { id: previous.id } });
    expect(old.status).toBe("superseded");
    const created = await prisma.contentCriticReport.findUniqueOrThrow({
      where: { id: newReport.reportId },
    });
    expect(created.articleVersionId).toBe(version.id);
  });
});
