import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime, formatNumber } from "@/lib/format";
import { PageHeader, Section, StatCard } from "@/components/ui";
import { FieldHelp } from "@/components/field-help";
import { ActionButton, ActionForm } from "@/components/action-form";
import {
  MODEL_ROLE_LABELS,
  MODEL_ROLE_PURPOSE,
  MODEL_ROLE_AGENTS,
  MODEL_ROLE_MODEL_REQUIRED,
  MODEL_ROLES,
  MAIN_MODEL_ROLES,
  SERVICE_MODEL_ROLES,
  TECHNICAL_MODEL_ROLES,
  TASK_TYPES_BY_ROLE,
  TASK_TYPE_LABELS,
  isServiceModelRole,
  isTechnicalModelRole,
  type ModelRole,
} from "@/lib/model-routing-types";
import {
  discoverAgents,
  listAgentOverrides,
  normalizeModelEnvironment,
  resolveEffectiveRouting,
} from "@/lib/model-routing-service";
import {
  getUsageSummary,
  listHistory,
  getRoleOverview,
  productionConfirmation,
} from "@/lib/model-routing-admin";
import { listModelRoutingRules, parseRoutingEvidence } from "@/lib/model-routing";
import {
  cloneModelConfigurationAction,
  createModelConfigurationAction,
  deleteModelAgentOverrideAction,
  deleteModelConfigurationAction,
  executeRoutingPreviewAction,
  rollbackModelRoutingAction,
  runModelDiagnosticsAction,
  updateModelAgentAction,
  updateModelConfigurationAction,
  updateModelRoleAction,
} from "@/actions/model-routing";

export const dynamic = "force-dynamic";
export const metadata = { title: "Модели и маршрутизация" };

const TABS = [
  ["roles", "Роли"],
  ["agents", "Агенты"],
  ["models", "Модели"],
  ["diagnostics", "Диагностика"],
  ["preview", "Предпросмотр выбора модели"],
  ["usage", "Использование"],
  ["history", "История изменений"],
] as const;

type Tab = (typeof TABS)[number][0];

