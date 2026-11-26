import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime, formatNumber } from "@/lib/format";
import { PageHeader, Section, StatCard, EmptyState } from "@/components/ui";
import { ActionButton, ActionForm } from "@/components/action-form";
import { BudgetEditor } from "@/components/budget-editor";
import {
  evaluateTokenBudgets,
  getAgentTokenStats,
  getCacheStats,
  getModelCallTrace,
  getRoleTokenStats,
  getTokenOverview,
  listContextPackages,
  listModelCallTraces,
  listTokenBudgets,
  listTokenExperiments,
  listTokenHistory,
  listTokenRecommendations,
} from "@/lib/token-efficiency-service";
import { normalizeModelEnvironment } from "@/lib/model-routing-service";
import {
  TOKEN_RECOMMENDATION_LABELS,
  type TokenRecommendationType,
} from "@/lib/token-efficiency-types";
import {
  MODEL_ROLE_LABELS,
  type ModelRole,
} from "@/lib/model-routing-types";
import {
  acceptTokenRecommendationAction,
  analyzeTokenEfficiencyAction,
  approveContextPackageAction,
  approveTokenExperimentAction,
  createContextPackageAction,
  createInitialTokenReviewAction,
  evaluateTokenExperimentAction,
  rejectTokenRecommendationAction,
  rollbackContextPackageAction,
  toggleTokenBudgetAction,
} from "@/actions/token-efficiency";

export const dynamic = "force-dynamic";
export const metadata = { title: "Token Efficiency" };

const TABS = [
  ["overview", "Overview"],
  ["calls", "Calls"],
  ["context", "Context"],
  ["agents", "Agents"],
  ["roles", "Roles"],
  ["cache", "Cache"],
  ["recommendations", "Recommendations"],
  ["experiments", "Experiments"],
  ["budgets", "Budgets"],
  ["history", "History"],
] as const;

type Tab = (typeof TABS)[number][0];

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function unknown(value: number | null | undefined) {
  return value === null || value === undefined ? "UNKNOWN" : formatNumber(value);
}

function money(value: number | null | undefined) {
  return value === null || value === undefined ? "UNKNOWN" : `$${value.toFixed(6)}`;
}

function badgeClass(status: string) {
  if (["PASSED", "TEST_PASSED", "APPROVED_TEST", "APPROVED_STAGING", "APPROVED_PRODUCTION", "OK"].includes(status)) {
    return "border-lime/30 bg-lime/10 text-lime";
  }
  if (["PROPOSED", "ACCEPTED_FOR_TEST", "TESTING", "WARN", "REQUIRE_APPROVAL", "UNKNOWN", "INSUFFICIENT_DATA"].includes(status)) {
    return "border-amber/30 bg-amber/10 text-amber";
  }
  if (["FAILED", "TEST_FAILED", "REJECTED", "BLOCK", "PAUSE"].includes(status)) {
    return "border-rose/30 bg-rose/10 text-rose";
  }
  return "border-cyan/30 bg-cyan/10 text-cyan";
}

