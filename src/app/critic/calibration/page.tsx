import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime } from "@/lib/format";
import { createCalibrationAction } from "@/actions/calibration";
import { ActionForm } from "@/components/action-form";
import { PageHeader, Section, StatCard, EmptyState } from "@/components/ui";
import {
  CALIBRATION_ARTICLE_TYPES,
  CALIBRATION_ARTICLE_TYPE_LABELS,
  CALIBRATION_STATUS_LABELS,
} from "@/lib/calibration-types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Калибровка Content Critic" };

export default async function CalibrationListPage() {
  const project = await getDefaultProject();
  const runs = await prisma.calibrationRun.findMany({
    where: { projectId: project.id },
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { topics: true, articles: true, recommendations: true } } },
  });
  const activeTestRun = await prisma.testRun.findFirst({
    where: { id: project.activeTestRunId ?? "" },
  });

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Content Critic Calibration"
        title="Калибровка критика"
        description="Синтетический TEST-стенд: темы, варианты статей, blind review, человеческая оценка findings и предложения по порогам. PRODUCTION-настройки не меняются автоматически."
        actions={
          <>
            <span className="chip !text-[9px]">env: {project.environment}</span>
            <Link href="/critic" className="btn !text-[11px]">
              К Content Critic
            </Link>
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Прогонов" value={runs.length} />
        <StatCard label="Активный TestRun" value={activeTestRun ? "есть" : "нет"} accent={activeTestRun ? "lime" : "amber"} />
        <StatCard label="Статей в прогонах" value={runs.reduce((sum, run) => sum + run._count.articles, 0)} accent="cyan" />
        <StatCard label="Рекомендаций" value={runs.reduce((sum, run) => sum + run._count.recommendations, 0)} accent="violet" />
      </div>

      {project.environment !== "TEST" && (
        <div className="mb-5 rounded-xl border border-rose/25 bg-rose/[0.06] p-4 text-[11px] text-rose">
          Калибровка доступна только в TEST. Сейчас environment={project.environment}. Переключите
          проект в карточке проекта; PRODUCTION-настройки не будут изменены.
        </div>
      )}
      {!activeTestRun && (
        <div className="mb-5 rounded-xl border border-amber/25 bg-amber/[0.06] p-4 text-[11px] text-amber">
          Нет активного TestRun. Запустите его в <Link href="/settings" className="underline">/settings</Link>,
          чтобы все калибровочные сущности можно было удалить одной операцией.
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-3">
        <Section title="Новый прогон" description="Настройка → темы" className="xl:col-span-1">
          <ActionForm action={createCalibrationAction} submitLabel="Запустить реальную калибровку" variant="primary">
            <div>
              <label className="label" htmlFor="cal-name">Название</label>
              <input id="cal-name" name="name" className="field" placeholder="Калибровка Critic: ноябрь" required />
            </div>
            <div>
              <label className="label" htmlFor="cal-description">Комментарий оператора</label>
              <textarea id="cal-description" name="description" className="field min-h-16" />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="block text-[10px] text-fog">
                Предложить тем
                <input name="topicsRequested" type="number" min={3} max={10} defaultValue={10} className="field mt-1" />
              </label>
              <label className="block text-[10px] text-fog">
                Выбрать тем
                <input name="topicsSelected" type="number" min={1} max={10} defaultValue={5} className="field mt-1" />
              </label>
              <label className="block text-[10px] text-fog">
                Вариантов
                <input name="variantsPerTopic" type="number" min={1} max={8} defaultValue={4} className="field mt-1" />
              </label>
            </div>
            <div>
              <div className="label">Типы материалов</div>
              <div className="grid grid-cols-2 gap-1">
                {CALIBRATION_ARTICLE_TYPES.map((type) => (
                  <label key={type} className="flex items-center gap-1.5 text-[9px] text-fog-2">
                    <input type="checkbox" name="articleTypes" value={type} defaultChecked />
                    {CALIBRATION_ARTICLE_TYPE_LABELS[type]}
                  </label>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-[10px] text-fog">
                Длина статей
                <select name="articleLength" className="field mt-1" defaultValue="medium">
                  <option value="short">Короткая</option>
                  <option value="medium">Средняя</option>
                  <option value="long">Длинная</option>
                </select>
              </label>
              <label className="block text-[10px] text-fog">
                Сложность
                <select name="difficulty" className="field mt-1" defaultValue="mixed">
                  <option value="easy">Простая</option>
                  <option value="mixed">Смешанная</option>
                  <option value="hard">Сложная</option>
                </select>
              </label>
              <label className="block text-[10px] text-fog">
                Генерация, потоков
                <input name="generationConcurrency" type="number" min={1} max={4} defaultValue={1} className="field mt-1" />
              </label>
              <label className="block text-[10px] text-fog">
                Critic, потоков
                <input name="criticConcurrency" type="number" min={1} max={4} defaultValue={1} className="field mt-1" />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-1 text-[10px] text-fog-2">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" name="includeSyntheticCompetitors" defaultChecked /> synthetic конкуренты
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" name="includeExpertVariants" defaultChecked /> экспертный вариант
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" name="includeWeakVariants" defaultChecked /> слабые варианты
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" name="includeBorderlineVariants" defaultChecked /> пограничные
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" name="runFullReview" defaultChecked /> full-review
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" name="requireAllFindings" /> все findings
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-[10px] text-fog">
                Макс. findings
                <input name="maxFindingsPerArticle" type="number" min={1} max={200} defaultValue={30} className="field mt-1" />
              </label>
              <label className="block text-[10px] text-fog">
                Seed
                <input name="randomSeed" className="field mt-1" placeholder="auto" />
              </label>
            </div>
            <p className="text-[9px] leading-relaxed text-fog/60">
              CMS draft, изображения и публикация не создаются. Все сущности получают testRunId.
            </p>
          </ActionForm>
        </Section>

        <div className="space-y-3 xl:col-span-2">
          <Section title="История калибровок" description="Прогоны и прогресс">
            {runs.length === 0 ? (
              <EmptyState title="Калибровок пока нет" description="Создайте первый TEST-прогон." />
            ) : (
              runs.map((run) => (
                <div key={run.id} className="rounded-xl border border-line bg-panel/60 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <Link href={`/critic/calibration/${run.id}`} className="text-[12px] font-medium text-paper hover:text-lime">
                        {run.name}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[9px] text-fog/60">
                        <span className="chip !text-[8px]">{CALIBRATION_STATUS_LABELS[run.status as keyof typeof CALIBRATION_STATUS_LABELS] ?? run.status}</span>
                        <span>тем: {run._count.topics}</span>
                        <span>статей: {run._count.articles}</span>
                        <span>рекомендаций: {run._count.recommendations}</span>
                        <span>{formatDateTime(run.createdAt)}</span>
                        <span className="text-amber">testRunId: {run.testRunId}</span>
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      <Link href={`/critic/calibration/${run.id}`} className="btn !px-2 !py-1 !text-[10px]">Открыть</Link>
                      <Link href={`/critic/calibration/${run.id}/report`} className="btn !px-2 !py-1 !text-[10px]">Отчёт</Link>
                    </div>
                  </div>
                </div>
              ))
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}
