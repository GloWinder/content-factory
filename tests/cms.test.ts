import { afterEach, describe, expect, it, vi } from "vitest";
import { isPublishedUpdateConfirmed, isPublishConfirmed, publicationPublishPhrase, publicationUpdatePhrase } from "@/lib/cms/rules";
import { WordPressAdapter } from "@/lib/cms/wordpress";

const adapter = () =>
  new WordPressAdapter({
    baseUrl: "https://cms.example.com",
    username: "editor",
    appPassword: "secret",
    timeoutMs: 5000,
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("правила публикации CMS", () => {
  it("требует точную фразу с slug", () => {
    expect(publicationPublishPhrase("article-slug")).toBe(
      "ПОДТВЕРЖДАЮ ПУБЛИКАЦИЮ: article-slug",
    );
    expect(isPublishConfirmed("article-slug", "ПОДТВЕРЖДАЮ ПУБЛИКАЦИЮ: article-slug")).toBe(true);
    expect(isPublishConfirmed("article-slug", "ПОДТВЕРЖДАЮ ПУБЛИКАЦИЮ: other")).toBe(false);
    expect(isPublishedUpdateConfirmed("article-slug", publicationUpdatePhrase("article-slug"))).toBe(
      true,
    );
  });
});

describe("WordPress adapter", () => {
  it("создаёт черновик и отправляет status=draft", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(
          JSON.stringify({
            id: 42,
            slug: "article-slug",
            status: "draft",
            link: "https://cms.example.com/?p=42",
            modified: "2026-11-20T10:00:00",
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    const result = await adapter().createDraft({
      title: "Заголовок",
      slug: "article-slug",
      content: "# Текст",
      status: "draft",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.id).toBe("42");
      expect(result.data.status).toBe("draft");
    }
    expect(calls[0].url).toBe("https://cms.example.com/wp-json/wp/v2/posts");
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.status).toBe("draft");
    expect(body.slug).toBe("article-slug");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toMatch(/^Basic /);
  });

  it("находит публикацию по slug и не создаёт дубликат", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify([
            {
              id: 7,
              slug: "existing",
              status: "draft",
              link: "https://cms.example.com/?p=7",
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    const result = await adapter().findBySlug("existing");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data?.id).toBe("7");
  });

  it("публикует по ID", async () => {
    let body: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        body = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({
            id: 9,
            slug: "published",
            status: "publish",
            link: "https://cms.example.com/published",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }),
    );
    const result = await adapter().publish("9");
    expect(result.ok).toBe(true);
    expect(body).toEqual({ status: "publish" });
  });

  it("возвращает ошибку CMS без секрета", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ message: "Bad credentials" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    const result = await adapter().testConnection();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("Bad credentials");
      expect(result.error).not.toContain("secret");
    }
  });
});
