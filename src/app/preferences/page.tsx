import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime } from "@/lib/format";
import { PageHeader, Section, StatCard, EmptyState } from "@/components/ui";
import { ActionButton, ActionForm } from "@/components/action-form";
import {
  getPreferenceOverview,
  listPreferenceEvents,
} from "@/lib/preference-service";
import {
  approvalConfirmation,
  listPreferenceArtifacts,
  listPreferenceEffectivenessTests,
  listPreferenceHypotheses,
  listPreferenceProfiles,
} from "@/lib/preference-analysis";
import {
  buildPreferenceContext,
} from "@/lib/preference-context";
import {
  PREFERENCE_EVENT_LABELS,
  PREFERENCE_EXAMPLE_LABELS,
  PREFERENCE_REASON_LABELS,
  type PreferenceReason,
} from "@/lib/preference-types";
import { normalizeModelEnvironment } from "@/lib/model-routing-service";
import {
  analyzePreferencesAction,
  approvePreferenceProfileAction,
  createEffectivenessTestAction,
  detectPreferenceDriftAction,
  rejectPreferenceProfileAction,
  rollbackPreferenceProfileAction,
  updatePreferenceEventAction,
  updatePreferenceHypothesisAction,
} from "@/actions/preferences";

export const dynamic = "force-dynamic";
export const metadata = { title: "Предпочтения" };

const TABS = [
  ["events", "События"],
  ["artifacts", "Выбранные материалы"],
  ["published", "Опубликованные"],
  ["hypotheses", "Гипотезы"],
  ["profiles", "Профили"],
  ["examples", "Примеры"],
  ["influence", "Влияние на агентов"],
  ["history", "История"],
  ["effectiveness", "Эффективность"],
] as const;

