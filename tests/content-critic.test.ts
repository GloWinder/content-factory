import { describe, expect, it } from "vitest";
import { analyzeArticleForCritic, type CriticInput } from "@/lib/content-critic-analyzer";
import { DEFAULT_CRITIC_SETTINGS } from "@/lib/critic-settings";
import { computeCriticFingerprint } from "@/lib/content-critic";
import { evaluateArticleReadiness } from "@/lib/readiness";
import { applySafeFindingFix } from "@/lib/content-critic-fixes";
import { criticRunSchema, criticSettingsSchema } from "@/lib/validation";

const markdown = `# Как построить отчётность без ручной сборки

**Короткий ответ.** Начните с владельца метрики, источника и проверки качества данных.

## Контекст

Важно отметить, что многие компании собирают отчёты вручную. Стоит отметить, что это задерживает решения. Таким образом, руководитель видит отклонения поздно.

## Практический маршрут

1. Назначьте владельца метрики.
2. Зафиксируйте источник и период.
3. Добавьте проверку качества данных.
4. Сверьте отклонение с причиной.
5. Зафиксируйте действие.

## Ограничения

Подход не работает без доступа к источнику и ответственного за метрику.

## Пример

В проекте отчёт собирали 4 часа, после фиксации владельца — 15 минут.

## Вывод

Итог: главный шаг — владелец метрики и проверка данных.`;

function input(overrides: Partial<CriticInput> = {}): CriticInput {
  return {
    mode: "full-review",
    article: {
      id: "art_1",
      title: "Отчётность без ручной сборки",
      slug: "reporting",
      markdown,
      status: "seo-review",
      seoTitle: "Отчётность без ручной сборки",
      seoDescription: "Практический маршрут автоматизации отчётности.",
      articleVersionId: "ver_1",
      articleVersion: 1,
      testRunId: null,
    },
    brief: {
      id: "brief_1",
      mainQuery: "отчётность без ручной сборки",
      additionalQueries: "автоматизация отчётности",
      searchIntent: "informational",
      expectedResult: "Читатель понимает маршрут.",
      pain: "Отчёты собираются вручную",
      need: "Получать отчёт без ручной сборки",
      competitorSolutions: "Дашборды и KPI",
      competitorWeaknesses: "Мало ограничений",
      informationGap: "Нет качества данных",
      uniqueAngle: "Маршрут из 5 шагов",
      outline: "1. Контекст\n2. Практический маршрут\n3. Ограничения\n4. Пример",
      faq: "1. Сколько времени занимает внедрение?",
      practicalMaterials: "Чек-лист из 5 шагов",
      cta: "Назначьте владельца метрики",
      expertQuestions: "Какой главный шаг?",
      expertDataKind: "REAL",
    },
    expertAnswers: [
      {
        id: "ans_1",
        question: "Какой главный шаг?",
        answer: "Назначить владельца метрики.",
        status: "answered",
        expertName: "Эксперт",
      },
    ],
    sources: [
      {
        id: "src_1",
        title: "Источник",
        url: "https://example.test/source",
        notes: "Владелец метрики, источник, период и проверка качества данных обязательны.",
        type: "web",
      },
    ],
    competitorMaterials: [
      {
        id: "comp_1",
        title: "Конкурент",
        url: "https://example.test/comp",
        notes: "Дашборд для руководителя\nKPI и планёрки\nСбор отчётности вручную\nВизуализация данных",
        type: "competitor",
        competitorId: "competitor_1",
      },
    ],
    otherArticles: [
      {
        id: "art_2",
        title: "Другая статья",
        slug: "other",
        markdown: "# Другая статья\n\nСовсем другой материал про найм и мотивацию.",
        status: "published",
      },
    ],
    settings: DEFAULT_CRITIC_SETTINGS,
    environment: "TEST",
    ...overrides,
  };
}

