import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime } from "@/lib/format";
import { PageHeader, Section, StatCard } from "@/components/ui";
import {
  ROUTING_TASK_LABELS,
  ROUTING_TASK_TYPES,
  ensureTopicDiscoveryRouting,
  listModelRoutingRules,
  parseRoutingEvidence,
} from "@/lib/model-routing";
import { modelConfigurationStatus } from "@/lib/model-configuration";

export const dynamic = "force-dynamic";
export const metadata = { title: "Model Arena" };

export default async function ModelArenaPage() {
  const project = await getDefaultProject();
  await ensureTopicDiscoveryRouting(project.id).catch(() => null);
  const [rules, models] = await Promise.all([
    listModelRoutingRules(project.id),
    prisma.modelConfiguration.findMany({ where: { projectId: project.id } }),
  ]);
  const modelById = new Map(models.map((model) => [model.id, model]));
  const topicRule = rules.find((rule) => rule.taskType === "TOPIC_DISCOVERY") ?? null;
  const parsed = parseRoutingEvidence(topicRule);
  const evidence = parsed?.evidence as Record<string, unknown> | null;
  const humanEvaluation = parsed?.humanEvaluation as Record<string, unknown> | null;
  const scores = (humanEvaluation?.scores as Record<string, Record<string, number>> | undefined) ?? {};
  const metrics = (evidence?.metrics as Record<string, Record<string, unknown>> | undefined) ?? {};
  const reveal = (evidence?.reveal as Array<Record<string, unknown>> | undefined) ?? [];

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Model Routing"
        title="Model Arena"
        description="Правила выбора моделей по типу задачи. TOPIC_DISCOVERY зафиксирован по результату слепого smoke test; остальные задачи не затронуты."
        actions={
          <>
            <span className="chip !text-[9px]">env: {project.environment}</span>
            <Link href="/critic/benchmark" className="btn !px-2 !py-1 !text-[11px]">Benchmark</Link>
            <Link href="/settings" className="btn !px-2 !py-1 !text-[11px]">Настройки</Link>
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Routing rules" value={rules.length} />
        <StatCard label="TOPIC_DISCOVERY" value={topicRule?.status ?? "NO_RULE"} accent="cyan" />
        <StatCard label="Primary" value={topicRule?.primaryModelName ?? "—"} accent="violet" />
        <StatCard label="Human-approved" value={topicRule?.approvedBy ?? "—"} accent="amber" />
      </div>

      <Section
        title="TOPIC_DISCOVERY"
        description="ACTIVE_USER_APPROVED · только Topic Discovery"
        className="mb-5"
      >
        {topicRule ? (
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {[
                ["Primary", topicRule.primaryModelId, topicRule.primaryModelName, "lime"],
                ["Fallback", topicRule.fallbackModelId, topicRule.fallbackModelName, "cyan"],
                ["Budget fallback", topicRule.budgetFallbackModelId, topicRule.budgetFallbackModelName, "amber"],
                ["Challenger", topicRule.challengerModelId, topicRule.challengerModelName, "violet"],
              ].map(([role, id, name, color]) => {
                const model = id ? modelById.get(String(id)) : null;
                return (
                  <div key={String(role)} className="rounded-xl border border-line bg-panel/60 p-3">
                    <div className={`text-[9px] uppercase tracking-wider ${String(color) === "lime" ? "text-lime" : String(color) === "cyan" ? "text-cyan" : String(color) === "amber" ? "text-amber" : "text-violet"}`}>{String(role)}</div>
                    <div className="mt-1 text-[13px] font-medium text-paper">{String(name)}</div>
                    <div className="mt-1 font-mono text-[9px] text-fog/60">
                      {model?.modelId ?? "MODEL_ID UNKNOWN"}
                    </div>
                    <div className="mt-1 text-[9px] text-fog">
                      {model?.provider ?? "—"} · {model?.enabled ? "enabled" : "disabled"}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid gap-3 lg:grid-cols-2">
              <div className="rounded-xl border border-line-soft bg-ink/20 p-3">
                <div className="mb-1 text-[10px] font-medium text-fog-2">Evidence</div>
                <div className="text-[10px] leading-relaxed text-fog">
                  {topicRule.evidenceUrl}
                  <br />
                  testId: {String(evidence?.testId ?? "—")}
                  <br />
                  packageHash: <span className="font-mono">{String(evidence?.packageHash ?? "—")}</span>
                  <br />
                  best: {String(evidence?.best ?? "—")} · ranking: {Array.isArray(evidence?.ranking) ? (evidence.ranking as string[]).join(" > ") : "—"}
                </div>
              </div>
              <div className="rounded-xl border border-line-soft bg-ink/20 p-3">
                <div className="mb-1 text-[10px] font-medium text-fog-2">Human evaluation</div>
                <p className="text-[10px] leading-relaxed text-fog">
                  {String(humanEvaluation?.comment ?? "—")}
                </p>
                <div className="mt-1 text-[9px] text-fog/60">
                  approved: {topicRule.approvedAt ? formatDateTime(topicRule.approvedAt) : "—"} by {topicRule.approvedBy ?? "—"}
                </div>
              </div>
            </div>

            <div>
              <div className="mb-1 text-[10px] font-medium text-fog-2">Blind scores</div>
              <div className="overflow-auto">
                <table className="w-full text-[9px] text-fog-2">
                  <thead className="text-left text-fog/60">
                    <tr>
                      <th>Variant</th><th>Model</th><th>Relevance</th><th>Duplicates</th>
                      <th>Specificity</th><th>Pain</th><th>Need</th><th>Angle</th>
                      <th>Practical</th><th>No fabrication</th><th>Total</th><th>Latency</th><th>list_cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(scores).map(([label, score]) => {
                      const model = reveal.find((item) => item.label === label);
                      const metric = metrics[label] ?? {};
                      return (
                        <tr key={label} className="border-t border-line-soft">
                          <td className="p-1">{label}</td>
                          <td>{String(model?.modelName ?? "—")}</td>
                          <td>{score.relevance}</td><td>{score.duplicates}</td>
                          <td>{score.specificity}</td><td>{score.pain}</td>
                          <td>{score.need}</td><td>{score.uniqueAngle}</td>
                          <td>{score.practicalValue}</td><td>{score.noFabrication}</td>
                          <td>{score.total}/40</td>
                          <td>{metric.latencyMs ? `${Math.round(Number(metric.latencyMs) / 1000)} s` : "—"}</td>
                          <td>{metric.listCostUsd !== undefined ? `$${Number(metric.listCostUsd).toFixed(6)}` : "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-fog">Правило TOPIC_DISCOVERY ещё не создано.</p>
        )}
      </Section>

      <Section title="Остальные задачи" description="Правило TOPIC_DISCOVERY не распространяется на эти taskType" className="mb-5">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {ROUTING_TASK_TYPES.filter((taskType) => taskType !== "TOPIC_DISCOVERY").map((taskType) => {
            const rule = rules.find((item) => item.taskType === taskType);
            return (
              <div key={taskType} className="rounded-lg border border-line-soft bg-ink/20 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-medium text-fog-2">{ROUTING_TASK_LABELS[taskType]}</span>
                  <span className={`chip !text-[8px] ${rule ? "!text-lime" : "!text-fog"}`}>
                    {rule?.status ?? "NO_RULE"}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[9px] text-fog/50">{taskType}</div>
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="Model configurations" description="Реестр моделей без общего рейтинга" className="mb-5">
        <div className="overflow-auto">
          <table className="w-full text-[9px] text-fog-2">
            <thead className="text-left text-fog/60">
              <tr><th>Модель</th><th>Role</th><th>Provider</th><th>MODEL_ID</th><th>Status</th></tr>
            </thead>
            <tbody>
              {models.map((model) => {
                const status = modelConfigurationStatus(model);
                return (
                  <tr key={model.id} className="border-t border-line-soft">
                    <td className="p-1">{model.name}</td>
                    <td>{model.role}</td>
                    <td>{model.provider}</td>
                    <td className="font-mono">{model.modelId ?? "—"}</td>
                    <td className={status.status === "CONFIGURED" ? "text-lime" : "text-rose"}>
                      {status.status}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Принцип" description="Ручное решение, не автоматический роутинг">
        <ul className="list-inside list-disc space-y-1 text-[10px] leading-relaxed text-fog-2">
          <li>TOPIC_DISCOVERY primary: Qwen4 Max.</li>
          <li>Fallback: GPT-6 Luna; budget fallback: DeepSeek Flash; challenger: Kimi K3.1 Pro.</li>
          <li>Правило не меняет ARTICLE_WRITING, CONTENT_CRITIC, HUMAN_EDITING, FACT_CHECK, SEO_REVIEW, COMPETITOR_ANALYSIS и CONTENT_BRIEF.</li>
          <li>Новые model calls для применения правила не выполняются.</li>
        </ul>
      </Section>
    </div>
  );
}
