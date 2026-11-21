import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeApiRequest } from "@/lib/api-auth";
import { startCriticReview } from "@/lib/content-critic-service";
import { getDefaultProject } from "@/lib/project";
import { CRITIC_MODE_VALUES } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  articleId: z.string().trim().min(1).max(100),
  mode: z.enum(CRITIC_MODE_VALUES).default("full-review"),
  force: z.boolean().optional().default(false),
  createdBy: z.string().trim().max(200).optional(),
});

export async function POST(request: Request) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Ожидается JSON." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Некорректное тело запроса.", issues: parsed.error.issues },
      { status: 422 },
    );
  }

  try {
    const project = await getDefaultProject();
    const result = await startCriticReview({
      articleId: parsed.data.articleId,
      projectId: project.id,
      mode: parsed.data.mode,
      force: parsed.data.force,
      createdBy: parsed.data.createdBy ?? "opencode",
    });
    return NextResponse.json({
      ok: true,
      reportId: result.reportId,
      existing: result.existing,
      inputFingerprint: result.fingerprint,
      url: `/critic?report=${result.reportId}`,
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, message: error instanceof Error ? error.message : "Content Critic не выполнен." },
      { status: 409 },
    );
  }
}
