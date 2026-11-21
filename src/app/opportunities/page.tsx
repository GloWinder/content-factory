import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatNumber, truncate } from "@/lib/format";
import {
  addPainCommentAction,
  createDirectionFromPainAction,
  createTopicFromPainAction,
  excludePainAction,
  mergePainsAction,
  requestPainResearchAction,
  splitPainAction,
  updatePainCardAction,
} from "@/actions/opportunities";
import { ActionForm } from "@/components/action-form";
import {
  EmptyState,
  PageHeader,
  Priority,
  Section,
  StatCard,
} from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Матрица возможностей" };

const EVIDENCE_TONES: Record<string, string> = {
  FOUND: "border-lime/25 bg-lime/10 text-lime",
  INFERRED: "border-cyan/25 bg-cyan/10 text-cyan",
  EXPERT: "border-violet/25 bg-violet/10 text-violet",
  UNKNOWN: "border-amber/25 bg-amber/10 text-amber",
};

const INTENT_LABELS: Record<string, string> = {
  informational: "информационный",
  commercial: "коммерческий",
  transactional: "транзакционный",
  navigational: "навигационный",
  comparative: "сравнительный",
};

function Evidence({ level }: { level: string }) {
  return (
    <span
      className={`inline-flex rounded-full border px-1.5 py-0.5 font-mono text-[8px] ${
        EVIDENCE_TONES[level] ?? "border-line bg-white/5 text-fog-2"
      }`}
    >
      {level}
    </span>
  );
}

