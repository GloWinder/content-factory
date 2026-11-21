import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { PageHeader, Section, StatCard } from "@/components/ui";
import {
  createBenchmarkAction,
  updateModelConfigurationAction,
} from "@/actions/benchmark";
import {
  BENCHMARK_STATUS_LABELS,
  type BenchmarkStatus,
} from "@/lib/benchmark-types";
import {
  ensureBenchmarkModelConfigurations,
  modelConfigurationStatus,
} from "@/lib/model-configuration";

export const dynamic = "force-dynamic";
export const metadata = { title: "Critic Ground Truth Benchmark" };

export default async function BenchmarkListPage() {
  const project = await getDefaultProject();
  const [runs, models] = await Promise.all([
    prisma.benchmarkRun.findMany({
      where: { projectId: project.id },
      include: { _count: { select: { topics: true, mutations: true, criticResults: true } } },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    ensureBenchmarkModelConfigurations(project.id),
  ]);
  const activeTestRun = project.activeTestRunId
    ? await prisma.testRun.findUnique({ where: { id: project.activeTestRunId } })
    : null;
  const writerModels = models.filter((model) => model.role === "WRITER" || model.role === "BOTH");
  const criticModels = models.filter((model) => model.role === "CRITIC" || model.role === "BOTH");
  const configuredWriters = writerModels.filter(
    (model) => modelConfigurationStatus(model).status === "CONFIGURED",
  ).length;
  const configuredCritics = criticModels.filter(
    (model) => modelConfigurationStatus(model).status === "CONFIGURED",
  ).length;

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Critic Ground Truth Benchmark"
        title="Диагностический benchmark"
        description="Отдельная проверка генератора, Critic, false positives/negatives, severity и зависимости от writer model. TEST only, без изменения PRODUCTION-порогов."
        actions={
          <>
            <span className="chip !text-[9px]">env: {project.environment}</span>
            <span className="chip !text-[9px] !text-amber">
              TestRun: {activeTestRun ? "активен" : "нет"}
            </span>
          </>
        }
      />

      {!activeTestRun && (
        <div className="mb-5 rounded-xl border border-amber/25 bg-amber/[0.06] p-4 text-[11px] text-amber">
          Нет активного TestRun. Запустите его в <Link href="/settings" className="underline">/settings</Link>,
          чтобы benchmark-сущности можно было удалить одной операцией.
        </div>
      )}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Benchmark runs" value={runs.length} />
        <StatCard label="Writer models" value={`${configuredWriters} / ${writerModels.length}`} accent="cyan" />
        <StatCard label="Critic models" value={`${configuredCritics} / ${criticModels.length}`} accent="violet" />
        <StatCard label="Score freeze" value="PASS/WARN/FAIL" accent="amber" />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Section title="Новый benchmark" description="Темы → Writer Arena" className="xl:col-span-1">
          <ActionForm
            action={createBenchmarkAction}
            submitLabel="Создать benchmark"
            variant="primary"
          >
            <div>
              <label className="label" htmlFor="bench-name">Название</label>
              <input
                id="bench-name"
                name="name"
                className="field"
                placeholder="Critic Ground Truth Benchmark: ноябрь"
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="bench-description">Комментарий</label>
              <textarea id="bench-description" name="description" className="field min-h-16" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-[10px] text-fog">
                Предложить тем
                <input name="topicsRequested" type="number" min={3} max={10} defaultValue={10} className="field mt-1" />
              </label>
              <label className="block text-[10px] text-fog">
                Выбрать тем
                <input name="topicsSelected" type="number" min={1} max={10} defaultValue={5} className="field mt-1" />
              </label>
            </div>
            <p className="text-[9px] leading-relaxed text-fog/60">
              После создания benchmark остановится на выборе тем. Статьи не будут сгенерированы
              без подтверждения. PRODUCTION-настройки не меняются.
            </p>
          </ActionForm>
        </Section>

        <div className="space-y-3 xl:col-span-2">
          <Section title="История benchmark" description="Запуски и прогресс">
            {runs.length === 0 ? (
              <p className="text-[11px] text-fog">Benchmark-прогонов пока нет.</p>
            ) : (
              runs.map((run) => (
                <div key={run.id} className="rounded-xl border border-line bg-panel/60 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <Link
                        href={`/critic/benchmark/${run.id}`}
                        className="text-[12px] font-medium text-paper hover:text-lime"
                      >
                        {run.name}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[9px] text-fog/60">
                        <span className="chip !text-[8px]">
                          {BENCHMARK_STATUS_LABELS[run.status as BenchmarkStatus] ?? run.status}
                        </span>
                        <span>тем: {run._count.topics}</span>
                        <span>мутаций: {run._count.mutations}</span>
                        <span>Critic results: {run._count.criticResults}</span>
                        <span>{formatDateTime(run.createdAt)}</span>
                        <span className="text-amber">testRunId: {run.testRunId}</span>
                      </div>
                    </div>
                    <Link
                      href={`/critic/benchmark/${run.id}/report`}
                      className="btn !px-2 !py-1 !text-[10px]"
                    >
                      Отчёт
                    </Link>
                  </div>
                </div>
              ))
            )}
          </Section>
        </div>
      </div>

      <Section
        title="ModelConfiguration"
        description="Только настроенные модели участвуют в real model benchmark. NOT_CONFIGURED не вызывается."
        className="mt-5"
      >
        <div className="grid gap-4 lg:grid-cols-2">
          {[
            ["Writer models", writerModels],
            ["Critic models", criticModels],
          ].map(([label, list]) => (
            <div key={String(label)}>
              <div className="mb-2 text-[10px] font-medium text-fog-2">{String(label)}</div>
              <div className="space-y-2">
                {(list as typeof models).map((model) => {
                  const status = modelConfigurationStatus(model);
                  return (
                    <details key={model.id} className="rounded-lg border border-line-soft bg-ink/20 p-2">
                      <summary className="cursor-pointer text-[10px] text-paper">
                        <span className="mr-2">{model.name}</span>
                        <span className={`chip !text-[8px] ${status.status === "CONFIGURED" ? "!text-lime" : "!text-rose"}`}>
                          {status.status}
                        </span>
                        {status.reason && <span className="ml-2 text-[9px] text-fog/60">{status.reason}</span>}
                      </summary>
                      <ActionForm
                        action={updateModelConfigurationAction}
                        submitLabel="Сохранить ModelConfiguration"
                        className="mt-2"
                      >
                        <input type="hidden" name="id" value={model.id} />
                        <input name="name" className="field" defaultValue={model.name} required />
                        <select name="provider" className="field" defaultValue={model.provider}>
                          <option value="none">none</option>
                          <option value="mock">mock (E2E only)</option>
                          <option value="heuristic">heuristic (Content Critic)</option>
                          <option value="openai-compatible">openai-compatible</option>
                          <option value="opencode-go">OpenCode Go</option>
                        </select>
                        <input name="modelId" className="field" placeholder="modelId (не выдумывать)" defaultValue={model.modelId ?? ""} />
                        <input name="baseUrl" className="field" placeholder="baseUrl" defaultValue={model.baseUrl ?? ""} />
                        <input name="apiKeyEnv" className="field" placeholder="API key env" defaultValue={model.apiKeyEnv ?? ""} />
                        <input name="temperature" type="number" min={0} max={2} step={0.1} className="field" defaultValue={model.temperature} />
                        <label className="flex items-center gap-2 text-[10px] text-fog-2">
                          <input type="checkbox" name="enabled" defaultChecked={model.enabled} /> enabled
                        </label>
                      </ActionForm>
                    </details>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[9px] leading-relaxed text-fog/60">
          API-ключи не хранятся в базе: указывается только имя env-переменной. Если переменная не задана,
          модель показывается как NOT_CONFIGURED. Реальные model calls не подменяются mock-ответами.
        </p>
      </Section>
    </div>
  );
}