describe("Content Critic analyzer", () => {
  it("full-review создаёт пять независимых разделов", () => {
    const analysis = analyzeArticleForCritic(input());
    expect(analysis.sections.map((section) => section.sectionType)).toEqual([
      "originality",
      "ai-style",
      "added-value",
      "competitor-challenge",
      "research-fit",
    ]);
    expect(analysis.overallVerdict).toMatch(/PUBLISH|REVISE|RESEARCH_MORE|DO_NOT_PUBLISH/);
  });

  it("research-fit без исследования даёт PARTIAL и INFO-finding, не блокируя публикацию", () => {
    const analysis = analyzeArticleForCritic(input());
    const researchSection = analysis.sections.find((section) => section.sectionType === "research-fit");
    expect(researchSection).toBeTruthy();
    expect(researchSection?.completeness).toBe("PARTIAL");
    const missing = researchSection?.findings.find(
      (finding) => finding.category === "CRITIC_MISSING_RESEARCH_CONTEXT",
    );
    expect(missing?.severity).toBe("INFO");
    // Отсутствие исследования не запрещает публикацию категоричным вердиктом
    expect(analysis.overallVerdict).not.toBe("DO_NOT_PUBLISH");
  });

  it("research-fit сверяет материал с болями и потребностями из исследования", () => {
    const analysis = analyzeArticleForCritic(
      input({
        researchContext: {
          researchId: "run_1",
          researchType: "researchRun",
          audience: "руководители отделов аналитики",
          completedAt: new Date().toISOString(),
          evidenceStatus: "REAL_SOURCE",
          limitations: [],
          pains: [{ title: "отчёты собираются вручную" }],
          needs: [{ title: "получать отчёт без ручной сборки" }],
          queries: [{ title: "отчётность без ручной сборки" }],
          gaps: [{ title: "нет проверки качества данных" }],
        },
      }),
    );
    const researchSection = analysis.sections.find((section) => section.sectionType === "research-fit");
    expect(researchSection?.completeness).not.toBe("INSUFFICIENT_DATA");
    // Статья покрывает боль/потребность/запрос — нет HIGH-находок о несоответствии
    const highFindings = (researchSection?.findings ?? []).filter(
      (finding) => finding.severity === "HIGH" || finding.severity === "CRITICAL",
    );
    expect(highFindings).toHaveLength(0);
  });

  it("research-fit мягко предупреждает при слабом соответствии исследованию", () => {
    const analysis = analyzeArticleForCritic(
      input({
        researchContext: {
          researchId: "run_1",
          researchType: "researchRun",
          audience: "владельцы умного дома",
          completedAt: new Date().toISOString(),
          evidenceStatus: "REAL_SOURCE",
          limitations: [],
          pains: [{ title: "устройства несовместимы между собой" }],
          needs: [{ title: "простая совместимая система" }],
          queries: [{ title: "умный дом с нуля" }],
          gaps: [{ title: "мало сравнений по совместимости" }],
        },
      }),
    );
    const researchSection = analysis.sections.find((section) => section.sectionType === "research-fit");
    const text = (researchSection?.findings ?? [])
      .map((finding) => `${finding.title} ${finding.description}`)
      .join(" ");
    // Осторожные формулировки, без категоричных прогнозов про охват/отписки
    expect(text).not.toMatch(/отпис|охват (упад|снизится на \d)|потеряете подписчик/i);
  });

  it("каждый finding имеет evidence, а HIGH/CRITICAL — фрагмент", () => {
    const analysis = analyzeArticleForCritic(input());
    const findings = analysis.sections.flatMap((section) => section.findings);
    expect(findings.length).toBeGreaterThan(0);
    for (const finding of findings) {
      expect(Object.keys(finding.evidence).length).toBeGreaterThan(0);
      if (finding.severity === "HIGH" || finding.severity === "CRITICAL") {
        expect(Boolean(finding.articleExcerpt || finding.comparisonExcerpt)).toBe(true);
      }
    }
  });

  it("не утверждает, что текст написал ИИ", () => {
    const analysis = analyzeArticleForCritic(input());
    const text = `${analysis.summary} ${analysis.sections
      .flatMap((section) => section.findings)
      .map((finding) => `${finding.title} ${finding.description}`)
      .join(" ")}`;
    expect(text).not.toMatch(/написан[а]? (ии|искусственным)|вероятность ии|процент текста.*ии/i);
    expect(text).toContain("AI-detector");
  });

  it("обязательная терминология не становится автоматическим плагиатом", () => {
    const analysis = analyzeArticleForCritic(
      input({
        article: {
          ...input().article,
          markdown: "# KPI и планёрки\n\nKPI, планёрки и дашборды — обязательные термины операционной аналитики.",
        },
      }),
    );
    const findings = analysis.sections.flatMap((section) => section.findings);
    expect(findings.some((finding) => finding.category === "TEXTUAL_SIMILARITY")).toBe(false);
  });
});

describe("Content Critic fingerprint", () => {
  it("меняется при изменении версии, текста или режима", () => {
    const base = {
      articleId: "art_1",
      articleVersionId: "ver_1",
      markdown,
      brief: { id: "brief_1" },
      expertAnswers: [],
      sources: [],
      competitorMaterials: [],
      mode: "full-review" as const,
      rulesVersion: "1.0",
    };
    const first = computeCriticFingerprint(base);
    expect(computeCriticFingerprint({ ...base, articleVersionId: "ver_2" })).not.toBe(first);
    expect(computeCriticFingerprint({ ...base, markdown: `${markdown}\nновый текст` })).not.toBe(first);
    expect(computeCriticFingerprint({ ...base, mode: "originality" })).not.toBe(first);
    expect(computeCriticFingerprint(base)).toBe(first);
  });
});