function Badge({ status, children }: { status: string; children?: React.ReactNode }) {
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider ${badgeClass(status)}`}>
      {children ?? status}
    </span>
  );
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default async function TokenEfficiencyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const tab = (first(query.tab) ?? "overview") as Tab;
  const project = await getDefaultProject();
  const environment = normalizeModelEnvironment(first(query.environment) ?? project.environment);
  const traceId = first(query.traceId);
  const agentFilter = first(query.agentId);
  const periodDays = Number(first(query.days)) || 30;
  const [
    overview,
    traces,
    agentStats,
    roleStats,
    cache,
    packages,
    recommendations,
    experiments,
    budgets,
    history,
    budgetEvaluation,
    tokenRole,
    selectedTrace,
  ] = await Promise.all([
    getTokenOverview({ projectId: project.id, environment, days: periodDays }),
    listModelCallTraces({ projectId: project.id, environment, agentId: agentFilter ?? undefined, limit: 200 }),
    getAgentTokenStats(project.id, environment),
    getRoleTokenStats(project.id, environment),
    getCacheStats(project.id, environment),
    listContextPackages({ projectId: project.id, environment }),
    listTokenRecommendations({ projectId: project.id, environment, limit: 150 }),
    listTokenExperiments({ projectId: project.id, environment, limit: 100 }),
    listTokenBudgets(project.id, environment),
    listTokenHistory(project.id, 150),
    evaluateTokenBudgets({ projectId: project.id, environment }),
    prisma.modelRoleConfiguration.findUnique({
      where: { projectId_environment_role: { projectId: project.id, environment, role: "TOKEN_OPTIMIZER_MODEL" } },
    }),
    traceId ? getModelCallTrace(project.id, traceId) : Promise.resolve(null),
  ]);
  const tokenModel = tokenRole?.primaryModelConfigurationId
    ? await prisma.modelConfiguration.findUnique({ where: { id: tokenRole.primaryModelConfigurationId } })
    : null;
  const tabHref = (nextTab: Tab, extra?: Record<string, string>) => {
    const params = new URLSearchParams({ tab: nextTab, environment });
    for (const [key, value] of Object.entries(extra ?? {})) params.set(key, value);
    return `/token-efficiency?${params.toString()}`;
  };
  const budgetByScope = new Map(
    budgetEvaluation.budgets.map((row) => [row.budgetId, row]),
  );
  const editBudgetId = first(query.edit);
  const savedBudgetId = first(query.saved);
  const editBudget = editBudgetId ? budgets.find((budget) => budget.id === editBudgetId) ?? null : null;

  return (
    <div className="animate-fade-up">
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-fog">
        <Link href="/settings" className="hover:text-paper">Настройки</Link>
        <span>→</span>
        <span className="text-paper">Лимиты и стоимость</span>
        <Link href="/docs?section=budgets" className="ml-auto hover:text-paper">Открыть документацию</Link>
      </div>
      <PageHeader
        eyebrow="Token Efficiency"
        title="Контекст и токены"
        description="Наблюдение за реальным потреблением, context manifests, cache, стоимостью, latency и A/B-влиянием оптимизаций на качество. UNKNOWN не равен нулю."
        actions={
          <>
            <Link href="/settings/models" className="btn !px-2 !py-1 !text-[11px]">Модели</Link>
            <Link href="/inbox" className="btn !px-2 !py-1 !text-[11px]">Operator Inbox</Link>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(["TEST", "STAGING", "PRODUCTION"] as const).map((env) => (
          <Link key={env} href={tabHref(tab, { environment: env })} className={`chip !text-[9px] ${env === environment ? "border-lime/40 text-lime" : ""}`}>
            {env}
          </Link>
        ))}
        <span className="text-[10px] text-fog/70">TEST/STAGING/PRODUCTION раздельны. PRODUCTION не меняется автоматически.</span>
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Model calls" value={overview.totalCalls} hint={`UNKNOWN usage: ${overview.unknownUsageCalls}`} />
        <StatCard label="Total tokens" value={unknown(overview.totalTokens)} accent="cyan" hint={`input ${unknown(overview.inputTokens)} / output ${unknown(overview.outputTokens)}`} />
        <StatCard label="Cached input" value={unknown(overview.cachedInputTokens)} accent="violet" hint={overview.cacheHitPercent === null ? "cache hit UNKNOWN" : `${overview.cacheHitPercent}% cache hit`} />
        <StatCard label="List cost" value={money(overview.listCost)} accent="amber" hint={`provider ${money(overview.providerReportedCost)}`} />
      </div>

      <div className="mb-5 flex flex-wrap gap-1.5 border-b border-line-soft pb-2">
        {TABS.map(([id, label]) => (
          <Link key={id} href={tabHref(id)} className={`rounded-lg px-2.5 py-1.5 text-[11px] ${tab === id ? "bg-lime/15 text-lime" : "text-fog hover:bg-white/5"}`}>
            {label}
          </Link>
        ))}
      </div>

      {tab === "overview" && (
        <div className="space-y-4">
          {overview.totalCalls === 0 && (
            <Section title="Реальных calls недостаточно" description="Синтетические метрики не используются как доказательство экономии.">
              <div className="flex flex-wrap items-center gap-2">
                <Badge status="INSUFFICIENT_DATA">INSUFFICIENT_DATA</Badge>
                <ActionButton action={createInitialTokenReviewAction} fields={{ environment }} label="Создать начальный обзор" variant="primary" />
                <ActionButton action={analyzeTokenEfficiencyAction} fields={{ environment, periodDays: String(periodDays) }} label="Запустить анализ" />
              </div>
              <p className="mt-2 text-[10px] text-fog">waitingFor после создания: TOKEN_EFFICIENCY_INITIAL_REVIEW.</p>
            </Section>
          )}
          <Section title="Observability" description="Стоимость, latency, retries и cache evidence раздельно. UNKNOWN не приравнивается к нулю.">
            <div className="grid gap-2 text-[10px] sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["latency p50", overview.latencyP50 === null ? "UNKNOWN" : `${overview.latencyP50} ms`],
                ["latency p95", overview.latencyP95 === null ? "UNKNOWN" : `${overview.latencyP95} ms`],
                ["retry rate", overview.retryRate === null ? "UNKNOWN" : `${overview.retryRate}`],
                ["cache eligible", String(overview.cacheEligible)],
                ["cache reported", String(overview.cacheReported)],
                ["cache hit %", overview.cacheHitPercent === null ? "UNKNOWN" : `${overview.cacheHitPercent}%`],
                ["provider cost", money(overview.providerReportedCost)],
                ["Go allowance", money(overview.goAllowanceCost)],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border border-line bg-panel/40 p-2.5">
                  <div className="text-[9px] uppercase tracking-wider text-fog/60">{label}</div>
                  <div className="mt-0.5 text-paper">{value}</div>
                </div>
              ))}
            </div>
            <ActionForm action={analyzeTokenEfficiencyAction} submitLabel="Запустить token analysis" className="mt-3 border-t border-line-soft pt-3">
              <input type="hidden" name="environment" value={environment} />
              <label className="block text-[10px] text-fog">Период, дней
                <input name="periodDays" type="number" min="1" max="365" className="field mt-1" defaultValue={periodDays} />
              </label>
            </ActionForm>
          </Section>
          <div className="grid gap-4 xl:grid-cols-2">
            <BreakdownTable title="Tokens by role" rows={overview.byRole} />
            <BreakdownTable title="Tokens by agent" rows={overview.byAgent} />
            <BreakdownTable title="Tokens by taskType" rows={overview.byTaskType} />
            <BreakdownTable title="Tokens by model" rows={overview.byModel} />
          </div>
          <Section title="Largest calls" description="Крупнейшие вызовы; UNKNOWN не сортируется как ноль.">
            <div className="space-y-1.5">
              {overview.largestCalls.map((call) => (
                <Link key={call.id} href={tabHref("calls", { traceId: call.id })} className="block rounded border border-line bg-panel/40 p-2 text-[10px] text-fog-2 hover:border-lime/30">
                  {formatDateTime(call.createdAt)} · {call.agentId ?? "—"} · {call.taskType ?? "—"} · tokens {unknown(call.totalTokens)} · cost {money(call.listCost)}
                </Link>
              ))}
              {overview.largestCalls.length === 0 && <EmptyState title="Нет calls" description="Трассы появятся после реальных model calls." />}
            </div>
          </Section>
          {overview.repeatedPromptHashes.length > 0 && (
            <Section title="Repeated prompt hashes" description="Кандидаты на exact response cache; решение не применяется автоматически.">
              <div className="flex flex-wrap gap-1.5">{overview.repeatedPromptHashes.map((hash) => <span key={hash} className="rounded border border-line px-2 py-1 font-mono text-[9px]">{hash.slice(0, 18)}…</span>)}</div>
            </Section>
          )}
        </div>
      )}

      {tab === "calls" && (
        <div className="space-y-4">
          <Section title="Model calls" description="Traces и ContextManifest. Полные prompts в AuditLog не пишутся.">
            <div className="overflow-auto">
              <table className="w-full min-w-[1100px] text-left text-[10px] text-fog-2">
                <thead className="text-fog/60">
                  <tr><th className="p-1">Когда</th><th>Agent</th><th>Role</th><th>Task</th><th>Model</th><th>Input</th><th>Cached</th><th>Output</th><th>Reasoning</th><th>Total</th><th>Cost</th><th>Latency</th><th>Status</th><th>Cache</th></tr>
                </thead>
                <tbody>
                  {traces.map((trace) => (
                    <tr key={trace.id} className="border-t border-line-soft align-top">
                      <td className="p-1"><Link href={tabHref("calls", { traceId: trace.id })} className="text-lime">{formatDateTime(trace.createdAt)}</Link></td>
                      <td>{trace.agentId ?? "—"}</td>
                      <td>{trace.modelRole ?? "—"}</td>
                      <td>{trace.taskType ?? "—"}</td>
                      <td className="font-mono">{trace.actualResponseModel ?? trace.requestedModelId ?? "—"}</td>
                      <td>{unknown(trace.inputTokens)}</td>
                      <td>{unknown(trace.cachedInputTokens)}</td>
                      <td>{unknown(trace.outputTokens)}</td>
                      <td>{unknown(trace.reasoningTokens)}</td>
                      <td>{unknown(trace.totalTokens)}</td>
                      <td>{money(trace.listCost)}</td>
                      <td>{trace.latencyMs === null ? "UNKNOWN" : `${trace.latencyMs} ms`}</td>
                      <td><Badge status={trace.status}>{trace.status}</Badge></td>
                      <td>{trace.cacheReported ? (trace.cacheHit ? "HIT" : "MISS") : "UNKNOWN"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
          {selectedTrace && (
            <Section title="Trace detail" description={`trace ${selectedTrace.trace.id}`}>
              <div className="grid gap-2 text-[10px] sm:grid-cols-2 lg:grid-cols-4">
                {[
                  ["requested", selectedTrace.trace.requestedModelId],
                  ["actual", selectedTrace.trace.actualResponseModel],
                  ["prompt hash", selectedTrace.trace.promptHash?.slice(0, 16) ?? "—"],
                  ["static prefix", selectedTrace.trace.staticPrefixHash?.slice(0, 16) ?? "—"],
                  ["cache key", selectedTrace.trace.responseCacheKey?.slice(0, 16) ?? "—"],
                  ["cache reported", selectedTrace.trace.cacheReported ? "yes" : "no"],
                  ["cache hit", selectedTrace.trace.cacheHit ? "yes" : "no"],
                  ["retry", selectedTrace.trace.retryCount],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded border border-line bg-panel/40 p-2">
                    <div className="text-[9px] uppercase text-fog/60">{String(label)}</div>
                    <div className="mt-0.5 font-mono text-paper">{String(value ?? "—")}</div>
                  </div>
                ))}
              </div>
              <div className="mt-3 overflow-auto">
                <table className="w-full min-w-[800px] text-left text-[10px] text-fog-2">
                  <thead className="text-fog/60"><tr><th className="p-1">#</th><th>Type</th><th>Source</th><th>Tokens</th><th>Required</th><th>Cacheable</th><th>Reason</th><th>Hash</th></tr></thead>
                  <tbody>
                    {selectedTrace.manifests.map((manifest) => (
                      <tr key={manifest.id} className="border-t border-line-soft">
                        <td className="p-1">{manifest.orderIndex}</td>
                        <td className="font-mono">{manifest.contextItemType}</td>
                        <td>{manifest.sourceEntityType} / {manifest.sourceEntityId ?? "—"}</td>
                        <td>{unknown(manifest.tokenEstimate)}</td>
                        <td>{String(manifest.required)}</td>
                        <td>{String(manifest.cacheable)}</td>
                        <td className="max-w-[280px] truncate" title={manifest.selectedReason ?? ""}>{manifest.selectedReason ?? "—"}</td>
                        <td className="font-mono">{manifest.contentHash?.slice(0, 12) ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          )}
        </div>
      )}

      {tab === "context" && (
        <div className="space-y-4">
          <Section title="Context packages" description="Версии context package. PRODUCTION не меняется автоматически.">
            <div className="space-y-2">
              {packages.map((pkg) => (
                <div key={pkg.id} className="rounded-lg border border-line bg-panel/40 p-3 text-[10px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge status={pkg.status}>{`v${pkg.version} · ${pkg.status}`}</Badge>
                    <span className="chip !text-[9px]">{pkg.environment}</span>
                    <span className="chip !text-[9px]">{pkg.taskType}</span>
                    <span className="text-fog/60">{pkg.agentId ?? "—"} · {pkg.modelRole ?? "—"}</span>
                    <span className="text-fog/60">token budget {pkg.tokenBudget ?? "—"} · output {pkg.outputBudget ?? "—"}</span>
                  </div>
                  <div className="mt-1 text-fog/60">required: {parseJson<unknown[]>(pkg.requiredItems, []).length} · optional: {parseJson<unknown[]>(pkg.optionalItems, []).length}</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {["DRAFT", "PROPOSED"].includes(pkg.status) && (
                      <ActionForm action={approveContextPackageAction} submitLabel={`Утвердить ${environment}`} variant="primary">
                        <input type="hidden" name="packageId" value={pkg.id} />
                        <input type="hidden" name="environment" value={environment} />
                        <input type="hidden" name="expectedStatus" value={pkg.status} />
                        <input type="hidden" name="expectedVersion" value={pkg.version} />
                        {environment === "PRODUCTION" && <input name="confirmation" className="field font-mono" placeholder={`APPLY TOKEN OPTIMIZATION: ${pkg.id}`} />}
                      </ActionForm>
                    )}
                    <details>
                      <summary className="cursor-pointer text-[10px] text-lime">Rollback / новая версия</summary>
                      <ActionForm action={rollbackContextPackageAction} submitLabel="Rollback" variant="danger" className="mt-2">
                        <input type="hidden" name="packageId" value={pkg.id} />
                        <input type="hidden" name="environment" value={environment} />
                        {environment === "PRODUCTION" && <input name="confirmation" className="field font-mono" placeholder={`ROLLBACK TOKEN OPTIMIZATION: ${pkg.id}`} />}
                      </ActionForm>
                    </details>
                  </div>
                </div>
              ))}
              {packages.length === 0 && <EmptyState title="Context packages нет" description="Создайте DRAFT/PROPOSED package после анализа manifest." />}
            </div>
          </Section>
          <Section title="Создать ContextPackage" description="Required items нельзя удалить; safety/evidence/schema сохраняются.">
            <ActionForm action={createContextPackageAction} submitLabel="Создать ContextPackage">
              <input type="hidden" name="environment" value={environment} />
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block text-[10px] text-fog">Task type<input name="taskType" className="field mt-1" defaultValue="TOPIC_DISCOVERY" /></label>
                <label className="block text-[10px] text-fog">Agent<input name="agentId" className="field mt-1" defaultValue="content-strategist" /></label>
                <label className="block text-[10px] text-fog">Model role<input name="modelRole" className="field mt-1" defaultValue="STRATEGY_MODEL" /></label>
                <label className="block text-[10px] text-fog">Status<select name="status" className="field mt-1"><option>PROPOSED</option><option>DRAFT</option></select></label>
              </div>
              <label className="block text-[10px] text-fog">Static prefix<textarea name="staticPrefix" className="field mt-1 min-h-24 font-mono" defaultValue={"SYSTEM: safety and evidence requirements\nAGENT: content-strategist\nOUTPUT_SCHEMA: title, audience, pain, need, evidenceIds, missingData"} /></label>
              <label className="block text-[10px] text-fog">Dynamic context<textarea name="dynamicContext" className="field mt-1 min-h-16 font-mono" defaultValue="TOPIC_DISCOVERY package" /></label>
              <div className="grid gap-2 lg:grid-cols-2">
                <label className="block text-[10px] text-fog">requiredItemsJson
                  <textarea name="requiredItemsJson" className="field mt-1 min-h-28 font-mono" defaultValue={JSON.stringify([
                    { type: "SYSTEM_INSTRUCTION", sourceEntityId: "safety", tokenEstimate: 300, reason: "Safety instructions" },
                    { type: "PREFERENCE_CONTEXT", sourceEntityId: "approved-profile", tokenEstimate: 250, reason: "Approved preferences" },
                    { type: "OUTPUT_SCHEMA", sourceEntityId: "topic-discovery", tokenEstimate: 150, reason: "Required output fields" },
                  ], null, 2)} />
                </label>
                <label className="block text-[10px] text-fog">optionalItemsJson
                  <textarea name="optionalItemsJson" className="field mt-1 min-h-28 font-mono" defaultValue={JSON.stringify([
                    { type: "SOURCE", sourceEntityId: "source-passages", tokenEstimate: 800, reason: "Can be replaced by passages" },
                  ], null, 2)} />
                </label>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="block text-[10px] text-fog">Token budget<input name="tokenBudget" type="number" className="field mt-1" defaultValue="4000" /></label>
                <label className="block text-[10px] text-fog">Output budget<input name="outputBudget" type="number" className="field mt-1" defaultValue="1500" /></label>
              </div>
            </ActionForm>
          </Section>
        </div>
      )}

      {tab === "agents" && (
        <Section title="Agent view" description="Расход и повторяющийся контекст по агентам. Нажмите на вызов, чтобы увидеть ContextManifest.">
          <div className="overflow-auto">
            <table className="w-full min-w-[900px] text-left text-[10px] text-fog-2">
              <thead className="text-fog/60"><tr><th className="p-1">Agent</th><th>Calls</th><th>Input</th><th>Output</th><th>Reasoning</th><th>Cached</th><th>Cost</th><th>Avg latency</th><th>Retries</th><th /></tr></thead>
              <tbody>
                {agentStats.map((row) => (
                  <tr key={row.agentId} className="border-t border-line-soft">
                    <td className="p-1">{row.agentId}</td>
                    <td>{row.calls}</td>
                    <td>{unknown(row.inputTokens)}</td>
                    <td>{unknown(row.outputTokens)}</td>
                    <td>{unknown(row.reasoningTokens)}</td>
                    <td>{unknown(row.cachedInputTokens)}</td>
                    <td>{money(row.listCost)}</td>
                    <td>{row.averageLatencyMs === null ? "UNKNOWN" : `${row.averageLatencyMs} ms`}</td>
                    <td>{row.retries}</td>
                    <td><Link href={tabHref("calls", { agentId: row.agentId })} className="text-lime">Почему так много?</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {agentStats.length === 0 && <EmptyState title="Нет данных" description="Агентские traces появятся после реальных вызовов." />}
        </Section>
      )}

      {tab === "roles" && (
        <Section title="Role view" description="7 основных ролей + 2 служебные модельные (PREFERENCE_MODEL, TOKEN_OPTIMIZER_MODEL) + 1 техническая (SYSTEM_SERVICE).">
          <div className="mb-3 flex flex-wrap gap-2 text-[10px]">
            <Badge status={tokenRole?.status ?? "NOT_CONFIGURED"}>{`TOKEN_OPTIMIZER_MODEL: ${tokenRole?.status ?? "NOT_CONFIGURED"}`}</Badge>
            <span className="text-fog">model: {tokenModel?.name ?? "NOT_CONFIGURED"}</span>
            <span className="text-fog">humanApprovalRequired: {String(tokenRole?.humanApprovalRequired ?? true)}</span>
          </div>
          <div className="overflow-auto">
            <table className="w-full min-w-[800px] text-left text-[10px] text-fog-2">
              <thead className="text-fog/60"><tr><th className="p-1">Role</th><th>Calls</th><th>Tokens</th><th>Cost</th><th>Cache</th><th>Fallback rate</th><th>Context package</th></tr></thead>
              <tbody>
                {roleStats.map((row) => {
                  const rolePackage = packages.find((pkg) => pkg.modelRole === row.role && pkg.status === `APPROVED_${environment}`);
                  return (
                    <tr key={row.role} className="border-t border-line-soft">
                      <td className="p-1">{MODEL_ROLE_LABELS[row.role as ModelRole] ?? row.role}</td>
                      <td>{row.calls}</td>
                      <td>{unknown(row.totalTokens)}</td>
                      <td>{money(row.listCost)}</td>
                      <td>{unknown(row.cachedInputTokens)}</td>
                      <td>{row.fallbackRate === null ? "UNKNOWN" : row.fallbackRate}</td>
                      <td>{rolePackage ? `v${rolePackage.version}` : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {roleStats.length === 0 && <EmptyState title="Нет role traces" description="Пока нет вызовов с modelRole." />}
        </Section>
      )}

      {tab === "cache" && (
        <Section title="Cache" description="Cache hit показывается только при provider evidence. UNKNOWN не считается промахом.">
          <div className="grid gap-2 text-[10px] sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["calls", String(cache.calls)],
              ["cache eligible", String(cache.cacheEligible)],
              ["cache reported", String(cache.cacheReported)],
              ["cache hits", String(cache.cacheHits)],
              ["input tokens", unknown(cache.inputTokens)],
              ["cached tokens", unknown(cache.cachedInputTokens)],
              ["cache hit %", cache.cacheHitPercent === null ? "UNKNOWN" : `${cache.cacheHitPercent}%`],
              ["unknown evidence", String(cache.unknownCacheEvidence)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg border border-line bg-panel/40 p-2.5">
                <div className="text-[9px] uppercase text-fog/60">{label}</div>
                <div className="mt-0.5 text-paper">{value}</div>
              </div>
            ))}
          </div>
          <div className="mt-3 rounded-lg border border-amber/20 bg-amber/[0.05] p-3 text-[10px] text-amber">
            Cache miss spike: {cache.missSpike ? "YES" : "NO / insufficient data"}. Причина miss не выдумывается: если provider не сообщил cache evidence, статус UNKNOWN.
          </div>
        </Section>
      )}

      {tab === "recommendations" && (
        <Section title="Token optimization recommendations" description="Рекомендации не применяются автоматически. CHANGE_MODEL требует benchmark evidence по тому же taskType.">
          <div className="space-y-2">
            {recommendations.map((rec) => (
              <div key={rec.id} className="rounded-lg border border-line bg-panel/40 p-3 text-[10px]">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge status={rec.status}>{rec.status}</Badge>
                  <span className="chip !text-[9px]">{TOKEN_RECOMMENDATION_LABELS[rec.recommendationType as TokenRecommendationType] ?? rec.recommendationType}</span>
                  <span className="chip !text-[9px]">{rec.riskLevel}</span>
                  <span className="text-fog/60">confidence {rec.confidence.toFixed(2)} · sample {rec.sampleSize} · v{rec.version}</span>
                </div>
                <div className="mt-1 text-paper">{rec.rationale}</div>
                <div className="mt-1 text-fog">
                  current {unknown(rec.currentTokens)} → expected {unknown(rec.expectedTokens)} tokens · cost {money(rec.currentCost)} → {money(rec.expectedCost)}
                  {rec.affectedContextItems ? ` · items ${parseJson<string[]>(rec.affectedContextItems, []).join(", ")}` : ""}
                </div>
                {["PROPOSED"].includes(rec.status) && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <ActionButton action={acceptTokenRecommendationAction} fields={{ recommendationId: rec.id, environment, expectedVersion: String(rec.version) }} label="Принять для теста" variant="primary" />
                    <ActionButton action={rejectTokenRecommendationAction} fields={{ recommendationId: rec.id, environment, expectedVersion: String(rec.version) }} label="Отклонить" variant="danger" />
                  </div>
                )}
                {["TEST_PASSED", "TEST_FAILED"].includes(rec.status) && (
                  <div className="mt-1 text-fog/60">quality: {rec.qualityBaseline ?? "UNKNOWN"} → {rec.qualityAfterTest ?? "UNKNOWN"} · actual tokens {unknown(rec.actualTokensAfterTest)}</div>
                )}
              </div>
            ))}
            {recommendations.length === 0 && <EmptyState title="Рекомендаций нет" description="Запустите анализ после накопления реальных calls. INSUFFICIENT_DATA не превращается в рекомендацию." />}
          </div>
        </Section>
      )}

      {tab === "experiments" && (
        <Section title="A/B experiments" description="BASELINE vs OPTIMIZED. Один фактор, blind quality gates, без автоматического применения.">
          <div className="space-y-3">
            {experiments.map((experiment) => {
              const metrics = parseJson<{ evaluation?: { verdict?: string; gates?: Array<{ gate: string; ok: boolean; detail: string }> } }>(experiment.metricsJson, {});
              return (
                <div key={experiment.id} className="rounded-lg border border-line bg-panel/40 p-3 text-[10px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge status={experiment.verdict}>{experiment.verdict}</Badge>
                    <Badge status={experiment.status}>{experiment.status}</Badge>
                    <span className="chip !text-[9px]">{experiment.factorChanged}</span>
                    <span className="text-fog/60">sample {experiment.sampleSize} · {formatDateTime(experiment.createdAt)}</span>
                  </div>
                  <div className="mt-1 text-fog">recommendation <span className="font-mono">{experiment.recommendationId}</span></div>
                  {metrics.evaluation?.gates && (
                    <div className="mt-1 grid gap-1 sm:grid-cols-2 lg:grid-cols-4">
                      {metrics.evaluation.gates.map((gate) => (
                        <div key={gate.gate} className={gate.ok ? "text-lime" : "text-rose"}>{gate.ok ? "PASS" : "FAIL"} {gate.gate}: {gate.detail}</div>
                      ))}
                    </div>
                  )}
                  <details className="mt-2">
                    <summary className="cursor-pointer text-lime">Заполнить / пересчитать A/B</summary>
                    <ActionForm action={evaluateTokenExperimentAction} submitLabel="Оценить experiment" className="mt-2">
                      <input type="hidden" name="experimentId" value={experiment.id} />
                      <label className="block text-[10px] text-fog">metrics JSON
                        <textarea name="metricsJson" className="field mt-1 min-h-36 font-mono" defaultValue={JSON.stringify({
                          sampleSize: 5,
                          requiredContextPreserved: true,
                          baseline: { totalTokens: 5000, listCost: 0.02, completeness: 0.9, evidenceCoverage: 0.9, humanScore: 4, newHigh: 0, newCritical: 0 },
                          optimized: { totalTokens: 3500, listCost: 0.014, completeness: 0.9, evidenceCoverage: 0.9, humanScore: 4, newHigh: 0, newCritical: 0 },
                        }, null, 2)} />
                      </label>
                    </ActionForm>
                  </details>
                  {experiment.verdict === "PASSED" && (
                    <ActionForm action={approveTokenExperimentAction} submitLabel={`Утвердить ${environment}`} variant="primary" className="mt-2">
                      <input type="hidden" name="experimentId" value={experiment.id} />
                      <input type="hidden" name="environment" value={environment} />
                      {environment === "PRODUCTION" && <input name="confirmation" className="field font-mono" placeholder={`APPLY TOKEN OPTIMIZATION: ${experiment.recommendationId}`} />}
                    </ActionForm>
                  )}
                </div>
              );
            })}
            {experiments.length === 0 && <EmptyState title="Experiments нет" description="Сначала примите recommendation для теста." />}
          </div>
        </Section>
      )}

      {tab === "budgets" && (
        <div className="space-y-4">
          <Section title="Budgets" description="WARN / REQUIRE_APPROVAL / PAUSE / BLOCK. Проверка до следующего вызова.">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Link href={`/token-efficiency?tab=budgets&environment=${encodeURIComponent(environment)}`} className="btn !px-2 !py-1 !text-[10px]">Создать бюджет</Link>
              <span className="text-[10px] text-fog/70">Create и Edit разделены; composite key в Edit mode read-only.</span>
            </div>
            <div className="overflow-auto">
              <table className="w-full min-w-[1040px] text-left text-[10px] text-fog-2">
                <thead className="text-fog/60"><tr><th className="p-1">Scope</th><th>Period</th><th>Limit</th><th>Used</th><th>Action</th><th>Status</th><th>Enabled</th><th>Version</th><th>Действия</th></tr></thead>
                <tbody>
                  {budgets.map((budget) => {
                    const evaluation = budgetByScope.get(budget.id);
                    return (
                      <tr key={budget.id} className={`border-t border-line-soft ${budget.enabled ? "" : "opacity-60"} ${budget.id === editBudgetId || budget.id === savedBudgetId ? "bg-lime/10 ring-1 ring-lime/30" : ""}`}>
                        <td className="p-1">{budget.scopeType}{budget.scopeValue ? ` / ${budget.scopeValue}` : ""}</td>
                        <td>{budget.periodType}</td>
                        <td>{budget.limitType} {budget.limitValue}</td>
                        <td>{evaluation?.used === null || evaluation?.used === undefined ? "UNKNOWN" : evaluation.used}</td>
                        <td>{budget.action === "WARN" ? "WARN — Предупредить" : budget.action === "REQUIRE_APPROVAL" ? "REQUIRE_APPROVAL — Запросить подтверждение" : budget.action === "PAUSE" ? "PAUSE — Приостановить" : budget.action === "BLOCK" ? "BLOCK — Заблокировать" : budget.action}</td>
                        <td><Badge status={evaluation?.status ?? "UNKNOWN"}>{evaluation?.status ?? "UNKNOWN"}</Badge></td>
                        <td>{budget.enabled ? "Да" : "Нет"}</td>
                        <td>{budget.version}</td>
                        <td className="space-x-1">
                          <Link href={`/token-efficiency?tab=budgets&environment=${encodeURIComponent(environment)}&edit=${budget.id}`} className="btn !px-2 !py-1 !text-[10px]">Редактировать</Link>
                          <ActionForm action={toggleTokenBudgetAction} submitLabel={budget.enabled ? "Отключить" : "Включить"} className="inline-block">
                            <input type="hidden" name="budgetId" value={budget.id} />
                            <input type="hidden" name="enabled" value={budget.enabled ? "false" : "true"} />
                          </ActionForm>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {budgets.length === 0 && <EmptyState title="Budgets нет" description="Добавьте бюджет на день/неделю/месяц." />}
          </Section>
          <section id="budget-editor">
            <Section title={editBudget ? "Редактирование бюджета" : "Создать budget"} description="Composite key в Edit mode read-only. BLOCK запрещает следующий вызов при превышении лимита.">
              <BudgetEditor key={editBudget?.id ?? "create-budget"} environment={environment} editBudget={editBudget} budgets={budgets} readinessStatus={budgetEvaluation.status} readinessBlockers={budgetEvaluation.budgets.filter((budget) => budget.status !== "OK").map((budget) => `${budget.scopeType}/${budget.periodType}/${budget.limitType}: ${budget.status}`)} />
            </Section>
          </section>
        </div>
      )}

      {tab === "history" && (
        <Section title="History" description="AuditLog без полных prompts; hashes и ссылки на traces.">
          <div className="space-y-2">
            {history.map((row) => (
              <div key={row.id} className="rounded-lg border border-line bg-panel/40 p-3 text-[10px] text-fog-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-paper">{formatDateTime(row.createdAt)}</span>
                  <Badge status={row.action.includes("rollback") ? "REJECTED" : row.action.includes("approve") ? "APPROVED_TEST" : "PROPOSED"}>{row.action}</Badge>
                  <span className="font-mono">{row.entityType}</span>
                  <span className="text-fog/60">{row.actor}</span>
                </div>
                <div className="mt-1">{row.summary}</div>
              </div>
            ))}
            {history.length === 0 && <EmptyState title="История пуста" description="Token actions будут записаны в AuditLog." />}
          </div>
        </Section>
      )}
    </div>
  );
}

function BreakdownTable({
  title,
  rows,
}: {
  title: string;
  rows: Array<{ name: string; calls: number; totalTokens: number | null; listCost: number | null; averageLatencyMs: number | null }>;
}) {
  return (
    <Section title={title} description="UNKNOWN показывается отдельно от нуля.">
      <div className="overflow-auto">
        <table className="w-full text-left text-[10px] text-fog-2">
          <thead className="text-fog/60"><tr><th className="p-1">Name</th><th>Calls</th><th>Tokens</th><th>Cost</th><th>Avg latency</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name} className="border-t border-line-soft">
                <td className="p-1">{row.name}</td>
                <td>{row.calls}</td>
                <td>{unknown(row.totalTokens)}</td>
                <td>{money(row.listCost)}</td>
                <td>{row.averageLatencyMs === null ? "UNKNOWN" : `${row.averageLatencyMs} ms`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <div className="text-[10px] text-fog">Нет данных.</div>}
    </Section>
  );
}