function num(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export default async function OpportunitiesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const one = (key: string) => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };

  const project = await getDefaultProject();
  const showExcluded = one("showExcluded") === "1";
  const showMerged = one("showMerged") === "1";
  const segment = one("segment") ?? "";
  const productId = one("productId") ?? "";
  const directionId = one("directionId") ?? "";
  const competitorId = one("competitorId") ?? "";
  const intent = one("intent") ?? "";
  const evidence = one("evidence") ?? "";
  const minSeverity = one("minSeverity");
  const minFrequency = one("minFrequency");
  const minPriority = one("minPriority");

  const where: Prisma.PainPointWhereInput = {
    projectId: project.id,
    ...(showExcluded ? {} : { excluded: false }),
    ...(showMerged ? {} : { mergedIntoId: null }),
    ...(segment
      ? {
          OR: [{ segment }, { audience: { name: segment } }],
        }
      : {}),
    ...(productId ? { productId } : {}),
    ...(directionId ? { directionId } : {}),
    ...(competitorId ? { solutions: { some: { competitorId } } } : {}),
    ...(intent ? { searchIntent: intent } : {}),
    ...(evidence ? { evidenceLevel: evidence } : {}),
    ...(minSeverity ? { severity: { gte: num(minSeverity, 1) } } : {}),
    ...(minFrequency ? { frequency: { gte: num(minFrequency, 0) } } : {}),
    ...(minPriority ? { priority: { gte: num(minPriority, 1) } } : {}),
  };

  const [
    pains,
    allPains,
    audiences,
    products,
    directions,
    competitors,
    channels,
    segments,
    intents,
    brand,
    excludedCount,
  ] = await Promise.all([
    prisma.painPoint.findMany({
      where,
      include: {
        audience: { select: { name: true } },
        need: { select: { title: true } },
        product: { select: { name: true } },
        direction: { select: { name: true } },
        topic: { select: { id: true, title: true } },
        keywords: {
          include: {
            keyword: { select: { phrase: true, frequency: true, intent: true } },
          },
        },
        solutions: {
          include: { competitor: { select: { name: true } } },
        },
        mergedFrom: { select: { id: true, title: true } },
        splitFrom: { select: { title: true } },
      },
      orderBy: [{ priority: "desc" }, { severity: "desc" }, { frequency: "desc" }],
      take: 50,
    }),
    prisma.painPoint.findMany({
      where: {
        projectId: project.id,
        excluded: false,
        mergedIntoId: null,
      },
      select: { id: true, title: true },
      orderBy: { title: "asc" },
      take: 300,
    }),
    prisma.audience.findMany({
      where: { projectId: project.id },
      select: { name: true },
      orderBy: { name: "asc" },
    }),
    prisma.product.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.direction.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.competitor.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.channel.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.painPoint.findMany({
      where: { projectId: project.id },
      select: { segment: true },
      distinct: ["segment"],
    }),
    prisma.painPoint.findMany({
      where: { projectId: project.id },
      select: { searchIntent: true },
      distinct: ["searchIntent"],
    }),
    prisma.brandProfile.findUnique({ where: { projectId: project.id } }),
    prisma.painPoint.count({ where: { projectId: project.id, excluded: true } }),
  ]);

  const segmentOptions = [
    ...new Set([
      ...segments.map((row) => row.segment).filter(Boolean),
      ...audiences.map((row) => row.name),
    ]),
  ].sort() as string[];
  const intentOptions = intents
    .map((row) => row.searchIntent)
    .filter(Boolean) as string[];

  const foundCount = pains.filter((pain) => pain.evidenceLevel === "FOUND").length;
  const highPriority = pains.filter((pain) => pain.priority >= 4).length;
  const withMaterial = pains.filter(
    (pain) => pain.topic || pain.possibleMaterial,
  ).length;

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Матрица возможностей"
        title="Боли → потребности → контент и оффер"
        description="Сводная матрица по болям аудитории: контекст, запросы, конкуренты и их решения, пробелы, экспертиза, возможный материал и продуктовый оффер. Все выводы сохраняют степень подтверждения."
        actions={
          <>
            <Link href="/market" className="btn">
              Рынок
            </Link>
            <Link href="/research/wizard" className="btn btn-primary">
              Новое исследование
            </Link>
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Болей в выборке" value={pains.length} hint="С учётом фильтров" />
        <StatCard label="Приоритет P4–P5" value={highPriority} accent="amber" />
        <StatCard label="FOUND" value={foundCount} accent="lime" hint="Прямо подтверждено" />
        <StatCard label="С материалом" value={withMaterial} accent="cyan" />
        <StatCard label="Исключено" value={excludedCount} accent="rose" />
      </div>

      <div className="mb-5">
        <Section title="Фильтры" description="Срез матрицы под задачу">
          <form method="get" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
            <div>
              <label className="label" htmlFor="segment">
                Сегмент
              </label>
              <select id="segment" name="segment" className="field" defaultValue={segment}>
                <option value="">Все</option>
                {segmentOptions.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="productId">
                Продукт
              </label>
              <select id="productId" name="productId" className="field" defaultValue={productId}>
                <option value="">Все</option>
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="directionId">
                Направление
              </label>
              <select
                id="directionId"
                name="directionId"
                className="field"
                defaultValue={directionId}
              >
                <option value="">Все</option>
                {directions.map((direction) => (
                  <option key={direction.id} value={direction.id}>
                    {direction.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="competitorId">
                Конкурент
              </label>
              <select
                id="competitorId"
                name="competitorId"
                className="field"
                defaultValue={competitorId}
              >
                <option value="">Все</option>
                {competitors.map((competitor) => (
                  <option key={competitor.id} value={competitor.id}>
                    {competitor.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="intent">
                Интент
              </label>
              <select id="intent" name="intent" className="field" defaultValue={intent}>
                <option value="">Все</option>
                {intentOptions.map((value) => (
                  <option key={value} value={value}>
                    {INTENT_LABELS[value] ?? value}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="minSeverity">
                Уровень боли от
              </label>
              <select
                id="minSeverity"
                name="minSeverity"
                className="field"
                defaultValue={minSeverity ?? ""}
              >
                <option value="">Любой</option>
                {[5, 4, 3, 2, 1].map((value) => (
                  <option key={value} value={value}>
                    S{value}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="minFrequency">
                Частотность от
              </label>
              <input
                id="minFrequency"
                name="minFrequency"
                type="number"
                min={0}
                className="field"
                defaultValue={minFrequency ?? ""}
              />
            </div>
            <div>
              <label className="label" htmlFor="minPriority">
                Приоритет от
              </label>
              <select
                id="minPriority"
                name="minPriority"
                className="field"
                defaultValue={minPriority ?? ""}
              >
                <option value="">Любой</option>
                {[5, 4, 3, 2, 1].map((value) => (
                  <option key={value} value={value}>
                    P{value}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="evidence">
                Подтверждение
              </label>
              <select id="evidence" name="evidence" className="field" defaultValue={evidence}>
                <option value="">Любое</option>
                {["FOUND", "INFERRED", "EXPERT", "UNKNOWN"].map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-end gap-3 pb-1 text-[10px] text-fog-2">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  name="showExcluded"
                  value="1"
                  defaultChecked={showExcluded}
                  className="accent-lime"
                />
                Исключённые
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  name="showMerged"
                  value="1"
                  defaultChecked={showMerged}
                  className="accent-lime"
                />
                Объединённые
              </label>
            </div>
            <div className="flex items-end gap-2">
              <button type="submit" className="btn btn-primary">
                Применить
              </button>
              <Link href="/opportunities" className="btn">
                Сброс
              </Link>
            </div>
          </form>
        </Section>
      </div>

      {pains.length === 0 ? (
        <EmptyState
          title="Болей по фильтру нет"
          description="Измените фильтры или запустите комплексное исследование, чтобы собрать боли, потребности и конкурентов."
          action={
            <Link href="/research/wizard" className="btn btn-primary !text-[11px]">
              Открыть мастер
            </Link>
          }
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table matrix-table">
            <thead>
              <tr>
                <th className="min-w-[200px]">Боль</th>
                <th>Сегмент</th>
                <th>Контекст</th>
                <th>Потребность</th>
                <th>Запросы Wordstat</th>
                <th>Частотность</th>
                <th>Интент</th>
                <th>Конкуренты</th>
                <th>Решения конкурентов</th>
                <th>Сильные стороны</th>
                <th>Слабые стороны</th>
                <th>Незакрытые вопросы</th>
                <th>Наша экспертиза</th>
                <th>Возможный материал</th>
                <th>Продуктовый оффер</th>
                <th>Приоритет</th>
                <th className="min-w-[150px]">Действия</th>
              </tr>
            </thead>
            <tbody>
              {pains.map((pain) => {
                const competitorNames = [
                  ...new Set(pain.solutions.map((solution) => solution.competitor.name)),
                ];
                const solutionTitles = pain.solutions.map((solution) => solution.title);
                const keywordRows = pain.keywords.map((link) => link.keyword);
                const queries = keywordRows
                  .slice(0, 3)
                  .map((keyword) => `${keyword.phrase} (${formatNumber(keyword.frequency)})`);
                const expertise = pain.expertise ?? brand?.expertiseAreas ?? null;

                return (
                  <tr key={pain.id} className={pain.excluded ? "opacity-60" : ""}>
                    <td className="align-top">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-medium text-paper">{pain.title}</span>
                        <Evidence level={pain.evidenceLevel} />
                        {pain.mergedFrom.length > 0 && (
                          <span className="chip !text-[8px]">+{pain.mergedFrom.length} объединено</span>
                        )}
                        {pain.splitFrom && <span className="chip !text-[8px]">ответвление</span>}
                      </div>
                      {pain.description && (
                        <p className="mt-1 text-[10px] leading-relaxed text-fog">
                          {truncate(pain.description, 160)}
                        </p>
                      )}
                      {pain.expertComment && (
                        <p className="mt-1 rounded border border-violet/20 bg-violet/[0.06] p-1.5 text-[9px] leading-relaxed text-violet">
                          Эксперт: {truncate(pain.expertComment, 180)}
                        </p>
                      )}
                      {pain.excluded && (
                        <div className="mt-1 text-[9px] text-rose">
                          исключено: {pain.exclusionReason ?? "без причины"}
                        </div>
                      )}
                    </td>
                    <td className="text-[10px] text-fog">{pain.segment ?? pain.audience?.name ?? "TODO"}</td>
                    <td className="max-w-[180px] text-[10px] text-fog">
                      {pain.context ?? "TODO"}
                    </td>
                    <td className="max-w-[180px] text-[10px] text-fog">
                      {pain.need?.title ?? "TODO"}
                    </td>
                    <td className="max-w-[220px] text-[10px] text-fog">
                      {queries.length > 0 ? queries.join("; ") : "TODO"}
                      {keywordRows.length > 3 && (
                        <div className="text-[9px] text-fog/50">ещё {keywordRows.length - 3}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap font-mono text-[10px] text-lime">
                      {formatNumber(pain.frequency)}
                    </td>
                    <td className="text-[10px] text-fog">
                      {pain.searchIntent
                        ? INTENT_LABELS[pain.searchIntent] ?? pain.searchIntent
                        : "TODO"}
                    </td>
                    <td className="max-w-[160px] text-[10px] text-fog">
                      {competitorNames.length > 0 ? competitorNames.join(", ") : "TODO"}
                    </td>
                    <td className="max-w-[200px] text-[10px] text-fog">
                      {solutionTitles.length > 0 ? solutionTitles.join("; ") : "TODO"}
                    </td>
                    <td className="max-w-[160px] text-[10px] text-lime/80">
                      {pain.solutionStrengths ?? "TODO"}
                    </td>
                    <td className="max-w-[160px] text-[10px] text-rose/80">
                      {pain.solutionWeaknesses ?? "TODO"}
                    </td>
                    <td className="max-w-[180px] text-[10px] text-fog">
                      {pain.openQuestions ?? "TODO"}
                    </td>
                    <td className="max-w-[180px] text-[10px] text-violet/80">
                      {expertise ?? "TODO"}
                    </td>
                    <td className="max-w-[180px] text-[10px] text-fog">
                      {pain.topic ? (
                        <Link href={`/topics/${pain.topic.id}`} className="text-cyan hover:underline">
                          {pain.topic.title}
                        </Link>
                      ) : (
                        pain.possibleMaterial ?? "TODO"
                      )}
                    </td>
                    <td className="max-w-[160px] text-[10px] text-fog">
                      {pain.possibleOffer ?? pain.product?.name ?? "TODO"}
                    </td>
                    <td>
                      <Priority value={pain.priority} />
                    </td>
                    <td className="align-top">
                      <details>
                        <summary className="cursor-pointer text-[10px] text-cyan hover:underline">
                          Открыть
                        </summary>
                        <div className="mt-2 w-[360px] space-y-4 rounded-lg border border-line bg-panel p-3">
                          <ActionForm
                            action={createDirectionFromPainAction}
                            submitLabel="Создать направление"
                            variant="default"
                          >
                            <input type="hidden" name="painId" value={pain.id} />
                            <input
                              name="name"
                              className="field"
                              placeholder="Название направления"
                              defaultValue={pain.segment ?? pain.title}
                              aria-label="Название направления из боли"
                              required
                            />
                            <select
                              name="priority"
                              className="field"
                              defaultValue="3"
                              aria-label="Приоритет направления из боли"
                            >
                              {[5, 4, 3, 2, 1].map((value) => (
                                <option key={value} value={value}>
                                  P{value}
                                </option>
                              ))}
                            </select>
                          </ActionForm>

                          <ActionForm
                            action={createTopicFromPainAction}
                            submitLabel="Создать тему"
                            variant="default"
                          >
                            <input type="hidden" name="painId" value={pain.id} />
                            <input
                              name="title"
                              className="field"
                              defaultValue={pain.possibleMaterial ?? pain.title}
                              aria-label="Название темы из боли"
                              required
                            />
                            <select
                              name="directionId"
                              className="field"
                              defaultValue={pain.directionId ?? ""}
                              aria-label="Направление для темы из боли"
                            >
                              <option value="">Без направления</option>
                              {directions.map((direction) => (
                                <option key={direction.id} value={direction.id}>
                                  {direction.name}
                                </option>
                              ))}
                            </select>
                            <select
                              name="channelId"
                              className="field"
                              defaultValue=""
                              aria-label="Канал для темы из боли"
                            >
                              <option value="">Без канала</option>
                              {channels.map((channel) => (
                                <option key={channel.id} value={channel.id}>
                                  {channel.name}
                                </option>
                              ))}
                            </select>
                            <select
                              name="priority"
                              className="field"
                              defaultValue={pain.priority}
                              aria-label="Приоритет темы из боли"
                            >
                              {[5, 4, 3, 2, 1].map((value) => (
                                <option key={value} value={value}>
                                  P{value}
                                </option>
                              ))}
                            </select>
                          </ActionForm>

                          <ActionForm
                            action={mergePainsAction}
                            submitLabel="Объединить"
                            variant="default"
                          >
                            <input type="hidden" name="primaryId" value={pain.id} />
                            <select
                              name="secondaryIds"
                              multiple
                              className="field min-h-20"
                              aria-label="Боли для объединения"
                            >
                              {allPains
                                .filter((item) => item.id !== pain.id)
                                .map((item) => (
                                  <option key={item.id} value={item.id}>
                                    {item.title}
                                  </option>
                                ))}
                            </select>
                            <p className="text-[9px] text-fog">
                              Выбранные боли будут исключены и связаны с текущей.
                            </p>
                          </ActionForm>

                          <ActionForm
                            action={splitPainAction}
                            submitLabel="Разделить боль"
                            variant="default"
                          >
                            <input type="hidden" name="painId" value={pain.id} />
                            <input
                              name="title"
                              className="field"
                              placeholder="Название новой боли"
                              aria-label="Название новой боли"
                              required
                            />
                            <input
                              name="context"
                              className="field"
                              placeholder="Контекст"
                              aria-label="Контекст новой боли"
                            />
                            <input
                              name="consequences"
                              className="field"
                              placeholder="Последствия"
                              aria-label="Последствия новой боли"
                            />
                          </ActionForm>

                          <ActionForm
                            action={excludePainAction}
                            submitLabel={pain.excluded ? "Вернуть" : "Исключить"}
                            variant="default"
                          >
                            <input type="hidden" name="painId" value={pain.id} />
                            <input
                              type="hidden"
                              name="excluded"
                              value={pain.excluded ? "0" : "1"}
                            />
                            <input
                              name="reason"
                              className="field"
                              placeholder="Причина"
                              aria-label="Причина исключения боли"
                            />
                          </ActionForm>

                          <ActionForm
                            action={requestPainResearchAction}
                            submitLabel="Запросить исследование"
                            variant="default"
                          >
                            <input type="hidden" name="painId" value={pain.id} />
                            <textarea
                              name="note"
                              className="field min-h-14"
                              placeholder="Что нужно проверить?"
                              aria-label="Что проверить в исследовании боли"
                            />
                          </ActionForm>

                          <ActionForm
                            action={addPainCommentAction}
                            submitLabel="Добавить комментарий"
                            variant="default"
                          >
                            <input type="hidden" name="painId" value={pain.id} />
                            <textarea
                              name="comment"
                              className="field min-h-16"
                              defaultValue={pain.expertComment ?? ""}
                              placeholder="Экспертный комментарий владельца"
                              aria-label="Экспертный комментарий к боли"
                              required
                            />
                          </ActionForm>

                          <ActionForm
                            action={updatePainCardAction}
                            submitLabel="Обновить карточку"
                            variant="default"
                          >
                            <input type="hidden" name="painId" value={pain.id} />
                            <input
                              name="expertise"
                              className="field"
                              defaultValue={pain.expertise ?? ""}
                              placeholder="Наша экспертиза"
                              aria-label="Экспертиза компании по боли"
                            />
                            <input
                              name="possibleMaterial"
                              className="field"
                              defaultValue={pain.possibleMaterial ?? ""}
                              placeholder="Возможный материал"
                              aria-label="Возможный материал по боли"
                            />
                            <input
                              name="possibleOffer"
                              className="field"
                              defaultValue={pain.possibleOffer ?? ""}
                              placeholder="Продуктовый оффер"
                              aria-label="Продуктовый оффер по боли"
                            />
                            <textarea
                              name="openQuestions"
                              className="field min-h-14"
                              defaultValue={pain.openQuestions ?? ""}
                              placeholder="Незакрытые вопросы"
                              aria-label="Незакрытые вопросы по боли"
                            />
                          </ActionForm>
                        </div>
                      </details>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-4 text-[10px] leading-relaxed text-fog">
        Показаны первые 50 болей по фильтру. «TODO» означает отсутствие данных: матрица не
        придумывает значения. INFERRED не равен FOUND.
      </div>
    </div>
  );
}