type Tab = (typeof TABS)[number][0];

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function badgeClass(status: string) {
  if (["APPROVED_TEST", "APPROVED_STAGING", "APPROVED_PRODUCTION", "CONSISTENT", "PASS"].includes(status)) {
    return "border-lime/30 bg-lime/10 text-lime";
  }
  if (["PROPOSED", "EMERGING", "OBSERVED_ONCE", "NEEDS_REVIEW", "PENDING_REVIEW"].includes(status)) {
    return "border-amber/30 bg-amber/10 text-amber";
  }
  if (["CONFLICTING", "DRIFT_DETECTED", "REJECTED", "DEPRECATED", "FAIL"].includes(status)) {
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

function jsonPreview(raw: string | null, max = 240) {
  if (!raw) return "—";
  return raw.length > max ? `${raw.slice(0, max)}…` : raw;
}

export default async function PreferencesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const tab = (first(query.tab) ?? "events") as Tab;
  const project = await getDefaultProject();
  const environment = normalizeModelEnvironment(first(query.environment) ?? project.environment);
  const [overview, events, artifacts, hypotheses, profiles, effectiveness, preferenceRole] =
    await Promise.all([
      getPreferenceOverview(project.id, environment),
      listPreferenceEvents({ projectId: project.id, environment, includeExcluded: true, limit: 150 }),
      listPreferenceArtifacts({ projectId: project.id, environment, limit: 150 }),
      listPreferenceHypotheses({ projectId: project.id, environment, limit: 150 }),
      listPreferenceProfiles({ projectId: project.id, environment, limit: 50 }),
      listPreferenceEffectivenessTests({ projectId: project.id, environment, limit: 50 }),
      prisma.modelRoleConfiguration.findUnique({
        where: {
          projectId_environment_role: {
            projectId: project.id,
            environment,
            role: "PREFERENCE_MODEL",
          },
        },
      }),
    ]);
  const history = await prisma.auditLog.findMany({
    where: { projectId: project.id, action: { startsWith: "preference." } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const pendingApproval = await prisma.job.findFirst({
    where: {
      projectId: project.id,
      type: "preference-learning-analysis",
      waitingFor: "PREFERENCE_PROFILE_APPROVAL",
      status: { in: ["queued", "waiting-user", "running"] },
    },
    orderBy: { createdAt: "desc" },
  });
  const previewAgent = first(query.agentId);
  const previewTask = first(query.taskType);
  const context =
    tab === "influence" && (previewAgent || previewTask)
      ? await buildPreferenceContext({
          projectId: project.id,
          environment,
          agentId: previewAgent,
          taskType: previewTask,
        })
      : null;
  const preferenceModel = preferenceRole?.primaryModelConfigurationId
    ? await prisma.modelConfiguration.findUnique({
        where: { id: preferenceRole.primaryModelConfigurationId },
      })
    : null;
  const currentProfile = overview.currentProfile;
  const approvedActions = profiles.filter((profile) =>
    ["APPROVED_TEST", "APPROVED_STAGING", "APPROVED_PRODUCTION"].includes(profile.status),
  );
  const tabHref = (nextTab: Tab, extra?: Record<string, string>) => {
    const params = new URLSearchParams({ tab: nextTab, environment });
    for (const [key, value] of Object.entries(extra ?? {})) params.set(key, value);
    return `/preferences?${params.toString()}`;
  };

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Preference Learning"
        title="Предпочтения"
        description="Контур обучения на человеческом выборе. Это не fine-tuning: фиксируются preference events, гипотезы, версии PreferenceProfile и ограниченный context для агентов."
        actions={
          <>
            <Link href="/settings/models" className="btn !px-2 !py-1 !text-[11px]">PREFERENCE_MODEL</Link>
            <Link href="/inbox" className="btn !px-2 !py-1 !text-[11px]">Operator Inbox</Link>
          </>
        }
      />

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
        <span className="text-[10px] text-fog/70">Профили TEST/STAGING/PRODUCTION раздельны. PRODUCTION не создаётся автоматически.</span>
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Явные выборы" value={overview.explicitEvents} hint={`всего events: ${overview.totalEvents}`} />
        <StatCard label="Сравнительные" value={overview.comparativeEvents} accent="cyan" hint={`отклонено вариантов: ${overview.rejectedCandidates}`} />
        <StatCard label="Опубликовано" value={overview.publishedSnapshots} accent="violet" hint="публикация ≠ положительный пример" />
        <StatCard
          label="Активные гипотезы"
          value={overview.activeHypotheses.length}
          accent={overview.conflictingHypotheses.length ? "rose" : "lime"}
          hint={`конфликтующих: ${overview.conflictingHypotheses.length}`}
        />
      </div>

      <div className="mb-5 grid gap-3 lg:grid-cols-3">
        <div className="panel p-4 lg:col-span-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge status={currentProfile?.status ?? "NOT_CONFIGURED"}>
              {currentProfile ? `v${currentProfile.version} · ${currentProfile.status}` : "NO APPROVED PROFILE"}
            </Badge>
            {overview.insufficientData && <Badge status="INSUFFICIENT_DATA">INSUFFICIENT_DATA</Badge>}
            {currentProfile && <Badge status={currentProfile.driftStatus}>{currentProfile.driftStatus}</Badge>}
            {pendingApproval && <Badge status="PENDING_REVIEW">waiting: PREFERENCE_PROFILE_APPROVAL</Badge>}
            <span className="text-[10px] text-fog">
              последний анализ: {overview.lastAnalysis ? formatDateTime(overview.lastAnalysis.startedAt) : "—"}
            </span>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-fog-2">
            {currentProfile
              ? `${currentProfile.scope}${currentProfile.taskType ? ` · ${currentProfile.taskType}` : ""}. Профиль используется только после утверждения.`
              : "Утверждённого профиля нет. Агенты не получают preference context."}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <ActionButton action={analyzePreferencesAction} fields={{ environment }} label="Запустить анализ" variant="primary" />
            <ActionButton action={detectPreferenceDriftAction} fields={{ environment }} label="Проверить drift" />
            <Link href={tabHref("profiles")} className="btn !px-2.5 !py-1.5 !text-[11px]">Профили</Link>
            <Link href={tabHref("hypotheses")} className="btn !px-2.5 !py-1.5 !text-[11px]">Гипотезы</Link>
          </div>
        </div>
        <div className="panel p-4">
          <div className="font-mono text-[9px] uppercase tracking-wider text-fog/60">PREFERENCE_MODEL</div>
          <div className="mt-1 text-[12px] text-paper">{preferenceModel?.name ?? "NOT_CONFIGURED"}</div>
          <div className="mt-1 font-mono text-[9px] text-fog/60">{preferenceModel?.modelId ?? "модель не назначена"}</div>
          <div className="mt-2 text-[10px] text-fog-2">
            humanApprovalRequired: {String(preferenceRole?.humanApprovalRequired ?? true)}
          </div>
          {!preferenceRole && (
            <div className="mt-1 text-[10px] text-amber">Служебная роль не настроена; анализ работает детерминированно.</div>
          )}
        </div>
      </div>

      <div className="mb-5 flex flex-wrap gap-1.5 border-b border-line-soft pb-2">
        {TABS.map(([id, label]) => (
          <Link
            key={id}
            href={tabHref(id)}
            className={`rounded-lg px-2.5 py-1.5 text-[11px] ${tab === id ? "bg-lime/15 text-lime" : "text-fog hover:bg-white/5"}`}
          >
            {label}
          </Link>
        ))}
      </div>

      {tab === "events" && (
        <Section
          title="События человеческого выбора"
          description="Сравнительный выбор важнее одиночного. Исключённое событие не участвует в анализе."
          action={<Badge status="ACTIVE">{events.length} events</Badge>}
        >
          <div className="space-y-2">
            {events.map(({ event, snapshot }) => {
              const metadata = parseJson<Record<string, unknown>>(event.metadata, {});
              const rejected = parseJson<string[]>(event.rejectedCandidateIds, []);
              return (
                <div key={event.id} className="rounded-lg border border-line bg-panel/40 p-3 text-[10px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge status={event.learningExcluded ? "REJECTED" : event.source === "EXPLICIT_USER" ? "CONSISTENT" : "PROPOSED"}>
                      {PREFERENCE_EVENT_LABELS[event.eventType as keyof typeof PREFERENCE_EVENT_LABELS] ?? event.eventType}
                    </Badge>
                    <span className="chip !text-[9px]">{event.source}</span>
                    <span className="chip !text-[9px]">{event.taskType ?? "—"}</span>
                    <span className="text-fog/60">{formatDateTime(event.timestamp)}</span>
                    <span className="text-fog/60">actor: {event.actorId}</span>
                    {event.learningExcluded && <Badge status="REJECTED">EXCLUDED</Badge>}
                    {event.temporary && <Badge status="WARN">TEMPORARY</Badge>}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-2 text-fog-2">
                    <span>entity: {event.entityType} / {event.entityId ?? "—"}</span>
                    {event.selectedCandidateId && <span>selected: <span className="font-mono">{event.selectedCandidateId}</span></span>}
                    {rejected.length > 0 && <span>rejected: <span className="font-mono">{rejected.join(", ")}</span></span>}
                    {event.modelConfigurationId && <span>model: <span className="font-mono">{event.modelConfigurationId}</span></span>}
                    {event.agentId && <span>agent: {event.agentId}</span>}
                    {event.modelRole && <span>role: {event.modelRole}</span>}
                  </div>
                  <div className="mt-1 text-fog">
                    reason: {event.reason ? PREFERENCE_REASON_LABELS[event.reason as PreferenceReason] ?? event.reason : "—"}
                    {event.weight !== 1 && ` · weight ${event.weight}`}
                  </div>
                  {metadata.title != null && <div className="mt-1 text-fog">title: {String(metadata.title)}</div>}
                  {snapshot && (
                    <div className="mt-1 text-fog">
                      snapshot: {snapshot.title ?? snapshot.articleId ?? "—"} · {snapshot.exampleStatus}
                      {snapshot.articleId && <Link href={`/articles/${snapshot.articleId}`} className="ml-2 text-lime">открыть статью</Link>}
                    </div>
                  )}
                  {snapshot && (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-lime">Ключевые отличия</summary>
                      <pre className="mt-1 max-h-40 overflow-auto rounded bg-ink/60 p-2 font-mono text-[9px] text-fog-2">
                        {jsonPreview(snapshot.structuredFeatures, 1_500)}
                      </pre>
                    </details>
                  )}
                  <details className="mt-2 border-t border-line-soft pt-2">
                    <summary className="cursor-pointer text-lime">Исправить / исключить / изменить вес</summary>
                    <ActionForm action={updatePreferenceEventAction} submitLabel="Сохранить событие" className="mt-2">
                      <input type="hidden" name="eventId" value={event.id} />
                      <input type="hidden" name="environment" value={environment} />
                      <input type="hidden" name="expectedVersion" value={event.version} />
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                        <label className="block text-[10px] text-fog">Причина
                          <select name="reason" className="field mt-1" defaultValue={event.reason ?? ""}>
                            <option value="">—</option>
                            {Object.entries(PREFERENCE_REASON_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                          </select>
                        </label>
                        <label className="block text-[10px] text-fog">Вес
                          <input name="weight" type="number" min="0" max="5" step="0.1" className="field mt-1" defaultValue={event.weight} />
                        </label>
                        <label className="block text-[10px] text-fog">Пример
                          <select name="exampleStatus" className="field mt-1" defaultValue={snapshot?.exampleStatus ?? "PENDING_REVIEW"}>
                            {Object.entries(PREFERENCE_EXAMPLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                          </select>
                        </label>
                        <label className="block text-[10px] text-fog">Комментарий редактора
                          <input name="editorComment" className="field mt-1" defaultValue={snapshot?.editorComment ?? ""} />
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-3">
                        <label className="flex items-center gap-1 text-[10px] text-fog-2"><input type="checkbox" name="learningExcluded" defaultChecked={event.learningExcluded} /> исключить из обучения</label>
                        <label className="flex items-center gap-1 text-[10px] text-fog-2"><input type="checkbox" name="temporary" defaultChecked={event.temporary} /> временный выбор</label>
                      </div>
                    </ActionForm>
                  </details>
                </div>
              );
            })}
            {events.length === 0 && <EmptyState title="Событий пока нет" description="Выбор темы, статьи или публикация создадут HumanPreferenceEvent." />}
          </div>
        </Section>
      )}

      {tab === "artifacts" && (
        <Section title="Выбранные материалы" description="Immutable snapshot: ссылка на ArticleVersion и hash, без копирования полного текста.">
          <ArtifactTable artifacts={artifacts} environment={environment} />
        </Section>
      )}

      {tab === "published" && (
        <Section title="Опубликованные материалы" description="ARTICLE_PUBLISHED создаётся при публикации, но пример остаётся PENDING_REVIEW до отдельного решения.">
          <ArtifactTable artifacts={artifacts.filter((artifact) => artifact.publishedAt)} environment={environment} />
        </Section>
      )}

      {tab === "hypotheses" && (
        <Section
          title="Preference hypotheses"
          description="Пороги статусов берутся из настроек. Одно событие не даёт CONSISTENT."
          action={<ActionButton action={analyzePreferencesAction} fields={{ environment }} label="Пересчитать" />}
        >
          <div className="space-y-2">
            {hypotheses.map((hypothesis) => (
              <div key={hypothesis.id} className="rounded-lg border border-line bg-panel/40 p-3 text-[10px]">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge status={hypothesis.status}>{hypothesis.status}</Badge>
                  <span className="chip !text-[9px]">{hypothesis.scope}</span>
                  {hypothesis.taskType && <span className="chip !text-[9px]">{hypothesis.taskType}</span>}
                  <span className="text-fog/60">confidence {hypothesis.confidence.toFixed(2)}</span>
                  <span className="text-fog/60">support {hypothesis.supportCount} · contradictions {hypothesis.contradictionCount}</span>
                  <span className="text-fog/60">v{hypothesis.version}</span>
                </div>
                <div className="mt-1 text-paper">{hypothesis.hypothesis}</div>
                <div className="mt-1 text-fog">
                  feature: <span className="font-mono">{hypothesis.feature}</span> · preferred: <span className="font-mono">{hypothesis.preferredValue ?? "—"}</span>
                  {hypothesis.avoidedValue && <> · avoided: <span className="font-mono">{hypothesis.avoidedValue}</span></>}
                </div>
                <div className="mt-1 text-fog/60">evidence: {parseJson<string[]>(hypothesis.evidenceEventIds, []).length} events · expires {hypothesis.expiresAt ? formatDateTime(hypothesis.expiresAt) : "—"}</div>
                <details className="mt-2">
                  <summary className="cursor-pointer text-lime">Review статуса</summary>
                  <ActionForm action={updatePreferenceHypothesisAction} submitLabel="Сохранить гипотезу" className="mt-2">
                    <input type="hidden" name="hypothesisId" value={hypothesis.id} />
                    <input type="hidden" name="environment" value={environment} />
                    <input type="hidden" name="expectedVersion" value={hypothesis.version} />
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="block text-[10px] text-fog">Status
                        <select name="status" className="field mt-1" defaultValue={hypothesis.status}>
                          {["OBSERVED_ONCE", "EMERGING", "CONSISTENT", "CONFLICTING", "DEPRECATED"].map((status) => <option key={status}>{status}</option>)}
                        </select>
                      </label>
                      <label className="block text-[10px] text-fog">Note / reason
                        <input name="note" className="field mt-1" placeholder="Почему статус изменён" />
                      </label>
                    </div>
                  </ActionForm>
                </details>
              </div>
            ))}
            {hypotheses.length === 0 && <EmptyState title="Гипотез пока нет" description="Запустите анализ после накопления событий." />}
          </div>
        </Section>
      )}

      {tab === "profiles" && (
        <Section title="Preference profiles" description="Профиль не становится APPROVED_PRODUCTION автоматически. PRODUCTION требует точную фразу.">
          <div className="space-y-3">
            {profiles.map((profile) => {
              const rules = parseJson<Array<{ rule?: string; feature?: string; preferredValue?: string }>>(profile.profile, []);
              return (
                <div key={profile.id} className="rounded-lg border border-line bg-panel/40 p-3 text-[10px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge status={profile.status}>{`v${profile.version} · ${profile.status}`}</Badge>
                    <span className="chip !text-[9px]">{profile.scope}</span>
                    {profile.taskType && <span className="chip !text-[9px]">{profile.taskType}</span>}
                    <Badge status={profile.driftStatus}>{profile.driftStatus}</Badge>
                    <span className="text-fog/60">{formatDateTime(profile.createdAt)}</span>
                    {profile.approvedAt && <span className="text-lime">approved {formatDateTime(profile.approvedAt)}</span>}
                  </div>
                  <div className="mt-2 space-y-1">
                    {rules.slice(0, 8).map((rule, index) => (
                      <div key={`${profile.id}-${index}`} className="text-fog-2">• {rule.rule ?? `${rule.feature}: ${rule.preferredValue}`}</div>
                    ))}
                  </div>
                  <div className="mt-1 text-fog/60">
                    examples {parseJson<unknown[]>(profile.examples, []).length} · counterexamples {parseJson<unknown[]>(profile.counterExamples, []).length}
                    {profile.evidenceSummary ? ` · ${jsonPreview(profile.evidenceSummary, 200)}` : ""}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Link href={tabHref("influence", { taskType: profile.taskType ?? "TOPIC_DISCOVERY", agentId: "content-strategist" })} className="btn !px-2 !py-1 !text-[10px]">Context preview</Link>
                    <Link href={tabHref("effectiveness")} className="btn !px-2 !py-1 !text-[10px]">Effectiveness</Link>
                  </div>
                  {["PROPOSED", "DRAFT"].includes(profile.status) && (
                    <div className="mt-2 grid gap-2 lg:grid-cols-2">
                      <ActionForm action={approvePreferenceProfileAction} submitLabel={`Утвердить ${environment}`} variant="primary">
                        <input type="hidden" name="profileId" value={profile.id} />
                        <input type="hidden" name="environment" value={environment} />
                        <input type="hidden" name="expectedStatus" value={profile.status} />
                        <input type="hidden" name="expectedVersion" value={profile.version} />
                        {environment === "PRODUCTION" && (
                          <label className="block text-[10px] text-amber">Подтверждение
                            <input name="confirmation" className="field mt-1 font-mono" placeholder={approvalConfirmation(profile.id, profile.version)} />
                          </label>
                        )}
                      </ActionForm>
                      <ActionForm action={rejectPreferenceProfileAction} submitLabel="Отклонить" variant="danger">
                        <input type="hidden" name="profileId" value={profile.id} />
                        <input type="hidden" name="environment" value={environment} />
                        <input name="reason" className="field" placeholder="Причина отклонения" />
                      </ActionForm>
                    </div>
                  )}
                  {["APPROVED_TEST", "APPROVED_STAGING", "APPROVED_PRODUCTION", "SUPERSEDED"].includes(profile.status) && (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-lime">Rollback / новая версия</summary>
                      <ActionForm action={rollbackPreferenceProfileAction} submitLabel="Rollback" variant="danger" className="mt-2">
                        <input type="hidden" name="profileId" value={profile.id} />
                        <input type="hidden" name="environment" value={environment} />
                        <input type="hidden" name="expectedStatus" value={profile.status} />
                        <input type="hidden" name="expectedVersion" value={profile.version} />
                        {environment === "PRODUCTION" && <input name="confirmation" className="field font-mono" placeholder={approvalConfirmation(profile.id, profile.version)} />}
                      </ActionForm>
                    </details>
                  )}
                </div>
              );
            })}
            {profiles.length === 0 && <EmptyState title="Профилей пока нет" description="Анализ создаст PROPOSED profile после накопления гипотез." />}
          </div>
        </Section>
      )}

      {tab === "examples" && (
        <Section title="Примеры и контрпримеры" description="Positive/negative/acceptable/exclude выбирает человек. Публикация не даёт POSITIVE_EXAMPLE автоматически.">
          <ArtifactTable artifacts={artifacts} environment={environment} showExampleControls />
        </Section>
      )}

      {tab === "influence" && (
        <div className="space-y-4">
          <Section title="Preference Context Builder" description="Ограниченный, версионированный и воспроизводимый блок. Не передаёт весь журнал.">
            <form method="GET" action="/preferences" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
              <input type="hidden" name="tab" value="influence" />
              <input type="hidden" name="environment" value={environment} />
              <label className="block text-[10px] text-fog">Agent
                <select name="agentId" className="field mt-1" defaultValue={previewAgent ?? "content-strategist"}>
                  {["content-strategist", "pain-need-analyst", "content-director", "brief-writer", "article-writer", "content-critic", "fact-checker", "seo-reviewer", "human-editor", "visual-director", "audience-researcher", "competitor-researcher", "competitor-analyst", "performance-analyst", "serp-researcher"].map((agent) => <option key={agent}>{agent}</option>)}
                </select>
              </label>
              <label className="block text-[10px] text-fog">Task type
                <select name="taskType" className="field mt-1" defaultValue={previewTask ?? "TOPIC_DISCOVERY"}>
                  {["TOPIC_DISCOVERY", "CONTENT_BRIEF", "ARTICLE_WRITING", "CONTENT_CRITIC", "FACT_CHECK", "SEO_REVIEW", "HUMAN_EDITING", "IMAGE_PLANNING", "COMPETITOR_ANALYSIS", "CONTENT_GAP"].map((task) => <option key={task}>{task}</option>)}
                </select>
              </label>
              <div className="flex items-end gap-2 lg:col-span-3">
                <button type="submit" className="btn">Построить контекст</button>
                <span className="text-[10px] text-fog/70">Модель не вызывается.</span>
              </div>
            </form>
            {context ? (
              <div className="mt-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-[10px]">
                  <Badge status={context.profileStatus ?? "NOT_CONFIGURED"}>{context.profileVersion ? `v${context.profileVersion}` : "NO_PROFILE"}</Badge>
                  <span className="chip !text-[9px]">hash: {context.contextHash.slice(0, 12)}…</span>
                  <span className="chip !text-[9px]">{context.contextText.length}/{context.maxChars} chars</span>
                  {context.truncated && <Badge status="WARN">TRUNCATED</Badge>}
                  {context.insufficientData && <Badge status="UNKNOWN">INSUFFICIENT_DATA</Badge>}
                </div>
                <pre className="max-h-[420px] overflow-auto rounded-lg border border-line bg-ink/60 p-3 text-[10px] leading-relaxed text-fog-2">{context.contextText}</pre>
                <div className="text-[10px] text-fog/60">rules: {context.rulesUsed.length} · positive examples: {context.positiveExamples.length} · counterexamples: {context.counterExamples.length}</div>
              </div>
            ) : (
              <div className="mt-3 rounded-lg border border-line bg-ink/30 p-3 text-[10px] text-fog">Выберите агента и taskType, чтобы увидеть ограниченный контекст.</div>
            )}
          </Section>
          <Section title="Агенты, использующие профиль" description="Профиль — контекст, не отмена fact-check, safety и severity.">
            <div className="flex flex-wrap gap-1.5">
              {overview.agentsUsingProfile.map((agent) => <span key={agent} className="rounded border border-line px-2 py-1 font-mono text-[9px] text-fog-2">{agent}</span>)}
            </div>
            <div className="mt-3 rounded-lg border border-amber/20 bg-amber/[0.05] p-3 text-[10px] text-amber">
              Context не меняет факты, не отменяет fact-check, не понижает severity, не скрывает ограничения и не подменяет compliance/safety.
            </div>
          </Section>
        </div>
      )}

      {tab === "history" && (
        <Section title="История" description="Аудит изменений и версии профиля. Rollback создаёт новую версию.">
          <div className="space-y-2">
            {history.map((row) => (
              <div key={row.id} className="rounded-lg border border-line bg-panel/40 p-3 text-[10px] text-fog-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-paper">{formatDateTime(row.createdAt)}</span>
                  <Badge status={row.action.includes("approve") ? "APPROVED_TEST" : row.action.includes("reject") ? "REJECTED" : "PROPOSED"}>{row.action}</Badge>
                  <span className="font-mono">{row.entityType}</span>
                  <span className="text-fog/60">actor: {row.actor}</span>
                </div>
                <div className="mt-1">{row.summary}</div>
                {row.details && <div className="mt-1 text-fog/60">{jsonPreview(row.details, 300)}</div>}
              </div>
            ))}
            {history.length === 0 && <EmptyState title="История пуста" description="Действия preference learning будут записаны в AuditLog." />}
          </div>
        </Section>
      )}

      {tab === "effectiveness" && (
        <Section title="Эффективность обучения" description="WITHOUT_PROFILE vs WITH_PROFILE. При малой выборке — INSUFFICIENT_DATA, без заявления об улучшении.">
          <div className="space-y-3">
            {effectiveness.map((test) => {
              const metrics = parseJson<{ verdict?: string; sampleSize?: number; deltas?: Record<string, number | null>; note?: string }>(test.metricsJson, {});
              return (
                <div key={test.id} className="rounded-lg border border-line bg-panel/40 p-3 text-[10px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge status={metrics.verdict ?? test.status}>{metrics.verdict ?? test.status}</Badge>
                    <span className="chip !text-[9px]">{test.taskType}</span>
                    <span className="chip !text-[9px]">profile {test.profileId}</span>
                    <span className="text-fog/60">sample {metrics.sampleSize ?? 0}</span>
                    <span className="text-fog/60">{formatDateTime(test.createdAt)}</span>
                  </div>
                  <div className="mt-1 text-fog-2">{metrics.note}</div>
                  <div className="mt-1 grid gap-1 sm:grid-cols-3">
                    {Object.entries(metrics.deltas ?? {}).map(([key, value]) => (
                      <div key={key} className="text-fog">Δ {key}: <span className="text-paper">{value ?? "—"}</span></div>
                    ))}
                  </div>
                </div>
              );
            })}
            {effectiveness.length === 0 && <EmptyState title="Тестов эффективности нет" description="Нужен утверждённый профиль и blind evaluation fixture." />}
          </div>
          <details className="mt-4 border-t border-line-soft pt-3">
            <summary className="cursor-pointer text-[11px] text-lime">Создать effectiveness test</summary>
            <ActionForm action={createEffectivenessTestAction} submitLabel="Сохранить тест" className="mt-2">
              <input type="hidden" name="environment" value={environment} />
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <label className="block text-[10px] text-fog">Approved profile
                  <select name="profileId" className="field mt-1" required>
                    <option value="">—</option>
                    {approvedActions.map((profile) => <option key={profile.id} value={profile.id}>v{profile.version} · {profile.status} · {profile.taskType ?? profile.scope}</option>)}
                  </select>
                </label>
                <label className="block text-[10px] text-fog">Task type
                  <input name="taskType" className="field mt-1" defaultValue="TOPIC_DISCOVERY" />
                </label>
                <label className="block text-[10px] text-fog">Agent
                  <input name="agentId" className="field mt-1" defaultValue="content-strategist" />
                </label>
              </div>
              <label className="block text-[10px] text-fog">Blind evaluation JSON
                <textarea name="blindEvaluationJson" className="field mt-1 min-h-28 font-mono" placeholder='{"sampleSize":5,"without":{"humanScore":3.8},"with":{"humanScore":4.4}}' />
              </label>
            </ActionForm>
          </details>
        </Section>
      )}
    </div>
  );
}

function ArtifactTable({
  artifacts,
  environment,
  showExampleControls = false,
}: {
  artifacts: Awaited<ReturnType<typeof listPreferenceArtifacts>>;
  environment: string;
  showExampleControls?: boolean;
}) {
  return (
    <div className="overflow-auto">
      <table className="w-full min-w-[1050px] text-left text-[10px] text-fog-2">
        <thead className="text-fog/60">
          <tr>
            <th className="p-1">Title</th>
            <th>Article</th>
            <th>Example</th>
            <th>Hash</th>
            <th>Features</th>
            <th>Published</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {artifacts.map((artifact) => (
            <tr key={artifact.id} className="border-t border-line-soft align-top">
              <td className="p-1">{artifact.title ?? "—"}</td>
              <td>{artifact.articleId ? <Link href={`/articles/${artifact.articleId}`} className="text-lime">открыть</Link> : "—"}</td>
              <td><Badge status={artifact.exampleStatus}>{artifact.exampleStatus}</Badge></td>
              <td className="font-mono">{artifact.fullTextHash.slice(0, 10)}…</td>
              <td className="max-w-[280px] truncate" title={artifact.structuredFeatures}>{jsonPreview(artifact.structuredFeatures, 220)}</td>
              <td>{artifact.publishedAt ? formatDateTime(artifact.publishedAt) : "—"}</td>
              <td>
                {showExampleControls ? (
                  <div className="flex flex-wrap gap-1">
                    {[
                      ["POSITIVE_EXAMPLE", "Positive"],
                      ["ACCEPTABLE_EXAMPLE", "Acceptable"],
                      ["NEGATIVE_EXAMPLE", "Negative"],
                      ["EXCLUDE", "Exclude"],
                    ].map(([status, label]) => (
                      <ActionButton
                        key={status}
                        action={updatePreferenceEventAction}
                        fields={{
                          eventId: artifact.preferenceEventId,
                          environment,
                          exampleStatus: status,
                        }}
                        label={label}
                      />
                    ))}
                  </div>
                ) : (
                  <span className="text-fog/60">{artifact.exampleStatus === "PENDING_REVIEW" ? "ожидает решения" : "решение сохранено"}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {artifacts.length === 0 && <div className="py-4"><EmptyState title="Материалов пока нет" description="Snapshot создаётся при выборе статьи или публикации." /></div>}
    </div>
  );
}
