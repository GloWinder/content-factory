import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDate, formatNumber } from "@/lib/format";
import { RESEARCH_STATUS_META, RESEARCH_TRANSITIONS } from "@/lib/statuses";
import { createResearchRunAction, transitionResearchAction } from "@/actions/research";
import { ActionButton, ActionForm } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { PageHeader, Section, StatusBadge, EmptyState } from "@/components/ui";
import { wordstatUrl } from "@/lib/wordstat";
import {
  COMPREHENSIVE_STATUS_LABELS,
} from "@/lib/comprehensive-research";

export const dynamic = "force-dynamic";
export const metadata = { title: "Исследования" };

export default async function ResearchPage() {
  const project = await getDefaultProject();
  const [runs, comprehensive] = await Promise.all([
    prisma.researchRun.findMany({
      where: { projectId: project.id },
      include: {
        _count: { select: { keywords: true, seedQueries: true, clusters: true, gaps: true } },
        seedQueries: { orderBy: { createdAt: "asc" }, take: 6 },
        clusters: {
          include: { _count: { select: { keywords: true } } },
          orderBy: { createdAt: "asc" },
          take: 4,
        },
        keywords: { orderBy: { frequency: "desc" }, take: 4 },
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.comprehensiveResearch.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: "desc" },
      take: 6,
      include: {
        blocks: { select: { status: true } },
        _count: { select: { findings: true } },
      },
    }),
  ]);

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Исследования"
        title="Wordstat и контент-гэпы"
        description="Исследование запускается здесь, а собирает данные OpenCode через установленный браузерный skill. Wordstat API не используется: только авторизованная браузерная сессия, таблицы и CSV."
        actions={
          <>
            <a
              href="https://wordstat.yandex.ru/"
              target="_blank"
              rel="noreferrer"
              className="btn"
            >
              Открыть Wordstat ↗
            </a>
            <Link href="/research/wizard" className="btn btn-primary">
              Мастер комплексного исследования
            </Link>
          </>
        }
      />

      <div className="mb-5 rounded-xl border border-amber/20 bg-amber/[0.06] p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-amber">
              Ручной шаг: авторизация
            </div>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-fog-2">
              В проверенном профиле браузера Wordstat открывается, но результаты требуют входа в
              Яндекс ID. Вход, 2FA и капчу выполняет человек в браузере. После входа OpenCode
              вводит запросы, переключает вкладки, читает таблицы, скачивает CSV и сохраняет
              снимки. Пароли в приложении не хранятся.
            </p>
          </div>
          <Link href="/settings" className="btn shrink-0 !text-[11px]">
            Настройки источника
          </Link>
        </div>
      </div>

      <div className="mb-5">
        <Section
          title="Комплексные исследования"
          description="Семь обязательных блоков: Wordstat, выдача, конкуренты, боли, потребности, решения и пробелы"
          action={
            <Link href="/research/wizard" className="text-[11px] text-lime hover:underline">
              Новое исследование →
            </Link>
          }
        >
          {comprehensive.length === 0 ? (
            <EmptyState
              title="Комплексных исследований пока нет"
              description="Запустите мастер: он последовательно соберёт семь обязательных блоков и разметит выводы."
              action={
                <Link href="/research/wizard" className="btn btn-primary !text-[11px]">
                  Открыть мастер
                </Link>
              }
            />
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {comprehensive.map((study) => {
                const completedBlocks = study.blocks.filter(
                  (block) => block.status === "completed",
                ).length;
                const truncatedBlocks = study.blocks.filter(
                  (block) => block.status === "truncated",
                ).length;
                const settledBlocks = completedBlocks + truncatedBlocks;
                return (
                  <Link
                    key={study.id}
                    href={`/research/comprehensive/${study.id}`}
                    className="rounded-lg border border-line-soft bg-ink/30 p-3 transition hover:border-line"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[11px] font-medium text-paper">
                        {study.productService}
                      </span>
                      <span className="chip !text-[8px]">
                        {COMPREHENSIVE_STATUS_LABELS[study.status] ?? study.status}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-2 font-mono text-[9px] text-fog/60">
                      <span>блоки {settledBlocks}/7</span>
                      {truncatedBlocks > 0 && (
                        <span className="text-amber">truncated {truncatedBlocks}</span>
                      )}
                      <span>·</span>
                      <span>находки {study._count.findings}</span>
                      {study.researchCompleteness === "PARTIAL" && (
                        <>
                          <span>·</span>
                          <span className="text-amber">PARTIAL</span>
                        </>
                      )}
                      <span>·</span>
                      <span>{formatDate(study.createdAt)}</span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </Section>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Section title="Новое исследование" description="Постановка задачи для OpenCode" className="xl:col-span-1">
          <ActionForm action={createResearchRunAction} submitLabel="Создать исследование">
            <div>
              <label className="label" htmlFor="name">
                Название
              </label>
              <input
                id="name"
                name="name"
                className="field"
                placeholder="Например: Спрос на BI в декабре"
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="goal">
                Цель
              </label>
              <textarea
                id="goal"
                name="goal"
                className="field min-h-20"
                placeholder="Какие вопросы должно закрыть исследование?"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label" htmlFor="region">
                  Регион
                </label>
                <input id="region" name="region" defaultValue="Россия" className="field" />
              </div>
              <div>
                <label className="label" htmlFor="status">
                  Статус
                </label>
                <select id="status" name="status" defaultValue="draft" className="field">
                  {Object.entries(RESEARCH_STATUS_META).map(([value, meta]) => (
                    <option key={value} value={value}>
                      {meta.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="label" htmlFor="notes">
                Заметки
              </label>
              <textarea id="notes" name="notes" className="field min-h-16" />
            </div>
          </ActionForm>
        </Section>

        <div className="space-y-5 xl:col-span-2">
          {runs.map((run) => (
            <Section
              key={run.id}
              title={run.name}
              description={run.goal ?? "Цель не указана"}
              action={<StatusBadge status={run.status} kind="research" />}
            >
              <div className="mb-3 flex flex-wrap items-center gap-2 text-[10px] text-fog">
                <span className="chip !text-[9px]">{run.region}</span>
                <span className="chip !text-[9px]">{run.source}</span>
                <span className="chip !text-[9px]">{formatNumber(run._count.keywords)} фраз</span>
                <span className="chip !text-[9px]">{run._count.seedQueries} seed</span>
                <span className="chip !text-[9px]">{run._count.clusters} кластеров</span>
                <span className="chip !text-[9px]">{run._count.gaps} гэпов</span>
                <span className="ml-auto font-mono text-[9px] text-fog/50">
                  {formatDate(run.updatedAt, true)}
                </span>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <div className="mb-1.5 text-[10px] uppercase tracking-wider text-fog/60">
                    Seed-запросы
                  </div>
                  <div className="space-y-1.5">
                    {run.seedQueries.length === 0 && (
                      <p className="text-[11px] text-fog">Пока нет seed-запросов.</p>
                    )}
                    {run.seedQueries.map((seed) => (
                      <div
                        key={seed.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-line-soft bg-ink/30 px-2.5 py-1.5"
                      >
                        <span className="truncate text-[11px] text-fog-2">{seed.query}</span>
                        <a
                          href={wordstatUrl(seed.query, seed.region)}
                          target="_blank"
                          rel="noreferrer"
                          className="shrink-0 font-mono text-[9px] text-cyan hover:underline"
                        >
                          Wordstat ↗
                        </a>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-[10px] uppercase tracking-wider text-fog/60">
                    Кластеры
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {run.clusters.map((cluster) => (
                      <span key={cluster.id} className="chip !text-[10px]">
                        {cluster.name}
                        <span className="font-mono text-[9px] text-fog/50">
                          {cluster._count.keywords}
                        </span>
                      </span>
                    ))}
                    {run.clusters.length === 0 && (
                      <p className="text-[11px] text-fog">Кластеры появятся после импорта.</p>
                    )}
                  </div>
                  <div className="mt-3 space-y-1">
                    {run.keywords.map((keyword) => (
                      <div
                        key={keyword.id}
                        className="flex items-center justify-between gap-2 text-[10px]"
                      >
                        <span className="truncate text-fog-2">{keyword.phrase}</span>
                        <span className="font-mono text-fog/60">
                          {formatNumber(keyword.frequency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
                <Link href={`/research/${run.id}`} className="btn !px-2.5 !py-1.5 !text-[11px]">
                  Открыть исследование
                </Link>
                {RESEARCH_TRANSITIONS[run.status as keyof typeof RESEARCH_TRANSITIONS]?.map(
                  (toStatus) => (
                    <ActionButton
                      key={toStatus}
                      action={transitionResearchAction}
                      fields={{ runId: run.id, toStatus }}
                      label={RESEARCH_STATUS_META[toStatus].label}
                      variant={toStatus === "completed" ? "primary" : "default"}
                    />
                  ),
                )}
              </div>
            </Section>
          ))}
          {runs.length === 0 && (
            <EmptyState
              title="Исследований пока нет"
              description="Создайте первое исследование и добавьте seed-запросы."
            />
          )}
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Section title="Как OpenCode работает с Wordstat" description="Без API и без хранения паролей">
          <ol className="space-y-2 text-[11px] leading-relaxed text-fog-2">
            <li>
              <span className="font-mono text-lime">01</span> Пользователь входит в Яндекс ID в
              браузере, который использует skill.
            </li>
            <li>
              <span className="font-mono text-lime">02</span> OpenCode открывает Wordstat, вводит
              seed-запрос, выбирает регион и вкладку «Таблица».
            </li>
            <li>
              <span className="font-mono text-lime">03</span> Читает таблицу через snapshot/evaluate,
              делает снимок страницы, при необходимости скачивает CSV.
            </li>
            <li>
              <span className="font-mono text-lime">04</span> Отправляет нормализованные строки в
              локальный API импорта Content Factory.
            </li>
          </ol>
          <p className="mt-3 rounded-lg border border-line bg-ink/30 p-2.5 text-[10px] text-fog">
            Ограничение: если Wordstat показывает капчу или требует 2FA, агент останавливается и
            просит человека завершить вход. Обход капчи не выполняется.
          </p>
        </Section>

        <Section title="Импорт в Content Factory" description="Локальный API для OpenCode">
          <p className="text-[11px] leading-relaxed text-fog-2">
            Задайте <code className="font-mono text-cyan">CONTENT_FACTORY_API_TOKEN</code> в{" "}
            <code className="font-mono text-cyan">.env</code>, перезапустите приложение и отправьте
            JSON. Токен не хранится в исходном коде и не попадает в журнал.
          </p>
          <div className="mt-3 rounded-lg border border-line bg-ink/60 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-mono text-[9px] uppercase tracking-wider text-fog/50">
                POST /api/research/import
              </span>
              <CopyButton
                value={`curl -X POST http://localhost:3000/api/research/import \\
  -H "Authorization: Bearer $CONTENT_FACTORY_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"researchRunId":"run_gaps","region":"Россия","queries":[{"phrase":"миграция отчетов","frequency":720,"cluster":"Внедрение и миграция"}]}'`}
              />
            </div>
            <pre className="overflow-x-auto text-[10px] leading-relaxed text-fog-2">
{`curl -X POST http://localhost:3000/api/research/import \\
  -H "Authorization: Bearer $CONTENT_FACTORY_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{
    "researchRunId": "run_gaps",
    "region": "Россия",
    "queries": [
      {"phrase": "миграция отчетов", "frequency": 720, "cluster": "Внедрение и миграция"}
    ]
  }'`}
            </pre>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link href="/docs" className="btn !px-2.5 !py-1.5 !text-[11px]">
              Документация
            </Link>
            <a href="/api/health" className="btn !px-2.5 !py-1.5 !text-[11px]">
              /api/health
            </a>
          </div>
        </Section>
      </div>
    </div>
  );
}
