import { describe, expect, it } from "vitest";
import {
  ARTICLE_STATUSES,
  ARTICLE_TRANSITIONS,
  canTransitionArticle,
  canTransitionJob,
  canTransitionPublication,
  canTransitionTopic,
  nextArticleStatuses,
} from "@/lib/statuses";

describe("article status machine", () => {
  it("содержит все 16 обязательных статусов", () => {
    expect(ARTICLE_STATUSES).toHaveLength(16);
    expect(ARTICLE_STATUSES).toEqual([
      "idea",
      "approved-topic",
      "brief",
      "waiting-expert",
      "draft",
      "fact-check",
      "seo-review",
      "content-critic",
      "human-review",
      "images",
      "approved",
      "cms-draft",
      "scheduled",
      "published",
      "needs-update",
      "archived",
    ]);
  });

  it("разрешает только объявленные переходы", () => {
    expect(canTransitionArticle("idea", "approved-topic")).toBe(true);
    expect(canTransitionArticle("approved-topic", "brief")).toBe(true);
    expect(canTransitionArticle("draft", "fact-check")).toBe(true);
    expect(canTransitionArticle("seo-review", "content-critic")).toBe(true);
    expect(canTransitionArticle("content-critic", "human-review")).toBe(true);
    expect(canTransitionArticle("cms-draft", "published")).toBe(true);
    expect(canTransitionArticle("published", "needs-update")).toBe(true);
    expect(canTransitionArticle("archived", "draft")).toBe(true);
  });

  it("запрещает прыжки через этапы и неизвестные статусы", () => {
    expect(canTransitionArticle("idea", "published")).toBe(false);
    expect(canTransitionArticle("draft", "approved")).toBe(false);
    expect(canTransitionArticle("published", "draft")).toBe(false);
    expect(canTransitionArticle("idea", "unknown")).toBe(false);
  });

  it("не содержит переходов в неизвестные статусы", () => {
    for (const from of ARTICLE_STATUSES) {
      for (const to of ARTICLE_TRANSITIONS[from]) {
        expect(ARTICLE_STATUSES).toContain(to);
        expect(canTransitionArticle(from, to)).toBe(true);
      }
    }
  });

  it("позволяет добраться от идеи до публикации", () => {
    const seen = new Set<string>(["idea"]);
    const queue = ["idea"];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const next of nextArticleStatuses(current)) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    expect(seen.has("published")).toBe(true);
    expect(seen.has("needs-update")).toBe(true);
    expect(seen.has("archived")).toBe(true);
    expect(seen.size).toBe(ARTICLE_STATUSES.length);
  });
});

describe("topic and publication guards", () => {
  it("не даёт опубликовать тему без брифа", () => {
    expect(canTransitionTopic("idea", "published")).toBe(false);
    expect(canTransitionTopic("in_progress", "published")).toBe(true);
  });

  it("публикация не может прыгнуть из draft сразу в published", () => {
    expect(canTransitionPublication("draft", "pending_confirmation")).toBe(true);
    expect(canTransitionPublication("pending_confirmation", "ready_to_publish")).toBe(true);
    expect(canTransitionPublication("draft", "published")).toBe(false);
    expect(canTransitionPublication("ready_to_publish", "published")).toBe(false);
  });

  it("job не завершается из очереди без запуска", () => {
    expect(canTransitionJob("queued", "completed")).toBe(false);
    expect(canTransitionJob("queued", "running")).toBe(true);
    expect(canTransitionJob("running", "completed")).toBe(true);
    expect(canTransitionJob("running", "waiting-user")).toBe(true);
    expect(canTransitionJob("paused", "queued")).toBe(true);
  });
});
