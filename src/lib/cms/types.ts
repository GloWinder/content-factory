export type CmsTerm = {
  id: number | string;
  name: string;
  slug: string;
  count?: number;
};

export type CmsPost = {
  id: string;
  slug: string;
  status: string;
  link: string;
  previewUrl: string | null;
  modified: string | null;
};

export type CmsPostInput = {
  title: string;
  slug: string;
  content: string;
  excerpt?: string | null;
  status: "draft" | "future" | "publish";
  scheduledAt?: Date | null;
  categories?: Array<number | string>;
  tags?: Array<number | string>;
  featuredMediaId?: string | null;
};

export type CmsMedia = {
  id: string;
  sourceUrl: string;
  alt: string | null;
};

export type CmsResult<T> =
  | { ok: true; data: T; response: unknown }
  | { ok: false; error: string; response?: unknown };

export interface CmsAdapter {
  provider: string;
  testConnection(): Promise<CmsResult<{ name: string; url: string }>>;
  getCategories(): Promise<CmsResult<CmsTerm[]>>;
  getTags(): Promise<CmsResult<CmsTerm[]>>;
  findBySlug(slug: string): Promise<CmsResult<CmsPost | null>>;
  uploadImage(input: {
    buffer: Buffer;
    fileName: string;
    mimeType: string;
    alt?: string | null;
    title?: string | null;
    caption?: string | null;
  }): Promise<CmsResult<CmsMedia>>;
  createDraft(input: CmsPostInput): Promise<CmsResult<CmsPost>>;
  updateDraft(id: string, input: CmsPostInput): Promise<CmsResult<CmsPost>>;
  schedule(id: string, at: Date): Promise<CmsResult<CmsPost>>;
  publish(id: string): Promise<CmsResult<CmsPost>>;
  getPreviewLink(id: string): Promise<CmsResult<string | null>>;
  getStatus(id: string): Promise<CmsResult<CmsPost>>;
}
