import type {
  CmsAdapter,
  CmsMedia,
  CmsPost,
  CmsPostInput,
  CmsResult,
  CmsTerm,
} from "@/lib/cms/types";

type WordPressConfig = {
  baseUrl: string;
  username: string;
  appPassword: string;
  timeoutMs: number;
};

type WpPost = {
  id: number;
  slug: string;
  status: string;
  link: string;
  modified?: string;
};

function mapPost(baseUrl: string, post: WpPost): CmsPost {
  const origin = baseUrl.replace(/\/wp-json.*$/, "").replace(/\/$/, "");
  const previewUrl = post.status === "publish" ? null : `${origin}/?p=${post.id}&preview=true`;
  return {
    id: String(post.id),
    slug: post.slug,
    status: post.status,
    link: post.link,
    previewUrl,
    modified: post.modified ?? null,
  };
}

export class WordPressAdapter implements CmsAdapter {
  provider = "wordpress";
  private apiBase: string;

  constructor(private config: WordPressConfig) {
    const base = config.baseUrl.replace(/\/$/, "");
    this.apiBase = base.endsWith("/wp-json") ? `${base}/wp/v2` : `${base}/wp-json/wp/v2`;
  }

  private headers(contentType = "application/json"): HeadersInit {
    return {
      Authorization: `Basic ${Buffer.from(
        `${this.config.username}:${this.config.appPassword}`,
      ).toString("base64")}`,
      Accept: "application/json",
      ...(contentType ? { "Content-Type": contentType } : {}),
    };
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
  ): Promise<CmsResult<T>> {
    try {
      const response = await fetch(`${this.apiBase}${path}`, {
        ...init,
        headers: { ...this.headers(), ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(this.config.timeoutMs),
        cache: "no-store",
      });
      const text = await response.text();
      let data: unknown = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = text.slice(0, 2000);
      }
      if (!response.ok) {
        const message =
          data && typeof data === "object" && "message" in data
            ? String((data as { message: unknown }).message)
            : `HTTP ${response.status}`;
        return { ok: false, error: message, response: data };
      }
      return { ok: true, data: data as T, response: data };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async testConnection() {
    const result = await this.request<{ name?: string; url?: string }>("/users/me?context=edit");
    if (!result.ok) return result;
    return {
      ok: true as const,
      data: { name: result.data.name ?? "WordPress", url: result.data.url ?? this.config.baseUrl },
      response: result.response,
    };
  }

  async getCategories(): Promise<CmsResult<CmsTerm[]>> {
    const result = await this.request<Array<{ id: number; name: string; slug: string; count?: number }>>(
      "/categories?per_page=100&orderby=name&order=asc",
    );
    if (!result.ok) return result;
    return {
      ok: true,
      data: result.data.map((item) => ({
        id: item.id,
        name: item.name,
        slug: item.slug,
        count: item.count,
      })),
      response: result.response,
    };
  }

  async getTags(): Promise<CmsResult<CmsTerm[]>> {
    const result = await this.request<Array<{ id: number; name: string; slug: string; count?: number }>>(
      "/tags?per_page=100&orderby=name&order=asc",
    );
    if (!result.ok) return result;
    return {
      ok: true,
      data: result.data.map((item) => ({
        id: item.id,
        name: item.name,
        slug: item.slug,
        count: item.count,
      })),
      response: result.response,
    };
  }

  async findBySlug(slug: string): Promise<CmsResult<CmsPost | null>> {
    const result = await this.request<WpPost[]>(
      `/posts?slug=${encodeURIComponent(slug)}&status=any&context=edit&per_page=10`,
    );
    if (!result.ok) return result;
    const first = Array.isArray(result.data) ? result.data[0] : null;
    return {
      ok: true,
      data: first ? mapPost(this.config.baseUrl, first) : null,
      response: result.response,
    };
  }

  async uploadImage(input: {
    buffer: Buffer;
    fileName: string;
    mimeType: string;
    alt?: string | null;
    title?: string | null;
    caption?: string | null;
  }): Promise<CmsResult<CmsMedia>> {
    const safeName = input.fileName.replace(/[^\w.\-]+/g, "-");
    const upload = await this.request<{ id: number; source_url: string }>("/media", {
      method: "POST",
      headers: {
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "Content-Type": input.mimeType,
      },
      body: new Uint8Array(input.buffer),
    });
    if (!upload.ok) return upload;

    let media = upload.data;
    if (input.alt || input.title || input.caption) {
      const update = await this.request<{ id: number; source_url: string }>(
        `/media/${upload.data.id}`,
        {
          method: "POST",
          body: JSON.stringify({
            alt_text: input.alt ?? undefined,
            title: input.title ?? undefined,
            caption: input.caption ?? undefined,
          }),
        },
      );
      if (update.ok) media = update.data;
    }
    return {
      ok: true,
      data: {
        id: String(media.id),
        sourceUrl: media.source_url,
        alt: input.alt ?? null,
      },
      response: upload.response,
    };
  }

  private postPayload(input: CmsPostInput): Record<string, unknown> {
    return {
      title: input.title,
      slug: input.slug,
      content: input.content,
      excerpt: input.excerpt ?? undefined,
      status: input.status,
      ...(input.status === "future" && input.scheduledAt
        ? { date: input.scheduledAt.toISOString() }
        : {}),
      categories: input.categories ?? undefined,
      tags: input.tags ?? undefined,
      featured_media: input.featuredMediaId ? Number(input.featuredMediaId) : undefined,
    };
  }

  async createDraft(input: CmsPostInput): Promise<CmsResult<CmsPost>> {
    const result = await this.request<WpPost>("/posts", {
      method: "POST",
      body: JSON.stringify(this.postPayload({ ...input, status: "draft" })),
    });
    if (!result.ok) return result;
    return {
      ok: true,
      data: mapPost(this.config.baseUrl, result.data),
      response: result.response,
    };
  }

  async updateDraft(id: string, input: CmsPostInput): Promise<CmsResult<CmsPost>> {
    const result = await this.request<WpPost>(`/posts/${id}`, {
      method: "POST",
      body: JSON.stringify(this.postPayload(input)),
    });
    if (!result.ok) return result;
    return {
      ok: true,
      data: mapPost(this.config.baseUrl, result.data),
      response: result.response,
    };
  }

  async schedule(id: string, at: Date): Promise<CmsResult<CmsPost>> {
    const result = await this.request<WpPost>(`/posts/${id}`, {
      method: "POST",
      body: JSON.stringify({ status: "future", date: at.toISOString() }),
    });
    if (!result.ok) return result;
    return {
      ok: true,
      data: mapPost(this.config.baseUrl, result.data),
      response: result.response,
    };
  }

  async publish(id: string): Promise<CmsResult<CmsPost>> {
    const result = await this.request<WpPost>(`/posts/${id}`, {
      method: "POST",
      body: JSON.stringify({ status: "publish" }),
    });
    if (!result.ok) return result;
    return {
      ok: true,
      data: mapPost(this.config.baseUrl, result.data),
      response: result.response,
    };
  }

  async getPreviewLink(id: string): Promise<CmsResult<string | null>> {
    const status = await this.getStatus(id);
    if (!status.ok) return status;
    return { ok: true, data: status.data.previewUrl, response: status.response };
  }

  async getStatus(id: string): Promise<CmsResult<CmsPost>> {
    const result = await this.request<WpPost>(`/posts/${id}?context=edit`);
    if (!result.ok) return result;
    return {
      ok: true,
      data: mapPost(this.config.baseUrl, result.data),
      response: result.response,
    };
  }
}