function first(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function badgeClass(status: string) {
  if (status === "CONFIGURED" || status === "PASS" || status === "ACTIVE") {
    return "border-lime/30 bg-lime/10 text-lime";
  }
  if (status === "PARTIALLY_CONFIGURED" || status === "WARN" || status === "UNASSIGNED") {
    return "border-amber/30 bg-amber/10 text-amber";
  }
  if (
    status === "MANUAL_SELECTION_REQUIRED" ||
    status === "SERVICE_ONLY" ||
    status === "UNKNOWN" ||
    status === "NO_RULE"
  ) {
    return "border-cyan/30 bg-cyan/10 text-cyan";
  }
  return "border-rose/30 bg-rose/10 text-rose";
}

function Badge({ children, status }: { children: ReactNode; status: string }) {
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider ${badgeClass(status)}`}>
      {children}
    </span>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-line bg-ink/30 p-3 text-[11px] text-fog">{children}</div>;
}

function ModelSelect({
  name,
  models,
  value,
  allowEmpty = true,
  disabled = false,
}: {
  name: string;
  models: Array<{ id: string; name: string; enabled: boolean; provider: string }>;
  value: string | null;
  allowEmpty?: boolean;
  disabled?: boolean;
}) {
  return (
    <select name={name} className="field w-full" defaultValue={value ?? ""} disabled={disabled}>
      {allowEmpty && <option value="">— не назначено —</option>}
      {models.map((model) => (
        <option key={model.id} value={model.id}>
          {model.name} ({model.provider}{model.enabled ? "" : ", disabled"})
        </option>
      ))}
    </select>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-[10px] text-fog">
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}

function BoolField({ label, name, value }: { label: string; name: string; value: boolean }) {
  return (
    <label className="flex items-center gap-2 text-[10px] text-fog-2">
      <input type="checkbox" name={name} defaultChecked={value} />
      {label}
    </label>
  );
}

function historyValue(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function historySummary(raw: string | null, side: "before" | "after") {
  const value = historyValue(raw);
  if (!value) return "—";
  const bits = [
    value.enabled !== undefined ? `enabled=${String(value.enabled)}` : null,
    value.role ? `role=${String(value.role)}` : null,
    value.primaryModelConfigurationId ? `primary=${String(value.primaryModelConfigurationId)}` : null,
    value.fallbackModelConfigurationId ? `fallback=${String(value.fallbackModelConfigurationId)}` : null,
    value.reviewerModelConfigurationId ? `reviewer=${String(value.reviewerModelConfigurationId)}` : null,
    value.modelConfigurationId ? `model=${String(value.modelConfigurationId)}` : null,
    value.status ? `status=${String(value.status)}` : null,
    value.name ? `name=${String(value.name)}` : null,
  ].filter(Boolean);
  return bits.length ? bits.join(" · ") : side === "before" ? "нет предыдущего состояния" : "—";
}

export default async function ModelRoutingSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const tab = (first(query.tab) ?? "roles") as Tab;
  const project = await getDefaultProject();
  const environment = normalizeModelEnvironment(first(query.environment) ?? project.environment);
  const [models, roles, rules, agents, overrides, history, usage, diagnostics, recentUsage] =
    await Promise.all([
      prisma.modelConfiguration.findMany({
        where: { projectId: project.id },
        orderBy: [{ role: "asc" }, { name: "asc" }],
      }),
      getRoleOverview(project.id, environment),
      listModelRoutingRules(project.id),
      discoverAgents(),
      listAgentOverrides(project.id, environment),
      listHistory({ projectId: project.id, environment, limit: 80 }),
      getUsageSummary({ projectId: project.id, environment, days: 30 }),
      prisma.modelDiagnosticRun.findMany({
        where: { projectId: project.id, environment },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.modelUsageEvent.findMany({
        where: { projectId: project.id, environment, agentId: { not: null } },
        orderBy: { createdAt: "desc" },
        take: 300,
      }),
    ]);
  const modelById = new Map(models.map((model) => [model.id, model]));
  const overrideByAgent = new Map(overrides.map((override) => [override.agentId, override]));
  const latestAgentUsage = new Map<string, (typeof recentUsage)[number]>();
  for (const event of recentUsage) {
    if (event.agentId && !latestAgentUsage.has(event.agentId)) latestAgentUsage.set(event.agentId, event);
  }
  const missingAgentRows = overrides.filter(
    (override) => !agents.some((agent) => agent.agentId === override.agentId),
  );
  const agentRows =
    tab === "agents"
      ? await Promise.all(
          agents.map(async (agent) => {
            const override = overrideByAgent.get(agent.agentId) ?? null;
            const routing = await resolveEffectiveRouting({
              projectId: project.id,
              environment,
              agentId: agent.agentId,
            });
            return {
              ...agent,
              override,
              routing,
              suggestedRole: routing.role,
              lastUsage: latestAgentUsage.get(agent.agentId) ?? null,
              status: "ACTIVE",
            };
          }),
        )
      : [];
  const previewAgent = first(query.agentId);
  const previewTask = first(query.taskType);
  const previewMode = (first(query.mode) ?? "BALANCED") as "FAST" | "BALANCED" | "QUALITY";
  const previewUnavailable = first(query.markPrimaryUnavailable) === "true";
  const previewRouting =
    tab === "preview" && (previewAgent || previewTask)
      ? await resolveEffectiveRouting({
          projectId: project.id,
          environment,
          agentId: previewAgent,
          taskType: previewTask,
          mode: previewMode,
          markPrimaryUnavailable: previewUnavailable,
        })
      : null;
  const configuredRoles = roles.filter(
    (role) =>
      !isServiceModelRole(role.role) &&
      !isTechnicalModelRole(role.role) &&
      role.status === "CONFIGURED",
  ).length;
  const evidenceRules = rules.map((rule) => ({ rule, parsed: parseRoutingEvidence(rule) }));
  const historyById = new Map(history.map((row) => [row.id, row]));
  const tabHref = (nextTab: Tab, extra?: Record<string, string>) => {
    const params = new URLSearchParams({ tab: nextTab, environment });
    for (const [key, value] of Object.entries(extra ?? {})) params.set(key, value);
    return `/settings/models?${params.toString()}`;
  };

  return (
    <div className="animate-fade-up">
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-fog">
        <Link href="/settings" className="hover:text-paper">Настройки</Link>
        <span>→</span>
        <span className="text-paper">Модели</span>
        <FieldHelp helpKey="model.provider" label="Что такое модель?" />
        <Link href="/docs?section=models" className="ml-auto hover:text-paper">Открыть документацию</Link>
      </div>
      <PageHeader
        eyebrow="Settings / Models"
        title="Модели и маршрутизация"
        description="Семь основных, две служебные модельные и одна техническая роль; наследование агентами, override, fallback, reviewer separation, диагностика и история. Это расширение существующих ModelConfiguration и ModelRoutingRule, а не вторая система моделей."
        actions={
          <>
            <Link href={tabHref("roles")} className="btn !px-2 !py-1 !text-[11px]">Роли</Link>
            <Link href="/settings" className="btn !px-2 !py-1 !text-[11px]">Настройки</Link>
            <Link href="/models/arena" className="btn !px-2 !py-1 !text-[11px]">Сравнение моделей</Link>
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Роли" value={`${MAIN_MODEL_ROLES.length} + ${SERVICE_MODEL_ROLES.length} + ${TECHNICAL_MODEL_ROLES.length}`} hint="7 основных + 2 служебные + 1 техническая" />
        <StatCard label="Environment" value={environment} accent="cyan" hint="TEST / STAGING / PRODUCTION раздельны" />
        <StatCard label="CONFIGURED" value={`${configuredRoles} / 7`} accent="violet" hint="только основные модельные роли" />
        <StatCard label="Служебные модельные роли" value={SERVICE_MODEL_ROLES.length} accent="amber" hint="PREFERENCE_MODEL · TOKEN_OPTIMIZER_MODEL" />
        <StatCard label="Технические роли" value={TECHNICAL_MODEL_ROLES.length} accent="cyan" hint="SYSTEM_SERVICE · modelRequired=false" />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(["TEST", "STAGING", "PRODUCTION"] as const).map((env) => (
          <Link
            key={env}
            href={tabHref(tab, { environment: env })}
            className={`chip !text-[9px] ${env === environment ? "border-lime/40 text-lime" : ""}`}
          >
            {env}
          </Link>
        ))}
        <span className="text-[10px] text-fog/70">
          Изменение TEST не меняет STAGING/PRODUCTION.
        </span>
        {environment === "PRODUCTION" && (
          <span className="chip !text-[9px] border-rose/40 text-rose">
            confirmation: {productionConfirmation(project.id, environment)}
          </span>
        )}
      </div>

      <div className="mb-5 flex flex-wrap gap-1.5 border-b border-line-soft pb-2">
        {TABS.map(([id, label]) => (
          <Link
            key={id}
            href={tabHref(id)}
            className={`rounded-lg px-2.5 py-1.5 text-[11px] ${
              tab === id ? "bg-lime/15 text-lime" : "text-fog hover:bg-white/5"
            }`}
          >
            {label}
          </Link>
        ))}
      </div>

      {tab === "roles" && (
        <div className="grid gap-4 xl:grid-cols-2">
          {roles.map((role) => {
            const config = role.config;
            const roleRules = evidenceRules.filter(({ rule }) =>
              TASK_TYPES_BY_ROLE[role.role].includes(rule.taskType),
            );
            const tasksWithoutEvidence = TASK_TYPES_BY_ROLE[role.role].filter(
              (task) => !roleRules.some(({ rule }) => rule.taskType === task),
            );
            return (
              <Fragment key={role.role}>
                {role.role === SERVICE_MODEL_ROLES[0] && (
                  <div className="rounded-xl border border-amber/25 bg-amber/[0.06] p-3 xl:col-span-2">
                    <div className="font-mono text-[9px] uppercase tracking-[0.18em] text-amber">
                      Служебные модельные роли: {SERVICE_MODEL_ROLES.length}
                    </div>
                    <div className="mt-1 text-[11px] text-fog-2">
                      PREFERENCE_MODEL и TOKEN_OPTIMIZER_MODEL не заменяют семь основных ролей.
                      Обе роли требуют human approval и собственную ModelConfiguration.
                    </div>
                  </div>
                )}
                {role.role === TECHNICAL_MODEL_ROLES[0] && (
                  <div className="rounded-xl border border-cyan/25 bg-cyan/[0.06] p-3 xl:col-span-2">
                    <div className="font-mono text-[9px] uppercase tracking-[0.18em] text-cyan">
                      Технические роли: {TECHNICAL_MODEL_ROLES.length}
                    </div>
                    <div className="mt-1 text-[11px] text-fog-2">
                      SYSTEM_SERVICE не является служебной модельной ролью, не требует ModelConfiguration
                      и не получает primary/fallback. CMS-мутации выполняет код; LLM — только через
                      отдельный taskType PUBLICATION_METADATA_PREPARATION.
                    </div>
                  </div>
                )}
                <Section
                  title={MODEL_ROLE_LABELS[role.role]}
                  description={MODEL_ROLE_PURPOSE[role.role]}
                  action={
                    <div className="flex flex-wrap items-center gap-1">
                      {isServiceModelRole(role.role) && <Badge status="SERVICE_ONLY">SERVICE</Badge>}
                      {isTechnicalModelRole(role.role) && <Badge status="SERVICE_ONLY">TECHNICAL</Badge>}
                      {!MODEL_ROLE_MODEL_REQUIRED[role.role] && <Badge status="SERVICE_ONLY">NO MODEL REQUIRED</Badge>}
                      <Badge status={role.status}>{role.status}</Badge>
                    </div>
                  }
                >
                <div className="space-y-3">
                  {role.role === "SYSTEM_SERVICE" && (
                    <div className="rounded-lg border border-cyan/25 bg-cyan/[0.05] p-2 text-[10px] text-fog-2">
                      modelRequired=false. CMS-мутации выполняет код приложения после Publication Readiness.
                      LLM допускается только через отдельный taskType PUBLICATION_METADATA_PREPARATION.
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2 text-[9px] text-fog/70">
                    <span className="font-mono">{role.role}</span>
                    <span>·</span>
                    <span>env: {environment}</span>
                    <span>·</span>
                    <span>version: {config.version}</span>
                    <span>·</span>
                    <span>{role.isPersisted ? "persisted" : "not saved"}</span>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    {[
                      ["Primary", role.primary],
                      ["Fallback", role.fallback],
                      ["Budget fallback", role.budget],
                      ["Reviewer", role.reviewer],
                    ].map(([label, model]) => (
                      <div key={String(label)} className="rounded-lg border border-line bg-panel/50 p-2.5">
                        <div className="text-[9px] uppercase tracking-wider text-fog/60">{String(label)}</div>
                        <div className="mt-0.5 text-[12px] text-paper">
                          {(model as { name?: string } | null)?.name ?? "—"}
                        </div>
                        <div className="font-mono text-[9px] text-fog/60">
                          {(model as { modelId?: string | null } | null)?.modelId ?? "не назначено"}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="grid gap-2 text-[10px] text-fog-2 sm:grid-cols-2 lg:grid-cols-4">
                    <div>reasoning: <span className="text-paper">{config.reasoningMode}</span></div>
                    <div>temp: <span className="text-paper">{config.temperature ?? "UNSUPPORTED/—"}</span></div>
                    <div>max output: <span className="text-paper">{config.maxOutputTokens ?? "—"}</span></div>
                    <div>timeout: <span className="text-paper">{config.timeoutSeconds}s</span></div>
                    <div>retries: <span className="text-paper">{config.maxRetries}</span></div>
                    <div>concurrency: <span className="text-paper">{config.concurrency}</span></div>
                    <div>calls/month: <span className="text-paper">{config.monthlyCallLimit ?? "—"}</span></div>
                    <div>tokens/month: <span className="text-paper">{config.monthlyTokenLimit ?? "—"}</span></div>
                  </div>

                  {role.role === "PREFERENCE_MODEL" && (
                    <div className="rounded-lg border border-amber/20 bg-amber/[0.04] p-2.5 text-[10px] text-fog-2">
                      <div className="font-mono text-[9px] uppercase tracking-wider text-amber">Preference model</div>
                      <div className="mt-1 grid gap-1 sm:grid-cols-2">
                        <div>batchSize: <span className="text-paper">{config.batchSize ?? "—"}</span></div>
                        <div>minimumEvidence: <span className="text-paper">{config.minimumEvidence ?? "—"}</span></div>
                        <div>autoAnalysisEnabled: <span className="text-paper">{String(config.autoAnalysisEnabled)}</span></div>
                        <div>humanApprovalRequired: <span className="text-paper">{String(config.humanApprovalRequired)}</span></div>
                      </div>
                    </div>
                  )}
                  {role.role === "TOKEN_OPTIMIZER_MODEL" && (
                    <div className="rounded-lg border border-cyan/20 bg-cyan/[0.04] p-2.5 text-[10px] text-fog-2">
                      <div className="font-mono text-[9px] uppercase tracking-wider text-cyan">Token optimizer model</div>
                      <div className="mt-1 grid gap-1 sm:grid-cols-2">
                        <div>minimumCallsForAnalysis: <span className="text-paper">{config.minimumCallsForAnalysis ?? "—"}</span></div>
                        <div>minimumTokensForAnalysis: <span className="text-paper">{config.minimumTokensForAnalysis ?? "—"}</span></div>
                        <div>qualityTolerance: <span className="text-paper">{config.qualityTolerance ?? "—"}</span></div>
                        <div>optimizationEnvironment: <span className="text-paper">{config.optimizationEnvironment ?? "—"}</span></div>
                        <div>autoAnalysisEnabled: <span className="text-paper">{String(config.autoAnalysisEnabled)}</span></div>
                        <div>humanApprovalRequired: <span className="text-paper">{String(config.humanApprovalRequired)}</span></div>
                      </div>
                      <div className="mt-1 text-fog/60">excludedTaskTypes: {config.excludedTaskTypes ?? "—"}</div>
                    </div>
                  )}

                  <div className="rounded-lg border border-line bg-ink/30 p-2.5 text-[10px] text-fog-2">
                    <div className="mb-1 font-mono text-[9px] uppercase tracking-wider text-fog/60">Agents</div>
                    <div className="flex flex-wrap gap-1.5">
                      {[...new Set([...MODEL_ROLE_AGENTS[role.role as ModelRole], ...overrides.filter((o) => o.role === role.role).map((o) => o.agentId)])].map((agent) => (
                        <span key={agent} className="rounded border border-line px-1.5 py-0.5 font-mono text-[9px]">{agent}</span>
                      ))}
                      {MODEL_ROLE_AGENTS[role.role as ModelRole].length === 0 && (
                        <span className="text-fog/60">Нет обычных контент-агентов; модель выбирается вручную.</span>
                      )}
                    </div>
                  </div>

                  <div className="grid gap-2 text-[10px] sm:grid-cols-2">
                    <div className="rounded-lg border border-line bg-panel/40 p-2.5">
                      <div className="text-[9px] uppercase tracking-wider text-fog/60">Последний успешный вызов</div>
                      <div className="mt-0.5 text-paper">
                        {role.usage?.lastAt ? formatDateTime(role.usage.lastAt) : "—"}
                      </div>
                      <div className="mt-0.5 font-mono text-[9px] text-fog">
                        actual: {role.usage?.lastActualResponseModel ?? "—"}
                      </div>
                    </div>
                    <div className="rounded-lg border border-line bg-panel/40 p-2.5">
                      <div className="text-[9px] uppercase tracking-wider text-fog/60">30 дней</div>
                      <div className="mt-0.5 text-paper">
                        calls {role.usage?.calls ?? 0} · errors {role.usage?.errors ?? 0} · avg {role.usage?.averageLatencyMs ?? "—"} ms
                      </div>
                      <div className="mt-0.5 text-fog">
                        tokens {formatNumber((role.usage?.inputTokens ?? 0) + (role.usage?.outputTokens ?? 0))} · cost {role.usage?.costUsd ? `$${role.usage.costUsd}` : "provider не вернул"}
                      </div>
                    </div>
                  </div>

                  {role.role === "STRATEGY_MODEL" && (
                    <div className="rounded-lg border border-cyan/20 bg-cyan/[0.04] p-2.5 text-[10px] text-fog-2">
                      <div className="font-mono text-[9px] uppercase tracking-wider text-cyan">Task-specific evidence</div>
                      {roleRules.length > 0 ? (
                        <div className="mt-1 space-y-1">
                          {roleRules.map(({ rule }) => (
                            <div key={rule.id}>
                              <span className="text-paper">{rule.taskType}</span>: primary {rule.primaryModelName}, status {rule.status}
                              {rule.evidenceUrl ? ` · ${rule.evidenceUrl}` : ""}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="mt-1">NO TASK-SPECIFIC EVIDENCE</div>
                      )}
                      {tasksWithoutEvidence.length > 0 && (
                        <div className="mt-1 text-fog/60">
                          NO TASK-SPECIFIC EVIDENCE: {tasksWithoutEvidence.map((task) => TASK_TYPE_LABELS[task] ?? task).join(", ")}
                        </div>
                      )}
                    </div>
                  )}

                  {role.latestDiagnostic && (
                    <div className="rounded-lg border border-line bg-panel/40 p-2.5 text-[10px] text-fog-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge status={role.latestDiagnostic.status}>{role.latestDiagnostic.status}</Badge>
                        <span>actual: <span className="font-mono text-paper">{role.latestDiagnostic.actualResponseModel ?? "—"}</span></span>
                        <span>latency: {role.latestDiagnostic.latencyMs ?? "—"} ms</span>
                        <span>structured: {String(role.latestDiagnostic.structuredOutput)}</span>
                        <span>RU: {String(role.latestDiagnostic.languageRu)}</span>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1.5 border-t border-line-soft pt-3">
                    <ActionButton
                      action={runModelDiagnosticsAction}
                      fields={{ environment, role: role.role }}
                      label="Проверить подключение"
                    />
                    <Link href={tabHref("preview", { agentId: MODEL_ROLE_AGENTS[role.role as ModelRole][0] ?? "", taskType: TASK_TYPES_BY_ROLE[role.role as ModelRole][0] ?? "" })} className="btn !px-2.5 !py-1.5 !text-[11px]">
                      Предпросмотр маршрута
                    </Link>
                    <ActionButton
                      action={runModelDiagnosticsAction}
                      fields={{ environment, role: role.role }}
                      label="Запустить smoke-test"
                    />
                  </div>

                  <details className="border-t border-line-soft pt-2">
                    <summary className="cursor-pointer text-[11px] text-lime">Изменить</summary>
                    <ActionForm
                      action={updateModelRoleAction}
                      submitLabel="Сохранить роль"
                      variant="primary"
                      className="mt-2"
                    >
                      <input type="hidden" name="role" value={role.role} />
                      <input type="hidden" name="environment" value={environment} />
                      <input type="hidden" name="expectedVersion" value={config.version} />
                      <input type="hidden" name="expectedStatus" value={config.status} />
                      {role.role === "SYSTEM_SERVICE" && (
                        <div className="rounded-lg border border-cyan/25 bg-cyan/[0.05] p-2 text-[10px] text-fog-2">
                          Для SYSTEM_SERVICE выбор модели не требуется и не используется. CMS-мутации выполняет код.
                        </div>
                      )}
                      <div className="grid gap-2 sm:grid-cols-2">
                        <Field label="Primary"><ModelSelect name="primaryModelConfigurationId" models={models} value={config.primaryModelConfigurationId} disabled={role.role === "SYSTEM_SERVICE"} /></Field>
                        <Field label="Fallback"><ModelSelect name="fallbackModelConfigurationId" models={models} value={config.fallbackModelConfigurationId} disabled={role.role === "SYSTEM_SERVICE"} /></Field>
                        <Field label="Budget fallback"><ModelSelect name="budgetModelConfigurationId" models={models} value={config.budgetModelConfigurationId} disabled={role.role === "SYSTEM_SERVICE"} /></Field>
                        <Field label="Reviewer"><ModelSelect name="reviewerModelConfigurationId" models={models} value={config.reviewerModelConfigurationId} disabled={role.role === "SYSTEM_SERVICE"} /></Field>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                        <Field label="Reasoning"><select name="reasoningMode" className="field" defaultValue={config.reasoningMode}>{["OFF", "MINIMAL", "STANDARD", "HIGH"].map((mode) => <option key={mode}>{mode}</option>)}</select></Field>
                        <Field label="Temperature"><input name="temperature" type="number" step="0.1" min="0" max="2" className="field" defaultValue={config.temperature ?? ""} /></Field>
                        <Field label="Top P"><input name="topP" type="number" step="0.05" min="0" max="1" className="field" defaultValue={config.topP ?? ""} /></Field>
                        <Field label="Max output tokens"><input name="maxOutputTokens" type="number" min="1" className="field" defaultValue={config.maxOutputTokens ?? ""} /></Field>
                        <Field label="Timeout, sec"><input name="timeoutSeconds" type="number" min="1" max="3600" className="field" defaultValue={config.timeoutSeconds} /></Field>
                        <Field label="Max retries"><input name="maxRetries" type="number" min="0" max="10" className="field" defaultValue={config.maxRetries} /></Field>
                        <Field label="Concurrency"><input name="concurrency" type="number" min="1" max="50" className="field" defaultValue={config.concurrency} /></Field>
                        <Field label="Monthly calls"><input name="monthlyCallLimit" type="number" min="0" className="field" defaultValue={config.monthlyCallLimit ?? ""} /></Field>
                        <Field label="Monthly tokens"><input name="monthlyTokenLimit" type="number" min="0" className="field" defaultValue={config.monthlyTokenLimit ?? ""} /></Field>
                        <Field label="Monthly cost USD"><input name="monthlyCostLimit" type="number" step="0.01" min="0" className="field" defaultValue={config.monthlyCostLimit ?? ""} /></Field>
                      </div>
                      {role.role === "PREFERENCE_MODEL" && (
                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                          <Field label="Batch size"><input name="batchSize" type="number" min="1" max="500" className="field" defaultValue={config.batchSize ?? ""} /></Field>
                          <Field label="Minimum evidence"><input name="minimumEvidence" type="number" min="1" max="1000" className="field" defaultValue={config.minimumEvidence ?? ""} /></Field>
                          <BoolField label="autoAnalysisEnabled" name="autoAnalysisEnabled" value={config.autoAnalysisEnabled} />
                          <BoolField label="humanApprovalRequired" name="humanApprovalRequired" value={config.humanApprovalRequired} />
                        </div>
                      )}
                      {role.role === "TOKEN_OPTIMIZER_MODEL" && (
                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          <Field label="Minimum calls"><input name="minimumCallsForAnalysis" type="number" min="1" className="field" defaultValue={config.minimumCallsForAnalysis ?? ""} /></Field>
                          <Field label="Minimum tokens"><input name="minimumTokensForAnalysis" type="number" min="1" className="field" defaultValue={config.minimumTokensForAnalysis ?? ""} /></Field>
                          <Field label="Quality tolerance"><input name="qualityTolerance" type="number" min="0" max="1" step="0.01" className="field" defaultValue={config.qualityTolerance ?? ""} /></Field>
                          <Field label="Optimization environment"><input name="optimizationEnvironment" className="field" defaultValue={config.optimizationEnvironment ?? ""} /></Field>
                          <Field label="Excluded taskTypes"><input name="excludedTaskTypes" className="field font-mono" placeholder='["WORDSTAT_RESEARCH"]' defaultValue={config.excludedTaskTypes ?? ""} /></Field>
                          <div className="flex items-end gap-3">
                            <BoolField label="autoAnalysisEnabled" name="autoAnalysisEnabled" value={config.autoAnalysisEnabled} />
                            <BoolField label="humanApprovalRequired" name="humanApprovalRequired" value={config.humanApprovalRequired} />
                          </div>
                        </div>
                      )}
                      <Field label="Notes"><textarea name="notes" className="field min-h-16" defaultValue={config.notes ?? ""} /></Field>
                      <Field label="Причина изменения"><input name="reason" className="field" placeholder="Коротко: почему меняем" /></Field>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <BoolField label="Роль включена" name="enabled" value={config.enabled} />
                        <BoolField label="fallbackEnabled" name="fallbackEnabled" value={config.fallbackEnabled} />
                        <BoolField label="budgetFallbackEnabled" name="budgetFallbackEnabled" value={config.budgetFallbackEnabled} />
                        <BoolField label="requireDifferentReviewer" name="requireDifferentReviewer" value={config.requireDifferentReviewer} />
                      </div>
                      {environment === "PRODUCTION" && (
                        <Field label={`Подтверждение: ${productionConfirmation(project.id, environment)}`}>
                          <input name="confirmation" className="field font-mono" placeholder={productionConfirmation(project.id, environment)} />
                        </Field>
                      )}
                    </ActionForm>
                  </details>
                </div>
                </Section>
              </Fragment>
            );
          })}
        </div>
      )}

      {tab === "agents" && (
        <Section
          title="Агенты"
          description="Список синхронизирован с .opencode/agents. По умолчанию агент наследует модель роли; override — исключение."
          action={<Badge status="ACTIVE">{agents.length} found</Badge>}
        >
          <div className="space-y-2">
            {agentRows.map((agent) => (
              <div key={agent.agentId} className="rounded-lg border border-line bg-panel/40 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] text-paper">{agent.agentId}</span>
                  <span className="text-[10px] text-fog">{agent.displayName}</span>
                  <Badge status={agent.status}>{agent.status}</Badge>
                  <span className="chip !text-[9px]">{agent.routing.role ?? "UNASSIGNED"}</span>
                  <span className="chip !text-[9px]">{agent.routing.source}</span>
                  <span className="text-[10px] text-fog">
                    effective: <span className="text-paper">{agent.routing.effectiveModelName ?? "—"}</span>
                  </span>
                  <span className="text-[10px] text-fog">
                    reviewer: <span className="text-paper">{agent.routing.reviewerModelName ?? "—"}</span>
                  </span>
                  {agent.routing.waitingFor && <Badge status="WARN">{agent.routing.waitingFor}</Badge>}
                </div>
                <div className="mt-1 text-[10px] text-fog/70">{agent.description ?? "Без описания"}</div>
                <div className="mt-1 text-[9px] text-fog/60">
                  last call: {agent.lastUsage ? `${formatDateTime(agent.lastUsage.createdAt)} · ${agent.lastUsage.status} · ${agent.lastUsage.actualResponseModel ?? "—"}` : "—"}
                </div>
                <details className="mt-2">
                  <summary className="cursor-pointer text-[10px] text-lime">Настроить override / роль</summary>
                  <ActionForm action={updateModelAgentAction} submitLabel="Сохранить агента" className="mt-2">
                    <input type="hidden" name="agentId" value={agent.agentId} />
                    <input type="hidden" name="environment" value={environment} />
                    <input type="hidden" name="expectedVersion" value={agent.override?.version ?? 0} />
                    <div className="grid gap-2 sm:grid-cols-3">
                      <Field label="Роль">
                        <select name="role" className="field" defaultValue={agent.override?.role ?? agent.routing.role ?? "WRITER_MODEL"}>
                          {MODEL_ROLES.map((role) => <option key={role} value={role}>{role}</option>)}
                        </select>
                      </Field>
                      <Field label="Override model"><ModelSelect name="modelConfigurationId" models={models} value={agent.override?.modelConfigurationId ?? null} /></Field>
                      <Field label="Reviewer override"><ModelSelect name="reviewerModelConfigurationId" models={models} value={agent.override?.reviewerModelConfigurationId ?? null} /></Field>
                    </div>
                    <Field label="Причина override"><input name="reason" className="field" defaultValue={agent.override?.reason ?? ""} /></Field>
                    <BoolField label="Override включён" name="enabled" value={agent.override?.enabled ?? true} />
                    {environment === "PRODUCTION" && (
                      <Field label={`Подтверждение: ${productionConfirmation(project.id, environment)}`}>
                        <input name="confirmation" className="field font-mono" />
                      </Field>
                    )}
                  </ActionForm>
                  {agent.override && (
                    <ActionForm action={deleteModelAgentOverrideAction} submitLabel="Удалить override" variant="danger" className="mt-2 border-t border-line-soft pt-2">
                      <input type="hidden" name="agentId" value={agent.agentId} />
                      <input type="hidden" name="environment" value={environment} />
                      <input type="hidden" name="expectedVersion" value={agent.override.version} />
                      <input type="hidden" name="reason" value="Override удалён из UI." />
                      {environment === "PRODUCTION" && <input name="confirmation" className="field font-mono" placeholder={productionConfirmation(project.id, environment)} />}
                    </ActionForm>
                  )}
                </details>
              </div>
            ))}
            {missingAgentRows.map((override) => (
              <div key={override.agentId} className="rounded-lg border border-rose/30 bg-rose/[0.04] p-3 text-[11px]">
                <span className="font-mono text-paper">{override.agentId}</span>{" "}
                <Badge status="MISSING">MISSING</Badge>{" "}
                <span className="text-fog">Файл агента удалён. История сохранена, новые вызовы отключены.</span>
                <ActionForm action={deleteModelAgentOverrideAction} submitLabel="Удалить override" variant="danger" className="mt-2">
                  <input type="hidden" name="agentId" value={override.agentId} />
                  <input type="hidden" name="environment" value={environment} />
                  <input type="hidden" name="expectedVersion" value={override.version} />
                  {environment === "PRODUCTION" && <input name="confirmation" className="field font-mono" placeholder={productionConfirmation(project.id, environment)} />}
                </ActionForm>
              </div>
            ))}
          </div>
        </Section>
      )}

      {tab === "models" && (
        <div className="space-y-4">
          <Section title="Model configurations" description="API keys не хранятся в БД. Показываются только имя переменной, наличие секрета и последняя проверка.">
            <div className="overflow-auto">
              <table className="w-full min-w-[1000px] text-left text-[10px] text-fog-2">
                <thead className="text-fog/60">
                  <tr>
                    <th className="p-1">Модель</th><th>Provider</th><th>MODEL_ID</th><th>Secret</th><th>Actual (last)</th><th>Capabilities</th><th>Status</th><th>Latency</th><th>Last check</th>
                  </tr>
                </thead>
                <tbody>
                  {models.map((model) => (
                    <tr key={model.id} className="border-t border-line-soft">
                      <td className="p-1"><div className="text-paper">{model.name}</div><div className="font-mono text-[9px] text-fog/60">{model.slot}</div></td>
                      <td>{model.provider}</td>
                      <td className="font-mono">{model.modelId ?? "—"}</td>
                      <td>{model.apiKeyEnv ? `${model.apiKeyEnv}: ${process.env[model.apiKeyEnv] ? "set" : "missing"}` : "—"}</td>
                      <td className="font-mono">{model.lastActualResponseModel ?? "—"}</td>
                      <td className="space-x-1">
                        <span className={model.supportsReasoning ? "text-lime" : "text-fog/50"}>{model.supportsReasoning ? "reasoning" : "reasoning UNSUPPORTED"}</span>
                        <span className={model.supportsTemperature === false ? "text-fog/50" : "text-lime"}>{model.supportsTemperature === false ? "temperature UNSUPPORTED" : "temperature"}</span>
                        <span className={model.supportsStructuredOutput === false ? "text-fog/50" : "text-lime"}>{model.supportsStructuredOutput === false ? "structured UNSUPPORTED" : "structured"}</span>
                      </td>
                      <td><Badge status={model.enabled ? "CONFIGURED" : "NOT_CONFIGURED"}>{model.enabled ? "enabled" : "disabled"}</Badge></td>
                      <td>{model.lastLatencyMs ? `${model.lastLatencyMs} ms` : "—"}</td>
                      <td>{formatDateTime(model.lastDiagnosticAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section title="Действия с моделями" description="Создать, изменить, проверить, клонировать или удалить неиспользуемую конфигурацию.">
            <div className="space-y-2">
              {models.map((model) => (
                <details key={model.id} className="rounded-lg border border-line bg-panel/40 p-3">
                  <summary className="cursor-pointer text-[11px] text-paper">
                    {model.name} <span className="font-mono text-[9px] text-fog/60">{model.slot}</span>
                  </summary>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <ActionButton action={runModelDiagnosticsAction} fields={{ environment, modelConfigurationId: model.id }} label="Проверить" />
                  </div>
                  <ActionForm action={updateModelConfigurationAction} submitLabel="Сохранить модель" className="mt-3 border-t border-line-soft pt-2">
                    <input type="hidden" name="modelConfigurationId" value={model.id} />
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      <Field label="Name"><input name="name" className="field" defaultValue={model.name} /></Field>
                      <Field label="Slot"><input name="slot" className="field font-mono" defaultValue={model.slot} /></Field>
                      <Field label="Provider"><input name="provider" className="field" defaultValue={model.provider} /></Field>
                      <Field label="Model ID"><input name="modelId" className="field font-mono" defaultValue={model.modelId ?? ""} /></Field>
                      <Field label="Base URL"><input name="baseUrl" className="field font-mono" defaultValue={model.baseUrl ?? ""} /></Field>
                      <Field label="API key env (только имя)"><input name="apiKeyEnv" className="field font-mono" defaultValue={model.apiKeyEnv ?? ""} /></Field>
                      <Field label="Temperature"><input name="temperature" type="number" step="0.1" min="0" max="2" className="field" defaultValue={model.temperature} /></Field>
                      <Field label="Notes"><input name="notes" className="field" defaultValue={model.notes ?? ""} /></Field>
                      <Field label="Причина"><input name="reason" className="field" placeholder="Почему меняем" /></Field>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      <BoolField label="Enabled" name="enabled" value={model.enabled} />
                      <BoolField label="supportsReasoning" name="supportsReasoning" value={Boolean(model.supportsReasoning)} />
                      <BoolField label="supportsTemperature" name="supportsTemperature" value={model.supportsTemperature !== false} />
                      <BoolField label="supportsStructuredOutput" name="supportsStructuredOutput" value={model.supportsStructuredOutput !== false} />
                    </div>
                  </ActionForm>
                  <ActionForm action={cloneModelConfigurationAction} submitLabel="Клонировать" className="mt-2 border-t border-line-soft pt-2">
                    <input type="hidden" name="modelConfigurationId" value={model.id} />
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Field label="Новое имя"><input name="name" className="field" defaultValue={`${model.name} copy`} /></Field>
                      <Field label="Новый slot"><input name="slot" className="field font-mono" defaultValue={`${model.slot}-copy`} /></Field>
                    </div>
                  </ActionForm>
                  <ActionForm action={deleteModelConfigurationAction} submitLabel="Удалить" variant="danger" className="mt-2 border-t border-line-soft pt-2">
                    <input type="hidden" name="modelConfigurationId" value={model.id} />
                    <p className="text-[10px] text-rose">Удаление разрешено только если модель нигде не используется. История сохраняется.</p>
                  </ActionForm>
                </details>
              ))}
            </div>

            <details className="mt-4 border-t border-line-soft pt-3">
              <summary className="cursor-pointer text-[11px] text-lime">Создать ModelConfiguration</summary>
              <ActionForm action={createModelConfigurationAction} submitLabel="Создать" className="mt-2">
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  <Field label="Name"><input name="name" className="field" required /></Field>
                  <Field label="Slot"><input name="slot" className="field font-mono" placeholder="writer-new-model" required /></Field>
                  <Field label="Provider"><input name="provider" className="field" defaultValue="openai-compatible" /></Field>
                  <Field label="Model ID"><input name="modelId" className="field font-mono" /></Field>
                  <Field label="Base URL"><input name="baseUrl" className="field font-mono" /></Field>
                  <Field label="API key env"><input name="apiKeyEnv" className="field font-mono" placeholder="PROVIDER_API_KEY" /></Field>
                  <Field label="Temperature"><input name="temperature" type="number" step="0.1" min="0" max="2" className="field" defaultValue="0.7" /></Field>
                  <Field label="Notes"><input name="notes" className="field" /></Field>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <BoolField label="Enabled" name="enabled" value={false} />
                  <BoolField label="supportsReasoning" name="supportsReasoning" value={false} />
                  <BoolField label="supportsTemperature" name="supportsTemperature" value={true} />
                  <BoolField label="supportsStructuredOutput" name="supportsStructuredOutput" value={true} />
                </div>
              </ActionForm>
            </details>
          </Section>
        </div>
      )}

      {tab === "diagnostics" && (
        <Section
          title="Диагностика назначенных моделей"
          description="Минимальный реальный запрос. PASS/WARN/FAIL/UNKNOWN. Диагностика не меняет routing."
          action={<ActionButton action={runModelDiagnosticsAction} fields={{ environment }} label="Проверить все назначенные модели" variant="primary" />}
        >
          <div className="overflow-auto">
            <table className="w-full min-w-[1100px] text-left text-[10px] text-fog-2">
              <thead className="text-fog/60">
                <tr><th className="p-1">Когда</th><th>Модель</th><th>Status</th><th>HTTP</th><th>Configured</th><th>Actual</th><th>Fallback</th><th>Structured</th><th>RU</th><th>Tokens</th><th>Latency</th><th>Error</th></tr>
              </thead>
              <tbody>
                {diagnostics.map((row) => {
                  const tokens = (() => {
                    try { return JSON.parse(row.tokenUsageJson ?? "{}") as Record<string, number>; } catch { return {}; }
                  })();
                  return (
                    <tr key={row.id} className="border-t border-line-soft">
                      <td className="p-1">{formatDateTime(row.createdAt)}</td>
                      <td>{modelById.get(row.modelConfigurationId ?? "")?.name ?? row.modelConfigurationId ?? "—"}</td>
                      <td><Badge status={row.status}>{row.status}</Badge></td>
                      <td>{row.httpStatus ?? "—"}</td>
                      <td className="font-mono">{row.configuredModelId ?? "—"}</td>
                      <td className="font-mono">{row.actualResponseModel ?? "—"}</td>
                      <td className={row.fallbackDetected ? "text-rose" : ""}>{String(row.fallbackDetected)}</td>
                      <td>{String(row.structuredOutput)}</td>
                      <td>{String(row.languageRu)}</td>
                      <td>{tokens.total ?? "—"}</td>
                      <td>{row.latencyMs ?? "—"} ms</td>
                      <td className="max-w-[220px] truncate text-rose" title={row.error ?? ""}>{row.error ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[10px] text-fog/70">
            CODING_MODEL не вызывается из веб-приложения: для него показывается MANUAL_SELECTION_REQUIRED.
          </p>
        </Section>
      )}

      {tab === "preview" && (
        <div className="space-y-4">
          <Section title="Предпросмотр выбора модели" description="Симуляция без вызова модели. Модель вызывается только кнопкой «Выполнить тестовый вызов».">
            <form method="GET" action="/settings/models" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
              <input type="hidden" name="tab" value="preview" />
              <Field label="Environment"><select name="environment" className="field" defaultValue={environment}>{["TEST", "STAGING", "PRODUCTION"].map((env) => <option key={env}>{env}</option>)}</select></Field>
              <Field label="Agent"><select name="agentId" className="field" defaultValue={previewAgent ?? ""}><option value="">—</option>{agents.map((agent) => <option key={agent.agentId}>{agent.agentId}</option>)}</select></Field>
              <Field label="Task type"><select name="taskType" className="field" defaultValue={previewTask ?? ""}><option value="">—</option>{[...new Set(Object.values(TASK_TYPES_BY_ROLE).flat())].map((task) => <option key={task} value={task}>{TASK_TYPE_LABELS[task] ?? task}</option>)}</select></Field>
              <Field label="Mode"><select name="mode" className="field" defaultValue={previewMode}>{["FAST", "BALANCED", "QUALITY"].map((mode) => <option key={mode}>{mode}</option>)}</select></Field>
              <div className="flex items-end gap-2">
                <label className="flex items-center gap-2 text-[10px] text-fog-2"><input type="checkbox" name="markPrimaryUnavailable" value="true" defaultChecked={previewUnavailable} /> primary unavailable</label>
                <button type="submit" className="btn">Рассчитать</button>
              </div>
            </form>
          </Section>

          {previewRouting ? (
            <Section title="Результат маршрута" description="Preview не выполнял model call.">
              <div className="grid gap-2 text-[10px] sm:grid-cols-2 lg:grid-cols-4">
                {[
                  ["Agent override", previewRouting.source === "AGENT_OVERRIDE" ? "yes" : "no"],
                  ["Role", previewRouting.role ?? "—"],
                  ["Source", previewRouting.source],
                  ["Effective model", previewRouting.effectiveModelName ?? "—"],
                  ["Primary", previewRouting.primaryModelName ?? "—"],
                  ["Reviewer", previewRouting.reviewerModelName ?? "—"],
                  ["Role status", previewRouting.roleStatus],
                  ["Waiting for", previewRouting.waitingFor ?? "—"],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-lg border border-line bg-panel/40 p-2.5">
                    <div className="text-[9px] uppercase tracking-wider text-fog/60">{String(label)}</div>
                    <div className="mt-0.5 text-paper">{String(value)}</div>
                  </div>
                ))}
              </div>
              <div className="mt-3 grid gap-2 text-[10px] sm:grid-cols-2">
                <div className="rounded-lg border border-line bg-ink/30 p-2.5">
                  <div className="text-[9px] uppercase tracking-wider text-fog/60">Fallback chain</div>
                  <ol className="mt-1 list-inside list-decimal space-y-0.5">
                    {previewRouting.fallbackChain.map((item) => (
                      <li key={`${item.step}-${item.modelConfigurationId}`} className={item.enabled ? "text-paper" : "text-rose"}>
                        {item.step}: {item.modelName} {item.enabled ? "" : "(unavailable)"}
                      </li>
                    ))}
                  </ol>
                </div>
                <div className="rounded-lg border border-line bg-ink/30 p-2.5">
                  <div className="text-[9px] uppercase tracking-wider text-fog/60">Причины и лимиты</div>
                  <ul className="mt-1 list-inside list-disc space-y-0.5 text-fog-2">
                    {previewRouting.reason.map((line) => <li key={line}>{line}</li>)}
                  </ul>
                  <div className="mt-1 text-fog/70">
                    timeout {previewRouting.limits.timeoutSeconds}s · retries {previewRouting.limits.maxRetries} · concurrency {previewRouting.limits.concurrency}
                  </div>
                </div>
              </div>
              {previewRouting.unsupportedParameters.length > 0 && (
                <div className="mt-2 rounded-lg border border-amber/25 bg-amber/10 p-2.5 text-[10px] text-amber">
                  UNSUPPORTED, не отправляется: {previewRouting.unsupportedParameters.join(", ")}
                </div>
              )}
              {previewRouting.reviewerProblem && (
                <div className="mt-2 rounded-lg border border-rose/25 bg-rose/10 p-2.5 text-[10px] text-rose">
                  {previewRouting.reviewerProblem} → waitingFor={previewRouting.waitingFor}
                </div>
              )}
              {previewRouting.manualInstruction && (
                <div className="mt-2 rounded-lg border border-cyan/25 bg-cyan/10 p-2.5 text-[10px] text-cyan">
                  {previewRouting.manualInstruction}
                </div>
              )}
              <ActionForm action={executeRoutingPreviewAction} submitLabel="Выполнить тестовый вызов" variant="primary" className="mt-3 border-t border-line-soft pt-3">
                <input type="hidden" name="environment" value={environment} />
                <input type="hidden" name="agentId" value={previewAgent ?? ""} />
                <input type="hidden" name="taskType" value={previewTask ?? ""} />
                <input type="hidden" name="mode" value={previewMode} />
                <input type="hidden" name="markPrimaryUnavailable" value={String(previewUnavailable)} />
                <p className="text-[10px] text-fog/70">Будет выполнен ровно один минимальный model call. Routing не изменится.</p>
              </ActionForm>
            </Section>
          ) : (
            <Empty>Выберите environment, агента или taskType и нажмите «Рассчитать». Модель не вызывается.</Empty>
          )}
        </div>
      )}

      {tab === "usage" && (
        <Section title="Использование" description={`ModelUsageEvent за ${usage.days} дней. Стоимость показывается только если provider её вернул.`}>
          <div className="overflow-auto">
            <table className="w-full min-w-[900px] text-left text-[10px] text-fog-2">
              <thead className="text-fog/60">
                <tr><th className="p-1">Роль</th><th>Calls</th><th>Errors</th><th>Input tokens</th><th>Output tokens</th><th>Cost USD</th><th>Avg latency</th><th>Fallback</th><th>Mismatch</th><th>Last</th></tr>
              </thead>
              <tbody>
                {usage.roles.map((row) => (
                  <tr key={row.role} className="border-t border-line-soft">
                    <td className="p-1">{row.role}</td>
                    <td>{row.calls}</td>
                    <td className={row.errors ? "text-rose" : ""}>{row.errors}</td>
                    <td>{formatNumber(row.inputTokens)}</td>
                    <td>{formatNumber(row.outputTokens)}</td>
                    <td>{row.costUsd ? `$${row.costUsd}` : "—"}</td>
                    <td>{row.averageLatencyMs ?? "—"} ms</td>
                    <td>{row.fallbackCount}</td>
                    <td className={row.mismatchCount ? "text-rose" : ""}>{row.mismatchCount}</td>
                    <td>{row.lastAt ? formatDateTime(row.lastAt) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {usage.roles.length === 0 && <Empty>Вызовов пока нет. Диагностика и Preview execute добавляют сюда события.</Empty>}
        </Section>
      )}

      {tab === "history" && (
        <Section title="История изменений" description="before/after, environment, пользователь и rollback. Rollback создаёт новую версию и не меняет завершённые Job.">
          <div className="space-y-2">
            {history.map((row) => {
              const target = row.entityType === "ModelRoleConfiguration" ? row.role : row.agentId;
              return (
                <div key={row.id} className="rounded-lg border border-line bg-panel/40 p-3 text-[10px] text-fog-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-paper">{formatDateTime(row.createdAt)}</span>
                    <Badge status={row.action === "ROLLBACK" ? "WARN" : row.action === "DELETE" ? "FAIL" : "PASS"}>{row.action}</Badge>
                    <span className="chip !text-[9px]">{row.environment}</span>
                    <span className="font-mono">{row.entityType}</span>
                    <span>{target ?? row.entityId}</span>
                    <span className="text-fog/60">by {row.createdBy}</span>
                    <span className="text-fog/60">v{row.entityVersion ?? "—"}</span>
                  </div>
                  <div className="mt-1 text-fog">before: {historySummary(row.beforeJson, "before")}</div>
                  <div className="text-fog">after: {historySummary(row.afterJson, "after")}</div>
                  {row.reason && <div className="mt-1 text-fog/70">reason: {row.reason}</div>}
                  {row.entityType === "ModelRoleConfiguration" && row.beforeJson && (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-lime">Rollback этой версии</summary>
                      <ActionForm action={rollbackModelRoutingAction} submitLabel="Rollback" variant="danger" className="mt-2">
                        <input type="hidden" name="historyId" value={row.id} />
                        <input type="hidden" name="environment" value={environment} />
                        <Field label="Причина"><input name="reason" className="field" defaultValue={`Rollback к ${row.id}`} /></Field>
                        {environment === "PRODUCTION" && <Field label={`Подтверждение: ${productionConfirmation(project.id, environment)}`}><input name="confirmation" className="field font-mono" /></Field>}
                      </ActionForm>
                    </details>
                  )}
                </div>
              );
            })}
          </div>
          {history.length === 0 && <Empty>История пуста.</Empty>}
        </Section>
      )}

      {tab === "roles" && environment === "PRODUCTION" && (
        <div className="mt-4 rounded-xl border border-rose/30 bg-rose/[0.06] p-3 text-[10px] text-rose">
          PRODUCTION: изменение primary, fallback, reviewer, fallback permissions, cost limits и requireDifferentReviewer требует точной фразы {productionConfirmation(project.id, environment)}. Значение не подставляется автоматически.
        </div>
      )}

      {tab === "history" && historyById.size === 0 && (
        <div className="mt-2 text-[10px] text-fog/60">История хранится в ModelRoutingHistory и AuditLog.</div>
      )}
    </div>
  );
}