describe("Critic readiness", () => {
  const base = {
    environment: "TEST",
    article: {
      status: "approved",
      markdown: `${markdown}\n${"Дополнительный содержательный текст. ".repeat(8)}`,
      seoTitle: "SEO",
      seoDescription: "Description",
      testRunId: null,
    },
    briefReady: true,
    hasBrief: true,
    expertDataKind: "REAL",
    openComments: 0,
    images: [{ status: "approved", productionReady: true, sourceType: "GENERATED" }],
    criticRequired: true,
  };
  const critic = {
    reportId: "report_1",
    status: "completed",
    completeness: "COMPLETE",
    overallVerdict: "PUBLISH",
    outdated: false,
    openCritical: 0,
    openHigh: 0,
    acceptedWithoutNote: 0,
    reportVersionId: "ver_1",
  };

  it("TEST допускает PARTIAL и не делает productionReady", () => {
    const readiness = evaluateArticleReadiness({
      ...base,
      critic: { ...critic, completeness: "PARTIAL" },
    });
    expect(readiness.ok).toBe(true);
    expect(readiness.productionReady).toBe(false);
  });

  it("PRODUCTION требует COMPLETE и verdict PUBLISH", () => {
    const partial = evaluateArticleReadiness({
      ...base,
      environment: "PRODUCTION",
      critic: { ...critic, completeness: "PARTIAL" },
    });
    expect(partial.ok).toBe(false);
    expect(partial.productionReady).toBe(false);

    const blocked = evaluateArticleReadiness({
      ...base,
      environment: "PRODUCTION",
      critic: { ...critic, overallVerdict: "DO_NOT_PUBLISH" },
    });
    expect(blocked.productionReady).toBe(false);

    const ready = evaluateArticleReadiness({ ...base, environment: "PRODUCTION", critic });
    expect(ready.productionReady).toBe(true);
  });

  it("CRITICAL блокирует PRODUCTION, LOW не блокирует", () => {
    const critical = evaluateArticleReadiness({
      ...base,
      environment: "PRODUCTION",
      critic: { ...critic, openCritical: 1 },
    });
    expect(critical.productionReady).toBe(false);
    expect(critical.ok).toBe(false);

    const low = evaluateArticleReadiness({ ...base, environment: "PRODUCTION", critic });
    expect(low.productionReady).toBe(true);
  });

  it("принятый риск без resolutionNote блокирует productionReady", () => {
    const readiness = evaluateArticleReadiness({
      ...base,
      environment: "PRODUCTION",
      critic: { ...critic, acceptedWithoutNote: 1 },
    });
    expect(readiness.productionReady).toBe(false);
  });

  it("отсутствие отчёта — NOT_CHECKED, а не ошибка для старых статей", () => {
    const readiness = evaluateArticleReadiness({
      ...base,
      criticRequired: false,
      critic: null,
    });
    expect(readiness.ok).toBe(true);
    expect(readiness.productionReady).toBe(false);
    expect(
      readiness.checks.find((check) => check.key === "critic-report")?.detail,
    ).toContain("NOT_CHECKED");
  });
});

describe("Content Critic fixes and schemas", () => {
  it("безопасное автоисправление меняет шаблонные конструкции", () => {
    const result = applySafeFindingFix(markdown, {
      category: "TEMPLATE_TRANSITION",
      articleExcerpt: "Важно отметить",
      severity: "LOW",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.markdown).not.toContain("Важно отметить");
      expect(result.markdown).toContain("По сути");
    }
  });

  it("небезопасная категория не исправляется автоматически", () => {
    const result = applySafeFindingFix(markdown, {
      category: "UNSUPPORTED_CLAIM",
      articleExcerpt: "100%",
      severity: "HIGH",
    });
    expect(result.ok).toBe(false);
  });

  it("схема запуска принимает режимы и force", () => {
    const parsed = criticRunSchema.parse({
      articleId: "art_1",
      mode: "full-review",
      force: "true",
    });
    expect(parsed.mode).toBe("full-review");
    expect(parsed.force).toBe(true);
  });

  it("схема настроек требует валидные пороги", () => {
    const parsed = criticSettingsSchema.safeParse({
      enabled: "on",
      requiredFullReview: "on",
      higherBetterGreen: "101",
      higherBetterYellow: "40",
      higherWorseGreen: "30",
      higherWorseYellow: "60",
      maxCompetitors: "5",
      maxInternalArticles: "6",
      minEvidence: "1",
      competitorFreshnessDays: "90",
      autoFixEnabled: "on",
      riskAcceptanceEnabled: "on",
      riskAcceptanceRole: "operator",
      riskAcceptanceNoteRequired: "on",
      blockingSeverityProduction: "CRITICAL, HIGH",
    });
    expect(parsed.success).toBe(false);
  });
});
