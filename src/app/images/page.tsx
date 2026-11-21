import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatRelative } from "@/lib/format";
import {
  IMAGE_ASPECT_RATIOS,
  IMAGE_FORMATS,
  IMAGE_PROHIBITIONS,
  IMAGE_PURPOSES,
  IMAGE_PURPOSE_LABELS,
} from "@/lib/image-types";
import { IMAGE_SOURCE_TYPES, IMAGE_SOURCE_TYPE_META } from "@/lib/environments";
import { getImageProviderSettings } from "@/lib/image-settings";
import {
  createImageAssetAction,
  findImageOnlineAction,
  generateImageAction,
  generateImageVariantAction,
  planImagesForArticleAction,
  setImageStatusAction,
  updateImagePromptAction,
  uploadImageAction,
  useRealScreenshotAction,
} from "@/actions/images";
import { ActionButton, ActionForm } from "@/components/action-form";
import { PageHeader, Section, StatusBadge, EmptyState } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Изображения" };

export default async function ImagesPage() {
  const project = await getDefaultProject();
  const [images, articles, provider] = await Promise.all([
    prisma.imageAsset.findMany({
      where: { projectId: project.id },
      include: {
        article: { select: { id: true, title: true } },
        variants: { select: { id: true, title: true, status: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.article.findMany({
      where: { projectId: project.id },
      orderBy: { updatedAt: "desc" },
      select: { id: true, title: true },
    }),
    getImageProviderSettings(project.id),
  ]);

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Изображения"
        title="Visual-director и провайдер изображений"
        description="План визуалов, проверка допустимости, генерация через настроенного провайдера, поиск, загрузка своих файлов и утверждение. Секретный ключ хранится только в .env."
        actions={
          <>
            <Link href="/settings" className="btn">
              Настройки провайдера
            </Link>
            <Link href="/articles" className="btn">
              К статьям
            </Link>
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-line bg-panel/50 px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-fog/60">Провайдер</div>
          <div className="mt-0.5 font-mono text-[11px] text-fog-2">{provider.provider}</div>
        </div>
        <div className="rounded-xl border border-line bg-panel/50 px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-fog/60">Модель</div>
          <div className="mt-0.5 font-mono text-[11px] text-fog-2">{provider.model}</div>
        </div>
        <div className="rounded-xl border border-line bg-panel/50 px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-fog/60">Ключ в .env</div>
          <div className={`mt-0.5 font-mono text-[11px] ${provider.apiKeyConfigured ? "text-lime" : "text-amber"}`}>
            {provider.apiKeyConfigured ? "настроен" : "не настроен"}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-panel/50 px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-fog/60">Генерация</div>
          <div className={`mt-0.5 font-mono text-[11px] ${provider.generationEnabled ? "text-lime" : "text-amber"}`}>
            {provider.generationEnabled ? "разрешена" : "отключена"}
          </div>
        </div>
      </div>

      <div className="mb-5 rounded-xl border border-amber/20 bg-amber/[0.05] p-4">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-amber">
          Ограничения visual-director
        </div>
        <ul className="mt-1 grid gap-1 text-[10px] leading-relaxed text-amber/90 sm:grid-cols-2">
          {IMAGE_PROHIBITIONS.map((rule) => (
            <li key={rule}>• {rule}</li>
          ))}
        </ul>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-1">
          <Section title="План visual-director" description="Определить визуалы по статье">
            <ActionForm action={planImagesForArticleAction} submitLabel="Спланировать визуалы" variant="primary">
              <div>
                <label className="label" htmlFor="plan-article">
                  Статья
                </label>
                <select id="plan-article" name="articleId" className="field" required>
                  <option value="">Выберите статью</option>
                  {articles.map((article) => (
                    <option key={article.id} value={article.id}>
                      {article.title}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-[9px] leading-relaxed text-fog/60">
                Visual-director проверит, нужно ли изображение, его назначение, формат, место,
                соотношение сторон, допустимость генерации и необходимость реального скриншота.
              </p>
            </ActionForm>
          </Section>

          <Section title="Новый ассет" description="Промпт, назначение и ограничения">
            <ActionForm action={createImageAssetAction} submitLabel="Добавить в план">
              <div>
                <label className="label" htmlFor="title">
                  Название
                </label>
                <input id="title" name="title" className="field" required />
              </div>
              <div>
                <label className="label" htmlFor="articleId">
                  Статья
                </label>
                <select id="articleId" name="articleId" className="field" defaultValue="">
                  <option value="">Без статьи</option>
                  {articles.map((article) => (
                    <option key={article.id} value={article.id}>
                      {article.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label" htmlFor="purpose">
                    Назначение / тип
                  </label>
                  <select id="purpose" name="purpose" className="field" defaultValue="explanation">
                    {IMAGE_PURPOSES.map((purpose) => (
                      <option key={purpose} value={purpose}>
                        {IMAGE_PURPOSE_LABELS[purpose]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="aspectRatio">
                    Соотношение
                  </label>
                  <select id="aspectRatio" name="aspectRatio" className="field" defaultValue="16:9">
                    {IMAGE_ASPECT_RATIOS.map((ratio) => (
                      <option key={ratio} value={ratio}>
                        {ratio}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="format">
                    Формат
                  </label>
                  <select id="format" name="format" className="field" defaultValue="webp">
                    {IMAGE_FORMATS.map((format) => (
                      <option key={format} value={format}>
                        {format}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="sourceType">
                    Тип изображения
                  </label>
                  <select id="sourceType" name="sourceType" className="field" defaultValue="GENERATED">
                    {IMAGE_SOURCE_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {IMAGE_SOURCE_TYPE_META[type].label} — {IMAGE_SOURCE_TYPE_META[type].description}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="status">
                    Статус
                  </label>
                  <select id="status" name="status" className="field" defaultValue="planned">
                    <option value="planned">Запланировано</option>
                    <option value="prompt_ready">Промпт готов</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="label" htmlFor="placement">
                  Место в статье
                </label>
                <input id="placement" name="placement" className="field" placeholder="После раздела…" />
              </div>
              <div>
                <label className="label" htmlFor="prompt">
                  Промпт
                </label>
                <textarea
                  id="prompt"
                  name="prompt"
                  className="field min-h-24"
                  placeholder="Композиция, стиль, что не изображать"
                />
              </div>
              <div>
                <label className="label" htmlFor="negativePrompt">
                  Негативный промпт
                </label>
                <textarea
                  id="negativePrompt"
                  name="negativePrompt"
                  className="field min-h-14"
                  defaultValue={IMAGE_PROHIBITIONS.join("; ")}
                />
              </div>
              <div>
                <label className="label" htmlFor="alt">
                  Alt-текст
                </label>
                <input id="alt" name="alt" className="field" />
              </div>
              <div>
                <label className="label" htmlFor="caption">
                  Подпись
                </label>
                <input id="caption" name="caption" className="field" />
              </div>
              <label className="flex items-start gap-2 rounded-lg border border-line-soft bg-ink/30 p-2.5 text-[10px] text-fog-2">
                <input type="checkbox" name="generationAllowed" value="on" defaultChecked className="mt-0.5" />
                <span>Генерация допустима</span>
              </label>
              <label className="flex items-start gap-2 rounded-lg border border-line-soft bg-ink/30 p-2.5 text-[10px] text-fog-2">
                <input type="checkbox" name="useRealScreenshot" value="on" className="mt-0.5" />
                <span>Нужен реальный скриншот вместо генерации</span>
              </label>
              <input
                name="screenshotReason"
                className="field"
                placeholder="Почему нужен реальный скриншот"
                aria-label="Причина использования реального скриншота"
              />
            </ActionForm>
          </Section>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:col-span-2">
          {images.map((image) => (
            <div key={image.id} className="panel overflow-hidden">
              <div className="relative aspect-[16/9] overflow-hidden border-b border-line bg-[radial-gradient(circle_at_30%_30%,rgba(201,242,107,0.18),transparent_45%),radial-gradient(circle_at_75%_70%,rgba(103,232,249,0.14),transparent_50%),#0b1017]">
                {image.previewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={image.previewUrl}
                    alt={image.alt ?? image.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="absolute inset-0 grid place-items-center">
                    <div className="text-center">
                      <div className="mx-auto mb-2 grid h-10 w-10 place-items-center rounded-lg border border-line bg-ink/60 text-fog">
                        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.4">
                          <rect x="3" y="4" width="18" height="16" rx="2" />
                          <circle cx="9" cy="10" r="1.6" />
                          <path d="m21 16-4.5-4.5L9 19" />
                        </svg>
                      </div>
                      <div className="font-mono text-[9px] uppercase tracking-wider text-fog/50">
                        {image.filePath ? "file attached" : "preview unavailable"}
                      </div>
                    </div>
                  </div>
                )}
                <div className="absolute left-2 top-2 flex flex-wrap gap-1">
                  <StatusBadge status={image.status} kind="image" />
                  {image.variantOfId && <span className="chip !text-[8px]">вариант</span>}
                  <span className="chip !text-[8px]">{image.sourceType}</span>
                  <span
                    className={`chip !text-[8px] ${
                      image.productionReady
                        ? "!border-lime/30 !bg-lime/10 !text-lime"
                        : "!border-rose/30 !bg-rose/10 !text-rose"
                    }`}
                  >
                    prod: {image.productionReady ? "true" : "false"}
                  </span>
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-sm font-medium text-paper">{image.title}</div>
                <div className="mt-1 text-[10px] text-fog">
                  {image.article ? (
                    <Link href={`/articles/${image.article.id}`} className="hover:text-lime">
                      {image.article.title}
                    </Link>
                  ) : (
                    "Без статьи"
                  )}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1 text-[9px] text-fog/70">
                  <span>Тип: {IMAGE_PURPOSE_LABELS[image.purpose as keyof typeof IMAGE_PURPOSE_LABELS] ?? image.purpose}</span>
                  <span>Формат: {image.format}</span>
                  <span>Соотношение: {image.aspectRatio}</span>
                  <span>Место: {image.placement ?? "—"}</span>
                  <span className="col-span-2">Провайдер: {image.provider}{image.model ? ` · ${image.model}` : ""}</span>
                  <span className="col-span-2">Файл: {image.filePath ?? "—"}</span>
                  {image.webFile && image.webFile !== image.filePath && (
                    <span className="col-span-2">Web-версия: {image.webFile}</span>
                  )}
                  <span className="col-span-2">Параметры: {image.parameters ?? "—"}</span>
                  {image.sourceUrl && (
                    <span className="col-span-2 truncate">Источник: {image.sourceUrl}</span>
                  )}
                  {image.license && <span className="col-span-2">Лицензия: {image.license}</span>}
                </div>
                {image.useRealScreenshot && (
                  <p className="mt-2 rounded border border-amber/20 bg-amber/[0.06] p-2 text-[9px] leading-relaxed text-amber">
                    Нужен реальный скриншот: {image.screenshotReason ?? "без пояснения"}.
                  </p>
                )}
                {image.prompt && (
                  <p className="mt-2 line-clamp-3 text-[10px] leading-relaxed text-fog-2">
                    {image.prompt}
                  </p>
                )}
                {image.alt && <p className="mt-1 text-[9px] text-fog/60">alt: {image.alt}</p>}
                {image.caption && <p className="text-[9px] text-fog/60">подпись: {image.caption}</p>}

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {image.generationAllowed && !image.useRealScreenshot && (
                    <ActionButton
                      action={generateImageAction}
                      fields={{ imageId: image.id }}
                      label="Сгенерировать"
                      variant="primary"
                    />
                  )}
                  {image.prompt && (
                    <ActionButton
                      action={generateImageVariantAction}
                      fields={{ imageId: image.id }}
                      label="Создать ещё вариант"
                    />
                  )}
                  <ActionButton
                    action={findImageOnlineAction}
                    fields={{ imageId: image.id }}
                    label="Найти в интернете"
                  />
                  {["generated", "ready"].includes(image.status) && (
                    <ActionButton
                      action={setImageStatusAction}
                      fields={{ imageId: image.id, toStatus: "approved", expectedStatus: image.status }}
                      label="Утвердить"
                      variant="primary"
                    />
                  )}
                  {!["approved", "rejected"].includes(image.status) && (
                    <ActionButton
                      action={setImageStatusAction}
                      fields={{ imageId: image.id, toStatus: "rejected", expectedStatus: image.status }}
                      label="Отклонить"
                      variant="danger"
                    />
                  )}
                  {image.status === "rejected" && (
                    <ActionButton
                      action={setImageStatusAction}
                      fields={{ imageId: image.id, toStatus: "planned", expectedStatus: image.status }}
                      label="Вернуть в план"
                    />
                  )}
                </div>

                <details className="mt-2 border-t border-line-soft pt-2">
                  <summary className="cursor-pointer text-[10px] text-cyan hover:underline">
                    Изменить промпт и параметры
                  </summary>
                  <ActionForm action={updateImagePromptAction} submitLabel="Сохранить промпт" className="mt-2">
                    <input type="hidden" name="imageId" value={image.id} />
                    <textarea
                      name="prompt"
                      className="field min-h-16"
                      defaultValue={image.prompt ?? ""}
                      placeholder="Промпт"
                      aria-label="Промпт изображения"
                    />
                    <textarea
                      name="negativePrompt"
                      className="field min-h-12"
                      defaultValue={image.negativePrompt ?? ""}
                      placeholder="Негативный промпт"
                      aria-label="Негативный промпт изображения"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        name="purpose"
                        className="field"
                        defaultValue={image.purpose}
                        aria-label="Назначение изображения"
                      >
                        {IMAGE_PURPOSES.map((purpose) => (
                          <option key={purpose} value={purpose}>
                            {IMAGE_PURPOSE_LABELS[purpose]}
                          </option>
                        ))}
                      </select>
                      <select
                        name="aspectRatio"
                        className="field"
                        defaultValue={image.aspectRatio}
                        aria-label="Соотношение сторон изображения"
                      >
                        {IMAGE_ASPECT_RATIOS.map((ratio) => (
                          <option key={ratio} value={ratio}>
                            {ratio}
                          </option>
                        ))}
                      </select>
                      <input
                        name="placement"
                        className="field"
                        defaultValue={image.placement ?? ""}
                        placeholder="Место"
                        aria-label="Место изображения в статье"
                      />
                      <input
                        name="alt"
                        className="field"
                        defaultValue={image.alt ?? ""}
                        placeholder="Alt"
                        aria-label="Alt-текст изображения"
                      />
                      <input
                        name="caption"
                        className="field col-span-2"
                        defaultValue={image.caption ?? ""}
                        placeholder="Подпись"
                        aria-label="Подпись изображения"
                      />
                    </div>
                  </ActionForm>
                </details>

                <details className="mt-2 border-t border-line-soft pt-2">
                  <summary className="cursor-pointer text-[10px] text-cyan hover:underline">
                    Загрузить своё изображение
                  </summary>
                  <ActionForm
                    action={uploadImageAction}
                    submitLabel="Загрузить"
                    className="mt-2"
                  >
                    <input type="hidden" name="imageId" value={image.id} />
                    <input
                      type="file"
                      name="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="field"
                      aria-label="Файл изображения для загрузки"
                      required
                    />
                    <input
                      name="alt"
                      className="field"
                      defaultValue={image.alt ?? ""}
                      placeholder="Alt"
                      aria-label="Alt-текст загружаемого изображения"
                    />
                    <input
                      name="caption"
                      className="field"
                      defaultValue={image.caption ?? ""}
                      placeholder="Подпись"
                      aria-label="Подпись загружаемого изображения"
                    />
                  </ActionForm>
                </details>

                <details className="mt-2 border-t border-line-soft pt-2">
                  <summary className="cursor-pointer text-[10px] text-cyan hover:underline">
                    Использовать реальный скриншот
                  </summary>
                  <ActionForm action={useRealScreenshotAction} submitLabel="Отметить скриншот" className="mt-2">
                    <input type="hidden" name="imageId" value={image.id} />
                    <input
                      name="sourceUrl"
                      className="field"
                      placeholder="URL интерфейса"
                      aria-label="URL реального интерфейса для скриншота"
                    />
                    <textarea
                      name="reason"
                      className="field min-h-12"
                      defaultValue={image.screenshotReason ?? ""}
                      placeholder="Почему нужен реальный скриншот"
                      aria-label="Причина использования реального скриншота"
                    />
                  </ActionForm>
                </details>

                <div className="mt-2 font-mono text-[9px] text-fog/40">
                  {image.provider} · {formatRelative(image.createdAt)}
                  {image.variants.length > 0 ? ` · вариантов: ${image.variants.length}` : ""}
                </div>
              </div>
            </div>
          ))}
          {images.length === 0 && (
            <div className="sm:col-span-2">
              <EmptyState
                title="Ассетов пока нет"
                description="Запустите visual-director для статьи или добавьте ассет вручную."
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
