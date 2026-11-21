import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/api-auth";
import { getDefaultProject } from "@/lib/project";
import { prisma } from "@/lib/db";
import { PreferenceError } from "@/lib/preference-service";
import { preferenceHypothesisUpdateSchema } from "@/lib/preference-schemas";
import { preferenceErrorResponse, validationError } from "@/lib/preference-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = authorizeApiRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, message: auth.message }, { status: auth.status });
  const { id } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Ожидался JSON." }, { status: 400 });
  }
  const parsed = preferenceHypothesisUpdateSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error);
  try {
    const project = await getDefaultProject();
    const existing = await prisma.preferenceHypothesis.findFirst({
      where: { id, projectId: project.id },
    });
    if (!existing) throw new PreferenceError("Гипотеза не найдена.", 404, "HYPOTHESIS_NOT_FOUND");
    if (parsed.data.expectedVersion !== undefined && existing.version !== parsed.data.expectedVersion) {
      throw new PreferenceError(
        `Stale state: ожидалась версия ${parsed.data.expectedVersion}, текущая ${existing.version}.`,
        409,
        "STALE_VERSION",
      );
    }
    if (parsed.data.status === "CONSISTENT" && !parsed.data.note) {
      throw new PreferenceError(
        "Для статуса CONSISTENT нужна причина/заметка reviewer.",
        422,
        "REVIEW_NOTE_REQUIRED",
      );
    }
    if (parsed.data.status === "DEPRECATED" && !parsed.data.note) {
      throw new PreferenceError(
        "Для DEPRECATED нужна причина: почему рекомендация отклонена или правило устарело.",
        422,
        "REVIEW_NOTE_REQUIRED",
      );
    }
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.preferenceHypothesis.update({
        where: { id: existing.id },
        data: {
          ...(parsed.data.status ? { status: parsed.data.status } : {}),
          ...(parsed.data.reviewedBy || parsed.data.status
            ? {
                reviewedBy: parsed.data.reviewedBy ?? "local-user",
                reviewedAt: new Date(),
              }
            : {}),
          ...(parsed.data.note
            ? {
                metadata: JSON.stringify({
                  ...(JSON.parse(existing.metadata ?? "{}") as Record<string, unknown>),
                  reviewNote: parsed.data.note,
                }),
              }
            : {}),
          version: { increment: 1 },
        },
      });
      await tx.auditLog.create({
        data: {
          projectId: project.id,
          action: "preference.hypothesis.update",
          entityType: "preferenceHypothesis",
          entityId: row.id,
          summary: `Гипотеза ${row.id}: ${row.status}.`,
          details: JSON.stringify({
            before: { status: existing.status, version: existing.version },
            after: { status: row.status, version: row.version },
            note: parsed.data.note ?? null,
          }),
          actor: "api",
        },
      });
      return row;
    });
    return NextResponse.json({ ok: true, hypothesis: updated });
  } catch (error) {
    return preferenceErrorResponse(error);
  }
}
