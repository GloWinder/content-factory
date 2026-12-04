import { prisma } from "@/lib/db";
import { getDefaultProjectOrNull } from "@/lib/project";
import { PageHeader, Section, EmptyState, StatusBadge, LinkButton, StatCard, KeyValue } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import {
  preparePublicationPackageAction,
  approvePublicationPackageAction,
  rejectPublicationPackageAction,
  updatePublicationPackageAction,
} from "@/actions/publication-packages";
import { ActionForm, ActionButton } from "@/components/action-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Публикационные комплекты" };

type PackageImage = {
  id: string;
  title: string;
  alt: string | null;
  status: string;
  placement: string | null;
  imageType: string;
};

type CampaignMeta = {
  campaignId?: string;
  campaignName?: string;
  campaignVersion?: number;
  offerText?: string | null;
  callToAction?: string | null;
  promoCode?: string | null;
  validUntil?: string;
};

function safeParse<T>(json: string | null, fallback: T): T {
  if (!json) return fallback;
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}

export default async function PackagesPage() {
  const project = await getDefaultProjectOrNull();
  if (!project) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8">
        <PageHeader eyebrow="Планирование" title="Публикационные комплекты" />
        <EmptyState
          title="Проектов пока нет"
          description="Создайте первый проект, чтобы готовить комплекты."
          action={<LinkButton href="/setup" variant="primary">Создать проект</LinkButton>}
        />
      </main>
    );
  }

  const [packages, channels, articles] = await Promise.all([
    prisma.publicationPackage.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: "desc" },
      include: {
        article: { select: { id: true, title: true } },
        channelVariant: { select: { id: true, status: true } },
      },
      take: 50,
    }),
    prisma.channel.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true },
      orderBy: { priority: "asc" },
    }),
    prisma.article.findMany({
      where: { projectId: project.id },
      select: { id: true, title: true },
      orderBy: { updatedAt: "desc" },
      take: 30,
    }),
  ]);

  const pending = packages.filter((p) => p.approvalStatus === "PENDING").length;
  const approved = packages.filter((p) => p.approvalStatus === "APPROVED").length;
  const needsBody = packages.filter((p) => !p.body || p.body.trim().length === 0).length;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <PageHeader
        eyebrow="Планирование"
        title="Публикационные комплекты"
        description="Черновики к отправке: площадка, текст, CTA, изображения, кампания и provenance. Утверждение фиксирует готовность — отправка на площадку будет подключена на отдельном этапе."
        actions={
          <>
            <LinkButton href="/planning/queue">Очередь</LinkButton>
            <LinkButton href="/planning/calendar">Календарь</LinkButton>
          </>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-4">
        <StatCard label="Комплектов" value={packages.length} />
        <StatCard label="Ожидают утверждения" value={pending} accent="amber" />
        <StatCard label="Утверждено" value={approved} accent="lime" />
        <StatCard label="Без текста (ручная адаптация)" value={needsBody} accent="rose" />
      </div>

      <Section
        title="Подготовить комплект"
        description="Комплект собирается из версии для площадки (или исходного материала) с метаданными кампании. Повтор с тем же идентификатором операции не создаёт дубликат."
      >
        <ActionForm action={preparePublicationPackageAction} submitLabel="Подготовить комплект">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs text-fog">Материал</span>
              <select name="articleId" required className="input">
                <option value="">— выберите материал —</option>
                {articles.map((article) => (
                  <option key={article.id} value={article.id}>{article.title}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-fog">Площадка</span>
              <select name="channelId" required className="input">
                <option value="">— выберите канал —</option>
                {channels.map((channel) => (
                  <option key={channel.id} value={channel.id}>{channel.name}</option>
                ))}
              </select>
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-xs text-fog">Идентификатор операции</span>
              <input name="operationId" required minLength={3} maxLength={120} className="input font-mono text-xs" placeholder="например: комплект-декабрь-тг-1" />
              <span className="mt-1 block text-[10px] text-fog/70">
                Осмысленный ключ операции: одинаковый ключ вернёт существующий комплект без дубля.
              </span>
            </label>
          </div>
        </ActionForm>
      </Section>

      {packages.length === 0 ? (
        <Section title="Комплекты">
          <EmptyState
            title="Комплектов пока нет"
            description="Подготовьте первый комплект из готового материала — он появится здесь со всей метаданной."
            action={<LinkButton href="/planning/queue" variant="primary">К очереди материалов</LinkButton>}
          />
        </Section>
      ) : (
        packages.map((pkg) => {
          const images = safeParse<PackageImage[]>(pkg.imagesJson, []);
          const campaign = safeParse<CampaignMeta>(pkg.campaignMetadataJson, {});
          const provenance = safeParse<Record<string, unknown>>(pkg.provenanceJson, {});
          const scheduledAtLocal = pkg.scheduledAt
            ? new Date(pkg.scheduledAt.getTime() - pkg.scheduledAt.getTimezoneOffset() * 60000)
                .toISOString()
                .slice(0, 16)
            : "";
          return (
            <Section
              key={pkg.id}
              title={pkg.title}
              description={`Площадка: ${pkg.channel}${pkg.article ? ` · материал «${pkg.article.title}»` : ""}`}
              action={<StatusBadge status={pkg.approvalStatus === "APPROVED" ? "Утверждён" : pkg.approvalStatus === "REJECTED" ? "Отклонён" : "Ожидает"} />}
            >
              <KeyValue label="Статус комплекта">
                {pkg.status} · версия {String(pkg.version)} · approval: {pkg.approvalStatus}
              </KeyValue>
              {pkg.scheduledAt && <KeyValue label="Дата публикации">{formatDateTime(pkg.scheduledAt)}</KeyValue>}
              {pkg.ctaText && <KeyValue label="CTA">{pkg.ctaText}</KeyValue>}
              {pkg.excerpt && <KeyValue label="Краткое описание">{pkg.excerpt.slice(0, 200)}</KeyValue>}
              {campaign.campaignId && (
                <KeyValue label="Кампания">
                  {campaign.campaignName} (версия {String(campaign.campaignVersion ?? "?")})
                  {campaign.promoCode ? ` · промокод ${campaign.promoCode}` : ""}
                  {campaign.validUntil ? ` · до ${new Date(campaign.validUntil).toLocaleDateString("ru-RU")}` : ""}
                </KeyValue>
              )}
              <KeyValue label="Изображения">
                {images.length === 0
                  ? "нет (изображения подключаются на этапе генерации)"
                  : images.map((img) => `${img.title}${img.alt ? ` (alt: ${img.alt})` : " (alt не задан)"}`).join("; ")}
              </KeyValue>
              <KeyValue label="Readiness">
                {pkg.channelVariant?.status === "NEEDS_MANUAL_ADAPTATION"
                  ? "версия площадки требует ручной адаптации"
                  : pkg.channelVariant
                    ? "версия площадки готова"
                    : "версия площадки не создана — используется исходный текст"}
                {(!pkg.body || pkg.body.trim().length === 0) && " · текст отсутствует (требуется ручная подготовка)"}
              </KeyValue>
              <KeyValue label="Provenance">
                {Object.entries(provenance)
                  .map(([key, value]) => `${key}: ${value === null ? "—" : String(value).slice(0, 60)}`)
                  .join("; ") || "—"}
              </KeyValue>

              {pkg.body && pkg.body.trim().length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[11px] text-fog">Текст комплекта ({pkg.body.length} симв.)</summary>
                  <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded border border-line-soft bg-white/[0.02] p-2 text-[11px] text-fog">
                    {pkg.body}
                  </pre>
                </details>
              )}

              <div className="mt-3 grid gap-2 lg:grid-cols-2">
                {pkg.approvalStatus !== "APPROVED" && (
                  <ActionForm action={updatePublicationPackageAction} submitLabel="Изменить комплект" className="rounded border border-line-soft p-2.5">
                    <input type="hidden" name="packageId" value={pkg.id} />
                    <label className="block">
                      <span className="mb-1 block text-[10px] text-fog">Заголовок</span>
                      <input name="title" defaultValue={pkg.title} maxLength={300} className="input !py-1.5 text-xs" />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[10px] text-fog">CTA</span>
                      <input name="ctaText" defaultValue={pkg.ctaText ?? ""} maxLength={200} className="input !py-1.5 text-xs" />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[10px] text-fog">Дата публикации</span>
                      <input name="scheduledAt" type="datetime-local" defaultValue={scheduledAtLocal} className="input !py-1.5 text-xs" />
                    </label>
                  </ActionForm>
                )}

                <div className="flex flex-col gap-2">
                  {pkg.approvalStatus === "APPROVED" ? (
                    <>
                      <ActionButton
                        action={rejectPublicationPackageAction}
                        fields={{ packageId: pkg.id, reason: "Доработка после утверждения" }}
                        label="Вернуть на доработку"
                      />
                      <p className="rounded border border-lime/25 bg-lime/10 px-2.5 py-2 text-[10px] text-lime">
                        Комплект утверждён. Отправка на площадку будет подключена на отдельном этапе.
                      </p>
                    </>
                  ) : (
                    <ActionButton
                      action={approvePublicationPackageAction}
                      fields={{ packageId: pkg.id }}
                      label="Утвердить комплект"
                      variant="primary"
                    />
                  )}
                </div>
              </div>

              <p className="mt-2 text-[10px] text-fog/70">
                Отправка на площадку будет подключена на отдельном этапе. Кнопки «Опубликовать» нет намеренно.
              </p>
            </Section>
          );
        })
      )}
    </main>
  );
}
