import { describe, expect, it } from "vitest";
import {
  deriveEvidenceConfidence,
  mapBlockingReasonToUserMessage,
  mapNicheProvenance,
  resolveWorkspaceNextStep,
  type WorkspaceUxSnapshot,
} from "@/lib/core-content-ux";

const base: WorkspaceUxSnapshot = {
  demo: true,
  niches: [],
  topics: [],
  research: [],
  titleVariants: [],
  briefs: [],
  articles: [],
};

describe("core content UX presentation", () => {
  it("maps a model proposal to a hypothesis, never market demand", () => {
    expect(mapNicheProvenance("MODEL_HYPOTHESIS").label).toBe("Гипотеза системы");
    expect(deriveEvidenceConfidence({ source: "MODEL_HYPOTHESIS" })).toBe("HYPOTHESIS");
  });

  it("maps project-derived and user-created ideas in plain language", () => {
    expect(mapNicheProvenance("PRODUCT").label).toBe("На основе данных проекта");
    expect(mapNicheProvenance("AUDIENCE").label).toBe("На основе данных проекта");
    expect(mapNicheProvenance("USER_CREATED").label).toBe("Создано вами");
  });

  it("does not call Wordstat confirmed without real current evidence", () => {
    expect(mapNicheProvenance("WORDSTAT").label).toBe("Источник: Wordstat");
    expect(deriveEvidenceConfidence({ source: "WORDSTAT" })).toBe("INSUFFICIENT_DATA");
    expect(deriveEvidenceConfidence({
      source: "WORDSTAT",
      hasEvidence: true,
      evidenceCurrent: true,
      synthetic: false,
    })).toBe("CONFIRMED");
    expect(deriveEvidenceConfidence({
      source: "SERP",
      hasEvidence: true,
      evidenceCurrent: true,
      synthetic: false,
      hasUnknowns: true,
    })).toBe("PARTIALLY_CONFIRMED");
  });

  it("returns a five-stage entry presentation and a test-data marker", () => {
    const result = resolveWorkspaceNextStep(base);
    expect(result.stages.map((stage) => stage.label)).toEqual([
      "Тема", "Подготовка", "Статья", "Проверка", "Готово",
    ]);
    expect(result.primaryActionLabel).toBe("Создать статью");
    expect(result.demoStatus).toBe("Тестовый режим");
  });

  it("does not classify research provenance as confirmed without evidence", () => {
    expect(deriveEvidenceConfidence({ source: "WORDSTAT", hasEvidence: true, evidenceCurrent: false })).toBe("PARTIALLY_CONFIRMED");
    expect(deriveEvidenceConfidence({ source: "SERP", hasEvidence: true, evidenceCurrent: true, synthetic: true })).toBe("HYPOTHESIS");
  });

  it("requires topic selection before preparation", () => {
    const result = resolveWorkspaceNextStep({ ...base, niches: [{ id: "n1", name: "Аналитика", source: "PRODUCT" }] });
    expect(result.currentUserStage).toBe("TOPIC");
    expect(result.primaryActionLabel).toBe("Выбрать тему");
  });

  it("stops at a research approval checkpoint", () => {
    const result = resolveWorkspaceNextStep({
      ...base,
      topics: [{ id: "t1", title: "Отчётность", status: "approved" }],
      research: [{ id: "r1", topicId: "t1", status: "completed", approved: false, ready: true }],
    });
    expect(result.currentUserStage).toBe("PREPARATION");
    expect(result.primaryActionLabel).toBe("Проверить исследование");
    expect(result.blockingReason).toBeNull();
  });

  it("stops at title selection and brief approval as separate gates", () => {
    const prepared = {
      ...base,
      topics: [{ id: "t1", title: "Отчётность", status: "approved" }],
      research: [{ id: "r1", topicId: "t1", status: "completed", approved: true, ready: true }],
    };
    expect(resolveWorkspaceNextStep(prepared).primaryActionLabel).toBe("Выбрать заголовок");
    expect(resolveWorkspaceNextStep({
      ...prepared,
      titleVariants: [{ id: "v1", topicId: "t1", title: "Заголовок", selected: true }],
      briefs: [{ id: "b1", topicId: "t1", approved: false, ready: true }],
    }).primaryActionLabel).toBe("Утвердить план статьи");
  });

  it("routes approved brief to draft and draft to review", () => {
    const prepared = {
      ...base,
      topics: [{ id: "t1", title: "Отчётность", status: "approved" }],
      research: [{ id: "r1", topicId: "t1", status: "completed", approved: true, ready: true }],
      titleVariants: [{ id: "v1", topicId: "t1", title: "Заголовок", selected: true }],
      briefs: [{ id: "b1", topicId: "t1", approved: true, ready: true }],
    };
    expect(resolveWorkspaceNextStep(prepared).primaryActionLabel).toBe("Создать черновик");
    expect(resolveWorkspaceNextStep({
      ...prepared,
      articles: [{ id: "a1", topicId: "t1", title: "Статья", status: "draft", finalApproved: false }],
    }).primaryActionLabel).toBe("Проверить и улучшить");
  });

  it("keeps final approval manual and shows markdown only after approval", () => {
    const snapshot = {
      ...base,
      topics: [{ id: "t1", title: "Отчётность", status: "approved" }],
      articles: [{ id: "a1", topicId: "t1", title: "Статья", status: "human-review", finalApproved: false, criticPassed: true }],
    };
    expect(resolveWorkspaceNextStep(snapshot).primaryActionLabel).toBe("Принять статью");
    expect(resolveWorkspaceNextStep({
      ...snapshot,
      articles: [{ ...snapshot.articles[0], finalApproved: true, status: "approved" }],
    }).primaryActionLabel).toBe("Скачать Markdown");
  });

  it("prioritizes continuing unfinished work over already approved articles", () => {
    const result = resolveWorkspaceNextStep({
      ...base,
      articles: [
        { id: "approved", topicId: "t1", title: "Готово", status: "approved", finalApproved: true },
        { id: "draft", topicId: "t2", title: "В работе", status: "draft", finalApproved: false },
      ],
    });
    expect(result.currentState).toBe("draft");
    expect(result.title).toBe("В работе");
  });

  it("provides one remediation action for user-facing blockers", () => {
    const blocker = mapBlockingReasonToUserMessage("UNSUPPORTED_CLAIM");
    expect(blocker.title).toContain("надёжный источник");
    expect(blocker.remediationLabel).toBeTruthy();
    expect(blocker.technicalCode).toBe("UNSUPPORTED_CLAIM");
  });
});
