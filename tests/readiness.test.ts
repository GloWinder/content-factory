import { describe, expect, it } from "vitest";
import {
  evaluateArticleReadiness,
  evaluateImageProductionReady,
  evaluatePublicationReadiness,
} from "@/lib/readiness";

const longMarkdown = `# Статья\n\n${"Содержательный текст без вымышленных фактов. ".repeat(12)}`;

function articleInput(overrides: Partial<Parameters<typeof evaluateArticleReadiness>[0]> = {}) {
  return {
    environment: "TEST",
    article: {
      status: "approved",
      markdown: longMarkdown,
      seoTitle: "SEO title",
      seoDescription: "SEO description",
      testRunId: null,
    },
    briefReady: true,
    hasBrief: true,
    expertDataKind: "REAL",
    openComments: 0,
    images: [{ status: "approved", productionReady: true, sourceType: "GENERATED" }],
    criticRequired: true,
    critic: {
      reportId: "report_1",
      status: "completed",
      completeness: "COMPLETE",
      overallVerdict: "PUBLISH",
      outdated: false,
      openCritical: 0,
      openHigh: 0,
      acceptedWithoutNote: 0,
      reportVersionId: "ver_1",
    },
    ...overrides,
  };
}

describe("Article readiness", () => {
  it("считает статью готовой при выполнении базовых проверок", () => {
    const readiness = evaluateArticleReadiness(articleInput());
    expect(readiness.ok).toBe(true);
    expect(readiness.productionReady).toBe(true);
    expect(readiness.missing).toEqual([]);
  });

  it("не делает TEST-материал productionReady", () => {
    const readiness = evaluateArticleReadiness(
      articleInput({
        article: {
          status: "approved",
          markdown: longMarkdown,
          seoTitle: "SEO",
          seoDescription: "Description",
          testRunId: "run_1",
        },
        expertDataKind: "TEST",
        images: [{ status: "approved", productionReady: false, sourceType: "TEST_PLACEHOLDER" }],
      }),
    );
    expect(readiness.ok).toBe(true);
    expect(readiness.productionReady).toBe(false);
    expect(readiness.missing).toContain("Экспертные данные REAL");
    expect(readiness.missing).toContain("Материал не из E2E-run");
  });

  it("требует ТЗ, текст, SEO и утверждённое изображение", () => {
    const readiness = evaluateArticleReadiness(
      articleInput({
        hasBrief: false,
        briefReady: false,
        openComments: 2,
        article: {
          status: "draft",
          markdown: "коротко",
          seoTitle: null,
          seoDescription: null,
          testRunId: null,
        },
        images: [],
      }),
    );
    expect(readiness.ok).toBe(false);
    expect(readiness.missing).toEqual(
      expect.arrayContaining([
        "ТЗ готово",
        "Текст достаточного объёма",
        "Открытых комментариев нет",
        "Редактура и SEO пройдены",
        "SEO-метаданные заполнены",
        "Есть утверждённое изображение",
      ]),
    );
  });
});

describe("Publication readiness", () => {
  const articleReadiness = evaluateArticleReadiness(articleInput());

  it("требует draft и preview", () => {
    const readiness = evaluatePublicationReadiness({
      environment: "TEST",
      publication: { status: "draft", externalId: null, previewUrl: null, testRunId: null },
      article: { status: "approved", productionReady: true, testRunId: null },
      articleReadiness,
      cmsConfigured: true,
      publishConfirmationRequired: true,
    });
    expect(readiness.ok).toBe(false);
    expect(readiness.missing).toContain("Draft создан в CMS");
    expect(readiness.missing).toContain("Ссылка предпросмотра сохранена");
  });

  it("разрешает productionReady только без тестовых признаков", () => {
    const readiness = evaluatePublicationReadiness({
      environment: "PRODUCTION",
      publication: {
        status: "draft",
        externalId: "101",
        previewUrl: "https://example.com/?p=101",
        testRunId: "run_1",
      },
      article: { status: "approved", productionReady: false, testRunId: "run_1" },
      articleReadiness,
      cmsConfigured: true,
      publishConfirmationRequired: true,
    });
    expect(readiness.ok).toBe(true);
    expect(readiness.productionReady).toBe(false);
  });
});

describe("Image production readiness", () => {
  it("не допускает test placeholder", () => {
    expect(
      evaluateImageProductionReady({
        status: "approved",
        filePath: "image.png",
        sourceType: "TEST_PLACEHOLDER",
      }),
    ).toBe(false);
  });

  it("требует лицензию для stock и источник для screenshot", () => {
    expect(
      evaluateImageProductionReady({
        status: "approved",
        filePath: "image.png",
        sourceType: "STOCK",
      }),
    ).toBe(false);
    expect(
      evaluateImageProductionReady({
        status: "approved",
        filePath: "image.png",
        sourceType: "SCREENSHOT",
      }),
    ).toBe(false);
    expect(
      evaluateImageProductionReady({
        status: "approved",
        filePath: "image.png",
        sourceType: "STOCK",
        license: "CC0",
      }),
    ).toBe(true);
  });
});
