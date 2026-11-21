import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime, truncate } from "@/lib/format";
import { getCmsSettings } from "@/lib/cms/settings";
import { getPublicationReadiness } from "@/lib/readiness-service";
import {
  cancelPublicationAction,
  createCmsDraftAction,
  createPublicationAction,
  loadCmsTaxonomyAction,
  publishCmsPublicationAction,
  refreshPublicationStatusAction,
  returnPublicationAction,
  scheduleCmsPublicationAction,
  testCmsConnectionAction,
  updateCmsDraftAction,
  uploadCmsImageAction,
} from "@/actions/publications";
import { ActionButton, ActionForm } from "@/components/action-form";
import { PublishDialog } from "@/components/publish-dialog";
import { PageHeader, Section, StatusBadge, EmptyState } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Публикации" };

function localDateTimeValue(value: Date): string {
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export default async function PublicationsPage() {
  const project = await getDefaultProject();
  const [publications, articles, settings, caches] = await Promise.all([
    prisma.publication.findMany({
      where: { projectId: project.id },
      include: {
        article: {
          select: {
            id: true,
            title: true,
            slug: true,
            status: true,
            images: {
              where: { status: "approved" },
              select: { id: true, title: true },
              orderBy: { createdAt: "asc" },
            },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.article.findMany({
      where: {
        projectId: project.id,
        status: { in: ["approved", "cms-draft", "scheduled", "published", "needs-update"] },
      },
      orderBy: { updatedAt: "desc" },
      select: { id: true, title: true, status: true },
    }),
    getCmsSettings(project.id),
    prisma.cmsCache.findMany({ where: { projectId: project.id } }),
  ]);

  const categories = caches.find((cache) => cache.kind === "categories");
  const tags = caches.find((cache) => cache.kind === "tags");
  const readinessEntries = await Promise.all(
    publications.map(async (publication) => [
      publication.id,
      await getPublicationReadiness(publication.id, project.id),
    ] as const),
  );
  const readinessByPublication = new Map(readinessEntries);
  const parseTerms = (payload: string | undefined): Array<{ id: string | number; name: string }> => {
    if (!payload) return [];
    try {
      return JSON.parse(payload) as Array<{ id: string | number; name: string }>;
    } catch {
      return [];
    }
  };
  const categoryTerms = parseTerms(categories?.payload);
  const tagTerms = parseTerms(tags?.payload);

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Публикации"
        title="CMS и публикация"
        description="WordPress-адаптер: проверка подключения, категории и теги, черновики, обновление, планирование и публикация. По умолчанию создаётся только draft."
        actions={
          <>
            <Link href="/settings" className="btn">
              Настройки CMS
            </Link>
            <Link href="/articles" className="btn">
              К статьям
            </Link>
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-line bg-panel/50 px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-fog/60">Адаптер</div>
          <div className="mt-0.5 font-mono text-[11px] text-fog-2">{settings.provider}</div>
        </div>
        <div className="rounded-xl border border-line bg-panel/50 px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-fog/60">Сайт</div>
          <div className="mt-0.5 truncate font-mono text-[11px] text-fog-2">
            {settings.wordpress.baseUrl}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-panel/50 px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-fog/60">Application Password</div>
          <div className={`mt-0.5 font-mono text-[11px] ${settings.wordpress.appPasswordConfigured ? "text-lime" : "text-amber"}`}>
            {settings.wordpress.appPasswordConfigured ? "настроен" : "не настроен"}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-panel/50 px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-fog/60">Подтверждение publish</div>
          <div className="mt-0.5 font-mono text-[11px] text-fog-2">
            {settings.publishConfirmationRequired ? "требуется" : "отключено"}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-panel/50 px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-fog/60">Категории / теги</div>
          <div className="mt-0.5 font-mono text-[11px] text-fog-2">
            {categoryTerms.length} / {tagTerms.length}
          </div>
        </div>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <ActionButton
          action={testCmsConnectionAction}
          fields={{}}
          label="Проверить подключение"
          variant="primary"
        />
        <ActionButton
          action={loadCmsTaxonomyAction}
          fields={{}}
          label="Получить категории и теги"
        />
        {!settings.wordpress.appPasswordConfigured && (
          <span className="text-[10px] text-amber">
            Пароль приложения не задан в `.env` ({settings.wordpress.appPasswordEnv}).
          </span>
        )}
      </div>

      {(categoryTerms.length > 0 || tagTerms.length > 0) && (
        <div className="mb-5 grid gap-3 lg:grid-cols-2">
          <div className="rounded-xl border border-line bg-panel/40 p-3">
            <div className="text-[9px] uppercase tracking-wider text-fog/60">Категории</div>
            <div className="mt-1 flex flex-wrap gap-1">
              {categoryTerms.map((term) => (
                <span key={term.id} className="chip !text-[9px]">
                  {term.name}
                </span>
              ))}
              {categoryTerms.length === 0 && <span className="text-[10px] text-fog">Нет данных.</span>}
            </div>
          </div>
          <div className="rounded-xl border border-line bg-panel/40 p-3">
            <div className="text-[9px] uppercase tracking-wider text-fog/60">Теги</div>
            <div className="mt-1 flex flex-wrap gap-1">
              {tagTerms.map((term) => (
                <span key={term.id} className="chip !text-[9px]">
                  {term.name}
                </span>
              ))}
              {tagTerms.length === 0 && <span className="text-[10px] text-fog">Нет данных.</span>}
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-3">
        <Section title="Новая публикация" description="Локальная запись, CMS ещё не вызывается" className="xl:col-span-1">
          <ActionForm action={createPublicationAction} submitLabel="Добавить публикацию">
            <div>
              <label className="label" htmlFor="articleId">
                Статья
              </label>
              <select id="articleId" name="articleId" className="field" required defaultValue="">
                <option value="" disabled>
                  Выберите статью
                </option>
                {articles.map((article) => (
                  <option key={article.id} value={article.id}>
                    {article.title}
                  </option>
                ))}
              </select>
              {articles.length === 0 && (
                <p className="mt-1 text-[10px] text-amber">
                  Нет статей в статусах approved / cms-draft / scheduled / published.
                </p>
              )}
            </div>
            <div>
              <label className="label" htmlFor="scheduledAt">
                Планируемая дата
              </label>
              <input id="scheduledAt" name="scheduledAt" type="datetime-local" className="field" />
            </div>
            <div>
              <label className="label" htmlFor="note">
                Комментарий
              </label>
              <textarea id="note" name="note" className="field min-h-16" />
            </div>
            <p className="text-[10px] leading-relaxed text-fog">
              По умолчанию создаётся только draft. Перед созданием черновика в CMS проверяется slug
              и отсутствие дубликата.
            </p>
          </ActionForm>
        </Section>

        <div className="space-y-3 xl:col-span-2">
          {publications.map((publication) => {
            const readiness = readinessByPublication.get(publication.id);
            return (
            <div key={publication.id} className="panel p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <Link
                    href={`/articles/${publication.article.id}`}
                    className="text-sm font-medium text-paper hover:text-lime"
                  >
                    {truncate(publication.article.title, 80)}
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-fog">
                    <span className="font-mono uppercase">{publication.provider}</span>
                    <span>·</span>
                    <span className="font-mono">slug: {publication.article.slug}</span>
                    {publication.externalId && (
                      <>
                        <span>·</span>
                        <span className="font-mono">CMS ID: {publication.externalId}</span>
                      </>
                    )}
                    {publication.remoteStatus && (
                      <>
                        <span>·</span>
                        <span>remote: {publication.remoteStatus}</span>
                      </>
                    )}
                    <span>·</span>
                    <span>{formatDateTime(publication.updatedAt)}</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  <StatusBadge status={publication.status} kind="publication" />
                  {(() => {
                    const readiness = readinessByPublication.get(publication.id);
                    if (!readiness) return null;
                    return (
                      <>
                        <span
                          className={`chip !text-[8px] ${
                            readiness.readiness.ok
                              ? "!border-lime/30 !bg-lime/10 !text-lime"
                              : "!border-amber/30 !bg-amber/10 !text-amber"
                          }`}
                          title={readiness.readiness.missing.join("; ") || "Readiness пройден"}
                        >
                          {readiness.readiness.ok ? "READY" : "NOT READY"}
                        </span>
                        <span
                          className={`chip !text-[8px] ${
                            readiness.readiness.productionReady
                              ? "!border-lime/30 !bg-lime/10 !text-lime"
                              : "!border-rose/30 !bg-rose/10 !text-rose"
                          }`}
                          title="productionReady"
                        >
                          prod: {readiness.readiness.productionReady ? "true" : "false"}
                        </span>
                      </>
                    );
                  })()}
                </div>
              </div>

              {readiness && (
                <details className="mt-2 rounded-lg border border-line-soft bg-ink/30 p-2.5">
                  <summary className="cursor-pointer text-[10px] text-fog-2 hover:text-paper">
                    Readiness: {readiness.readiness.ok ? "READY" : "NOT READY"} · productionReady:{" "}
                    {readiness.readiness.productionReady ? "true" : "false"}
                  </summary>
                  <div className="mt-2 space-y-1">
                    {readiness.readiness.checks.map((check) => (
                      <div key={check.key} className="text-[9px] leading-relaxed">
                        <span className={check.ok ? "text-lime" : "text-amber"}>
                          {check.ok ? "✓" : "•"} {check.label}
                          {check.productionOnly ? " (production)" : ""}
                        </span>
                        <span className="text-fog/60"> — {check.detail}</span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 border-t border-line-soft pt-2">
                    <div className="font-mono text-[8px] uppercase tracking-wider text-violet">
                      Article / Critic readiness
                    </div>
                    <div className="mt-1 text-[9px] leading-relaxed text-fog-2">
                      {readiness.articleReadiness.ok ? "READY" : "NOT READY"}
                      {readiness.articleReadiness.missing.length > 0
                        ? ` — не хватает: ${readiness.articleReadiness.missing.join("; ")}`
                        : ""}
                    </div>
                  </div>
                </details>
              )}

              {publication.confirmationNote && (
                <p className="mt-2 rounded-lg border border-line-soft bg-ink/30 p-2.5 text-[10px] leading-relaxed text-fog-2">
                  {publication.confirmationNote}
                </p>
              )}

              <div className="mt-2 flex flex-wrap gap-2 text-[10px]">
                {publication.previewUrl && (
                  <a
                    href={publication.previewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-cyan hover:underline"
                  >
                    Ссылка предпросмотра
                  </a>
                )}
                {publication.externalUrl && (
                  <a
                    href={publication.externalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-lime hover:underline"
                  >
                    Открыть в CMS
                  </a>
                )}
                {publication.featuredMediaId && (
                  <span className="font-mono text-fog/60">
                    media ID: {publication.featuredMediaId}
                  </span>
                )}
                {publication.lastCheckedAt && (
                  <span className="text-fog/60">
                    статус проверен {formatDateTime(publication.lastCheckedAt)}
                  </span>
                )}
              </div>

              {publication.responseJson && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[9px] text-fog hover:text-fog-2">
                    Ответ CMS
                  </summary>
                  <pre className="mt-1 max-h-40 overflow-auto rounded-lg border border-line-soft bg-ink/50 p-2 text-[9px] leading-relaxed text-fog-2">
                    {publication.responseJson}
                  </pre>
                </details>
              )}

              <div className="mt-3 flex flex-wrap items-start gap-2 border-t border-line-soft pt-3">
                {!publication.externalId &&
                  !["published", "cancelled"].includes(publication.status) && (
                    <ActionButton
                      action={createCmsDraftAction}
                      fields={{ publicationId: publication.id, expectedStatus: publication.status }}
                      label="Создать черновик"
                      variant="primary"
                    />
                  )}

                {publication.externalId && publication.remoteStatus !== "publish" && (
                  <ActionButton
                    action={updateCmsDraftAction}
                    fields={{ publicationId: publication.id, expectedStatus: publication.status }}
                    label="Обновить черновик"
                  />
                )}

                {publication.externalId && publication.remoteStatus === "publish" && (
                  <ActionForm action={updateCmsDraftAction} submitLabel="Обновить опубликованное">
                    <input type="hidden" name="publicationId" value={publication.id} />
                    <input type="hidden" name="expectedStatus" value={publication.status} />
                    <input
                      name="confirmation"
                      className="field font-mono"
                      placeholder={`ПОДТВЕРЖДАЮ ОБНОВЛЕНИЕ: ${publication.article.slug}`}
                    />
                    <p className="text-[9px] text-amber">
                      Обновление опубликованного материала требует точной фразы подтверждения.
                    </p>
                  </ActionForm>
                )}

                {publication.externalId && publication.remoteStatus !== "publish" && (
                  <ActionForm action={scheduleCmsPublicationAction} submitLabel="Запланировать">
                    <input type="hidden" name="publicationId" value={publication.id} />
                    <input type="hidden" name="expectedStatus" value={publication.status} />
                    <input
                      type="datetime-local"
                      name="scheduledAt"
                      className="field"
                      defaultValue={
                        publication.scheduledAt
                          ? localDateTimeValue(publication.scheduledAt)
                          : ""
                      }
                      required
                    />
                    <input name="note" className="field" placeholder="Комментарий к плану" />
                  </ActionForm>
                )}

                {publication.externalId && publication.remoteStatus !== "publish" && (
                  <PublishDialog
                    action={publishCmsPublicationAction}
                    publicationId={publication.id}
                    expectedStatus={publication.status}
                    slug={publication.article.slug}
                    confirmationRequired={settings.publishConfirmationRequired}
                  />
                )}

                {publication.externalId && (
                  <ActionButton
                    action={refreshPublicationStatusAction}
                    fields={{ publicationId: publication.id, expectedStatus: publication.status }}
                    label="Текущий статус"
                  />
                )}

                {publication.externalId &&
                  publication.article.images.length > 0 && (
                    <details className="w-full rounded-lg border border-line-soft bg-ink/20 p-2">
                      <summary className="cursor-pointer text-[10px] text-cyan hover:underline">
                        Загрузить изображение
                      </summary>
                      <ActionForm action={uploadCmsImageAction} submitLabel="Загрузить в CMS" className="mt-2">
                        <input type="hidden" name="publicationId" value={publication.id} />
                        <input type="hidden" name="expectedStatus" value={publication.status} />
                        <select name="imageId" className="field" required>
                          {publication.article.images.map((image) => (
                            <option key={image.id} value={image.id}>
                              {image.title}
                            </option>
                          ))}
                        </select>
                      </ActionForm>
                    </details>
                  )}

                {!["published", "cancelled"].includes(publication.status) && (
                  <div className="w-full">
                    <ActionForm action={returnPublicationAction} submitLabel="Вернуть на доработку">
                      <input type="hidden" name="publicationId" value={publication.id} />
                      <input type="hidden" name="expectedStatus" value={publication.status} />
                      <textarea
                        name="reason"
                        className="field min-h-14"
                        placeholder="Что исправить в материале?"
                        aria-label="Причина возврата публикации на доработку"
                        required
                      />
                    </ActionForm>
                  </div>
                )}

                {!["published", "cancelled"].includes(publication.status) && (
                  <ActionButton
                    action={cancelPublicationAction}
                    fields={{ publicationId: publication.id, expectedStatus: publication.status }}
                    label="Отменить локально"
                    variant="danger"
                    confirmText="Отменить локальную публикацию? В CMS ничего не будет удалено."
                  />
                )}
              </div>
            </div>
            );
          })}
          {publications.length === 0 && (
            <EmptyState
              title="Публикаций пока нет"
              description="Добавьте локальную публикацию, затем создайте черновик в WordPress."
            />
          )}
        </div>
      </div>
    </div>
  );
}
